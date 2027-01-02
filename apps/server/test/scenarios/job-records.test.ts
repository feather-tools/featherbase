// #1978: what a job's run records, how long records are kept, a daily job's
// time of day, the wait between tries, and a job whose server has gone. Each
// test is one fenced scenario of the background-and-scheduled-jobs spec.
//
// Sandbox note: now() is frozen at the test transaction's BEGIN, so a job is
// made due by moving its run_at (jobs-due.ts), and ages are written as
// offsets from clock_timestamp(), which is what the code under test reads.
import { beforeEach, describe, expect } from 'vitest'
import { sql } from '../../src/db'
import { FinalJobFailure, enqueue, recoverLostRuns, registerJob, retryJob, runOneJob, syncScheduledJobs, type JobHandler } from '../../src/jobs'
import { purgeJobRecords } from '../../src/job-records'
import { removeUndeclaredDatasets } from '../../src/jobs/load-datasets'
import { makeJobDue, makeQueuedJobsDue } from '../jobs-due'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { expectRefused } from '../fixtures'

const scenario = scenarioFor(test, 'background-and-scheduled-jobs')

const CHECK = 'stock_check'
const MINUTE = 60_000

beforeEach(async () => {
  await sql`delete from background_job`
  await sql`delete from job_execution`
  await sql`delete from request_log where kind = 'job'`
})

/** The stock check, every 15 minutes, with its one entry in the queue. */
async function stockCheck(handler: JobHandler = async () => {}, cadence = 'every 15 minutes') {
  registerJob(CHECK, handler)
  await sql`insert into scheduled_job ${sql({ row_id: CHECK, method: CHECK, title: 'Stock Check', cadence, enabled: true, problem_alert_queued: false })}`
  await syncScheduledJobs(CHECK)
}
/** Runs the stock check's scheduled occurrence `times` times. */
async function runScheduled(times = 1) {
  for (let i = 0; i < times; i++) {
    await makeQueuedJobsDue()
    expect(await runOneJob()).toBe(true)
  }
}
const schedule = async () => (await sql`select last_outcome, last_result, quiet_runs, last_run_at from scheduled_job where method = ${CHECK}`)[0]!
const runs = () => sql`select outcome, result, error, attempt from job_execution where method = ${CHECK} order by started_at, attempt`
const calls = () => sql`select outcome, message from request_log where kind = 'job' and operation = ${CHECK}`
const queue = () => sql`select row_id, job_status, attempts, run_at, error, trigger from background_job where method = ${CHECK} order by created_at`

