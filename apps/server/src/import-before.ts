// #1759: whether a file about to be imported already put rows in the Table, for the person importing it. Answered from
// the import records: a file is compared with the rows its own earlier import added, by their ids, never with the whole
// Table, and for a limited time: it is only a question to ask first, so past the limit there is none.
import { normalized } from './import-corrections'
import { describeRun, importLog, isTheAddedRow, seenParts, touchedBy, type RunPart, type StoredRow } from './import-runs'
import { rowsSeenBy } from './actions/collection-import'
import { sql, withTransaction } from './db'
import { ROW_KEY, type TableMeta } from './meta'
import { hasPermission, hasSharedRow, includesColumn, isPrivileged, leastReachedRows, permittedColumns } from './permissions'
import { ownerColumns } from './own-rows'
import { tableRelation } from './table-engine'

/** The database time one import's check may take, in all. */
const CHECK_TAKES = 2000
/** How many of a person's imports of the same contents are looked at for rows still there. */
const MOST_ALIKE = 5

/** `begun`: the run of the file that the page last began and had no last answer to. */
interface ImportedFile { name: string | null; sheets: string[]; fingerprints: string[]; begun: string | null }
/** The earlier import, as Past imports would tell this person of it; null where it would tell them nothing. */
export interface Brought { told: { file_name: string | null; at: string; rows: number } | null }

/** The log keeps this much of a name. */
const named = (value: unknown) => (typeof value === 'string' && value ? value.slice(0, 140) : null)

export function importedFile(given: unknown): ImportedFile | undefined {
  const file = given as { name?: unknown; begun?: unknown; sheets?: unknown } | null | undefined
  if (!file || !Array.isArray(file.sheets)) return undefined
  const of = (key: string) => (file.sheets as (Record<string, unknown> | null)[]).flatMap((sheet) => named(sheet?.[key]) ?? [])
  return { name: named(file.name), sheets: of('name'), fingerprints: of('fingerprint'), begun: named(file.begun) }
}

/** `look` in no more than `ms` of database time; null when that ran out, or it failed. `ms` answers what it took. */
async function within<T>(ms: number, look: (inTime: () => void) => Promise<T>): Promise<{ found: T | null; ms: number }> {
  const began = performance.now()
  const took = () => performance.now() - began
  const found = await withTransaction(async () => {
    const [was] = await sql`select current_setting('statement_timeout') as timeout`
    const limit = async (value: string) => { await sql`select set_config('statement_timeout', ${value}, true)` }
    await limit(String(Math.ceil(ms)))
    const answer = await look(() => { if (took() > ms) throw new Error('Out of time') })
    await limit(String(was!.timeout))
    return answer
  }).catch(() => null)
  return { found, ms: found === null ? ms : took() }
}

/** The parts of this person's run that are not undone. */
async function ownRun(person: string, meta: TableMeta, run: string): Promise<RunPart[]> {
  const { seen } = await seenParts(person, meta.name)
  return sql<RunPart[]>`select * from ${importLog()} where ${seen} and created_by = ${person} and run_id = ${run} and reverted_at is null order by created_at, part, row_id`
}

/** Of the rows a run added, those still there, with `columns` of them. */
async function addedRows(meta: TableMeta, parts: RunPart[], columns: string[] = []): Promise<StoredRow[]> {
  const added = new Map(touchedBy(parts).filter((t) => t.action === 'inserted').map((t) => [t.row_id, t]))
  if (!added.size) return []
  const rows = await sql<StoredRow[]>`select ${sql(meta.row_key)} as key_of_row, ${sql([...new Set(['created_at', ...ownerColumns(meta), ...columns])])} from ${sql(await tableRelation(meta.name))}
    where ${sql(meta.row_key)} = any(${[...added.keys()]})`
  return rows.filter((row) => isTheAddedRow(added.get(String(row.key_of_row))!, row))
}

async function told(person: string, meta: TableMeta, parts: RunPart[]): Promise<Brought> {
  if (!await hasPermission(person, meta.name, 'read') && !await hasSharedRow(person, meta.name)) return { told: null }
  const { run } = await describeRun(person, meta, parts)
  return { told: run.inserted ? { file_name: run.file_name, at: run.at, rows: run.inserted } : null }
}

