import { registerJob } from '../jobs'
import { HEALTH_CHECK_JOB, KEPT_FOR_MANAGERS, observeHealth } from '../instance-health'

// Instance health (#465 D8): the checks run every 15 minutes (the
// `check_instance_health` Scheduled Job, seeded on by migration 0123), so the
// history is right even when nobody opens the page. Only changes of state are
// written. A failing check is the check working, not a failed job.
registerJob(HEALTH_CHECK_JOB, async (_payload, ctx) => {
  const { checks: every, recorded } = await observeHealth()
  // #1772: whoever watches the jobs reads this line; a check kept for System Managers is left out of both counts, and a
  // change of it alone leaves no line.
  const checks = every.filter((c) => !KEPT_FOR_MANAGERS.has(c.key))
  const failing = checks.filter((c) => !c.ok).length
  // #1978: a pass that found nothing changed says nothing, and leaves no record; Instance Health shows the state.
  if (recorded) ctx.setResult(
    `${failing ? `${failing} of ${checks.length} checks fail` : `all ${checks.length} checks pass`}; ${recorded} ${recorded === 1 ? 'change' : 'changes'} recorded`,
  )
})