describe('background-and-scheduled-jobs: what a run records', () => {
  scenario('The stock check finds nothing', async ({}, step) => {
    await step('a stock check that runs every 15 minutes and finds nothing to do', () => stockCheck())
    await step('the stock check runs three times', () => runScheduled(3))
    await step('the stock check shows its last run as successful, with three runs that had nothing to do', async () => {
      const job = await schedule()
      expect(job).toMatchObject({ last_outcome: 'success', quiet_runs: 3 })
      expect(job.last_run_at).not.toBeNull()
    })
    await step('there is no record of any of those runs', async () => {
      expect(await runs()).toEqual([])
      expect(await calls()).toEqual([])
    })
  })

  scenario('A thousand empty runs', async ({}, step) => {
    await step('a stock check that runs every 15 minutes and finds nothing to do', () => stockCheck())
    await step('the stock check runs a thousand times', () => runScheduled(1000))
    await step('the queue holds one entry for the stock check', async () => {
      expect(await queue()).toMatchObject([{ job_status: 'queued', attempts: 0 }])
      expect((await sql`select count(*)::int as n from background_job`)[0]!.n).toBe(1)
    })
    await step('there is no record of any of those runs', async () => {
      expect(await runs()).toEqual([])
      expect(await calls()).toEqual([])
      expect((await schedule()).quiet_runs).toBe(1000)
    })
  }, 120_000)

  scenario('The stock check reports a result', async ({}, step) => {
    let found = false
    await step('a stock check that runs every 15 minutes and finds nothing to do', () =>
      stockCheck(async (_payload, ctx) => { if (found) ctx.setResult('2 items reordered') }))
    await step('the stock check has run three times', () => runScheduled(3))
    await step('the stock check runs and reports "2 items reordered"', async () => {
      found = true
      await runScheduled()
    })
    await step('that run is recorded with its result', async () => {
      expect(await runs()).toMatchObject([{ outcome: 'success', result: '2 items reordered', attempt: 1 }])
      expect(await calls()).toMatchObject([{ outcome: 'ok' }])
    })
    await step('the stock check shows no runs that had nothing to do', async () =>
      expect(await schedule()).toMatchObject({ quiet_runs: 0, last_result: '2 items reordered' }))
  })

  scenario('A System Manager runs the stock check now', async ({ admin }, step) => {
    await step('a stock check that runs every 15 minutes and finds nothing to do', () => stockCheck())
    await step('a System Manager runs the stock check now', async () => {
      await admin.post('/api/enqueue_job', { method: CHECK })
      const [asked] = await sql`select row_id from background_job where method = ${CHECK} and trigger = 'manual'`
      await makeJobDue(String(asked!.row_id))
      expect(await runOneJob()).toBe(true)
    })
    await step('that run is recorded', async () => {
      expect(await runs()).toMatchObject([{ outcome: 'success', attempt: 1 }])
      expect(await calls()).toHaveLength(1)
      // The schedule's own entry is still the one waiting.
      expect((await queue()).filter((q) => q.job_status === 'queued')).toHaveLength(1)
    })
  })

  scenario('The stock check fails', async ({}, step) => {
    await step('a stock check that runs every 15 minutes and fails every time', () =>
      stockCheck(async () => { throw new Error('the shelf list is missing') }))
    await step('the stock check has used up its tries', () => runScheduled(3))
    await step('each try is recorded with its error', async () => {
      expect(await runs()).toMatchObject([1, 2, 3].map((attempt) => ({ outcome: 'error', error: 'the shelf list is missing', attempt })))
      expect(await calls()).toHaveLength(3)
      // The failed job stays to be retried, and the schedule carries on beside it.
      expect((await queue()).map((q) => q.job_status).sort()).toEqual(['failed', 'queued'])
    })
  })
})

