// datasets' fenced scenarios (#1977), on a made-up warehouse in the sibling
// test database and the `copyproof` app, titled "Store Planning" here. It
// declares two datasets, one kept each way: "Plan by month", a read-only copy
// with a new-run check, and "Price notes", kept as JSON without one.
import { afterAll, afterEach, beforeAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { enqueue, loadJobs, runOneJob } from '../../src/jobs'
import { datasetsDeclaration } from '../../src/app-datasets'
import { activeSnapshot } from '../../src/dataset-snapshot'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { expectRefused } from '../fixtures'
import { makeQueuedJobsDue } from '../jobs-due'
import { APP, SOURCE, Warehouse, install, load, readAs, removeFolders, rows, upgrade, writeApp } from '../read-only-copy-app'

const scenario = scenarioFor(test, 'datasets')
const warehouse = new Warehouse('dataset_scenarios')
const PLAN = `${APP}.plan_by_month`
const NOTES = `${APP}.price_notes`
const HOUR = 60 * 60_000

beforeAll(async () => {
  await warehouse.create()
  await warehouse.alter('create table {schema}.price_note (store_code text, note text)')
  await loadJobs()
})
afterAll(() => warehouse.drop())
afterEach(async () => {
  await warehouse.alter('drop table {schema}.price_note; create table {schema}.price_note (store_code text, note text)')
  await removeFolders()
})

const plan = (more: Record<string, unknown> = {}) => ({
  name: 'plan_by_month', source: SOURCE,
  query: `select run_id, store_code, sale_date, value from ${warehouse.schema}.forecast_line_day where run_id = {run_id}`,
  columns: [{ name: 'run_id', type: 'text' }, { name: 'store_code', type: 'text' }, { name: 'sale_date', type: 'date' }, { name: 'value', type: 'money' }],
  keys: ['store_code', 'sale_date'], rowKey: ['store_code', 'sale_date'], filters: { store: 'store_code' },
  runKey: `select run_id from ${warehouse.schema}.forecast_run where status = 'official'`, ...more,
})
const notes = (more: Record<string, unknown> = {}) => ({
  name: 'price_notes', source: SOURCE, store: 'json', query: `select store_code, note from ${warehouse.schema}.price_note`,
  columns: [{ name: 'store_code', type: 'text' }, { name: 'note', type: 'text' }], keys: ['store_code'], filters: { store: 'store_code' }, ...more,
})
/** #2031: both, belonging together; each asks the same run check. */
const together = () => [plan({ set: 'plan' }), notes({ set: 'plan', runKey: plan().runKey })]
const storePlanning = (datasets: Record<string, unknown>[], version = '1.0.0') => writeApp(datasets, version, { title: 'Store Planning' })

const publish = (run: string) => warehouse.publish(run, [[run, 'N1', 'GJ01', '2027-01-01', '1000.00'], [run, 'N2', 'GJ01', '2027-01-01', '800.00']])
const note = (text: string) => warehouse.alter(`truncate {schema}.price_note; insert into {schema}.price_note values ('N1', '${text}')`)
const planRuns = async () => [...new Set((await rows(PLAN)).map((r) => r.run_id))]
const dataset = async (key: string) => (await sql`select * from dataset where row_id = ${key}`)[0]!
const heldNotes = async () => {
  const held = await activeSnapshot(NOTES)
  return held && (await sql`select row->>'note' as note from app_dataset_row where snapshot_id = ${held.row_id}`).map((r) => r.note)
}

/** What a System Manager does on the dataset's form. */
async function setLoads(admin: TestClient, key: string, choice: Record<string, unknown>) {
  const row = await admin.get<Record<string, unknown>>(`/api/table/Dataset/${encodeURIComponent(key)}`)
  return admin.post<Record<string, unknown>>('/api/save_row', { table: 'Dataset', row: { ...row, ...choice } })
}
/** `ms` pass for the datasets' times, and the clock looks, then the loads it asked for run. */
async function pass(ms: number) {
  await sql`update dataset set next_load_at = next_load_at - ${`${ms} milliseconds`}::interval`
  await sql`delete from background_job`
  await enqueue('load_datasets', {}, { trigger: 'schedule' })
  await makeQueuedJobsDue()
  expect(await runOneJob()).toBe(true)
  await runLoads()
}
async function runLoads() {
  await sql`delete from background_job where method <> 'load_dataset'`
  await makeQueuedJobsDue()
  while (await runOneJob()) await makeQueuedJobsDue()
}

describe('datasets', () => {
  scenario('The user looks over the datasets', async ({ admin }, step) => {
    let list!: Record<string, unknown>[]
    await step('the app "Store Planning" declares the datasets "Plan by month" and "Price notes", each kept in a different way', async () =>
      install(admin, await storePlanning([plan(), notes()])))
    await step('"Plan by month" last loaded 18420 rows', async () => {
      await publish('Dec-1')
      await warehouse.alter(`insert into {schema}.forecast_line_day select 'Dec-1', 'S' || n, 'GJ01', '2027-01-01', 1, 1 from generate_series(3, 18420) n`)
      expect(await load(PLAN)).toMatchObject({ status: 'loaded', rows: 18420 })
    })
    await step('a System Manager opens the datasets', async () => {
      list = (await admin.get<{ data: Record<string, unknown>[] }>(`/api/table/Dataset?fields=${encodeURIComponent(JSON.stringify(['title', 'app_title', 'kept_as', 'loads', 'row_count', 'last_loaded_at']))}&order_by=title asc`)).data
    })
    await step('both are listed under "Store Planning"', () =>
      expect(list.map((d) => [d.title, d.app_title, d.kept_as, d.loads])).toEqual([
        ['Plan By Month', 'Store Planning', 'Table', 'By Hand'], ['Price Notes', 'Store Planning', 'JSON', 'Every 4 Hours']]))
    await step('"Plan by month" shows 18420 rows and the time of that load', async () => {
      const [made] = await sql`select activated_at from dataset_snapshot where dataset = ${PLAN} and state = 'active'`
      expect(Number(list[0]!.row_count)).toBe(18420)
      expect(Math.abs(new Date(list[0]!.last_loaded_at as string).getTime() - new Date(made.activated_at as string).getTime())).toBeLessThan(2000)
    })
  })

  scenario('Someone who is not a System Manager looks', async ({ admin, createUser }, step) => {
    let reader!: TestClient
    await step('the user may read "Plan by month" but is not a System Manager', async () => {
      await install(admin, await storePlanning([plan()]))
      await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: PLAN, role: 'Copy Reader', operation: 'read' } })
      reader = await createUser({ email: 'reader@example.test', roles: ['Copy Reader'] })
    })
    let asked!: Promise<unknown>
    await step('the user asks for the datasets', () => { asked = reader.get('/api/table/Dataset'); asked.catch(() => {}) })
    await step('the user is refused', () => expectRefused(asked, 403))
  })

  scenario('Plan by month loads every hour', async ({ admin }, step) => {
    await step('"Plan by month" loads by hand', async () => {
      await install(admin, await storePlanning([plan()]))
      await publish('Dec-1')
      await load(PLAN)
      expect(await dataset(PLAN)).toMatchObject({ loads: 'By Hand', next_load_at: null })
    })
    await step('the warehouse has a new run', () => publish('Dec-2'))
    await step('a System Manager sets it to load every hour and an hour passes', async () => {
      await setLoads(admin, PLAN, { loads: 'Every Hour' })
      await pass(HOUR)
    })
    await step('"Plan by month" holds the new run without anyone asking', async () => {
      expect([...new Set((await rows(PLAN)).map((r) => r.run_id))]).toEqual(['Dec-2'])
      expect((await activeSnapshot(PLAN))?.triggered_by).toBe('schedule')
      // And it is next due an hour on, not straight away.
      expect(new Date((await dataset(PLAN)).next_load_at as string).getTime()).toBeGreaterThan(Date.now() + HOUR / 2)
    })
  })

  scenario('An hour with no new run', async ({ admin }, step) => {
    let before!: unknown
    await step('"Plan by month" loads every hour', async () => {
      await install(admin, await storePlanning([plan()]))
      await publish('Dec-1')
      await load(PLAN)
      await setLoads(admin, PLAN, { loads: 'Every Hour' })
      before = (await activeSnapshot(PLAN))?.row_id
    })
    await step('the warehouse still names the run it holds', () => {})
    await step('an hour passes', () => pass(HOUR))
    await step('nothing is loaded and no record is left of the look', async () => {
      expect((await activeSnapshot(PLAN))?.row_id).toBe(before)
      expect(await dataset(PLAN)).toMatchObject({ last_outcome: 'No New Run' })
      expect(await sql`select 1 from job_execution where method = 'load_dataset'`).toEqual([])
      expect(await sql`select 1 from background_job where method = 'load_dataset'`).toEqual([])
    })
  })

  scenario('The app is updated', async ({ admin }, step) => {
    let installed!: string
    await step('a System Manager set "Plan by month" to load daily at 21:30', async () => {
      installed = await storePlanning([plan()])
      await install(admin, installed)
      await setLoads(admin, PLAN, { loads: 'Daily', runs_at: '21:30' })
    })
    await step('"Store Planning" is updated to a version that suggests every 4 hours', async () =>
      upgrade(admin, installed, await storePlanning([plan({ loads: 'every_4_hours' })], '1.1.0'), '1.1.0'))
    await step('"Plan by month" still loads daily at 21:30', async () =>
      expect(await dataset(PLAN)).toMatchObject({ loads: 'Daily', runs_at: '21:30' }))
  })

  scenario('Somebody opens the price notes for the first time', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step('"Price notes" is kept as a snapshot and was never loaded', async () => {
      await install(admin, await storePlanning([notes()]))
      user = await createUser({ email: 'reader@example.test', roles: ['Copy Reader'] })
      await note('New year prices')
      expect(await heldNotes()).toBeNull()
    })
    await step('the user opens the page that reads it', async () => {
      expect(await readAs(user, 'notes', ['N1'])).toMatchObject({ status: 200, body: { result: null } })
      await runLoads()
    })
    await step('"Price notes" is loaded without a System Manager asking', async () => {
      expect(await readAs(user, 'notes', ['N1'])).toMatchObject({ body: { result: { rows: [{ store_code: 'N1', note: 'New year prices' }] } } })
    })
  })

  scenario('The price notes are loaded now', async ({ admin }, step) => {
    await step('"Price notes" holds yesterday\'s notes', async () => {
      await install(admin, await storePlanning([notes()]))
      await note('Yesterday')
      await load(NOTES)
    })
    await step('a System Manager loads it now', async () => {
      await note('Today')
      expect(await admin.post('/api/load_dataset', { dataset: NOTES, force: true })).toMatchObject({ queued: true })
      await runLoads()
    })
    await step('"Price notes" holds today\'s notes', async () => expect(await heldNotes()).toEqual(['Today']))
  })

  scenario('A column is renamed in the warehouse', async ({ admin, createUser }, step) => {
    await step('"Price notes" holds yesterday\'s notes and loads every 4 hours', async () => {
      await createUser({ email: 'manager@example.test', roles: ['System Manager'] })
      await install(admin, await storePlanning([notes()]))
      await note('Yesterday')
      await load(NOTES)
      expect(await dataset(NOTES)).toMatchObject({ loads: 'Every 4 Hours' })
    })
    await step('the warehouse renamed its column "note" to "remark"', () => warehouse.alter('alter table {schema}.price_note rename column note to remark'))
    await step('it is next due', () => pass(4 * HOUR))
    await step('"Price notes" still holds yesterday\'s notes', async () => expect(await heldNotes()).toEqual(['Yesterday']))
    await step('its page says the column "note" is missing', async () => {
      const state = await admin.get<{ failed: { reason: string } }>(`/api/table/Dataset/${encodeURIComponent(NOTES)}:load_state`)
      expect(state.failed.reason).toContain('the source has no column note')
    })
    const mails = () => sql`select recipient from email_queue where subject = 'Dataset not loaded: Price Notes'`
    await step('the System Managers are emailed', async () => {
      expect((await mails()).map((m) => m.recipient)).toContain('manager@example.test')
      // Once, until it loads again.
      const sent = (await mails()).length
      await pass(4 * HOUR)
      expect(await mails()).toHaveLength(sent)
      // Mended and loaded, the next problem is told again.
      await warehouse.alter('alter table {schema}.price_note rename column remark to note')
      await load(NOTES)
      await warehouse.alter('alter table {schema}.price_note rename column note to remark')
      await pass(4 * HOUR)
      expect(await mails()).toHaveLength(2 * sent)
    })
  })

  scenario('An update drops the price notes', async ({ admin }, step) => {
    let installed!: string
    await step('"Price notes" holds today\'s notes', async () => {
      installed = await storePlanning([plan(), notes()])
      await install(admin, installed)
      await note('Today')
      await load(NOTES)
    })
    await step('"Store Planning" is updated to a version without "Price notes"', async () => {
      await upgrade(admin, installed, await storePlanning([plan()], '1.1.0'), '1.1.0')
      await pass(0)
    })
    await step('it leaves the list and its rows are removed', async () => {
      expect((await admin.get<{ data: { title: string }[] }>('/api/table/Dataset?fields=["title"]')).data.map((d) => d.title)).toEqual(['Plan By Month'])
      expect(await sql`select 1 from dataset_snapshot where dataset = ${NOTES}`).toEqual([])
      expect(await sql`select 1 from app_dataset_row`).toEqual([])
    })
  })

  scenario('A new run of datasets that belong together', async ({ admin }, step) => {
    await step('"Plan by month" and "Price notes" belong together and hold the run "Dec-1"', () => holdDec1(admin))
    await step('the warehouse has the run "Dec-2"', async () => { await publish('Dec-2'); await note('Of Dec-2') })
    await step('"Plan by month" is checked for a new run', async () => {
      await admin.post('/api/load_dataset', { dataset: PLAN })
      await runLoads()
    })
    await step('both hold the run "Dec-2" from the same moment', async () => {
      expect([await planRuns(), await heldNotes()]).toEqual([['Dec-2'], ['Of Dec-2']])
      const active = await sql`select distinct activated_at::text from dataset_snapshot where state = 'active' and dataset in (${PLAN}, ${NOTES})`
      expect(active).toHaveLength(1)
      expect((await dataset(NOTES)).run_key).toBe((await dataset(PLAN)).run_key)
    })
  })

  scenario('One of them is refused', async ({ admin, createUser }, step) => {
    await step('"Plan by month" and "Price notes" belong together and hold the run "Dec-1"', async () => {
      await createUser({ email: 'manager@example.test', roles: ['System Manager'] })
      await holdDec1(admin)
    })
    await step('the warehouse has the run "Dec-2", with the column "note" of "Price notes" renamed', async () => {
      await publish('Dec-2')
      await warehouse.alter('alter table {schema}.price_note rename column note to remark')
    })
    await step('"Plan by month" is checked for a new run', async () => {
      await admin.post('/api/load_dataset', { dataset: PLAN })
      await runLoads()
    })
    await step('both still hold the run "Dec-1"', async () => {
      expect([await planRuns(), await heldNotes()]).toEqual([['Dec-1'], ['Of Dec-1']])
      // What was made of the new plan is gone, not left half way.
      expect(await sql`select 1 from dataset_snapshot where state = 'building'`).toEqual([])
    })
    await step('the page of "Plan by month" says "Price notes" stopped it, and why', async () => {
      const state = await admin.get<{ failed: { reason: string } }>(`/api/table/Dataset/${encodeURIComponent(PLAN)}:load_state`)
      expect(state.failed.reason).toContain('price_notes did not load, and they switch together: the source has no column note')
      const mails = await sql`select body from email_queue where subject like 'Dataset not loaded%' and recipient = 'manager@example.test'`
      expect(mails).toHaveLength(1)
      // Mended, the next look brings both, though the plan's own part had passed.
      await warehouse.alter('alter table {schema}.price_note rename column remark to note')
      await note('Of Dec-2')
      await load(NOTES)
      expect([await planRuns(), await heldNotes()]).toEqual([['Dec-2'], ['Of Dec-2']])
      expect(await dataset(PLAN)).toMatchObject({ last_problem: null, problem_alerted: false })
    })
  })

  scenario('The time is chosen for one of them', async ({ admin }, step) => {
    await step('"Plan by month" and "Price notes" belong together', () => holdDec1(admin))
    await step('a System Manager sets "Price notes" to load daily at 21:30', () => setLoads(admin, NOTES, { loads: 'Daily', runs_at: '21:30' }))
    await step('"Plan by month" loads daily at 21:30 too', async () => {
      const [a, b] = [await dataset(PLAN), await dataset(NOTES)]
      expect(a).toMatchObject({ loads: 'Daily', runs_at: '21:30', chosen: true })
      expect(a.next_load_at).toEqual(b.next_load_at)
      // Both are due at that moment, and one load is queued for them.
      await sql`update dataset set next_load_at = now()`
      await sql`delete from background_job`
      await enqueue('load_datasets', {}, { trigger: 'schedule' })
      await makeQueuedJobsDue()
      expect(await runOneJob()).toBe(true)
      expect(await sql`select 1 from background_job where method = 'load_dataset'`).toHaveLength(1)
    })
  })
})

