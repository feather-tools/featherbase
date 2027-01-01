// #1667: what this person may import into this Table, for a page to offer: the import refuses the rest anyway. One
// answer instead of each page working it out from the Table's description, which says nothing of adding or changing.
import { registerCollectionAction } from '../actions'
import { sql } from '../db'
import { AppError } from '../errors'
import { ROW_KEY, getMeta, type TableMeta } from '../meta'
import { hasPermission, includesColumn, permittedColumns } from '../permissions'
import { NOT_WHILE_ACTING, actingAs } from '../view-as-context'

const NEVER_IMPORTED = new Set(['Section Break', 'Column Break', 'Sub-table', 'Lookup', 'Count'])

/** Why nobody can import into this Table, whoever asks. */
function closedToImports(meta: TableMeta): string | null {
  if (meta.system_written) return 'Only the platform writes these rows, so nothing can be imported into them.'
  if (meta.archived_at) return 'This Table is archived, so nothing can be imported into it.'
  if (meta.kind !== 'table') return 'Rows are not imported here. Import them into the Table that holds them.'
  if (meta.data_source) return 'These rows come from another data source, so nothing can be imported into them yet.'
  return null
}

registerCollectionAction('import-options', {
  effect: 'read',
  description: 'What the caller may import into this Table: adding, changing, the columns they may give and match on, and the last match.',
  handler: async ({ table, user }) => {
    const meta = await getMeta(table)
    const person = user.row_id
    const may = async (action: 'read' | 'create' | 'write') => hasPermission(person, table, action)
    const [mayRead, mayAdd, mayChange] = [await may('read'), await may('create'), await may('write')]
    if (!mayRead && !mayAdd && !mayChange) throw new AppError('PermissionError', `No read permission on ${table}`)
    const reason = closedToImports(meta) ?? (actingAs() ? NOT_WHILE_ACTING : null)
      ?? (mayAdd || mayChange ? null : 'You may look at these rows, but not add or change them.')
    if (reason) return { label: meta.label ?? null, may_add: false, may_change: false, reason, columns: [], match_on: [], last_match: null }

    // A row they add takes both their add and their change columns, as creating one by hand does.
    const given = new Set([...(mayAdd ? await permittedColumns(person, table, 'create', { created_by: person }) : []), ...await permittedColumns(person, table, 'write', { created_by: person })])
    const read = await permittedColumns(person, table, 'read')
    const columns = meta.columns.filter((c) => !NEVER_IMPORTED.has(c.column_type) && !c.hidden && !c.read_only && includesColumn(given, c))
    const match_on = mayChange && mayRead ? [ROW_KEY, ...columns.filter((c) => includesColumn(read, c)).map((c) => c.column_name)] : []
    const [last] = await sql`select key_column, empty_cells from import_log where ref_table = ${table} and key_column is not null order by created_at desc limit 1`
    return {
      label: meta.label ?? null, may_add: mayAdd, may_change: mayChange, reason: null,
      columns: columns.map((c) => ({ column_name: c.column_name, label: c.label, column_type: c.column_type })),
      match_on,
      last_match: last && match_on.includes(String(last.key_column)) ? { key: String(last.key_column), empty_cells: last.empty_cells === 'clear' ? 'clear' : 'keep' } : null,
    }
  },
})