describe('background-and-scheduled-jobs: old records are removed', () => {
  /** A finished run of the stock check `daysAgo` days ago, with its queue row and its Request Log row. */
  async function pastRun(id: string, daysAgo: number, o: { outcome?: string; result?: string | null; error?: string | null; status?: string; trigger?: string } = {}) {
    const outcome = o.outcome ?? 'success'
    const [{ at }] = await sql`select clock_timestamp() - make_interval(days => ${daysAgo}) as at`
    await sql`insert into background_job ${sql({ row_id: id, method: CHECK, job_status: o.status ?? (outcome === 'error' ? 'failed' : 'done'), attempts: 1, max_attempts: 1,
      run_at: at, created_at: at, updated_at: at, trigger: o.trigger ?? 'schedule', repeat_every: 900, error: o.error ?? null })}`
    await sql`insert into job_execution ${sql({ row_id: `e-${id}`, job: id, method: CHECK, attempt: 1, outcome, result: o.result ?? null, error: o.error ?? null,
      started_at: at, duration_ms: 5, created_at: at, updated_at: at })}`
    await sql`insert into request_log ${sql({ row_id: `r-${id}`, created_by: 'Administrator', updated_by: 'Administrator', created_at: at, updated_at: at, started_at: at,
      kind: 'job', outcome: outcome === 'success' ? 'ok' : outcome, operation: CHECK, message: o.error ?? null, duration_ms: 5, started_from: id })}`
  }
  const left = async (id: string) => ({
    job: (await sql`select 1 from background_job where row_id = ${id}`).length,
    run: (await sql`select 1 from job_execution where job = ${id}`).length,
    call: (await sql`select 1 from request_log where started_from = ${id}`).length,
  })

  scenario('A run that worked a month ago', async ({}, step) => {
    await step('the stock check reported a result 31 days ago', () => pastRun('worked', 31, { result: '2 items reordered' }))
    await step('the daily clean-up runs', () => purgeJobRecords())
    await step('the record of that run is gone', async () => expect(await left('worked')).toMatchObject({ job: 0, run: 0 }))
  })

  scenario('A failure from a month ago', async ({}, step) => {
    await step('the stock check failed for good 31 days ago', () => pastRun('failed', 31, { outcome: 'error', error: 'the shelf list is missing' }))
    await step('the daily clean-up runs', () => purgeJobRecords())
    await step('the failure is still recorded with its error', async () => {
      expect(await left('failed')).toEqual({ job: 1, run: 1, call: 1 })
      expect(await sql`select error from job_execution where job = 'failed'`).toEqual([{ error: 'the shelf list is missing' }])
    })
    await step('a System Manager can still retry the failed job', async () => expect(await retryJob('failed')).toBe(true))
  })

  scenario('A failure from more than 400 days ago', async ({}, step) => {
    await step('the stock check failed for good 401 days ago', () => pastRun('ancient', 401, { outcome: 'error', error: 'the shelf list is missing' }))
    await step('the daily clean-up runs', () => purgeJobRecords())
    await step('the failure and its failed job are gone', async () => expect(await left('ancient')).toMatchObject({ job: 0, run: 0 }))
  })

  scenario('A job that has waited a month', async ({}, step) => {
    await step('a job was queued 31 days ago and has not run yet', async () => {
      const [{ at }] = await sql`select clock_timestamp() - interval '31 days' as at`
      await sql`insert into background_job ${sql({ row_id: 'waiting', method: 'made_up_import', job_status: 'queued', attempts: 0, max_attempts: 3, run_at: at, created_at: at, updated_at: at, trigger: 'demand' })}`
      await sql`insert into background_job ${sql({ row_id: 'going', method: 'made_up_import', job_status: 'running', attempts: 0, max_attempts: 3, run_at: at, created_at: at, updated_at: at, trigger: 'demand' })}`
    })
    await step('the daily clean-up runs', () => purgeJobRecords())
    await step('the job is still waiting', async () =>
      expect(await sql`select row_id, job_status from background_job order by row_id`).toEqual([{ row_id: 'going', job_status: 'running' }, { row_id: 'waiting', job_status: 'queued' }]))
  })

  scenario('Records of empty runs from before', async ({}, step) => {
    await step('a site that recorded three stock checks with nothing to do and one that reported a result, all last week', async () => {
      for (const id of ['empty-1', 'empty-2', 'empty-3']) await pastRun(id, 7)
      await pastRun('worked', 7, { result: '2 items reordered' })
      // Never taken for empty: a run someone asked for, a refusal, a failure.
      await pastRun('asked', 7, { trigger: 'manual' })
      await pastRun('refused', 7, { outcome: 'refused', result: 'the shelf list is stale' })
      await pastRun('failed', 7, { outcome: 'error', error: 'the shelf list is missing' })
    })
    await step('the daily clean-up runs', async () => expect(await purgeJobRecords()).toMatchObject({ runs: 3, jobs: 3, calls: 3 }))
    await step('the three empty runs are gone', async () => {
      for (const id of ['empty-1', 'empty-2', 'empty-3']) expect(await left(id)).toEqual({ job: 0, run: 0, call: 0 })
    })
    await step('the run that reported a result is still recorded', async () => {
      for (const id of ['worked', 'asked', 'refused', 'failed']) expect(await left(id)).toEqual({ job: 1, run: 1, call: 1 })
    })
  })
})

