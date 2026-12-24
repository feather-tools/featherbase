// #1751, #1704: a file on a record remembers the file column it was put in (`file.ref_column`: `payslip`, or
// `lines.slip` in a sub-table), so the column's restriction covers the file wherever it is asked for, also once it has
// left the column: replaced, cleared, its line deleted, or chosen on a form that was never saved.
import { sql } from './db'
import { fileColumns, getMeta, type TableMeta } from './meta'
import { NOBODYS_ROW, ownerColumns, type StoredRow } from './own-rows'
import { includesColumn, isPrivileged, isSharedWith } from './permissions'
import { FULL_READER, readerFor, type RowReader } from './row-readers'
import { boundFetchDoc, isBound } from './sources/dispatch'
import { tableRelation } from './table-engine'

type RowValues = Record<string, unknown>
/** File addresses, by the path of the column that holds them. */
type HeldFiles = Map<string, Set<string>>

/** The file columns of a Table and of its sub-tables, by the path a file remembers. `open`: whether this reader may
 *  read what is in it. */
async function filePaths(meta: TableMeta, reader: RowReader): Promise<{ path: string; open: boolean; restricted: boolean }[]> {
  const own = new Set(fileColumns(meta))
  const paths = []
  for (const column of meta.columns) {
    const open = includesColumn(reader.columns, column)
    if (own.has(column.column_name)) paths.push({ path: column.column_name, open, restricted: column.tier === 'restricted' })
    if (column.column_type !== 'Sub-table') continue
    const line = await getMeta(column.row_table!)
    const columns = new Set(fileColumns(line))
    if (!columns.size) continue
    const selected = await reader.childColumns(line.name, column.row_id)
    for (const inLine of line.columns) if (columns.has(inLine.column_name))
      paths.push({ path: `${column.column_name}.${inLine.column_name}`, open: open && includesColumn(selected, inLine), restricted: column.tier === 'restricted' || inLine.tier === 'restricted' })
  }
  return paths
}

/** Which file columns' files `user` may read on a row of `meta` stored as `row`: nobody's, unless one is given. `every`:
 *  a System Manager reads them all, so also a file whose restricted column was taken off the Table: nobody can say who
 *  else might. */
export async function openFilePaths(user: string, meta: TableMeta, row: StoredRow = NOBODYS_ROW): Promise<{ open: string[]; every: boolean }> {
  const paths = await filePaths(meta, await readerFor(user, meta.name, 'read', row))
  return { open: paths.filter((path) => path.open).map((path) => path.path), every: await isPrivileged(user) }
}

/** The record a row is, or (#1735) is a line of: what is on a sub-table row is on the record that row is on. `grid`: the
 *  sub-table column the line is in. */
export async function recordOf(table: string, row: string): Promise<{ table: string; row: string; grid?: string }> {
  const meta = await getMeta(table)
  if (meta.kind !== 'sub_table') return { table, row }
  const [line] = await sql`select parenttype, parent, parentfield from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${row}`
  return line?.parenttype && line.parent ? { table: String(line.parenttype), row: String(line.parent), grid: String(line.parentfield) } : { table, row }
}

/** What each of the record's file columns holds now, as stored. */
export async function heldFiles(tx: typeof sql, meta: TableMeta, row: string): Promise<HeldFiles> {
  const now = new Map<string, Set<string>>()
  const add = (path: string, value: unknown) => {
    if (typeof value === 'string' && value) now.set(path, (now.get(path) ?? new Set()).add(value))
  }
  const own = fileColumns(meta)
  if (own.length && meta.kind === 'settings') {
    for (const { field, value } of await tx`select field, value from single_value where table_name = ${meta.name} and field in ${tx(own)}`) add(String(field), value)
  } else if (own.length) {
    const stored = isBound(meta) ? await boundFetchDoc(meta, row)
      : (await tx`select ${tx(own)} from ${tx(await tableRelation(meta.name))} where ${tx(meta.row_key)} = ${row}`)[0]
    for (const column of own) add(column, stored?.[column])
  }
  for (const grid of meta.columns.filter((column) => column.column_type === 'Sub-table')) {
    const line = await getMeta(grid.row_table!)
    const columns = fileColumns(line)
    if (!columns.length) continue
    const lines = await tx`select ${tx(columns)} from ${tx(await tableRelation(line.name))}
      where parent = ${row} and parenttype = ${meta.name} and parentfield = ${grid.column_name}`
    for (const values of lines) for (const column of columns) add(`${grid.column_name}.${column}`, values[column])
  }
  return now
}

