// #1751, #1704: a file on a record remembers the file column it was put in (`file.ref_column`: `payslip`, or
// `lines.slip` in a sub-table), so the column's restriction covers the file wherever it is asked for, also once it has
// left the column: replaced, cleared, its line deleted, or chosen on a form that was never saved.
import { sql } from './db'
import { fileColumns, getMeta, type TableMeta } from './meta'
import { includesColumn, isSharedWith } from './permissions'
import { FULL_READER, readerFor, seesEveryColumn, type RowReader } from './row-readers'
import { boundFetchDoc, isBound } from './sources/dispatch'
import { tableRelation } from './table-engine'

type RowValues = Record<string, unknown>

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

/** Which file columns' files `user` may read on the rows of `meta` that `createdBy` made. `every`: they read every
 *  column, so also a file whose column is gone from the Table, of which nobody can say who might read it. */
export async function openFilePaths(user: string, meta: TableMeta, createdBy = ''): Promise<{ open: string[]; every: boolean }> {
  const paths = await filePaths(meta, await readerFor(user, meta.name, 'read', createdBy))
  return { open: paths.filter((path) => path.open).map((path) => path.path), every: await seesEveryColumn(user, meta, createdBy) }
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
async function held(tx: typeof sql, meta: TableMeta, row: string): Promise<Map<string, Set<string>>> {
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
  const createdBy = meta.kind === 'settings' ? 'Administrator' : isBound(meta) ? ''
    : String((await sql`select created_by from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${row}`)[0]?.created_by ?? '')
  if (await isSharedWith(user, table, row, 'read')) return () => true
  const { open, every } = await openFilePaths(user, meta, createdBy)
  if (every) return () => true
  const shown = new Set(open)
  // A file stored before files remembered their column is covered while a column it may not be read in still holds it.
  const covered = new Set([...await held(sql, meta, row)].flatMap(([path, urls]) => (shown.has(path) ? [] : [...urls])))
  return (file) => (file.ref_column ? shown.has(String(file.ref_column)) : !covered.has(String(file.file_url)))
}

/** So for one file, whose record the caller may already open. */
export async function maySeeFile(file: RowValues, user: string): Promise<boolean> {
  const { table, row, grid } = await recordOf(String(file.ref_table), String(file.ref_name))
  return (await filesSeenOn(table, row, user))(grid && file.ref_column ? { ...file, ref_column: `${grid}.${file.ref_column}` } : file)
}

/**
 * Remembers, for the files on a record, the column each is in now. Run before a change is written, for the files it
 * takes out of their columns, and after, for those it puts in. A remembered column is replaced only once the file has
 * left it, by someone who may read it: naming a file in an open column must not open it to whoever did so. In two
 * columns at once, the restricted one counts.
 */
export async function rememberFileColumns(tx: typeof sql, meta: TableMeta, row: string, createdBy: string, user: string): Promise<void> {
  const paths = await filePaths(meta, await isSharedWith(user, meta.name, row, 'read') ? FULL_READER : await readerFor(user, meta.name, 'read', createdBy))
  if (!paths.length) return
  const now = await held(tx, meta, row)
  const mayRead = new Set(paths.filter((path) => path.open).map((path) => path.path))
  const written = new Set<string>()
  for (const { path } of [...paths].sort((a, b) => Number(b.restricted) - Number(a.restricted))) {
    const urls = [...now.get(path) ?? []].filter((url) => !written.has(url))
    if (!urls.length) continue
    for (const url of urls) written.add(url)
    for (const file of await tx`select row_id, file_url, ref_column from file where ref_table = ${meta.name} and ref_name = ${row} and file_url in ${tx(urls)}`) {
      const was = file.ref_column as string | null
      if (was === path || (was && (now.get(was)?.has(String(file.file_url)) || !mayRead.has(was)))) continue
      await tx`update file set ref_column = ${path} where row_id = ${file.row_id}`
    }
  }
}

/** A renamed column keeps its files: on the Table's own records, and on every record with this Table as a sub-table. */
export async function renameFileColumn(tx: typeof sql, table: string, from: string, to: string): Promise<void> {
  await tx`update file set ref_column = ${to} || substr(ref_column, ${from.length + 1}::int)
    where ref_table = ${table} and (ref_column = ${from} or starts_with(ref_column, ${`${from}.`}))`
  await tx`update file set ref_column = grid.column_name || '.' || ${to} from column_def grid
    where grid.column_type = 'Sub-table' and grid.row_table = ${table} and file.ref_table = grid.parent and file.ref_column = grid.column_name || '.' || ${from}`
}