describe('background-and-scheduled-jobs: a daily job runs at its time of day', () => {
  const COUNT = 'stock_count'
  const inKolkata = async () => {
    await sql`delete from single_value where table_name = 'System Settings' and field = 'time_zone'`
    await sql`insert into single_value (table_name, field, value) values ('System Settings', 'time_zone', 'Asia/Kolkata')`
  }
  async function stockCount(runsAt: string | null = null) {
    registerJob(COUNT, async () => {})
    await sql`insert into scheduled_job ${sql({ row_id: COUNT, method: COUNT, title: 'Stock Count', cadence: 'daily', enabled: true, runs_at: runsAt, problem_alert_queued: false })}`
    await syncScheduledJobs(COUNT)
  }
  /** The next run, as the wall clock in Kolkata shows it, and how far off it is. */
  const nextRun = async () => (await sql`
    select to_char(run_at at time zone 'Asia/Kolkata', 'HH24:MI') as at, extract(epoch from run_at - clock_timestamp()) / 3600 as hours
    from background_job where method = ${COUNT} and job_status = 'queued'`)

  scenario('A daily stock count with no time set', async ({}, step) => {
    await step('a site in the Asia/Kolkata time zone', inKolkata)
    await step('a daily stock count has run', async () => {
      await stockCount()
      await makeQueuedJobsDue()
      expect(await runOneJob()).toBe(true)
    })
    await step('its next run is at 6:00 in the morning, Kolkata time', async () => {
      const next = await nextRun()
      expect(next).toHaveLength(1)
      expect(next[0]!.at).toBe('06:00')
      expect(Number(next[0]!.hours)).toBeGreaterThan(0)
      expect(Number(next[0]!.hours)).toBeLessThanOrEqual(24)
    })
  })

  scenario('A System Manager moves the stock count to the evening', async ({ admin }, step) => {
    await step('a site in the Asia/Kolkata time zone', inKolkata)
    await step('a System Manager sets the daily stock count to run at 21:30', async () => {
      await stockCount()
      // The run that switching it on queued has happened; it waits for 6:00 tomorrow when the time is changed.
      await makeQueuedJobsDue()
      expect(await runOneJob()).toBe(true)
      expect((await nextRun()).map((n) => n.at)).toEqual(['06:00'])
      const row = await admin.get<Record<string, unknown>>(`/api/table/Scheduled%20Job/${COUNT}`)
      await admin.post('/api/save_row', { table: 'Scheduled Job', row: { ...row, runs_at: '21:30' } })
    })
    await step('its next run is at 9:30 in the evening, Kolkata time', async () => {
      const next = await nextRun()
      expect(next.map((n) => n.at)).toEqual(['21:30'])
      expect(Number(next[0]!.hours)).toBeLessThanOrEqual(24)
    })
  })

  scenario('A time that is not a time', async ({ admin }, step) => {
    let row!: Record<string, unknown>
    await step('a daily stock count', async () => {
      await stockCount()
      row = await admin.get<Record<string, unknown>>(`/api/table/Scheduled%20Job/${COUNT}`)
    })
    await step('a System Manager sets it to run at "25:00"', () => {})
    await step('the change is refused and the message points at the time', async () => {
      const res = await expectRefused(admin.post('/api/save_row', { table: 'Scheduled Job', row: { ...row, runs_at: '25:00' } }), 417)
      expect(JSON.stringify(res)).toContain('runs_at')
    })
  })
})

