// #1751: the column a file remembers (file-columns.ts) follows the Table's definition: its column renamed, or taken off.
// Apart from file-columns.ts, so what changes a definition does not load what reads rows.
import { sql } from './db'

/**
 * Before a column is taken off a Table. The files that were in an open one stay as open as the record. Those of a
 * restricted one remember a name no column can have, so only a System Manager still opens them, also if a column
 * of the old name comes back.
 */
export async function leaveFileColumn(tx: typeof sql, table: string, column: string): Promise<void> {
  const [taken] = await tx`select column_type from column_def where parent = ${table} and column_name = ${column}`
  if (!['Attach', 'Attach Image', 'Sub-table'].includes(String(taken?.column_type))) return
  const left = (restricted: ReturnType<typeof sql>) => tx`case when ${restricted} then ref_column || ' (removed)' end`
  await tx`update file set ref_column = ${left(tx`own.tier = 'restricted'`)} from column_def own
    where own.parent = ${table} and own.column_name = ${column} and file.ref_table = ${table} and file.ref_column = ${column}`
  // The column is a sub-table of this Table, or this Table is a sub-table and the column is one of its own.
  await tx`update file set ref_column = ${left(tx`grid.tier = 'restricted' or line.tier = 'restricted'`)}
    from column_def grid join column_def line on line.parent = grid.row_table
    where grid.column_type = 'Sub-table' and ((grid.parent = ${table} and grid.column_name = ${column}) or (line.parent = ${table} and line.column_name = ${column}))
      and file.ref_table = grid.parent and file.ref_column = grid.column_name || '.' || line.column_name`
}

/** A renamed column keeps its files: on the Table's own records, and on every record with this Table as a sub-table. */
export async function renameFileColumn(tx: typeof sql, table: string, from: string, to: string): Promise<void> {
  await tx`update file set ref_column = ${to} || substr(ref_column, ${from.length + 1}::int)
    where ref_table = ${table} and (ref_column = ${from} or starts_with(ref_column, ${`${from}.`}))`
  await tx`update file set ref_column = grid.column_name || '.' || ${to} from column_def grid
    where grid.column_type = 'Sub-table' and grid.row_table = ${table} and file.ref_table = grid.parent and file.ref_column = grid.column_name || '.' || ${from}`
}
