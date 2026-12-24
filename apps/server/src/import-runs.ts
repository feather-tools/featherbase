// #1667: one Table's past imports as one person may see them, for the history on any page, the undo and agents alike.
// A run is theirs to see when they ran it, or when they may read import records; of what it wrote they are told only of
// rows they can read, and of rows of their own run that are gone since (they brought them).
import { AppError } from './errors'
import { rowsSeenBy, type TouchedRow } from './actions/collection-import'
import { sql } from './db'
import { ROW_KEY, type TableMeta } from './meta'
import { hasPermission, hasSharedRow, isPrivileged, permissionScope } from './permissions'
import { platformRelation } from './platform-schema'
import { tableName, tableRelation } from './table-engine'

export interface RunPart {
  row_id: string
  run_id: string
  created_by: string
  created_at: Date
  file_name: string | null
  sheet_name: string | null
  inserted: number | string | null
  updated: number | string | null
  failed: number | string | null
  reverted_at: Date | null
  touched: TouchedRow[] | null
}

/** One run in the history. Its counts are of what this person may be told of. */
export interface ImportRun {
  run_id: string
  file_name: string | null
  sheets: string[]
  at: string
  /** Who ran it, by id; the page names them where the viewer may read the person. */
  by: string
  mine: boolean
  updated: number
  inserted: number
  failed: number
  /** Of the rows it added, those still there. */
  added_there: number
  /** It wrote rows this person can't be told of: ones they can't read, or someone else's import's rows gone since. */
  others: boolean
  reverted_at: string | null
  /** Why this person may not undo it whatever its rows, or null: whether they may for every row is judged on asking. */
  undo_refusal: string | null
}

/** One row a run wrote, as it is now; `put-back` by undoing this run. */
export interface RunRow { row_id: string; wrote: 'added' | 'changed' | 'unchanged'; now: 'there' | 'edited' | 'put-back' | 'gone' }

/** The row itself is read only where `whole` was asked. */
export type StoredRow = Record<string, unknown> & { updated_at: Date; created_at: Date; created_by: string }

/** #1759: a file about to be imported, as the page names it. `begun`: the run of it that page last began, not known to
 *  have ended. */
export interface ImportedFile { name: string | null; sheets: string[]; fingerprints: string[]; begun: string | null }

/** The log keeps this much of a name. */
const named = (value: unknown) => (typeof value === 'string' && value ? value.slice(0, 140) : null)

export function importedFile(given: unknown): ImportedFile | undefined {
  const file = given as { name?: unknown; begun?: unknown; sheets?: unknown } | null | undefined
  if (!file || !Array.isArray(file.sheets)) return undefined
  const of = (key: string) => (file.sheets as (Record<string, unknown> | null)[]).flatMap((sheet) => named(sheet?.[key]) ?? [])
  return { name: named(file.name), sheets: of('name'), fingerprints: of('fingerprint'), begun: named(file.begun) }
}

const importLog = () => sql(platformRelation(tableName('Import Log')))

/** The log parts of a Table's runs that this person may see: their own, and everyone's where they read import records.
 *  Boxed: a fragment is a thenable, and awaiting it would run it. */
async function seenParts(person: string, table: string) {
  const everyones = await permissionScope(person, 'Import Log', 'read') === 'all'
  // #432: history outlives its Table; a namesake's runs are not the runs of the Table made again under its name.
  return { seen: sql`ref_table = ${table} and run_id is not null ${everyones ? sql`` : sql`and created_by = ${person}`}
    and created_at >= (select created_at from table_def where name = ${table})` }
}

/** One run's parts, or the answer for a run nobody ever made: an id this person has no right to says no more. */
export async function runParts(person: string, table: string, runId: string): Promise<RunPart[]> {
  const { seen } = await seenParts(person, table)
  const parts = await sql<RunPart[]>`select * from ${importLog()} where run_id = ${runId} and ${seen} order by created_at, part, row_id`
  if (!parts.length) throw new AppError('NotFoundError', `No import run ${runId} on ${table}`)
  return parts
}

