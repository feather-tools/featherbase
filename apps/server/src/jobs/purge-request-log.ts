import { enqueue, registerJob } from '../jobs'
import { purgeRequestLog } from '../request-log'
import { jobRecordsSummary, purgeJobRecords } from '../job-records'

export const PURGE_JOB = 'purge_request_log'

// The daily clean-up (its Scheduled Job arrives with migration 0188), and on Run Now. #1468: the Request Log's
// retention. #1978: the records of background jobs too (job-records.ts). With a backlog to clear, a site's first
// update among them, it carries on five minutes later until nothing is left.
registerJob(PURGE_JOB, async (_payload, ctx) => {
  const gone = await purgeRequestLog()
  const jobs = await purgeJobRecords()
  const said = [gone ? `Request Log: ${gone} ${gone === 1 ? 'row' : 'rows'} removed` : null, jobRecordsSummary(jobs)].filter(Boolean)
  // A day with nothing past its time reports nothing, and so leaves no record of its own.
  if (said.length) ctx.setResult(said.join('. '))
  if (jobs.more) await enqueue(PURGE_JOB, {}, { maxAttempts: 1, runAt: new Date(Date.now() + 5 * 60_000) })
})
