import { sql } from './db'
import { shownNames } from './person-name'
import type { TableMeta } from './meta'
import { scopedWhere } from './query'
import { isSensitiveColumn } from './sensitive-columns'

// #1345 (Codex adversarial round 1): a record a viewer is told about by name is
// named by its own title, read as that viewer: never by words someone else
// supplied (an app's answer), and never where the viewer may not read the row or
// its title. Shared by the Person Label and the Person page's standing.

/** Keys a machine made, by the id_pattern that made them (an imported row's "c1aad020aa9b533c", a counter, an opaque
 *  id) name nothing. A code people give (prompt, a field, a series like TASK-00012) is a name. */
export const machineKeys = (idPattern: unknown) => {
  const p = String(idPattern ?? '')
  return p === 'hash' || p === 'integer' || p.startsWith('opaque:')
}

/** #1346: the columns a Table is searched by beside its title, of those (`cols`) the viewer may read. A person is always
 *  searched by their Display Name too (#1813). */
export const searchedColumns = (meta: Pick<TableMeta, 'name' | 'search_columns' | 'title_column'>, cols: ReadonlySet<string>) =>
  [...new Set([...(meta.name === 'Person' ? ['display_name'] : []), ...(meta.search_columns ?? [])])].filter((c) => c !== meta.title_column && cols.has(c) && !isSensitiveColumn(c))

export type RecordRef = { table: string; row_id: string }
export const recordKey = (r: RecordRef) => `${r.table}\u0000${r.row_id}`

/** Each record's title as `viewer` may read it, keyed by recordKey; a record they may not read, or whose
 *  title they may not read, is left out. A Table with no title column names its rows by their keys. */
export async function readableTitles(refs: RecordRef[], viewer: string): Promise<Map<string, string>> {
  const byTable = new Map<string, Set<string>>()
  for (const r of refs) byTable.set(r.table, (byTable.get(r.table) ?? new Set()).add(r.row_id))
  const titles = new Map<string, string>()
  await Promise.all([...byTable].map(async ([table, rowIds]) => {
    const scoped = await scopedWhere(table, viewer, []).catch(() => null)
    if (!scoped) return
    const { meta, table: physical, where, cols, readExpression } = scoped
    // A title column the viewer may not read names nothing.
    if (meta.title_column && !cols.has(meta.title_column)) return
    const rowKey = sql(meta.row_key)
    const shown = meta.title_column ? readExpression(meta.title_column) : rowKey
    const rows = await sql`select ${rowKey}::text as id, ${shown}::text as title from ${sql(physical)}
      where ${where} and ${rowKey}::text = any(${[...rowIds]})`
    // A person's title is their name, both parts of it (#1813).
    const names = table === 'Person' && meta.title_column === 'full_name' ? await shownNames(rows.map((r) => String(r.id))) : undefined
    for (const r of rows) {
      const words = names ? names.get(String(r.id))! : String(r.title ?? '').trim()
      if (words) titles.set(recordKey({ table, row_id: String(r.id) }), words)
    }
  }))
  return titles
}

/** #1345 (Codex): what these fields (a record and one of its columns) say, as `viewer` may read them: the row in their
 *  scope and the column among those they may read. Keyed by fieldKey; anything else is left out, and an empty one reads as
 *  ''. A column that names another record reads as that record's title. */
export async function readableFields(refs: (RecordRef & { column: string })[], viewer: string): Promise<Map<string, string>> {
  const byTable = new Map<string, Map<string, Set<string>>>()
  for (const r of refs) {
    const columns = byTable.get(r.table) ?? new Map<string, Set<string>>()
    columns.set(r.column, (columns.get(r.column) ?? new Set()).add(r.row_id))
    byTable.set(r.table, columns)
  }
  const read = new Map<string, string>(), links = new Map<string, RecordRef>()
  await Promise.all([...byTable].map(async ([table, columns]) => {
    const scoped = await scopedWhere(table, viewer, []).catch(() => null)
    if (!scoped) return
    const { meta, table: physical, where, cols, readExpression } = scoped
    const rowKey = sql(meta.row_key)
    for (const [column, rowIds] of columns) {
      if (!cols.has(column)) continue
      const to = meta.columns.find((c) => c.column_name === column && c.column_type === 'Reference')?.reference_table
      const rows = await sql`select ${rowKey}::text as id, ${readExpression(column)}::text as value from ${sql(physical)} where ${where} and ${rowKey}::text = any(${[...rowIds]})`
      for (const r of rows) {
        const field = fieldKey({ table, row_id: String(r.id), column }), value = String(r.value ?? '').trim()
        read.set(field, to ? '' : value)
        if (to && value) links.set(field, { table: to, row_id: value })
      }
    }
  }))
  const titles = links.size ? await readableTitles([...links.values()], viewer) : undefined
  for (const [field, link] of links) read.set(field, titles!.get(recordKey(link)) ?? '')
  return read
}

export const fieldKey = (r: RecordRef & { column: string }) => `${recordKey(r)}\u0000${r.column}`