/** Both, belonging together, at their first run. */
async function holdDec1(admin: TestClient) {
  await install(admin, await storePlanning(together()))
  await publish('Dec-1')
  await note('Of Dec-1')
  await load(PLAN)
  expect([await planRuns(), await heldNotes()]).toEqual([['Dec-1'], ['Of Dec-1']])
}

describe('datasets that belong together', () => {
  test('only what the new run changed is loaded again, and a look with no new run loads none', async ({ admin }) => {
    await holdDec1(admin)
    const plan1 = (await activeSnapshot(PLAN))!.row_id
    expect(await load(PLAN)).toMatchObject({ status: 'unchanged' })
    // The notes hold another run than the source names; the plan is at it.
    await sql`update dataset set run_key = '{"run_id":"Nov-1"}' where row_id = ${NOTES}`
    await note('Again')
    expect(await load(PLAN)).toMatchObject({ status: 'loaded', snapshot: plan1 })
    expect((await activeSnapshot(PLAN))!.row_id).toBe(plan1)
    expect(await heldNotes()).toEqual(['Again'])
  })

  test('a dataset that joins a set takes the time chosen for it', async ({ admin }) => {
    const installed = await storePlanning([plan(), notes()])
    await install(admin, installed)
    await setLoads(admin, PLAN, { loads: 'Daily', runs_at: '21:30' })
    await upgrade(admin, installed, await storePlanning(together(), '1.1.0'), '1.1.0')
    expect(await dataset(NOTES)).toMatchObject({ loads: 'Daily', runs_at: '21:30', chosen: true })
  })

  test('one that joins a set nobody chose a time for is due when the set is', async ({ admin }) => {
    const extra = (more = {}) => ({ ...notes({ loads: 'hourly', ...more }), name: 'store_notes' })
    const both = () => together().map((d) => ({ ...d, loads: 'hourly' }))
    const installed = await storePlanning([...both(), extra()])
    await install(admin, installed)
    await sql`update dataset set next_load_at = now() + interval '5 minutes' where row_id in (${PLAN}, ${NOTES})`
    await upgrade(admin, installed, await storePlanning([...both(), extra({ set: 'plan' })], '1.1.0'), '1.1.0')
    expect(await sql`select distinct next_load_at, chosen from dataset`).toMatchObject([{ chosen: false }])
  })

  test('with no new run a set is left alone, even one of it that has no run check; Load Now brings all', async ({ admin }) => {
    await install(admin, await storePlanning([plan({ set: 'plan' }), notes({ set: 'plan' })]))
    await publish('Dec-1')
    await note('Of Dec-1')
    await load(PLAN)
    await note('Changed since')
    expect(await load(NOTES)).toMatchObject({ status: 'unchanged' })
    expect(await heldNotes()).toEqual(['Of Dec-1'])
    await load(NOTES, { force: true })
    expect(await heldNotes()).toEqual(['Changed since'])
  })

  test('one that fails keeps them all, and the one email names it, not the one asked for', async ({ admin, createUser }) => {
    await createUser({ email: 'manager@example.test', roles: ['System Manager'] })
    // An empty note divides by zero, in the source, while its rows are read.
    const query = `select store_code, note || left((1 / length(note))::text, 0) as note from ${warehouse.schema}.price_note`
    await install(admin, await storePlanning([plan({ set: 'plan' }), notes({ set: 'plan', runKey: plan().runKey, query })]))
    await publish('Dec-1')
    await note('Of Dec-1')
    await load(PLAN)
    await publish('Dec-2')
    await note('')
    // A load the server stopped during, which the next one clears away.
    await sql`insert into dataset_snapshot (row_id, dataset, state, built_at) values ('half-made', ${NOTES}, 'building', now())`
    await sql`delete from background_job`
    await (await import('../../src/dataset-loads')).queueLoad(PLAN, 'schedule')
    await runLoads()
    expect([await planRuns(), await heldNotes()]).toEqual([['Dec-1'], ['Of Dec-1']])
    expect(await sql`select 1 from dataset_snapshot where state = 'building'`).toEqual([])
    expect(await dataset(PLAN)).toMatchObject({ last_outcome: 'Failed', last_problem: expect.stringContaining('price_notes did not load, and they switch together: division by zero') })
    const mails = await sql`select subject, body from email_queue where subject like 'Dataset not loaded%' and recipient = 'manager@example.test'`
    expect(mails).toMatchObject([{ subject: 'Dataset not loaded: Price Notes', body: expect.stringContaining('It switches together with Plan By Month') }])
  })

  test('a set is two datasets or more, which suggest one time', () => {
    const problems = (datasets: unknown[]) => datasetsDeclaration.safeParse(datasets).error?.issues.map((i) => i.message)
    expect(problems([plan({ set: 'plan' }), notes()])).toEqual(['Only plan_by_month is in the set plan: a set is two datasets or more'])
    expect(problems([plan({ set: 'plan', loads: 'hourly' }), notes({ set: 'plan' })])).toEqual(['The datasets of the set plan load together, so each suggests the same time to load'])
    expect(problems(together())).toBeUndefined()
  })
})

