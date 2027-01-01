// #1978: how long the records of background jobs are kept, and the daily
// clean-up that removes the rest.
//
//   - A run that worked (its Job Execution, its finished queue row): 30 days.
//   - A failure or a refusal, and a failed job (which Retry still works on): 400 days.
//   - A job that is waiting or running: never removed.
//   - An empty scheduled run recorded before this site took #1978 (since then
//     such a run writes no record): removed whatever its age, with its
//     Request Log row.
//
// The same numbers as the Request Log (request-log.ts), so there is one rule
// to remember. Rows go a few thousand at a statement, each its own
// transaction, so a site with a backlog (its first update) is never locked.
import { sql } from './db'
import { READ_RETENTION_DAYS, RETENTION_DAYS } from './request-log'

export const PORTION = 5000
/** One run removes for at most this long; what is left waits for the next. */
export const PURGE_BUDGET_MS = 120_000

export interface JobRecordsPurge {
  /** Job Execution rows removed. */
  runs: number
  /** Background Job rows removed. */
  jobs: number
  /** Request Log rows of empty runs removed. */
  calls: number
  /** The time ran out with rows still to remove. */
  more: boolean
}

/** A queue row the schedule made: a legacy row, older than the trigger column, says so by repeating. */
const scheduled = sql`(b.trigger = 'schedule' or (b.trigger is null and b.repeat_every is not null))`
/** When this site took the rule that an empty run writes no record (migration 0246). What was written before is its
 *  backlog; a run recorded since is never taken for empty, whatever it holds. */
const before1978 = (column: ReturnType<typeof sql>) => sql`${column} < (select applied_at from migration where name = '0246_job_records.sql')`
/** A Job Execution from before that says nothing: the schedule's own run, worked first time, no result. */
const emptyRun = sql`e.outcome = 'success' and e.attempt = 1 and e.result is null and ${before1978(sql`coalesce(e.started_at, e.created_at)`)}
  and exists (select 1 from background_job b where b.row_id = e.job and ${scheduled})`
const olderThan = (column: ReturnType<typeof sql>, days: number) => sql`${column} < clock_timestamp() - make_interval(days => ${days})`

/** Remove what is past its time, in portions. */
export async function purgeJobRecords(budgetMs = PURGE_BUDGET_MS): Promise<JobRecordsPurge> {
  const until = Date.now() + budgetMs
  const done: JobRecordsPurge = { runs: 0, jobs: 0, calls: 0, more: false }
  /** Runs one delete until it finds nothing; false when the time ran out first. */
  const drain = async (count: 'runs' | 'jobs', portion: () => Promise<{ count: number }>): Promise<boolean> => {
    for (;;) {
      if (Date.now() > until) return false
      const gone = (await portion()).count
      done[count] += gone
      if (gone === 0) return true
    }
  }
  const steps: ['runs' | 'jobs', () => Promise<{ count: number }>][] = [
    // An old empty run goes with its Request Log row, a portion of runs at a time: once the run is gone nothing
    // says which log row was its own. (One missed that way leaves with the Request Log's own 30 days.)
    ['runs', async () => {
      const [gone] = await sql`
        with batch as (select e.row_id, e.job from job_execution e where ${emptyRun} limit ${PORTION}),
        calls as (delete from request_log r using batch
          where r.started_from = batch.job and r.kind = 'job' and r.outcome = 'ok' and ${before1978(sql`r.started_at`)} returning 1),
        runs as (delete from job_execution e using batch where e.row_id = batch.row_id returning 1)
        select (select count(*)::int from calls) as calls, (select count(*)::int from runs) as runs`
      done.calls += Number(gone!.calls)
      return { count: Number(gone!.runs) }
    }],
    ['runs', () => sql`delete from job_execution where row_id in (
        select e.row_id from job_execution e
        where (e.outcome = 'success' and ${olderThan(sql`coalesce(e.started_at, e.created_at)`, READ_RETENTION_DAYS)})
           or ${olderThan(sql`coalesce(e.started_at, e.created_at)`, RETENTION_DAYS)} limit ${PORTION})`],
    // A finished occurrence of a schedule with no run left to show for it: what an empty run left in the queue.
    ['jobs', () => sql`delete from background_job where row_id in (
        select b.row_id from background_job b
        where b.job_status = 'done' and ${scheduled} and ${before1978(sql`b.updated_at`)}
          and not exists (select 1 from job_execution e where e.job = b.row_id) limit ${PORTION})`],
    ['jobs', () => sql`delete from background_job where row_id in (
        select b.row_id from background_job b
        where ((b.job_status = 'done' and ${olderThan(sql`b.updated_at`, READ_RETENTION_DAYS)})
            or (b.job_status = 'failed' and ${olderThan(sql`b.updated_at`, RETENTION_DAYS)}))
          -- A job goes once its runs have: a try that failed is kept 400 days though the job ended well.
          and not exists (select 1 from job_execution e where e.job = b.row_id) limit ${PORTION})`],
  ]
  for (const [count, portion] of steps)
    if (!(await drain(count, portion))) return { ...done, more: true }
  return done
}

const rows = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
/** The clean-up's one line, or nothing when it removed nothing. */
export function jobRecordsSummary(purge: JobRecordsPurge): string | null {
  if (!purge.runs && !purge.jobs && !purge.calls && !purge.more) return null
  return `job records: ${rows(purge.runs, 'run')}, ${rows(purge.jobs, 'finished job')} and ${rows(purge.calls, 'Request Log row')} of empty runs removed`
    + (purge.more ? '; more remain, carrying on in 5 minutes' : '')
}