const touchedOf = (part: RunPart): TouchedRow[] => (Array.isArray(part.touched) ? part.touched : [])
/** One row a run wrote, however many times (two sheets into one Table): as it was first written, and as it was left. */
export interface WrittenRow extends TouchedRow { versions: string[]; added_at: string }
export function touchedBy(parts: RunPart[]): WrittenRow[] {
  const rows = new Map<string, WrittenRow>()
  for (const t of parts.flatMap(touchedOf)) {
    const before = rows.get(t.row_id)
    const versions = [...(before?.versions ?? []), ...(t.version ? [t.version] : [])]
    rows.set(t.row_id, { ...t, action: before?.action ?? t.action, version: t.version ?? before?.version, versions, added_at: before ? before.added_at : t.stamp })
  }
  return [...rows.values()]
}

/** What these parts wrote as it is now, and the ids of it this person may be told of. */
export async function writtenRows(person: string, meta: TableMeta, parts: RunPart[], { whole = false } = {}): Promise<{ stored: Map<string, StoredRow>; told: Set<string> }> {
  const stored = new Map<string, StoredRow>()
  const ids = [...new Set(touchedBy(parts).map((t) => t.row_id))]
  if (ids.length)
    for (const row of await sql<StoredRow[]>`select ${whole ? sql`*` : sql([meta.row_key, 'created_by', 'created_at', 'updated_at'])} from ${sql(await tableRelation(meta.name))} where ${sql(meta.row_key)} = any(${ids})`)
      stored.set(String(row[meta.row_key]), row)
  const told = await rowsSeenBy(person, meta, ROW_KEY, [...stored].map(([row_id, row]) => ({ row_id, created_by: String(row.created_by) })))
  // A System Manager reads every row there was, but for private work (an access policy), which is nobody's by default.
  const everything = !meta.access_policy && await isPrivileged(person)
  for (const part of parts)
    if (everything || part.created_by === person) for (const t of touchedOf(part)) if (!stored.has(t.row_id)) told.add(t.row_id)
  return { stored, told }
}

/** Whether the row a run added is the one there now: a row made later under the same id is not. */
export const isTheAddedRow = (t: WrittenRow, row: StoredRow | undefined): boolean =>
  row !== undefined && row.created_at.getTime() === Date.parse(t.added_at)

/** Of these rows, the ones whose last change was undoing this run: put back, not edited since. */
export async function putBack(table: string, runId: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const last = await sql<{ ref_name: string; undid: string | null }[]>`select distinct on (ref_name) ref_name, data->>'import_revert' as undid from version
    where ref_table = ${table} and ref_name = any(${ids}) and created_at >= (select created_at from table_def where name = ${table})
    order by ref_name, created_at desc, row_id desc`
  return new Set(last.filter((v) => v.undid === runId).map((v) => String(v.ref_name)))
}

function rowNow(t: WrittenRow, row: StoredRow | undefined, tracked: boolean, back: Set<string>): RunRow {
  const gone = t.action === 'inserted' ? !isTheAddedRow(t, row) : !row
  return {
    row_id: t.row_id,
    // A Table that keeps no change history can't say that a matched row stayed as it was.
    wrote: t.action === 'inserted' ? 'added' : t.version || !tracked ? 'changed' : 'unchanged',
    now: gone ? 'gone' : row!.updated_at.getTime() === Date.parse(t.stamp) ? 'there' : back.has(t.row_id) ? 'put-back' : 'edited',
  }
}

/** Why no undo of this run can go through, from what the person may do in the Table at all. */
async function undoRefusal(person: string, table: string, rows: TouchedRow[]): Promise<string | null> {
  if (rows.some((t) => t.action === 'inserted') && !await hasPermission(person, table, 'delete'))
    return 'Undoing this removes rows, and you may not delete rows here.'
  if (rows.some((t) => t.action === 'updated' && t.version) && !await hasPermission(person, table, 'write') && !await hasSharedRow(person, table))
    return 'Undoing this changes rows back, and you may not change rows here.'
  return null
}

const total = (parts: RunPart[], count: 'inserted' | 'updated' | 'failed') => parts.reduce((n, p) => n + Number(p[count] ?? 0), 0)

