import { sql } from '../src/db'

// The database clock (now()) cannot be moved by fake timers, so a job is made due by
// moving its run_at in SQL, not by moving the app's clock.

/** Makes one queued job due now. */
export async function makeJobDue(rowId: string) {
  await sql`update background_job set run_at = now() - interval '1 second' where row_id = ${rowId}`
}

/** Makes every queued job due now. */
export async function makeQueuedJobsDue() {
  await sql`update background_job set run_at = now() - interval '1 second' where job_status = 'queued'`
}

// Sandbox clock shim: inside the rolled-back test transaction now() is frozen at BEGIN, while
// enqueue() stamps run_at from the wall clock. Mark any job whose run_at has passed by the wall
// clock (clock_timestamp) as due by the transaction clock.
export async function nudgeDueJobs() {
  await sql`
    update background_job set run_at = now()
    where job_status = 'queued' and run_at > now() and run_at <= clock_timestamp()`
}

/** #1978: a failed run waits a minute, then five, before its next try. Makes every waiting retry due now. */
export async function makeRetriesDue() {
  await sql`update background_job set run_at = now() - interval '1 second' where job_status = 'queued' and attempts > 0`
}

/** Runs what is due, through the waits between a failed job's tries, until nothing is due and no retry waits. */
export async function drainThroughRetries(): Promise<number> {
  const { drainJobs } = await import('../src/jobs')
  let ran = 0
  for (;;) {
    ran += await drainJobs()
    const [waiting] = await sql`select 1 from background_job where job_status = 'queued' and attempts > 0 limit 1`
    if (!waiting) return ran
    await makeRetriesDue()
  }
}