describe('what may be changed on a dataset', () => {
  test('only when it loads, at a time of day the clock has; a choice is then the site\'s', async ({ admin }) => {
    await install(admin, await storePlanning([plan({ loads: 'daily', loadsAt: '05:15' })]))
    expect(await dataset(PLAN)).toMatchObject({ loads: 'Daily', runs_at: '05:15', chosen: false })
    await expect(setLoads(admin, PLAN, { runs_at: '25:00' })).rejects.toThrow('Give the time as HH:MM')
    await setLoads(admin, PLAN, { title: 'Another name', row_count: 5 })
    expect(await dataset(PLAN)).toMatchObject({ title: 'Plan By Month', row_count: null, chosen: false })
    await setLoads(admin, PLAN, { loads: 'By Hand' })
    expect(await dataset(PLAN)).toMatchObject({ loads: 'By Hand', runs_at: '05:15', next_load_at: null, chosen: true })
    await expectRefused(admin.post('/api/save_row', { table: 'Dataset', row: { row_id: 'made.up', title: 'Made up', loads: 'By Hand' } }), 417)
  })

  test('a choice made while the dataset loads is kept, not refused', async ({ admin }) => {
    await install(admin, await storePlanning([notes()]))
    const opened = await admin.get<Record<string, unknown>>(`/api/table/Dataset/${encodeURIComponent(NOTES)}`)
    await note('Today')
    await load(NOTES)
    await admin.post('/api/save_row', { table: 'Dataset', row: { ...opened, loads: 'Every Hour' } })
    expect(await dataset(NOTES)).toMatchObject({ loads: 'Every Hour', row_count: 1, last_outcome: 'Loaded' })
  })

  test('the clock leaves a dataset of an app that is off, and loads it once the app is back', async ({ admin }) => {
    await install(admin, await storePlanning([plan({ loads: 'hourly' })]))
    await publish('Dec-1')
    await sql`update installed_app set enabled = false where name = ${APP}`
    await pass(HOUR)
    expect(await activeSnapshot(PLAN)).toBeNull()
    await sql`update installed_app set enabled = true where name = ${APP}`
    await pass(0)
    expect((await activeSnapshot(PLAN))?.triggered_by).toBe('schedule')
  })

  test('an update\'s suggestion applies while nobody has chosen', async ({ admin }) => {
    const installed = await storePlanning([plan()])
    await install(admin, installed)
    await upgrade(admin, installed, await storePlanning([plan({ loads: 'every_4_hours' })], '1.1.0'), '1.1.0')
    const now = await dataset(PLAN)
    expect(now).toMatchObject({ loads: 'Every 4 Hours', chosen: false })
    expect(now.next_load_at).not.toBeNull()
  })

  test('a source that cannot be reached is emailed only after the last try', async ({ admin, createUser }) => {
    await createUser({ email: 'manager@example.test', roles: ['System Manager'] })
    await install(admin, await storePlanning([notes()]))
    await sql`update data_source set url_env = 'NO_SUCH_WAREHOUSE' where row_id = ${SOURCE}`
    ;(await import('../../src/sources/registry')).invalidateSources()
    const mails = async () => (await sql`select 1 from email_queue where subject like 'Dataset not loaded%' and recipient = 'manager@example.test'`).length
    await sql`delete from background_job`
    const { queueLoad } = await import('../../src/dataset-loads')
    await queueLoad(NOTES, 'schedule')
    for (const sent of [0, 0, 1]) {
      await makeQueuedJobsDue()
      expect(await runOneJob()).toBe(true)
      expect(await mails()).toBe(sent)
    }
  })
})
