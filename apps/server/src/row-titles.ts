import { z } from 'zod'
import { keepsRows } from './kept-rows'
import { recordStatus, rowDisplayTitle, type RecordStatus } from 'shared'
import { sql } from './db'
import { AppError, orWhenRefused } from './errors'
import { scopedWhere } from './query'
import { getDoc } from './document'
import { principalNames } from './people-directory'
import { getMeta, ROW_KEY, type TableMeta } from './meta'
import { boundGetList, isBound } from './sources/dispatch'
import { includesColumn, permittedColumns } from './permissions'
import { NOBODYS_ROW, ownsRow } from './own-rows'
import { isSensitiveColumn } from './sensitive-columns'

// Home cleanup: what a person reads for each referenced row (Home tiles,
// Recent, the activity feed). Scoped like a list read — a row the caller may
// not read, a missing row, or a Table that cannot be read here (unknown,
// Settings) is simply left out, and the caller falls back to what it already
// had. A source-bound Table's titles are read at its data source.

interface RowRef {
  table: string
  row_id: string
}
interface RowTitle extends RowRef, Partial<RecordStatus> {
  title: string
  /** #959: set only on a retired row, so a caller can leave it out. */
  retired?: true
  /** #1966: and this where its Table keeps its deleted rows: a deleted record, not a retired person. */
  deleted?: true
}

const bodySchema = z.object({
  rows: z.array(z.object({ table: z.string().min(1).max(140), row_id: z.string().min(1).max(400) })).max(100),
})

export function validateRowTitleRequest(body: unknown): RowRef[] {
  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', 'Expected { rows: [{ table, row_id }] } (max 100)')
  return parsed.data.rows
}

/** `withStatus` (#1650) adds each row's status and whether it is finished, read from the same columns as its title. */
export async function rowTitles(user: string, refs: readonly RowRef[], opts: TitleOptions = {}): Promise<RowTitle[]> {
  return (await rowTitlesWithin(user, refs, opts)).titles
}

interface TitleOptions { titleColumnOnly?: boolean; withStatus?: boolean }

/** The same, waiting at most `wait` milliseconds for outside data sources, all read at once (#1682). `late` names the
 *  Tables whose source had not answered: whether this person may read those rows is not known yet, so none is told. */
export async function rowTitlesWithin(user: string, refs: readonly RowRef[], opts: TitleOptions, wait?: number): Promise<{ titles: RowTitle[]; late: string[] }> {
  const byTable = new Map<string, Set<string>>()
  for (const r of refs) byTable.set(r.table, (byTable.get(r.table) ?? new Set()).add(r.row_id))
  const out: RowTitle[] = []
  const missing = (rows: readonly RowRef[], found: readonly RowTitle[]) =>
    rows.filter((r) => !found.some((t) => t.table === r.table && t.row_id === r.row_id))
  const outside = new Map<string, Promise<RowTitle[]>>()
  for (const [table, ids] of byTable) {
    const bound = await getMeta(table).then((m) => (isBound(m) ? m : null), () => null)
    if (bound) {
      const read = boundTitles(bound, [...ids], user, opts)
        .then(async (found) => [...found, ...await sharedTitles(user, missing(refs.filter((r) => r.table === table), found), opts)])
      read.catch(() => {}) // awaited below; a failure before then is not a crash
      outside.set(table, read)
      continue
    }
    // A Table this caller cannot read here (an AppError) is left out; any
    // other failure propagates.
    const scoped = await scopedWhere(table, user, [['row_id', 'in', [...ids]]])
      .catch((err: unknown) => (err instanceof AppError ? null : Promise.reject(err)))
    if (!scoped) continue
    const { meta, table: relation, where, cols, ownRowColumns } = scoped
    const rows = await sql`select * from ${sql(relation)} where ${where}`
    // Only the columns this caller may read take part in the title.
    const readable = { ...meta, columns: meta.columns.filter((c) => cols.has(c.column_name)) }
    // A physical natural key is the same readable identity as public row_id,
    // even when it is not repeated as a user column in the definition.
    const titleReadable = meta.title_column && (cols.has(meta.title_column)
      || (meta.title_column === meta.row_key && cols.has('row_id')))
    const titleMeta = { ...readable, title_column: titleReadable ? meta.title_column : null }
    if (opts.titleColumnOnly && (!titleMeta.title_column || titleMeta.title_column === 'row_id')) continue
    const principalTitle = titleMeta.columns.find((c) => c.column_name === titleMeta.title_column
      && c.column_type === 'Reference' && (c.reference_table === 'Person' || c.reference_table === 'Service Account'))
    // Resolve only a readable title column, through the same permission-aware
    // directory as principal labels elsewhere. Batch all rows in this Table.
    const names = principalTitle
      ? await principalNames(rows.map((row) => String(row[principalTitle.column_name] ?? '')).filter(Boolean), user)
      : {}
    for (const stored of rows) {
      // A Column reached only through an own-rows grant is read only on the
      // rows that grant covers, here as in every list.
      const row = Object.fromEntries(Object.entries(stored).filter(([name]) =>
        !ownRowColumns.has(name) || ownsRow(user, ownRowColumns.get(name)!, stored)))
      const rowId = String(stored[meta.row_key])
      const principal = principalTitle && row[principalTitle.column_name]
      const titled = principal && principalTitle
        ? { ...row, [principalTitle.column_name]: names[String(principal)] ?? 'Unnamed person' }
        : row
      out.push({ table, row_id: rowId, title: rowDisplayTitle(titleMeta, titled, rowId),
        ...(stored.retired_at != null ? { retired: true as const, ...(await keepsRows(meta) ? { deleted: true as const } : {}) } : {}),
        ...(opts.withStatus ? recordStatus(readable.columns, row) : {}) })
    }
  }
  out.push(...(await sharedTitles(user, missing(refs.filter((r) => !outside.has(r.table)), out), opts)))
  if (!outside.size) return { titles: out, late: [] }
  let timer: NodeJS.Timeout | undefined
  const tooLong = wait === undefined ? null : new Promise<null>((resolve) => { timer = setTimeout(resolve, wait, null) })
  const late: string[] = []
  try {
    await Promise.all([...outside].map(async ([table, read]) => {
      const found = await (tooLong ? Promise.race([read, tooLong]) : read)
      if (found) out.push(...found)
      else late.push(table)
    }))
  } finally {
    clearTimeout(timer)
  }
  return { titles: out, late }
}

