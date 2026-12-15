// #1587: an app may mark its link to another app's Table optional
// (`optional_link` on a Reference column). Without that Table the app installs
// and the column holds plain values; after every install and upgrade, a plain
// optional link whose Table now exists becomes a link, once each value names
// one of its rows. The intent is read from each installed app's declaration,
// so nothing new is stored.
import { sql } from './db'
import { logActivity } from './audit'
import { quoteIdent } from './sql-identifier'
import { quoteRelation, storedRelation, tableDefSchema, updateTable } from './table-engine'

interface DeclaredColumn { column_name: string; column_type: string; reference_table?: string | null; optional_link?: boolean }

const exists = async (table: string) => (await sql`select 1 from table_def where name = ${table}`).length > 0

/** A column as it is created now: an optional link to a Table that is not
 *  here (nor arriving `alongside`) is a plain column, under the same label. */
export async function asCreatedNow<C extends DeclaredColumn>(column: C, alongside: readonly string[] = []): Promise<Omit<C, 'optional_link'>> {
  const { optional_link, ...rest } = column
  const target = column.reference_table!
  if (!optional_link || alongside.includes(target) || (await exists(target))) return rest
  return { ...rest, column_type: 'Data', reference_table: undefined }
}

/** After an install or upgrade: every plain optional link whose Table is now
 *  here becomes a link; one with values naming no row stays plain, and says so. */
export async function linkOptionalColumns(actor: string): Promise<void> {
  // Every app that declares Tables, the one installing too (its row is in
  // place, though not yet marked a packaged app).
  const apps = await sql<{ manifest: { tables: { name: string; columns: DeclaredColumn[] }[] } }[]>`
    select manifest from installed_app where jsonb_typeof(manifest -> 'tables') = 'array'`
  for (const { manifest } of apps)
    for (const table of manifest.tables)
      for (const column of table.columns.filter((c) => c.optional_link))
        await linkWhenReady(table.name, column, actor)
}

async function linkWhenReady(table: string, column: DeclaredColumn, actor: string) {
  const target = column.reference_table!
  const [stored] = await sql`select column_type from column_def where parent = ${table} and column_name = ${column.column_name}`
  if (stored?.column_type !== 'Data' || !(await exists(target))) return
  const col = quoteIdent(column.column_name)
  const [{ n }] = await sql.unsafe(`select count(distinct t.${col})::int as n from ${quoteRelation(await storedRelation(table))} t
    where t.${col} is not null and t.${col} <> ''
      and not exists (select 1 from ${quoteRelation(await storedRelation(target))} r where r.row_id = t.${col})`) as unknown as { n: number }[]
  if (n) {
    await logActivity(actor, `app_optional_link_waits ${table}.${column.column_name}: ${n} ${n === 1 ? 'value names' : 'values name'} no row of ${target}`.slice(0, 140))
    return
  }
  // The stored definition, never getMeta's (that folds in Admin's overrides).
  const [def] = await sql`select * from table_def where name = ${table}`
  const columns = await sql`select * from column_def where parent = ${table} order by position`
  const current = tableDefSchema.parse({ ...def, access_policy: def.access_policy ?? undefined, columns })
  await updateTable(table, { ...current, columns: current.columns.map((c) => c.column_name === column.column_name
    ? { ...c, column_type: 'Reference', reference_table: target } : c) })
  await logActivity(actor, `app_optional_link_made ${table}.${column.column_name}: now a link to ${target}`.slice(0, 140))
}