/** Of a record's files, given as the caller may already open the record: whether they may see each. */
export async function filesSeenOn(table: string, row: string, user: string): Promise<(file: RowValues) => boolean> {
  const meta = await getMeta(table)
  // The row as stored: its creator and the people it names decide what of it this reader may read (PERM-007).
  const stored: StoredRow = meta.kind === 'settings' ? { created_by: 'Administrator' } : isBound(meta) ? NOBODYS_ROW
    : (await sql`select ${sql(ownerColumns(meta))} from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${row}`)[0] ?? NOBODYS_ROW
  if (await isSharedWith(user, table, row, 'read')) return () => true
  const { open, every } = await openFilePaths(user, meta, stored)
  if (every) return () => true
  const shown = new Set(open)
  // While a column they may not read holds the file, it is closed, whatever column it remembers.
  const covered = new Set([...await heldFiles(sql, meta, row)].flatMap(([path, urls]) => (shown.has(path) ? [] : [...urls])))
  return (file) => !covered.has(String(file.file_url)) && (!file.ref_column || shown.has(String(file.ref_column)))
}

/** So for one file, whose record the caller may already open. */
export async function maySeeFile(file: RowValues, user: string): Promise<boolean> {
  const { table, row, grid } = await recordOf(String(file.ref_table), String(file.ref_name))
  return (await filesSeenOn(table, row, user))(grid && file.ref_column ? { ...file, ref_column: `${grid}.${file.ref_column}` } : file)
}

/**
 * After a change is written: each file it put in a column remembers that column (`before`: what the columns held until
 * then). A file already in one moves only by a change that takes it to the new column, made by someone who may read the
 * old one, once the old one no longer holds it. So an address that someone who may not read the old column wrote in an
 * open one opens nothing, whoever saves the record next. In two columns at once, the restricted one counts, from
 * the moment it holds the file and also once the open one lets go. `user` null: nobody's change, so it moves no file
 * out of a column. Answers the files it moved, each with the column it remembered until then.
 */
export async function rememberFileColumns(tx: typeof sql, meta: TableMeta, row: string, stored: StoredRow, user: string | null, before: HeldFiles = new Map()): Promise<Record<string, string>> {
  const left: Record<string, string> = {}
  const paths = await filePaths(meta, user === null || await isSharedWith(user, meta.name, row, 'read') ? FULL_READER : await readerFor(user, meta.name, 'read', stored))
  if (!paths.length) return left
  const now = await heldFiles(tx, meta, row)
  const mayRead = new Set(paths.filter((path) => user !== null && path.open).map((path) => path.path))
  const restricted = new Set(paths.filter((path) => path.restricted).map((path) => path.path))
  const restrictedFirst = [...paths].sort((a, b) => Number(b.restricted) - Number(a.restricted)).map((path) => path.path)
  const urls = [...new Set([...before.values(), ...now.values()].flatMap((in_) => [...in_]))]
  if (!urls.length) return left
  for (const file of await tx`select row_id, file_url, ref_column from file where ref_table = ${meta.name} and ref_name = ${row} and file_url in ${tx(urls)}`) {
    const url = String(file.file_url)
    const first = (held: HeldFiles, except?: HeldFiles) => restrictedFirst.find((path) => held.get(path)?.has(url) && !except?.get(path)?.has(url))
    // One that remembers no column yet is in the one that held it until now, if any did.
    const was = (file.ref_column as string | null) ?? first(before)
    const moved = was && (now.get(was)?.has(url) || !mayRead.has(was)) ? undefined : first(now, before)
    const holding = first(now)
    const column = holding && restricted.has(holding) && !(was && restricted.has(was)) ? holding : moved ?? was
    if (!column || column === file.ref_column) continue
    await tx`update file set ref_column = ${column} where row_id = ${file.row_id}`
    if (file.ref_column) left[String(file.row_id)] = String(file.ref_column)
  }
  return left
}

/** #1855: a save's files back to the columns they remembered before it (`left`), where the Table still has the column. */
export async function putFileColumnsBack(tx: typeof sql, meta: TableMeta, row: string, left: Record<string, string>): Promise<void> {
  const paths = new Set((await filePaths(meta, FULL_READER)).map((path) => path.path))
  for (const [file, column] of Object.entries(left))
    if (paths.has(column)) await tx`update file set ref_column = ${column} where row_id = ${file} and ref_table = ${meta.name} and ref_name = ${row}`
}
