import { createHash, randomUUID } from 'node:crypto'
import { sql } from './db'
import type { DatasetDeclaration } from './app-datasets'

// The datasets this server's apps declare, and the load of each that readers
// may use. Both kinds (#1977): a read-only copy (`store: table`) and a JSON
// snapshot (`store: json`). How one is loaded is dataset-loads.ts; where its
// rows are kept is read-only-copy.ts and dataset-json-store.ts.
//
// Every load is a row of `dataset_snapshot`, and `state` carries its life:
// building, then active (the one readers resolve), superseded, or failed with
// the reason. A load that dies halfway stays 'building', which no reader
// resolves.

export interface DeclaredDataset {
  app: string
  dataset: DatasetDeclaration
  /** What a load must have been made under to be served. */
  version: string
}

export interface SnapshotRecord {
  row_id: string
  dataset: string
  definition_version: string
  built_at: string
  /** When this load became the one readers resolve. Null while building. */
  activated_at: string | null
  row_count: number | null
  state: string
  bytes: number | null
  load_ms: number | null
  triggered_by: string | null
}

const registry = new Map<string, DeclaredDataset>()

/** The registry name of an app's dataset: `<app>.<dataset>`. */
export const datasetKey = (app: string, name: string) => `${app}.${name}`

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

/**
 * A copy's Table follows its declaration, so a load is of its shape: its
 * columns and key. A JSON snapshot is of its whole declaration, so a changed
 * query never serves rows cut to the old one. What decides only when it loads,
 * who may load it or which load is refused is no part of it (#669): changing
 * that keeps the last good load.
 */
function versionOf(dataset: DatasetDeclaration): string {
  return dataset.store === 'table'
    ? digest({ columns: dataset.columns.map((c) => [c.name, c.type]), rowKey: dataset.rowKey })
    : digest({ ...dataset, guard: undefined, loads: undefined, loadsAt: undefined, loadRoles: undefined, set: undefined })
}

/** The selected version of `app`'s datasets, replacing what it had. */
export function registerDatasets(app: string, datasets: readonly DatasetDeclaration[] = []): void {
  for (const [key, entry] of registry) if (entry.app === app) registry.delete(key)
  for (const dataset of datasets) registry.set(datasetKey(app, dataset.name), { app, dataset, version: versionOf(dataset) })
}

/** Forget every app's datasets (discovery starts again from nothing). */
export function forgetDatasets(): void {
  registry.clear()
}

export function declaredDataset(key: string): DeclaredDataset | undefined {
  return registry.get(key)
}

/** #2031: the datasets that switch to a new run at the same moment as `key`,
 *  itself among them: its set's, or only itself. */
export function switchingWith(key: string): string[] {
  const entry = registry.get(key)
  if (!entry?.dataset.set) return entry ? [key] : []
  return [...registry].filter(([, other]) => other.app === entry.app && other.dataset.set === entry.dataset.set).map(([name]) => name).sort()
}

export function declaredDatasets(): string[] {
  return [...registry.keys()]
}

/**
 * The one load of a dataset a reader may use, or null when it has none made
 * under its current declaration. `state = 'active'` alone is not enough: a
 * changed declaration must not serve the old shape (review, 19-Sep-2026).
 */
export async function activeSnapshot(dataset: string): Promise<SnapshotRecord | null> {
  const [row] = await sql`
    select row_id, dataset, definition_version, built_at, activated_at, row_count, state, bytes, load_ms, triggered_by
    from dataset_snapshot
    where dataset = ${dataset} and state = 'active' and definition_version = ${registry.get(dataset)?.version ?? null}`
  if (!row) return null
  const number = (value: unknown) => (value == null ? null : Number(value))
  return { ...(row as unknown as SnapshotRecord), row_count: number(row.row_count), bytes: number(row.bytes), load_ms: number(row.load_ms) }
}

/** Somebody opened a dataset that holds nothing yet. */
export async function recordMiss(dataset: string): Promise<void> {
  await sql`
    insert into dataset_miss (row_id, dataset, first_seen, last_seen, hits)
    values (${randomUUID()}, ${dataset}, now(), now(), 1)
    on conflict (dataset) do update set last_seen = now(), hits = dataset_miss.hits + 1, updated_at = now()`
}

/** Close a dataset's outstanding asks: it has loaded, or nothing declares it. */
export async function forgetMisses(dataset: string): Promise<void> {
  await sql`delete from dataset_miss where dataset = ${dataset}`
}

export async function pendingMisses(): Promise<string[]> {
  return (await sql`select dataset from dataset_miss order by first_seen`).map((r) => String(r.dataset))
}
