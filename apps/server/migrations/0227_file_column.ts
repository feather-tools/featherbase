// #1751, #1704: the file column a file on a record was put in: `payslip`, or `lines.slip` in a sub-table. Whoever may
// not read that column neither sees nor opens the file, also after it left the column. Written by the platform only;
// empty for a file put on the record itself.
//
// Changes: A file remembers the column it was put in, so that a restricted column also covers its files.
// Can be undone: yes. It only adds what each file remembers.
import { sql } from '../src/db'
import { quoteRelation, storedRelation } from '../src/table-engine'

export async function up() {
  await sql`alter table featherbase.file add column if not exists ref_column varchar(255)`
  await rememberFilesHeldNow()
}

/** Every file a column holds now remembers that column; where two hold it, a restricted one counts. One that had already
 *  left its column stays as it was: nothing says where it came from. */
export async function rememberFilesHeldNow() {
  const columns = await sql<{ parent: string; column_name: string; grid_of: string | null; grid: string | null }[]>`
    select c.parent, c.column_name, grid.parent as grid_of, grid.column_name as grid
    from featherbase.column_def c join featherbase.table_def t on t.name = c.parent
      left join featherbase.column_def grid on t.kind = 'sub_table' and grid.column_type = 'Sub-table' and grid.row_table = t.name
    where c.column_type in ('Attach', 'Attach Image') and t.kind in ('table', 'sub_table') and t.data_source is null
      and (t.kind = 'table' or grid.parent is not null)
    order by (c.tier = 'restricted' or coalesce(grid.tier, '') = 'restricted') desc, c.parent, c.column_name`
  for (const { parent, column_name, grid_of, grid } of columns) {
    const relation = quoteRelation(await storedRelation(parent))
    const [stored] = await sql`select 1 from pg_attribute where attrelid = to_regclass(${relation}) and attname = ${column_name} and not attisdropped`
    if (!stored) continue
    const holds = sql`held.${sql(column_name)} = file.file_url`
    if (!grid_of) {
      await sql`update featherbase.file set ref_column = ${column_name} from ${sql.unsafe(relation)} held
        where ${holds} and file.ref_column is null and file.ref_table = ${parent} and coalesce(file.ref_name, held.row_id) in (held.row_id, '')`
      continue
    }
    const inGrid = sql`held.parenttype = ${grid_of} and held.parentfield = ${grid}`
    await sql`update featherbase.file set ref_column = ${`${grid}.${column_name}`} from ${sql.unsafe(relation)} held
      where ${holds} and ${inGrid} and file.ref_column is null and file.ref_table = ${grid_of} and file.ref_name = held.parent`
    // One put on the line itself, or chosen for the sub-table and never tied to a record, names the line's own column.
    await sql`update featherbase.file set ref_column = ${column_name} from ${sql.unsafe(relation)} held
      where ${holds} and ${inGrid} and file.ref_column is null and file.ref_table = ${parent} and coalesce(file.ref_name, held.row_id) in (held.row_id, '')`
  }
}
