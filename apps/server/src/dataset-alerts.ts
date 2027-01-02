// #1977: a load that failed for good or was refused emails every System
// Manager once per episode, whoever or whatever started it; the next load that
// works ends the episode. Like a scheduled job's alert (#464), it never undoes
// the run it tells of: a mail problem is logged.
import { tableSlug } from 'shared'
import { config } from './config'
import { sql, withTransaction } from './db'
import { queueEmail } from './email'
import { errorMessage } from './errors'
import { adminLinkOrigin } from './instance-addresses'
import { switchingWith } from './dataset-snapshot'
import { recordUndeliveredNotice, systemManagerEmails } from './system-notice'

export async function alertDatasetProblem(key: string, problem: string): Promise<void> {
  // #2031: a set is one load, so one email: whichever of it was asked for.
  const together = switchingWith(key)
  try {
    await withTransaction(async () => {
      const rows = await sql`select row_id, title, problem_alerted, last_loaded_at from dataset where row_id = any(${together}) order by row_id for update`
      const dataset = rows.find((row) => row.row_id === key)
      if (!dataset || rows.some((row) => row.problem_alerted)) return
      const others = rows.filter((row) => row !== dataset).map((row) => row.title)
      const managers = await systemManagerEmails()
      if (!managers.length) return recordUndeliveredNotice(`dataset load: ${key}`)
      const body = [
        `The dataset "${dataset.title}" could not be loaded.`, '', `Why: ${problem}`, '',
        dataset.last_loaded_at ? 'People still see its last good load.' : 'It has never been loaded, so people see nothing of it yet.',
        ...(others.length ? [`It switches together with ${others.join(', ')}, so nothing new is shown of those either.`] : []),
        'Until it loads again, no further email is sent about it.',
        `Open it: ${adminLinkOrigin(config.instanceAddresses, config.environment) ?? ''}/featherbase/admin/table/${tableSlug('Dataset')}/row/${encodeURIComponent(key)}`,
      ].join('\n')
      for (const to of managers) await queueEmail({ to, subject: `Dataset not loaded: ${dataset.title}`, body })
      await sql`update dataset set problem_alerted = true where row_id = any(${together})`
    })
  } catch (error) {
    console.warn(JSON.stringify({ event: 'dataset_alert_failed', dataset: key, error: errorMessage(error) }))
  }
}