describe('background-and-scheduled-jobs: tries and lost runs', () => {
  const dueIn = async (id: string) => Number((await sql`select extract(epoch from run_at - clock_timestamp()) as s from background_job where row_id = ${id}`)[0]!.s)

  scenario('The stock check fails twice', async ({}, step) => {
    let id!: string
    await step('a stock check that fails', async () => {
      await stockCheck(async () => { throw new Error('the shelf list is missing') })
      id = String((await queue())[0]!.row_id)
    })
    await step('it fails on its first try', () => runScheduled())
    await step('its second try is due a minute later', async () => {
      expect((await queue())[0]).toMatchObject({ job_status: 'queued', attempts: 1 })
      expect(await dueIn(id)).toBeGreaterThan(55)
      expect(await dueIn(id)).toBeLessThanOrEqual(60)
    })
    await step('when that fails too, its third try is due five minutes later', async () => {
      await runScheduled()
      expect((await queue())[0]).toMatchObject({ job_status: 'queued', attempts: 2 })
      expect(await dueIn(id)).toBeGreaterThan(295)
      expect(await dueIn(id)).toBeLessThanOrEqual(300)
    })
  })

  /** The stock check's entry, taken by a server last heard from `minutes` ago. */
  async function running(minutes: number, attempts = 0, heartbeatMinutes = minutes) {
    await stockCheck()
    await sql`update background_job set job_status = 'running', attempts = ${attempts},
      updated_at = clock_timestamp() - make_interval(mins => ${minutes}),
      heartbeat_at = clock_timestamp() - make_interval(mins => ${heartbeatMinutes}) where method = ${CHECK}`
  }

  scenario('The server is replaced while the stock check runs', async ({}, step) => {
    await step('the stock check is running and its server has shown no sign of life for six minutes', () => running(6))
    await step('another server looks for work', async () => expect(await recoverLostRuns()).toBe(1))
    await step('the stock check is waiting to run again, with one try used', async () =>
      expect(await queue()).toMatchObject([{ job_status: 'queued', attempts: 1 }]))
    await step('the lost try is recorded as a failure saying the server stopped', async () => {
      expect(await runs()).toMatchObject([{ outcome: 'error', attempt: 1, error: expect.stringContaining('server stopped') }])
      expect(await calls()).toHaveLength(1)
    })
  })

  scenario('A long job on a server that is still there', async ({}, step) => {
    await step('the stock check has been running for six minutes on a server that is still working', () => running(6, 0, 0))
    await step('another server looks for work', async () => expect(await recoverLostRuns()).toBe(0))
    await step('the stock check is still running', async () => expect(await queue()).toMatchObject([{ job_status: 'running', attempts: 0 }]))
  })

  scenario('The lost try was the last', async ({}, step) => {
    await step('the stock check is on its last try and its server has shown no sign of life for six minutes', () => running(6, 2))
    await step('another server looks for work', async () => expect(await recoverLostRuns()).toBe(1))
    await step("the stock check's run is failed", async () =>
      expect((await queue()).filter((q) => q.job_status === 'failed')).toMatchObject([{ attempts: 3, error: expect.stringContaining('server stopped') }]))
    await step('its next scheduled run is waiting', async () =>
      expect((await queue()).filter((q) => q.job_status === 'queued')).toMatchObject([{ attempts: 0, trigger: 'schedule' }]))
  })

  scenario("An old server takes an app's new job", async ({}, step) => {
    const RESTOCK = 'made_up_shop.restock'
    await step("an app's update has added a scheduled restock job that this server does not have yet", async () => {
      await sql`insert into installed_app (name, enabled, activation_pending) values ('made_up_shop', true, false)`
      await sql`insert into scheduled_job ${sql({ row_id: RESTOCK, method: RESTOCK, title: 'Restock', cadence: 'hourly', enabled: true, owner_app: 'made_up_shop', problem_alert_queued: false })}`
      await sql`insert into background_job ${sql({ row_id: 'restock-1', method: RESTOCK, job_status: 'queued', attempts: 0, max_attempts: 3, run_at: sql`now() - interval '1 second'`, trigger: 'schedule', repeat_every: 3600 })}`
    })
    await step("this server takes the restock job's first run", async () => expect(await runOneJob()).toBe(true))
    await step('the run is put back on the queue with no try used', async () => {
      const [job] = await sql`select job_status, attempts, handed_back_at is not null as handed_back from background_job where row_id = 'restock-1'`
      expect(job).toEqual({ job_status: 'queued', attempts: 0, handed_back: true })
      expect(await sql`select 1 from job_execution where job = 'restock-1'`).toEqual([])
    })
  })
})

