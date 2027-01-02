import { registerJob } from '../jobs'
import { sql } from '../db'
import { declaredDataset, forgetMisses, pendingMisses, activeSnapshot } from '../dataset-snapshot'
import { appServing, queueLoad } from '../dataset-loads'
import { nextLoad, type Loads } from '../datasets'

// #1977: the clock for every dataset, both kinds. Every quarter hour it queues
// a load of its own for each dataset whose time has come, so a slow or failing
// one holds up no other, and removes what is left of a dataset no app declares.

/** The datasets whose time has come, each moved on to its next time. */
export async function datasetsDue(): Promise<string[]> {
  const asked = new Set<string>()
  for (const key of await pendingMisses()) {
    const entry = declaredDataset(key)
    // #625: an app that is off or mid-upgrade loads nothing, and a dataset no
    // app declares any more never will: a reader of the enabled app asks again.
    if (entry && await appServing(entry.app)) asked.add(key)
    else await forgetMisses(key)
  }
  const due: string[] = []
  const rows = await sql`select row_id, kept_as, loads, runs_at, next_load_at from dataset where next_load_at <= clock_timestamp() order by next_load_at, row_id`
  for (const row of rows) {
    const key = String(row.row_id)
    const entry = declaredDataset(key)
    // Not now: it loads when its app is back, without waiting another interval.
    if (!entry || !(await appServing(entry.app))) continue
    await sql`update dataset set next_load_at = ${await nextLoad(row.loads as Loads, row.runs_at as string | null, new Date(row.next_load_at as string))} where row_id = ${key}`
    // A JSON dataset nobody has opened is left alone: it follows demand.
    if (row.kept_as === 'JSON' && !asked.has(key) && !(await activeSnapshot(key))) continue
    due.push(key)
  }
  return due
}

/**
 * #1978: remove the stored JSON copy of a dataset no installed app declares
 * any more; an update that drops or renames a dataset leaves its loads behind.
 * Decided from the database alone (every installed app's manifest, switched on
 * or off), and not at all while an app's new version waits to be activated. A
 * read-only copy keeps its rows in its own table and goes with it, when the
 * app is updated. One load a statement. Answers the datasets removed.
 */
export async function removeUndeclaredDatasets(): Promise<string[]> {
  const [pending] = await sql`select 1 from installed_app where activation_pending limit 1`
  if (pending) return []
  const orphans = await sql`
    select s.row_id, s.dataset from dataset_snapshot s
    where exists (select 1 from app_dataset_row r where r.snapshot_id = s.row_id)
      and not exists (
        select 1 from installed_app a, jsonb_array_elements(case when jsonb_typeof(a.manifest->'datasets') = 'array' then a.manifest->'datasets' else '[]'::jsonb end) d
        where a.name || '.' || (d->>'name') = s.dataset)
    order by s.dataset`
  const gone = new Set<string>()
  for (const orphan of orphans) {
    const key = String(orphan.dataset)
    // Whatever this server serves is live, declared by a manifest or not.
    if (declaredDataset(key)) continue
    await sql`delete from dataset_snapshot where row_id = ${String(orphan.row_id)}`
    gone.add(key)
  }
  for (const key of gone) await forgetMisses(key)
  return [...gone]
}

registerJob('load_datasets', async (_payload, ctx) => {
  let queued = 0
  for (const key of await datasetsDue()) if (await queueLoad(key, 'schedule')) queued++
  const removed = await removeUndeclaredDatasets()
  // Each load records itself; a look that only queued or found nothing leaves no record.
  if (queued) console.log(`[dataset] ${queued} due`)
  if (removed.length) ctx.setResult(`Removed what was left of ${removed.join(', ')}: no installed app declares it`)
})