/** #1661: the rows a list leaves out though this person opens them, through a share still in force. Each is opened
 *  as its page opens it, so whatever closes the page closes the title. */
async function sharedTitles(user: string, refs: readonly RowRef[], opts: TitleOptions): Promise<RowTitle[]> {
  if (!refs.length) return []
  const shares = await sql`
    select share_table, share_name from share_in_force
    where (person = ${user} or service_account = ${user}) and read = true and share_name in ${sql([...new Set(refs.map((r) => r.row_id))])}`
  const out: RowTitle[] = []
  for (const { table, row_id } of refs.filter((r) => shares.some((s) => s.share_table === r.table && s.share_name === r.row_id))) {
    const row = await orWhenRefused(() => getDoc(table, row_id, user), () => null)
    if (!row) continue
    const meta = await getMeta(table)
    const column = meta.columns.find((c) => c.column_name === meta.title_column)
    if (opts.titleColumnOnly && !column) continue
    const principal = column?.column_type === 'Reference' && ['Person', 'Service Account'].includes(String(column.reference_table)) ? String(row[column.column_name] ?? '') : ''
    const named = principal ? { ...row, [column!.column_name]: (await principalNames([principal], user))[principal] ?? 'Unnamed person' } : row
    out.push({ table, row_id, title: rowDisplayTitle(meta, named, row_id),
      ...(row.retired_at != null ? { retired: true as const, ...(await keepsRows(meta) ? { deleted: true as const } : {}) } : {}), ...(opts.withStatus ? recordStatus(meta.columns, row) : {}) })
  }
  return out
}

/** #959: a row as a message names it to this caller: its Table and the
 *  value of its title column (Unit "Historic unit"). Its Table and id when
 *  it has no title column the caller may read, or that title is the id: a
 *  stand-in built from other values could be another row's id. */
export async function rowLabel(user: string, table: string, rowId: string): Promise<string> {
  const [found] = await rowTitles(user, [{ table, row_id: rowId }], { titleColumnOnly: true })
  return found && found.title !== rowId ? `${table} "${found.title}"` : `${table} ${rowId}`
}

// A source-bound Table's rows live at its data source, so they are read
// through the same scoped list a bound Table's list view uses. A source that
// refuses or is down leaves these rows out, like any unreadable Table.
async function boundTitles(meta: TableMeta, ids: string[], user: string, opts: TitleOptions): Promise<RowTitle[]> {
  const granted = await permittedColumns(user, meta.name, 'read', NOBODYS_ROW)
  const columns = meta.columns.filter((c) => includesColumn(granted, c)
    && !['Sub-table', 'Section Break', 'Column Break'].includes(c.column_type)
    && !isSensitiveColumn(c.column_name) && !isSensitiveColumn(c.source_column || ''))
  const fields = columns.map((c) => c.column_name)
  const list = await boundGetList(meta, { filters: [[ROW_KEY, 'in', ids]], fields, limit_page_length: ids.length }, user)
    .catch((err: unknown) => (err instanceof AppError ? null : Promise.reject(err)))
  if (!list) return []
  const readable = new Set(Object.keys(list.data[0] ?? {}))
  const titleMeta = { ...meta, columns, title_column: meta.title_column && readable.has(meta.title_column) ? meta.title_column : null }
  if (opts.titleColumnOnly && !titleMeta.title_column) return []
  return list.data.map((row) => {
    const rowId = String(row[ROW_KEY])
    return { table: meta.name, row_id: rowId, title: rowDisplayTitle(titleMeta, row, rowId),
      ...(opts.withStatus ? recordStatus(columns, row) : {}) }
  })
}