// Not a scenario: what "changed something" means for a job that reports nothing.
describe('a run that changed something', () => {
  test('is recorded although it reported no result', async () => {
    await stockCheck(async (_payload, ctx) => ctx.didWork())
    await runScheduled()
    expect(await runs()).toMatchObject([{ outcome: 'success', result: null }])
    expect((await schedule()).quiet_runs).toBe(0)
  })

  test('a final failure is recorded at once and never counted as an empty run', async () => {
    await stockCheck(async () => { throw new FinalJobFailure('the shop is closed for good') })
    await runScheduled()
    expect(await runs()).toMatchObject([{ outcome: 'error', error: 'the shop is closed for good' }])
    expect(await schedule()).toMatchObject({ quiet_runs: 0, last_outcome: 'error' })
  })
})

// Not scenarios: the edges of the rules above.
describe("a schedule's one entry", () => {
  test('a run someone asked for beside it is not taken for a duplicate when the schedule is saved again', async ({ admin }) => {
    await stockCheck()
    const [standing] = await queue()
    await sql`update background_job set run_at = clock_timestamp() + interval '10 minutes' where row_id = ${String(standing!.row_id)}`
    await admin.post('/api/enqueue_job', { method: CHECK })
    await syncScheduledJobs(CHECK)
    expect((await queue()).map((q) => q.trigger).sort()).toEqual(['manual', 'schedule'])
  })

  test('on an update, a daily job moved to a later time still runs at the old time today; moved earlier, it is pulled forward', async () => {
    registerJob('stock_count', async () => {})
    await sql`insert into scheduled_job ${sql({ row_id: 'stock_count', method: 'stock_count', cadence: 'daily', enabled: true, problem_alert_queued: false })}`
    await syncScheduledJobs('stock_count')
    const waitsIn = async () => Number((await sql`select extract(epoch from run_at - clock_timestamp()) / 3600 as h from background_job where method = 'stock_count'`)[0]!.h)
    const at = async (hoursFromNow: number) => (await sql`select to_char(clock_timestamp() at time zone 'UTC' + make_interval(hours => ${hoursFromNow}), 'HH24:MI') as t`)[0]!.t as string
    // An update moves a site's daily jobs to the morning (not a person's change of one job's time, which takes
    // effect at once: the scenario above). Waiting for a time two hours off; its time of day becomes five hours off:
    // later, so this run stays.
    await sql`update background_job set run_at = clock_timestamp() + interval '2 hours' where method = 'stock_count'`
    await sql`update scheduled_job set runs_at = ${await at(5)} where method = 'stock_count'`
    await syncScheduledJobs('stock_count')
    expect(await waitsIn()).toBeCloseTo(2, 1)
    // Set one hour off: earlier, so the entry moves to it.
    await sql`update scheduled_job set runs_at = ${await at(1)} where method = 'stock_count'`
    await syncScheduledJobs('stock_count')
    expect(await waitsIn()).toBeGreaterThan(0.95)
    expect(await waitsIn()).toBeLessThanOrEqual(1)
  })
})

describe('the clean-up', () => {
  test('out of time, it stops and says more remain', async () => {
    expect(await purgeJobRecords(-1)).toEqual({ runs: 0, jobs: 0, calls: 0, more: true })
  })

  test('a job that ended well keeps its failed try, and stays with it, past 30 days', async () => {
    const [{ at }] = await sql`select clock_timestamp() - interval '31 days' as at`
    await sql`insert into background_job ${sql({ row_id: 'flaky', method: 'made_up_import', job_status: 'done', attempts: 2, max_attempts: 3, run_at: at, created_at: at, updated_at: at, trigger: 'demand' })}`
    for (const [attempt, outcome] of [[1, 'error'], [2, 'success']] as const)
      await sql`insert into job_execution ${sql({ row_id: `flaky-${attempt}`, job: 'flaky', method: 'made_up_import', attempt, outcome, error: outcome === 'error' ? 'a blip' : null, started_at: at, duration_ms: 5, created_at: at, updated_at: at })}`
    await purgeJobRecords()
    expect(await sql`select attempt, outcome from job_execution where job = 'flaky'`).toEqual([{ attempt: 1, outcome: 'error' }])
    expect(await sql`select job_status from background_job where row_id = 'flaky'`).toEqual([{ job_status: 'done' }])
  })
})

