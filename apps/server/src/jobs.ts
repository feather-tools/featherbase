// First: a module that registers a job can run while this one is still loading.
import { ownLifecycleLock, owners, registry } from './job-registry'
import { randomBytes } from 'node:crypto'
import type postgres from 'postgres'
import { readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { sql } from './db'
import { publishUserEvent } from './realtime'
import { activeApps, appOperation } from './app-lifecycle'
import { readVariable } from './env'
import { errorMessage } from './errors'
import { recordJobRun } from './request-log'
import { getSystemSettings } from './settings'
import { QueryCount, countingQueries } from './query-count'

// JOB-001/002/003: durable job queue with an in-process worker.
//
// Jobs are named functions in a registry. enqueue() persists a Background
// Job row; the worker claims due jobs (queued + run_at<=now) one at a time,
// runs the handler with at-least-once semantics, retries up to max_attempts
// with a wait between tries, and moves a recurring job's entry to its next time.
//
// #1978: a run is recorded (a Job Execution, and a Request Log row) when it has
// something to say: it failed, refused, was a retry, was asked for by a person
// or an event, reported a result or changed something. A scheduled run that
// found nothing to do only moves its Scheduled Job's last-run fields and a
// counter. A schedule's queue row is reused from run to run, so the queue
// holds one row per schedule however long it has run.

// Why a queue row exists. 'schedule' is the clock (a Scheduled Job's cadence,
// or the re-enqueue after a recurring run); 'demand' is something that
// happened (an email queued, a webhook fired, a report asked for a dataset
// that had not built); 'manual' is a person on /api/enqueue_job; 'retry' is a
// failed job re-queued. Observability, not behaviour: nothing branches on it.
export const JOB_TRIGGERS = ['schedule', 'demand', 'manual', 'retry'] as const
export type JobTrigger = (typeof JOB_TRIGGERS)[number]

// The cadences a Scheduled Job may choose from. A closed set on purpose:
// "every 4 hours" is a decision an administrator can read and reverse, a
// bare number of seconds is not (data-warehouse #3036 — every hand-typed
// interval that drifted off the fleet grid failed silently).
export const CADENCE_SECONDS: Record<string, number> = {
  'every minute': 60,
  'every 15 minutes': 15 * 60,
  hourly: 60 * 60,
  'every 4 hours': 4 * 60 * 60,
  daily: 24 * 60 * 60,
}
export type Cadence = keyof typeof CADENCE_SECONDS

export function cadenceSeconds(cadence: string): number {
  const seconds = CADENCE_SECONDS[cadence]
  if (!seconds) throw new Error(`Unknown cadence "${cadence}"`)
  return seconds
}

/** A daily job's time of day, as a Scheduled Job's `runs_at` holds it: HH:MM on the 24-hour clock. */
export const RUNS_AT = /^([01]\d|2[0-3]):[0-5]\d$/
/** A daily job that names no time runs at this one, by the site's clock (owner, 1-Jan-2027). */
export const DAILY_RUNS_AT = '06:00'

/** How long a failed run waits for its next try: a minute, then five (owner, 1-Jan-2027). A short outage, an update
 *  among them, is over before the tries are used up. */
export const RETRY_WAIT_SECONDS = [60, 300]
const retryWait = (attempt: number) => RETRY_WAIT_SECONDS[Math.min(attempt, RETRY_WAIT_SECONDS.length) - 1]!

/** A running job whose row has not been stamped for this long has lost its server (#978). */
export const LOST_AFTER_SECONDS = 300
const HEARTBEAT_MS = 30_000
export const LOST_RUN_ERROR = 'The server stopped while this job ran'
/** A lost run found later than this is not run again by itself: nobody wants last month's email sent today. It is
 *  failed and shown, and Retry runs it if it is still wanted. */
export const RERUN_WITHIN_SECONDS = 24 * 60 * 60
export const STALE_LOST_RUN_ERROR = `${LOST_RUN_ERROR}, more than a day ago. It was not run again by itself: use Retry if it is still wanted`

// JOB-005: handlers receive a context that can report progress to the client.
export interface JobContext {
  setProgress: (percent: number, message?: string) => void
  /** A one-line outcome kept on this attempt's Job Execution row, for what
   *  success alone cannot say (e.g. a summary that reached nobody, #463). */
  setResult: (text: string) => void
  /** Say that this run changed something, when it reports no result: the run
   *  is then recorded like one that did (#1978). */
  didWork: () => void
  /** End this run as refused: the job declined to act (a stale feed, an
   *  implausible batch). Recorded like a failure and alerted (#464), but not
   *  retried — refusing again a minute later helps nobody — and the schedule
   *  carries on. `reason` becomes the run's one-line result. */
  refuse: (reason: string) => void
  /** The queue row being run, why it exists, and a name for this one run: a schedule's row is the same from run to
   *  run (#1978), so its runs are told apart by when each was due. */
  job: { row_id: string; trigger: JobTrigger; run: string; lastTry: boolean }
  /** #1977: this run only looked and there was nothing to do. One the clock asked for then leaves no record and no
   *  queue entry, as a schedule's own empty run does. A failure, a refusal or a retried run is still recorded. */
  leaveNoRecord: () => void
}
export type JobHandler = (
  payload: Record<string, unknown>,
  ctx: JobContext,
) => unknown | Promise<unknown>

/** Thrown by a handler whose job cannot succeed by running again: the job
 *  is failed at once, with this message, without spending its other
 *  attempts; a person can still retry it (#334: a refused email). Like
 *  running out of attempts, it ends a recurrence that has no Scheduled Job
 *  row. */
export class FinalJobFailure extends Error {}


export function registerJob(method: string, handler: JobHandler, owner?: string, opts: { ownLifecycleLock?: boolean } = {}): void {
  registry.set(method, handler)
  if (opts.ownLifecycleLock) ownLifecycleLock.add(method)
  else ownLifecycleLock.delete(method)
  if (owner) owners.set(method, owner)
  else owners.delete(method)
}

/** #700: who registered `method`: an app's name, 'platform', or null when
 *  nothing has. */
export function jobRegistrant(method: string): string | null {
  if (!registry.has(method)) return null
  return owners.get(method) ?? 'platform'
}

// #700: a Scheduled Job an app declares is live only while that app is:
// enabled, not waiting for an upgrade's activation, and loaded by this
// process. The platform's own rows (no owner) depend on nothing.
const scheduleColumns = () => sql`s.method, s.cadence, s.enabled, s.owner_app, s.runs_at,
  (s.owner_app is null or exists (select 1 from installed_app a
    where a.name = s.owner_app and a.enabled and not a.activation_pending)) as owner_on`
/** Switched on, and its app too: what the site wants to run, whichever server asks. */
function isWanted(row: Record<string, unknown>): boolean {
  return Boolean(row.enabled) && Boolean(row.owner_on)
}
function isLive(row: Record<string, unknown>): boolean {
  return isWanted(row) && (row.owner_app == null || activeApps.has(String(row.owner_app)))
}

function jobName(): string {
  return randomBytes(6).toString('hex')
}

interface EnqueueOpts {
  maxAttempts?: number
  runAt?: Date
  repeatEvery?: number // seconds; recurring jobs re-enqueue after each run
  trigger?: JobTrigger // defaults to 'demand': most enqueues are something happening
}

export async function enqueue(
  method: string,
  payload: Record<string, unknown> = {},
  opts: EnqueueOpts = {},
): Promise<string> {
  const name = jobName()
  await sql`
    insert into background_job ${sql({
      row_id: name,
      created_by: 'Administrator',
      updated_by: 'Administrator',
      method,
      payload: payload as unknown as string,
      job_status: 'queued',
      attempts: 0,
      max_attempts: opts.maxAttempts ?? 3,
      run_at: opts.runAt ?? new Date(),
      repeat_every: opts.repeatEvery ?? null,
      trigger: opts.trigger ?? 'demand',
    })}`
  return name
}

/** How one attempt ended. 'refused' is the job declining to act (#464). */
export type RunOutcome = 'success' | 'error' | 'refused'

interface ExecutionRecord {
  job: string
  method: string
  attempt: number
  outcome: RunOutcome
  startedAt: Date
  durationMs: number
  /** What the handler asked of the database (#1997), for the Request Log. */
  asked?: QueryCount
  error?: string
  result?: string
}

// A recorded attempt is a Job Execution row, and the method's Scheduled Job row
// (when it has one) carries the latest: "when did this last run, did it work,
// how long did it take, what did it come to" answered from one row (#464).
// `quiet` is a scheduled run that had nothing to do (#1978): the Scheduled Job
// row is all it writes.
async function logExecution(r: ExecutionRecord, quiet = false): Promise<void> {
  if (!quiet) await sql`
    insert into job_execution ${sql({
      row_id: jobName(),
      created_by: 'Administrator',
      updated_by: 'Administrator',
      job: r.job,
      method: r.method,
      attempt: r.attempt,
      outcome: r.outcome,
      error: r.error ?? null,
      result: r.result ?? null,
      started_at: r.startedAt,
      duration_ms: r.durationMs,
    })}`
  await sql`
    update scheduled_job
    set last_run_at = ${r.startedAt}, last_outcome = ${r.outcome}, last_duration_ms = ${r.durationMs},
        problem_alert_queued = case
          when last_outcome is distinct from ${r.outcome} or ${r.outcome} = 'success' then false
          else problem_alert_queued end,
        last_result = ${r.outcome === 'error' ? r.error! : (r.result ?? null)},
        quiet_runs = ${quiet ? sql`quiet_runs + 1` : sql`0`}, updated_at = now()
    where method = ${r.method}`
  // #1468: a recorded attempt is in the Request Log too, with every other server call.
  if (!quiet) await recordJobRun(r)
}

// The Scheduled Job row for a method, if an administrator has one. Absent
// means the method is not administered here (a one-off, or an app that
// enqueued its own recurrence) and the queue row's own repeat_every governs.
interface Schedule { cadence: string; enabled: boolean; wanted: boolean; runsAt: string | null }
async function scheduledJob(method: string): Promise<Schedule | null> {
  const [row] = await sql`select ${scheduleColumns()} from scheduled_job s where s.method = ${method}`
  return row ? { cadence: String(row.cadence), enabled: isLive(row), wanted: isWanted(row), runsAt: (row.runs_at as string | null) ?? null } : null
}

/** The next time the site's clock shows a daily job's time of day. Postgres works it out, so a day that is 23 or 25
 *  hours long is right. A time zone the database does not know is read as UTC: a schedule never stops for a setting. */
export async function nextDailyRun(runsAt: string | null): Promise<Date> {
  const at = runsAt && RUNS_AT.test(runsAt) ? runsAt : DAILY_RUNS_AT
  const next = (zone: string) => sql`
    select case when today > clock_timestamp() then today else tomorrow end as next from (
      select ((clock_timestamp() at time zone ${zone})::date + ${at}::time) at time zone ${zone} as today,
             ((clock_timestamp() at time zone ${zone})::date + 1 + ${at}::time) at time zone ${zone} as tomorrow) day`
  const zone = (await getSystemSettings()).time_zone
  const [known] = await sql`select 1 from pg_timezone_names where name = ${zone}`
  const [row] = await next(known ? zone : 'UTC')
  return new Date(row!.next as string)
}

// Loaded on first use: job-alerts reaches email.ts, which registers its own
// job against this module at import, so a static import would be a cycle.
// alertJobProblem owns mail failures: the run is already recorded and its
// recurrence queued, so it never undoes a finished run for a mail problem.
async function alertProblem(p: import('./job-alerts').JobProblem): Promise<void> {
  const { alertJobProblem } = await import('./job-alerts')
  await alertJobProblem(p)
}

// Claim and run a single due job. Returns true if one was processed.
export async function runOneJob(): Promise<boolean> {
  const outcome = await appOperation(claimAndRun)
  return typeof outcome === 'function' ? outcome() : outcome
}
/** The claim is always under the lifecycle lock. An ordinary job runs under
 *  that same lock; a job that owns its lock is handed back to run outside it. */
async function claimAndRun(): Promise<boolean | (() => Promise<boolean>)> {
  // Atomic claim: flip exactly one due queued job to running.
  await recoverLostRunsSometimes()
  const [claimed] = await sql`
    update background_job set job_status = 'running', updated_at = now(), heartbeat_at = clock_timestamp()
    where row_id = (
      select row_id from background_job
      where job_status = 'queued' and (run_at is null or run_at <= now())
      order by run_at asc, created_at asc
      limit 1 for update skip locked
    )
    returning *`
  if (!claimed) return false
  return ownLifecycleLock.has(claimed.method as string) ? () => runClaimed(claimed) : runClaimed(claimed)
}
/** How long a run may wait for a server with its handler, and how often it looks again. */
const HAND_BACK_MINUTES = 30
const HAND_BACK_SECONDS = 60

/** Put the run back on the queue for another server, unless it has waited long enough. */
async function handBack(job: string, method: string): Promise<boolean> {
  const [back] = await sql`
    update background_job set job_status = 'queued', updated_at = now(),
      run_at = clock_timestamp() + ${HAND_BACK_SECONDS} * interval '1 second',
      handed_back_at = coalesce(handed_back_at, clock_timestamp()),
      error = ${`Waiting for a server that has a handler for "${method}"`}
    where row_id = ${job} and (handed_back_at is null or handed_back_at > clock_timestamp() - ${HAND_BACK_MINUTES} * interval '1 minute')
    returning 1`
  return Boolean(back)
}

/** #1814: a schedule's next run, counted from when this one was due (or was handed back, if a server without its
 *  handler did that), so a run that started late or took long does not move the schedule. Times already missed are skipped. */
function nextRunAt(claimed: postgres.Row, everySeconds: number): Date {
  const every = everySeconds * 1000
  const due = new Date((claimed.handed_back_at ?? claimed.due_at ?? claimed.run_at ?? new Date()) as string | Date).getTime()
  const missed = Math.max(0, Math.floor((Date.now() - due) / every))
  return new Date(due + (missed + 1) * every)
}

/** When a Scheduled Job's next occurrence is due: a daily job at its time of day, any other a whole number of
 *  intervals after this one was due. */
async function nextOccurrence(claimed: postgres.Row, schedule: Schedule): Promise<{ runAt: Date; every: number }> {
  const every = cadenceSeconds(schedule.cadence)
  return { every, runAt: schedule.cadence === 'daily' ? await nextDailyRun(schedule.runsAt) : nextRunAt(claimed, every) }
}

/** #1978: a schedule's queue row is its own from run to run. Its finished occurrence becomes the next one. */
async function moveToNext(job: string, next: { runAt: Date; every: number }, mine: postgres.PendingQuery<postgres.Row[]>): Promise<boolean> {
  const moved = await sql`
    update background_job set job_status = 'queued', attempts = 0, error = null, run_at = ${next.runAt}, repeat_every = ${next.every},
      trigger = 'schedule', handed_back_at = null, heartbeat_at = null, due_at = null, updated_at = now()
    where row_id = ${job} and ${mine} returning row_id`
  return moved.length > 0
}

/** A worker found, when its job ended, that the row is no longer its own: it was silent for five minutes (a stalled
 *  server), the run was taken for lost, and the lost try is already recorded. What this run did stands; its ending
 *  changes nothing on a row another run now owns. */
function noLongerMine(job: string, method: string): true {
  console.warn(`[jobs] ${method} (${job}) ended after its run was taken for lost; the queue entry is left as it is`)
  return true
}

/** The next occurrence of a recurrence whose own row stays where it ended (failed, to be retried by hand). */
async function queueNext(claimed: postgres.Row, next: { runAt: Date; every: number }): Promise<void> {
  await enqueue(claimed.method as string, (claimed.payload as Record<string, unknown>) ?? {}, {
    maxAttempts: Number(claimed.max_attempts), runAt: next.runAt, repeatEvery: next.every, trigger: 'schedule' })
}

function runName(claimed: postgres.Row, trigger: JobTrigger): string {
  if (trigger !== 'schedule') return claimed.row_id as string
  const due = new Date((claimed.due_at ?? claimed.run_at ?? new Date()) as string | Date)
  return `${claimed.row_id as string}-${due.getTime().toString(36)}`
}

/** While a job runs, say so on its row: a row left `running` and silent has lost its server (#978). */
function keepAlive(job: string): () => void {
  const beat = setInterval(() => {
    void sql`update background_job set heartbeat_at = clock_timestamp() where row_id = ${job} and job_status = 'running'`.catch(() => {})
  }, HEARTBEAT_MS)
  beat.unref?.()
  return () => clearInterval(beat)
}

async function runClaimed(claimed: postgres.Row): Promise<boolean> {
  const method = claimed.method as string
  const attempt = Number(claimed.attempts) + 1
  const maxAttempts = Number(claimed.max_attempts)
  const handler = registry.get(method)
  const payload = (claimed.payload as Record<string, unknown>) ?? {}
  // Remember administration before the handler runs: removal while it is
  // running must not turn its old interval into a standalone recurrence.
  const wasAdministered = await scheduledJob(method)
  // During a deploy the previous release keeps polling the queue while the new
  // one switches a job on. A server with no handler for an enabled scheduled
  // job hands the run back for one that has it, using up no attempt, for up to
  // HAND_BACK_MINUTES; after that it fails like any unknown job.
  // #1978: what counts is that the site wants the job run, not that this server
  // has its app loaded: the old server of an update has neither the app's new
  // version nor the job's handler.
  if (!handler && wasAdministered?.wanted && (await handBack(claimed.row_id as string, method))) return true

  // JOB-005: progress reports go to the job owner's realtime channel.
  //
  // `trigger` is nullable: a row without one that repeats is a recurrence
  // ('schedule'), never 'demand'. Getting this wrong silently ends the
  // recurrence under the trigger === 'schedule' gate below (#287).
  const trigger: JobTrigger =
    (claimed.trigger as JobTrigger | null) ?? (claimed.repeat_every != null ? 'schedule' : 'demand')
  let result: string | undefined
  let refused = false
  let worked = false
  let onlyLooked = false
  const ctx: JobContext = {
    didWork: () => { worked = true },
    leaveNoRecord: () => { onlyLooked = true },
    setResult: (text) => {
      // A refusal's reason is the run's result; nothing after it replaces it.
      if (!refused) result = text
    },
    refuse: (reason) => {
      refused = true
      result = reason
    },
    setProgress: (percent, message) =>
      publishUserEvent(claimed.created_by as string, 'job_progress', {
        job: claimed.row_id,
        method,
        percent: Math.max(0, Math.min(100, Math.round(percent))),
        message: message ?? null,
      }),
    job: { row_id: claimed.row_id as string, trigger, run: runName(claimed, trigger), lastTry: attempt >= maxAttempts },
  }

  const startedAt = new Date()
  const asked = new QueryCount()
  const record = (outcome: RunOutcome, error?: string): ExecutionRecord => ({
    job: claimed.row_id as string,
    method,
    attempt,
    outcome,
    startedAt,
    durationMs: Date.now() - startedAt.getTime(),
    asked,
    error,
    result,
  })

  const stopBeat = keepAlive(claimed.row_id as string)
  // The row is this run's own while it is still running on the try this worker claimed: a run taken for lost has
  // had a try added, so a worker that ends late cannot write over what happened since.
  const mine = sql`job_status = 'running' and coalesce(attempts, 0) = ${attempt - 1}`
  try {
    if (!handler) throw new Error(`No job handler registered for "${method}"`)
    await countingQueries(asked, () => handler(payload, ctx))
    // Bookkeeping takes the lifecycle lock before any row, like every save.
    return await appOperation(async () => {
      // JOB-003: a recurring job moves to its next interval. A Scheduled Job
      // row, when there is one, is the authority: its cadence (edited since
      // this row was queued, perhaps) sets the interval, and disabled means the
      // recurrence ends here. Without a row the queue entry's own repeat_every
      // governs, as it always did.
      //
      // An administered method's recurrence advances only when THIS run was
      // itself the scheduled occurrence. syncScheduledJobs already guarantees
      // exactly one live ('queued'/'running') entry per enabled row; a demand
      // or manual run (recordMiss waking the refresh worker between two
      // scheduled occurrences, or a person hitting "run now") must not queue a
      // second one alongside it — that leaves two future occurrences live at
      // once, one of them never reachable by the invariant syncScheduledJobs
      // otherwise enforces (found in review, 19-Sep-2026). Those triggers still
      // did the work; they just don't get to move the clock.
      const administered = await scheduledJob(method)
      let next: { runAt: Date; every: number } | null = null
      if (administered) {
        if (trigger === 'schedule' && administered.enabled) next = await nextOccurrence(claimed, administered)
      } else if (!wasAdministered && claimed.repeat_every != null) {
        const every = Number(claimed.repeat_every)
        if (every > 0) next = { every, runAt: nextRunAt(claimed, every) }
      }
      const ended = next
        ? await moveToNext(claimed.row_id as string, next, mine)
        : (await sql`
            update background_job set job_status = 'done', attempts = ${attempt}, error = null, heartbeat_at = null, updated_at = now()
            where row_id = ${claimed.row_id as string} and ${mine} returning row_id`).length > 0
      if (!ended) return noLongerMine(claimed.row_id as string, method)
      if (onlyLooked && !administered && trigger === 'schedule' && attempt === 1 && !refused) {
        await sql`delete from background_job where row_id = ${claimed.row_id as string} and job_status = 'done'`
        return true
      }
      // #1978: the schedule's own occurrence, first try, nothing reported and
      // nothing changed. Only a job with a Scheduled Job row has somewhere to
      // keep its last run, so only such a run goes unrecorded.
      const quiet = Boolean(administered) && trigger === 'schedule' && attempt === 1 && !refused && !worked && result === undefined
      await logExecution(record(refused ? 'refused' : 'success'), quiet)
      if (administered && refused)
        await alertProblem({ job: claimed.row_id as string, method, outcome: 'refused', message: result ?? 'no reason given', attempts: attempt, at: startedAt })
      return true
    })
  } catch (err) {
    return await appOperation(async () => {
      const message = errorMessage(err)
      // JOB-002: retry until max_attempts, then land in failed. A final
      // failure lands there now. #1978: a retry waits, and the time this
      // occurrence was first due is kept for the schedule to count from.
      const final = err instanceof FinalJobFailure || attempt >= maxAttempts
      const ended = final
        ? await sql<{ row_id: string }[]>`
            update background_job
            set job_status = 'failed', attempts = ${attempt}, error = ${message}, heartbeat_at = null, updated_at = now()
            where row_id = ${claimed.row_id as string} and ${mine} returning row_id`
        : await sql<{ row_id: string }[]>`
            update background_job
            set job_status = 'queued', attempts = ${attempt}, error = ${message}, heartbeat_at = null, updated_at = now(),
                due_at = coalesce(due_at, run_at), run_at = clock_timestamp() + ${retryWait(attempt)} * interval '1 second'
            where row_id = ${claimed.row_id as string} and ${mine} returning row_id`
      if (!ended.length) return noLongerMine(claimed.row_id as string, method)
      await logExecution(record('error', message))
      await afterFinalFailure(claimed, final, trigger, { job: claimed.row_id as string, method, outcome: 'failed', message, attempts: attempt, at: startedAt })
      return true
    })
  } finally {
    // Through the bookkeeping too: a job that waits for the lifecycle lock to record its ending is still alive.
    stopBeat()
  }
}

/** A recurrence must survive its own failure. Before Scheduled Job, a run
 *  that exhausted its attempts ended the recurrence until the next restart
 *  re-seeded it from a literal — a schedule that silently stopped. Now the
 *  row is the schedule: if it is enabled, the next interval is queued
 *  regardless of how this one ended. Same gate as the success path: only
 *  the schedule's own occurrence advances the schedule, so a demand or
 *  manual run that exhausts its attempts does not fork a second chain.
 *  The failed row stays as it ended, for Retry; the next occurrence is a new row.
 *  #464: a run that has failed for good tells the System Managers; an
 *  attempt that will be retried does not. */
async function afterFinalFailure(claimed: postgres.Row, final: boolean, trigger: JobTrigger, problem: import('./job-alerts').JobProblem): Promise<void> {
  if (!final) return
  const administered = await scheduledJob(claimed.method as string)
  if (!administered) return
  // `wanted`, not `enabled`: a server that has not this job's app loaded (the old one of an update, recovering a
  // lost run) must not let the schedule end.
  if (trigger === 'schedule' && administered.wanted) await queueNext(claimed, await nextOccurrence(claimed, administered))
  await alertProblem(problem)
}

let lostRunsLookedAt = 0
/** Once a minute is often enough to find a run lost five minutes ago. */
async function recoverLostRunsSometimes(): Promise<void> {
  if (Date.now() - lostRunsLookedAt < 60_000) return
  lostRunsLookedAt = Date.now()
  await recoverLostRuns()
}

/** #978: a job left `running` by a server that has gone (replaced or crashed while it ran) is run again. It is known
 *  by its silence: a live worker stamps its row every half minute. The lost run counts as a failed try and is
 *  recorded as one; out of tries, the job fails like any other, and a schedule carries on. Answers how many it found. */
export async function recoverLostRuns(): Promise<number> {
  const lost = await sql`
    with lost as (
      select row_id, updated_at as claimed_at, coalesce(heartbeat_at, updated_at) as last_seen,
        coalesce(heartbeat_at, updated_at) < clock_timestamp() - ${RERUN_WITHIN_SECONDS} * interval '1 second' as stale
      from background_job
      where job_status = 'running' and coalesce(heartbeat_at, updated_at) < clock_timestamp() - ${LOST_AFTER_SECONDS} * interval '1 second'
      for update skip locked)
    update background_job b set attempts = coalesce(b.attempts, 0) + 1, heartbeat_at = null, updated_at = now(),
      error = case when lost.stale then ${STALE_LOST_RUN_ERROR} else ${LOST_RUN_ERROR} end,
      job_status = case when lost.stale or coalesce(b.attempts, 0) + 1 >= coalesce(b.max_attempts, 1) then 'failed' else 'queued' end,
      due_at = coalesce(b.due_at, b.run_at), run_at = clock_timestamp()
    from lost where b.row_id = lost.row_id
    returning b.*, lost.claimed_at, lost.last_seen`
  for (const row of lost) {
    const trigger: JobTrigger = (row.trigger as JobTrigger | null) ?? (row.repeat_every != null ? 'schedule' : 'demand')
    // It started when it was claimed, and was last known to be alive at its last stamp.
    const startedAt = new Date(row.claimed_at as string | Date)
    const durationMs = Math.max(0, new Date(row.last_seen as string | Date).getTime() - startedAt.getTime())
    await logExecution({ job: row.row_id as string, method: row.method as string, attempt: Number(row.attempts), outcome: 'error',
      startedAt, durationMs, error: String(row.error) })
    await afterFinalFailure(row, row.job_status === 'failed', trigger,
      { job: row.row_id as string, method: row.method as string, outcome: 'failed', message: String(row.error), attempts: Number(row.attempts), at: startedAt })
  }
  return lost.length
}

// Make the queue agree with the Scheduled Job rows: every enabled row has
// exactly one live (queued or running) entry carrying its cadence, and a
// disabled row has none. Runs at boot (replacing the literal seeds that used
// to live in index.ts) and after every save of a Scheduled Job, so an edit in
// the Admin is in force before the page has finished reloading.
//
// A cadence change re-times the pending entry rather than replacing it:
// its next run moves to whichever is sooner, the time it already had or one
// new interval from now — shortening "daily" to "hourly" fires within the
// hour; lengthening never fires early. Idempotent: calling it twice stacks
// nothing (the duplicate-recurrence bug the old boot guards existed for).
export async function syncScheduledJobs(method?: string, opts: { retimed?: boolean } = {}): Promise<void> {
  const rows = method
    ? await sql`select ${scheduleColumns()} from scheduled_job s where s.method = ${method}`
    : await sql`select ${scheduleColumns()} from scheduled_job s`
  for (const row of rows) {
    const name = String(row.method)
    if (!isLive(row)) {
      // The schedule's own waiting entry goes. #1978: not a try that waits after a failure, which would vanish with
      // its error and never be told of: that one is failed, and stays to be seen and retried. A run someone asked
      // for is theirs, and is left to run or to be refused.
      const own = sql`method = ${name} and job_status = 'queued' and (trigger = 'schedule' or (trigger is null and repeat_every is not null))`
      await sql`update background_job set job_status = 'failed', updated_at = now() where ${own} and coalesce(attempts, 0) > 0`
      await sql`delete from background_job where ${own}`
      continue
    }
    const every = cadenceSeconds(String(row.cadence))
    const daily = row.cadence === 'daily' ? await nextDailyRun((row.runs_at as string | null) ?? null) : null
    const live = await sql`
      select row_id, job_status, repeat_every, run_at, attempts from background_job
      where method = ${name} and job_status in ('queued', 'running')
        -- The schedule's own entry. A run someone asked for beside it is not a duplicate of it (#1978).
        and (trigger = 'schedule' or (trigger is null and repeat_every is not null))
      order by run_at asc`
    if (!live.length) {
      await enqueue(name, {}, { repeatEvery: every, trigger: 'schedule' })
      continue
    }
    // One live entry is the invariant; anything beyond the first is a stacked
    // duplicate from an older seed path and is dropped.
    const [keep, ...extra] = live
    if (extra.length) {
      const ids = extra.filter((r) => r.job_status === 'queued').map((r) => String(r.row_id))
      if (ids.length) await sql`delete from background_job where row_id in ${sql(ids)}`
    }
    if (keep.job_status !== 'queued') continue
    const waitsFor = new Date(keep.run_at as string).getTime()
    if (daily) {
      // #1978: a daily job waits for its time of day. On its own (a boot, an
      // update, a cadence made daily) its entry is only ever moved earlier: a run
      // that is due now, or later today at the old time, still happens, and the
      // one after it is at the new time, so no update skips a day. When a person
      // has just set the time (`retimed`), the wait moves to it either way. A
      // retry that waits, and a run that is due, are never moved.
      const waitingFresh = waitsFor > Date.now() && Number(keep.attempts ?? 0) === 0
      if (waitsFor > daily.getTime() || (opts.retimed && waitingFresh && waitsFor !== daily.getTime()))
        await sql`
          update background_job set repeat_every = ${every}, run_at = ${daily}, updated_at = now()
          where row_id = ${String(keep.row_id)}`
    } else if (Number(keep.repeat_every) !== every) {
      const soonest = new Date(Math.min(waitsFor, Date.now() + every * 1000))
      await sql`
        update background_job set repeat_every = ${every}, run_at = ${soonest}, updated_at = now()
        where row_id = ${String(keep.row_id)}`
    }
  }
}

// JOB-004: re-queue a failed job so the worker runs it again (fresh attempt
// counter, cleared error). Returns false if the job isn't failed / not found.
export async function retryJob(name: string): Promise<boolean> {
  const [row] = await sql`
    update background_job
    set job_status = 'queued', attempts = 0, error = null, run_at = now(), trigger = 'retry', due_at = null, handed_back_at = null, updated_at = now()
    where row_id = ${name} and job_status = 'failed'
    returning row_id`
  return Boolean(row)
}

// Drain all currently-due jobs (bounded so a recurring job can't loop forever).
export async function drainJobs(limit = 1000): Promise<number> {
  let processed = 0
  while (processed < limit) {
    const did = await runOneJob()
    if (!did) break
    processed++
  }
  return processed
}

let timer: ReturnType<typeof setInterval> | null = null
// The job the worker is running now, so a stopping server can let it finish.
let running: Promise<void> | null = null
export function startWorker(intervalMs = Number(readVariable('JOB_POLL_MS') ?? 500)): void {
  if (timer) return
  let ticking = false
  timer = setInterval(() => {
    if (ticking) return
    ticking = true
    running = (async () => {
      try {
        await runOneJob()
      } catch {
        // A worker crash must not kill the interval.
      } finally {
        ticking = false
        running = null
      }
    })()
  }, intervalMs)
}

/** Stop taking jobs; resolves once the job running now (if any) is done. */
export function stopWorker(): Promise<void> {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  return running ?? Promise.resolve()
}

// Job modules live in src/jobs/*.ts and register handlers at import.
let loaded = false
export async function loadJobs(): Promise<void> {
  if (loaded) return
  loaded = true
  const dir = join(dirname(fileURLToPath(import.meta.url)), 'jobs')
  // The directory ships with the source (the server runs src/ through tsx).
  const files = readdirSync(dir).filter((f) => /\.(ts|js|mjs)$/.test(f))
  for (const file of files) await import(pathToFileURL(join(dir, file)).href)
}

/** #700: withdraw every handler an app registered (its app was disabled,
 *  upgraded or removed). Handlers someone else registered are left alone. */
export function unregisterAppJobs(owner: string): void {
  for (const [method, registrant] of owners)
    if (registrant === owner) {
      registry.delete(method)
      owners.delete(method)
    }
}
