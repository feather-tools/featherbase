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
  // Read from the definitions themselves: a nested Table of an app that is off still says whether it decides scope.
  const nested = meta.columns.flatMap((f) => (f.column_type === 'Sub-table' && f.row_table ? [f.row_table] : []))
  if (nested.length && (await sql`select 1 from table_def where name in ${sql(nested)} and decides_scope limit 1`).length) return false
  const [read] = await sql`select 1 from installed_app where runtime_package and manifest->'scopeProvider'->'tables' @> to_jsonb(${meta.name}::text) limit 1`
  return !read
}

/** The rows of `table` that are out of use because somebody deleted them, whatever the Table is by now. A Table may come
 *  to decide access after rows of it were deleted and kept: those rows are still deleted, and count for nothing. The
 *  history says which way each row went out of use. */
export async function deletedRows(table: string): Promise<Set<string>> {
  const last = await sql`select distinct on (ref_name) ref_name, data->'retirement' as went from version
    where ref_table = ${table} and data ? 'retirement' order by ref_name, created_at desc, row_id desc`
  return new Set(last.filter((v) => v.went?.action === 'retired' && v.went?.as === 'deleted').map((v) => String(v.ref_name)))
}

/** Whether this row is a deleted one that its Table keeps: out of use to whatever would act on it unasked. */
export async function isDeletedRow(table: string, rowId: string): Promise<boolean> {
  const meta = await getMeta(table).catch(() => null)
  if (!meta || !(await keepsRows(meta))) return false
  const [row] = await sql`select retired_at from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${rowId}`
  return row?.retired_at != null
}