/**
 * `same`: this person's own import of the same contents, not undone, with rows it added still there. `alike`: else
 * their last import of a file of that name and sheet, whose rows the file's may be compared with. `recorded`: whether
 * the run the page began got any rows in, undone or not. `unique`: of `columns`, those that take a value once.
 */
export async function broughtBefore(person: string, meta: TableMeta, file: ImportedFile, columns: string[]) {
  const unique = columns.filter((c) => c === ROW_KEY || meta.columns.some((d) => d.column_name === c && d.unique))
  const { found, ms } = await within(CHECK_TAKES, async (inTime) => {
    const { seen } = await seenParts(person, meta.name)
    const own = sql`${seen} and created_by = ${person}`
    const recorded = !!file.begun && (await sql`select 1 from ${importLog()} where ${own} and run_id = ${file.begun} limit 1`).length > 0
    const added = sql`${own} and reverted_at is null and inserted > 0`
    for (const { run_id } of await sql`select run_id from ${importLog()} where ${added} and fingerprint = any(${file.fingerprints}::text[])
      group by run_id order by max(created_at) desc limit ${MOST_ALIKE}`) {
      inTime()
      const parts = await ownRun(person, meta, String(run_id))
      if ((await addedRows(meta, parts)).length) return { recorded, same: await told(person, meta, parts), alike: null }
    }
    const [last] = await sql`select run_id from ${importLog()} where ${added} and file_name = ${file.name} and sheet_name = any(${file.sheets}::text[])
      order by created_at desc limit 1`
    return { recorded, same: null, alike: last ? String(last.run_id) : null }
  })
  return { recorded: false, same: null, alike: null, ...found, unique, left_ms: CHECK_TAKES - ms }
}

/** The earlier import, if a row it added is there still and holds every value one of these rows gives, in what this
 *  person may read of it. */
export async function broughtRows(person: string, meta: TableMeta, run: string, rows: unknown[], columns: string[], left: number) {
  const time = Math.min(CHECK_TAKES, left > 0 ? left : 0)
  if (!time) return { brought: null, left_ms: 0 }
  const { found, ms } = await within(time, async (inTime) => {
    const compared = await readableEverywhere(person, meta, columns)
    const parts = await ownRun(person, meta, run)
    if (!compared.length || !parts.length) return { brought: null }
    const there = await addedRows(meta, parts, compared.map((c) => c.column_name))
    const seen = await isPrivileged(person) ? null
      : await rowsSeenBy(person, meta, ROW_KEY, there.map((r) => ({ row_id: String(r.key_of_row), owners: r })))
    const stored = seen ? there.filter((r) => seen.has(String(r.key_of_row))) : there
    const plain = (row: Record<string, unknown>, column: TableMeta['columns'][number]) => {
      const value = row[column.column_name]
      return normalized(typeof value === 'string' ? value.trim() : value, column.column_type)
    }
    // A row is looked up by all the values it gives at once: many rows of one shop cost no more than of many shops.
    const held = new Map<string, Set<string>>()
    for (const row of rows as (Record<string, unknown> | null)[]) {
      let given
      try { given = compared.filter((column) => plain(row ?? {}, column) !== null) } catch { continue }
      if (!given.length) continue
      if (given.some((column) => Number.isNaN(plain(row!, column)))) continue
      const values = (of: Record<string, unknown>) => JSON.stringify(given.map((column) => plain(of, column)))
      const which = given.map((column) => column.column_name).join('\n')
      if (!held.has(which)) {
        inTime()
        held.set(which, new Set(stored.map(values)))
      }
      if (held.get(which)!.has(values(row!))) return { brought: await told(person, meta, parts) }
    }
    return { brought: null }
  })
  return { brought: null, ...found, left_ms: time - ms }
}

/** Of these columns, those whose values this person may read in every row they may read. */
async function readableEverywhere(person: string, meta: TableMeta, columns: string[]): Promise<TableMeta['columns']> {
  const read = await permittedColumns(person, meta.name, 'read')
  // One row of each kind their grants reach least: a column read on all of those is read on every row they list.
  const everywhere = await Promise.all((await leastReachedRows(person, meta.name, 'read')).map((row) => permittedColumns(person, meta.name, 'read', row)))
  return meta.columns.filter((c) => columns.includes(c.column_name) && !c.read_only && !['Section Break', 'Column Break', 'Sub-table'].includes(c.column_type)
    && includesColumn(read, c) && everywhere.every((columns) => includesColumn(columns, c)))
}
