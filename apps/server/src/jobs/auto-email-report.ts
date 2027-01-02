import { registerJob } from '../jobs'
import { runDueAutoEmailReports } from '../auto-email-report'

// EML-007: the daily scheduler pass. Delivers every enabled Auto Email Report
// whose cadence has elapsed. The job re-enqueues itself (repeatEvery), so it
// keeps ticking; delivery itself queues one email per recipient with the
// rendered report attached.
registerJob('auto_email_reports', async (_payload, ctx) => {
  const sent = await runDueAutoEmailReports()
  // #1978: a pass that sent something says so; one with nothing due leaves no record.
  if (sent.length) ctx.setResult(`${sent.length} ${sent.length === 1 ? 'report' : 'reports'} sent`)
})