describe('the stored copy of a dataset no installed app declares', () => {
  const snapshot = async (dataset: string, rows: number) => {
    await sql`insert into dataset_snapshot ${sql({ row_id: `snap-${dataset}`, dataset, state: 'active', row_count: rows })}`
    for (let i = 0; i < rows; i++) await sql`insert into app_dataset_row (snapshot_id, row) values (${`snap-${dataset}`}, ${sql.json({ item: i })})`
  }
  const kept = async () => (await sql`select dataset from dataset_snapshot where dataset like 'made_up_shop.%' order by 1`).map((r) => r.dataset)
  const shop = (more: Record<string, unknown> = {}) =>
    sql`insert into installed_app ${sql({ name: 'made_up_shop', enabled: true, activation_pending: false, manifest: sql.json({ datasets: [{ name: 'stock' }, { name: 'prices' }] }), ...more })}`

  test('is removed; a declared one and a read-only copy stay', async () => {
    await shop()
    await snapshot('made_up_shop.stock', 2)
    await snapshot('made_up_shop.old_stock', 2)
    // A read-only copy keeps its rows in its own table, not among the JSON rows.
    await snapshot('made_up_shop.old_copy', 0)
    expect(await removeUndeclaredDatasets()).toEqual(['made_up_shop.old_stock'])
    expect(await kept()).toEqual(['made_up_shop.old_copy', 'made_up_shop.stock'])
    expect(await sql`select count(*)::int as n from app_dataset_row where snapshot_id = 'snap-made_up_shop.old_stock'`).toEqual([{ n: 0 }])
  })

  test('nothing is removed while an app waits for its new version to be switched on', async () => {
    await shop({ activation_pending: true })
    await snapshot('made_up_shop.old_stock', 1)
    expect(await removeUndeclaredDatasets()).toEqual([])
    expect(await kept()).toEqual(['made_up_shop.old_stock'])
  })
})

describe('what the platform ships', () => {
  test('the people jobs run in order each morning, then the clean-up; the SLA check every 15 minutes, the roster link daily', async () => {
    const rows = await sql`select method, cadence, runs_at from scheduled_job
      where method in ('link_roster', 'disable_leavers', 'refresh_leaver_sign_in', 'sync_org_chart_roles', 'sync_motherduck_accounts', 'purge_request_log', 'check_sla')
      order by runs_at nulls last, method`
    expect(rows.map((r) => [r.method, r.cadence, r.runs_at])).toEqual([
      ['link_roster', 'daily', '06:00'],
      ['disable_leavers', 'daily', '06:01'],
      ['refresh_leaver_sign_in', 'daily', '06:02'],
      ['sync_org_chart_roles', 'daily', '06:03'],
      ['sync_motherduck_accounts', 'daily', '06:04'],
      ['purge_request_log', 'daily', '06:05'],
      ['check_sla', 'every 15 minutes', null],
    ])
  })

  test('the hourly reminders with nobody to remind leave no record', async () => {
    const { loadJobs } = await import('../../src/jobs')
    await loadJobs()
    await sql`update scheduled_job set enabled = (method in ('remind_questions', 'remind_access_requests'))`
    await syncScheduledJobs()
    await makeQueuedJobsDue()
    while (await runOneJob()) { /* both */ }
    expect(await sql`select method from job_execution`).toEqual([])
    expect(await sql`select method, last_outcome, quiet_runs from scheduled_job where enabled order by method`).toEqual([
      { method: 'remind_access_requests', last_outcome: 'success', quiet_runs: 1 },
      { method: 'remind_questions', last_outcome: 'success', quiet_runs: 1 },
    ])
  })
})