/** One run as this person may see it, and the rows of it they may be told of. */
export async function describeRun(person: string, meta: TableMeta, parts: RunPart[]): Promise<{ run: ImportRun; rows: RunRow[] }> {
  const { stored, told } = await writtenRows(person, meta, parts)
  const touched = touchedBy(parts)
  const moved = touched.filter((t) => t.version && stored.has(t.row_id) && stored.get(t.row_id)!.updated_at.getTime() !== Date.parse(t.stamp))
  const back = await putBack(meta.name, parts[0].run_id, moved.map((t) => t.row_id))
  const rows = touched.filter((t) => told.has(t.row_id)).map((t) => rowNow(t, stored.get(t.row_id), meta.track_changes, back))
  const added = rows.filter((r) => r.wrote === 'added')
  // An import from before the rows were recorded has only the log's counts, which a System Manager may be told.
  const logged = !meta.access_policy && await isPrivileged(person)
  const inserted = logged ? total(parts, 'inserted') : added.length
  const updated = logged ? total(parts, 'updated') : rows.length - added.length
  return {
    rows,
    run: {
      run_id: parts[0].run_id,
      file_name: parts.find((p) => p.file_name)?.file_name ?? null,
      sheets: [...new Set(parts.flatMap((p) => p.sheet_name ?? []))],
      at: parts[0].created_at.toISOString(),
      by: parts[0].created_by,
      mine: parts.every((p) => p.created_by === person),
      updated, inserted, failed: total(parts, 'failed'),
      added_there: added.filter((r) => r.now !== 'gone').length,
      others: rows.length < touched.length,
      reverted_at: parts.find((p) => p.reverted_at)?.reverted_at?.toISOString() ?? null,
      undo_refusal: await undoRefusal(person, meta.name, touched.filter((t) => stored.has(t.row_id))),
    },
  }
}

/** The newest runs this person may see, newest first, and whether there are older ones. */
export async function listRuns(person: string, meta: TableMeta, limit: number): Promise<{ runs: ImportRun[]; more: boolean }> {
  // Only these keep a history an undo can work on.
  if (meta.kind !== 'table' || meta.data_source) return { runs: [], more: false }
  const { seen } = await seenParts(person, meta.name)
  // The runs first, then their parts: a run is any number of parts.
  const picked = await sql<{ run_id: string }[]>`select run_id from ${importLog()} where ${seen}
    group by run_id order by max(created_at) desc, run_id limit ${limit + 1}`
  const ids = picked.slice(0, limit).map((r) => r.run_id)
  if (!ids.length) return { runs: [], more: false }
  const parts = await sql<RunPart[]>`select * from ${importLog()} where run_id = any(${ids}) and ${seen} order by created_at, part, row_id`
  const runs: ImportRun[] = []
  for (const id of ids) runs.push((await describeRun(person, meta, parts.filter((p) => p.run_id === id))).run)
  return { runs, more: picked.length > limit }
}

/** How many of a person's imports of one file are looked at. */
const MOST_ALIKE = 20

/**
 * #1759: this person's own last import of the file into the Table, not undone, with rows it added still there. `same`:
 * by its contents, whatever its name; else by its name and sheet, so its rows may have been changed since. `recorded`:
 * whether the run it began got any rows here, undone or not.
 */
export async function broughtBefore(person: string, meta: TableMeta, file: ImportedFile): Promise<{ run: { file_name: string | null; at: string; rows: number; same: boolean } | null; recorded: boolean }> {
  const { seen } = await seenParts(person, meta.name)
  const own = sql`${seen} and created_by = ${person}`
  const same = sql`fingerprint = any(${file.fingerprints}::text[])`
  const alike = await sql<{ run_id: string; same: boolean }[]>`select run_id, coalesce(bool_or(${same}), false) as same from ${importLog()}
    where ${own} and reverted_at is null and inserted > 0 and (${same} or (file_name = ${file.name} and sheet_name = any(${file.sheets}::text[])))
    group by run_id order by 2 desc, max(created_at) desc limit ${MOST_ALIKE}`
  const recorded = !!file.begun && (await sql`select 1 from ${importLog()} where ${own} and run_id = ${file.begun} limit 1`).length > 0
  for (const run of alike) {
    const parts = await sql<RunPart[]>`select * from ${importLog()} where ${own} and run_id = ${run.run_id} order by created_at, part, row_id`
    const added = touchedBy(parts).filter((t) => t.action === 'inserted')
    const now = new Map((await sql<StoredRow[]>`select ${sql(meta.row_key)} as row_id, created_at from ${sql(await tableRelation(meta.name))}
      where ${sql(meta.row_key)} = any(${added.map((t) => t.row_id)})`).map((row) => [String(row.row_id), row]))
    if (!added.some((t) => isTheAddedRow(t, now.get(t.row_id)))) continue
    return { recorded, run: { file_name: parts.find((p) => p.file_name)?.file_name ?? null, at: parts[0].created_at.toISOString(), rows: total(parts, 'inserted'), same: run.same } }
  }
  return { run: null, recorded }
}
