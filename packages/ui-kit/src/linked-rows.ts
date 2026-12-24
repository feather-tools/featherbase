// What is linked to a record, and how each linked row is named (#910, #1218). #1676: the UI kit's, so the panel on an
// app's page and the Admin's pane, Links tab, tree and map read a linked row alike.
//
// A row of a link table (its title is its own id) in a group is named by its far
// side: its first readable link, with a value, that is neither the link back to
// the record nor a link holding one of the record's own values (a Section
// Subcategory's store is the section's own site). With none, the row keeps its
// own name.
import { nameColumns } from 'shared'
import { dataColumns, isLinkTable, linkRowsTable, readableLinks, titleListColumn, type ListColumnDef, type ListTableMeta } from './list-columns'

type Row = Record<string, unknown>

const isBlank = (v: unknown) => v == null || String(v).trim() === ''

// ---------- what the record points to, and what points to it ----------

/** One row this row points at, through one of its link columns. */
export interface ForwardLink {
  column: string
  label: string
  table: string
  row_id: string
}

/** The row's set links, in the Table's column order: the readable Reference
 *  columns, and a sub-table row's parent. */
export function forwardLinks(meta: ListTableMeta, row: Row): ForwardLink[] {
  const links: ForwardLink[] = []
  if (meta.kind === 'sub_table' && typeof row.parenttype === 'string' && !isBlank(row.parent))
    links.push({ column: 'parent', label: 'Parent', table: row.parenttype, row_id: String(row.parent) })
  for (const c of dataColumns(meta)) {
    if (c.column_type !== 'Reference' || isBlank(row[c.column_name])) continue
    // #881: a link to a row of any Table points into the Table its row names.
    const table = linkRowsTable(c) ?? (c.table_column && !isBlank(row[c.table_column]) ? String(row[c.table_column]) : null)
    if (table) links.push({ column: c.column_name, label: c.label ?? c.column_name, table, row_id: String(row[c.column_name]) })
  }
  return links
}

/** One link into a record, as `/api/table/<table>/<row>:connections` answers it: the rows holding it, counted for this
 *  person, and the list filters that find them. */
export interface Connection {
  table: string
  column: string
  via: string | null
  count: number
  filters: [string, string, unknown][]
  // #432: rows of that Table are written by the platform alone.
  system_written?: boolean
}

/** A counted group of rows that point at this row. */
export interface BacklinkGroup {
  key: string
  label: string
  count: number
  connection: Connection
  /** #1340: the label is an app's own words for the group, said as given: never made plural, and naming its rows. */
  worded?: boolean
}

export const groupKey = (c: { table: string; column: string; via?: string | null }) => `${c.table}|${c.column}|${c.via ?? ''}`

/** One group per connection, named by its table; two links from the same
 *  table are told apart by the link column's name (`labelOf`, its label). */
export function backlinkGroups(
  connections: Connection[],
  labelOf: (c: Connection) => string = (c) => c.column,
  // #1237: a group is named by its Table's label ("Support event"), not its name.
  tableLabelOf: (table: string) => string = (table) => table,
): BacklinkGroup[] {
  const perTable = new Map<string, number>()
  for (const c of connections) perTable.set(c.table, (perTable.get(c.table) ?? 0) + 1)
  return connections.map((c) => ({
    key: groupKey(c),
    label: perTable.get(c.table)! > 1 ? `${tableLabelOf(c.table)} · ${labelOf(c)}` : tableLabelOf(c.table),
    count: c.count,
    connection: c,
  }))
}

// ---------- a group's rows by what they point to ----------

/** The row a group's row points to, through one of its links. */
export interface FarSide {
  column: string
  label: string
  table: string
  row_id: string
}

/** How many of a group's rows show before "Show all N". */
export const GROUP_ROWS = 10

/** One record: its Table and its id. An id alone may repeat across Tables. */
export interface RecordRef {
  table: string
  row_id: string
}

const key = (r: RecordRef) => `${r.table}\u0000${r.row_id}`

/**
 * The far sides of one row of a group pointing at `record`: its readable links
 * with a value, in column order, passing over the link back (`backLink`; unknown
 * for a group linked through a sub-table), any link to the record itself, and
 * any link to one of the records the record's own links point to (`own`).
 * Records match by Table and id together. A second link into a Table already
 * named (an assignment's Reports to beside its Employee) is no new side. At
 * most two: a section subcategory seen from its site reads "Sarees › Silk sarees".
 */
export function farSides(meta: ListTableMeta, row: Row, opts: { backLink?: string; record: RecordRef; own: Iterable<RecordRef> }): FarSide[] {
  // Only a Table whose rows only link reads through: a section keeps its name, never its
  // floor. #1273: a Table with no title is one too, as the tick list treats it.
  if (!linksOnly(meta)) return []
  const skip = new Set([opts.record, ...opts.own].map(key))
  const sides: FarSide[] = []
  for (const c of readableLinks(meta)) {
    const value = row[c.column_name]
    if (c.column_name === opts.backLink || isBlank(value)) continue
    const target = { table: linkRowsTable(c)!, row_id: String(value) }
    if (skip.has(key(target)) || sides.some((s) => s.table === target.table)) continue
    sides.push({ column: c.column_name, label: c.label ?? c.column_name, ...target })
    if (sides.length === 2) break
  }
  return sides
}

/** A Table whose rows only link others (#1273): its title is its own id, or it
 *  has no title at all. Its rows read by their far side, and its group can tick it. */
export function linksOnly(meta: ListTableMeta): boolean {
  return isLinkTable(meta) || !titleListColumn(meta)
}

/** The far-side record's code, after its name: kept when it is a code people use
 *  (an employee's 2001), dropped when it only spells the name again inside a
 *  composed key ("LKS-Bags & Silk-2026-11-17"). */
export function farSideCode(title: string, code: string | undefined): string | undefined {
  return code && !code.toLowerCase().includes(title.trim().toLowerCase()) ? code : undefined
}

const FACT_TYPES = new Set(['Date', 'Datetime', 'Choice', 'Check'])

/** The row's facts worth a small line under its name: its dates and statuses,
 *  never a code or a link, at most two, only those with values. A yes/no
 *  reads with its label, "Passed ✓", since a bare tick says nothing. */
export function groupFacts<C extends ListColumnDef>(meta: ListTableMeta<C>, row: Row, max = 2): C[] {
  return factColumns(meta).filter((c) => !isBlank(row[c.column_name])).slice(0, max)
}

function factColumns<C extends ListColumnDef>(meta: ListTableMeta<C>): C[] {
  const title = titleListColumn(meta)
  return dataColumns(meta).filter((c) => c !== title && FACT_TYPES.has(c.column_type))
}

/** The fields a group's rows are read with: the id, the title, the readable
 *  links (the far side) and the facts. */
export function groupRowFields(meta: ListTableMeta): string[] {
  const title = titleListColumn(meta)
  return [...new Set([
    'row_id',
    ...(title ? [title.column_name, ...nameColumns(meta)] : []),
    // A name is built from the row's values when there is no title, or when it is a link the reader may not follow.
    ...(title && title.column_type !== 'Reference' ? [] : dataColumns(meta).map((c) => c.column_name)),
    ...readableLinks(meta).map((c) => c.column_name),
    ...factColumns(meta).map((c) => c.column_name),
  ])]
}