// From the adversarial review: ways a run, a retry or an old job could be lost or doubled.
describe('a run is neither lost nor doubled', () => {
  test('a job found running from more than a day ago is failed and shown, not run again by itself', async () => {
    let sent = 0
    registerJob('made_up_send', async () => { sent++ })
    const id = await enqueue('made_up_send', {}, { maxAttempts: 3 })
    await sql`update background_job set job_status = 'running', updated_at = clock_timestamp() - interval '90 days' where row_id = ${id}`
    expect(await recoverLostRuns()).toBe(1)
    await makeQueuedJobsDue()
    expect(await runOneJob()).toBe(false)
    expect(sent).toBe(0)
    expect(await sql`select job_status, error from background_job where row_id = ${id}`).toEqual([
      { job_status: 'failed', error: expect.stringContaining('more than a day ago') }])
    expect(await sql`select outcome from job_execution where job = ${id}`).toEqual([{ outcome: 'error' }])
    // A person can still have it run.
    expect(await retryJob(id)).toBe(true)
  })

  test('a worker that ends after its run was taken for lost leaves the entry to the run that has it now', async () => {
    let release!: () => void
    const held = new Promise<void>((r) => { release = r })
    let calls = 0
    await stockCheck(async () => { calls++; if (calls === 1) await held })
    await makeQueuedJobsDue()
    const slow = runOneJob()
    // The slow worker has the entry; it then falls silent, and the run is taken for lost and run again.
    for (let i = 0; i < 50 && !(await sql`select 1 from background_job where method = ${CHECK} and job_status = 'running'`).length; i++) await new Promise((r) => setTimeout(r, 10))
    await sql`update background_job set heartbeat_at = clock_timestamp() - interval '6 minutes' where method = ${CHECK}`
    expect(await recoverLostRuns()).toBe(1)
    await makeQueuedJobsDue()
    expect(await runOneJob()).toBe(true)
    const after = await queue()
    expect(after).toMatchObject([{ job_status: 'queued', attempts: 0 }])
    // Now the slow worker ends. The entry, already moved to its next time, is untouched.
    release()
    expect(await slow).toBe(true)
    expect(await queue()).toEqual(after)
    expect((await runs()).map((r) => [r.attempt, r.outcome])).toEqual([[1, 'error'], [2, 'success']])
  })

  test('switching a job off while a try waits keeps the failure to be seen and retried; a run someone asked for is left', async ({ admin }) => {
    await stockCheck(async () => { throw new Error('the shelf list is missing') })
    await runScheduled()
    await admin.post('/api/enqueue_job', { method: CHECK })
    const row = await admin.get<Record<string, unknown>>(`/api/table/Scheduled%20Job/${CHECK}`)
    await admin.post('/api/save_row', { table: 'Scheduled Job', row: { ...row, enabled: false } })
    expect((await queue()).map((q) => [q.trigger, q.job_status, q.error]).sort()).toEqual([
      ['manual', 'queued', null],
      ['schedule', 'failed', 'the shelf list is missing'],
    ])
  })
})

describe('from the Fable review', () => {
  test('a time zone the database does not know is read as UTC, and the daily job still runs', async () => {
    const { nextDailyRun } = await import('../../src/jobs')
    await sql`delete from single_value where table_name = 'System Settings' and field = 'time_zone'`
    await sql`insert into single_value (table_name, field, value) values ('System Settings', 'time_zone', 'Made/Up')`
    const next = await nextDailyRun('07:15')
    expect([next.getUTCHours(), next.getUTCMinutes()]).toEqual([7, 15])
  })

  test('a failed scheduled job retried by hand runs once more and does not start a second schedule', async () => {
    let fail = true
    await stockCheck(async () => { if (fail) throw new FinalJobFailure('the shop is shut') })
    await runScheduled()
    const failed = (await queue()).find((q) => q.job_status === 'failed')!
    fail = false
    expect(await retryJob(String(failed.row_id))).toBe(true)
    await makeJobDue(String(failed.row_id))
    expect(await runOneJob()).toBe(true)
    expect((await queue()).map((q) => [q.trigger, q.job_status]).sort()).toEqual([['retry', 'done'], ['schedule', 'queued']])
  })
})
