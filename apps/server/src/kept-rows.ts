// #1966: whether a Delete of a Table's rows keeps them. One answer, which the server gives to every screen (on the
// Table's meta and among a row's capabilities) and asks itself wherever a reader must leave deleted rows out.
import { keepsDeleted } from 'shared'
import { sql } from './db'
import { getMeta, type TableMeta } from './meta'
import { tableRelation } from './table-engine'

/** Not where a row decides who reaches what: a kept row still counts there (retiring never changes access), so a Delete
 *  that only kept it would say "deleted" and end nothing. That is a Table marked as deciding scope, one that nests rows
 *  of such a Table, and one an installed app's scope provider reads unmarked (#967). There a Delete removes the row, as
 *  it always did, and is refused while the row has a history. */
export async function keepsRows(meta: TableMeta): Promise<boolean> {
  if (!keepsDeleted({ ...meta, keeps_deleted: undefined }) || meta.decides_scope) return false
  for (const f of meta.columns) if (f.column_type === 'Sub-table' && (await getMeta(f.row_table!)).decides_scope) return false
  const [read] = await sql`select 1 from installed_app where runtime_package and manifest->'scopeProvider'->'tables' @> to_jsonb(${meta.name}::text) limit 1`
  return !read
}

/** Whether this row is a deleted one that its Table keeps: out of use to whatever would act on it unasked. */
export async function isDeletedRow(table: string, rowId: string): Promise<boolean> {
  const meta = await getMeta(table).catch(() => null)
  if (!meta || !(await keepsRows(meta))) return false
  const [row] = await sql`select retired_at from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${rowId}`
  return row?.retired_at != null
}
