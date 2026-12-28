// #738 (list-columns-from-the-table, Decision 1): which columns one person's
// list shows — two sets on top of the Table's list columns:
//   leader + (list columns ∪ shownCols) − hiddenCols, in the Table's column order.
// #792 (Decision 1): the leader is the Table's title column, or Row ID when it
// has none the caller may read.
//
// #1665: the UI kit's, so the Admin's list and the list an app's page places show the same columns in the same
// order. The types are what a list reads of a Table's description; the Admin's TableMeta has this shape.
import { prettifyLabel, type ListStatus, type TableViewSettings } from 'shared'

/** Column types that hold no value of their own. */
export const NO_COLUMN_TYPES = new Set(['Sub-table', 'Section Break', 'Column Break'])

/** What a list reads of one column of a Table's description. */
export interface ListColumnDef {
  column_name: string
  label: string | null
  column_type: string
  reference_table: string | null
  /** #1021: when reference_table is a view, the base Table its rows are of. */
  reference_base?: string
  /** #881: on a link to a row of any Table, the column holding its Table. */
  table_column?: string | null
  choices: string | null
  reqd?: boolean | null
  choice_labels?: Record<string, string> | null
  /** On a Sub-table column, the Table its rows are of. */
  row_table?: string | null
  hidden: boolean
  in_list_view: boolean
}

/** What a list reads of a Table's description (`/api/table/<table>:meta`). */
export interface ListTableMeta<C extends ListColumnDef = ListColumnDef> {
  name: string
  label?: string | null
  title_column: string | null
  id_pattern: string
  sort_column: string
  sort_order: string
  /** A sub-table's rows are held by rows of another Table. */
  kind?: string
  data_source?: string | null
  /** False where an administrator switched tags off, and on a settings Table. */
  enable_tags?: boolean
  /** On a connected Table, its source's engine: only a PostgreSQL source follows links. */
  source_engine?: string | null
  external_modified?: string | null
  /** Column names the caller may read; served per request beside cached metadata. */
  readable_columns?: string[]
  columns: C[]
}

/** One person's arrangement of a list's columns, as saved in user_settings.
 *  An arrangement saved before #738 has no shownCols and reads as before. */
export interface ColumnArrangement {
  shownCols?: string[]
  hiddenCols?: string[]
}

export interface ListColumn {
  column_name: string
  label: string
  column_type: string
  reference_table?: string | null
  reference_base?: string | null
  /** #881: a link to a row of any Table names the column holding its Table. */
  table_column?: string | null
  choice_labels?: Record<string, string> | null
  /** A choice column's choices, one per line, in their order, and whether it may be left blank: what its list cell offers. */
  choices?: string | null
  reqd?: boolean | null
}

/** #1623: every yes/no column is drawn as a round tick the person changes in the list. */
export const isTickColumn = (c: { column_type: string }): boolean => c.column_type === 'Check'

/** choice-in-list: every choice column is picked from its own choices in the list, where the person may change it. */
export const isPickColumn = (c: { column_type: string }): boolean => c.column_type === 'Choice'

export const ROW_ID_COLUMN: ListColumn = { column_name: 'row_id', label: 'Row ID', column_type: 'Data' }

/** What the platform keeps on every row, in no Table's columns. */
const ROW_COLUMNS: ListColumn[] = [
  ROW_ID_COLUMN,
  { column_name: 'created_at', label: 'Created', column_type: 'Datetime' },
  { column_name: 'created_by', label: 'Created By', column_type: 'Reference', reference_table: 'Person' },
  { column_name: 'updated_at', label: 'Updated', column_type: 'Datetime' },
  { column_name: 'updated_by', label: 'Updated By', column_type: 'Reference', reference_table: 'Person' },
]

/** #1410: the columns a page names for its list, in its order: the Table's, or what the platform keeps on every row. */
export function namedColumns(meta: ListTableMeta, names: readonly string[]): ListColumn[] {
  return names.flatMap((name) => {
    const own = meta.columns.find((column) => column.column_name === name)
    return own ? { ...toListColumn(own), label: own.label?.trim() || prettifyLabel(name) } : ROW_COLUMNS.filter((column) => column.column_name === name)
  })
}

function toListColumn(c: ListColumnDef): ListColumn {
  return {
    column_name: c.column_name,
    label: c.label ?? c.column_name,
    column_type: c.column_type,
    reference_table: c.reference_table ?? null,
    ...(c.reference_base ? { reference_base: c.reference_base } : {}),
    ...(c.table_column ? { table_column: c.table_column } : {}),
    choice_labels: c.choice_labels,
    ...(isPickColumn(c) ? { choices: c.choices, reqd: c.reqd } : {}),
  }
}

/** The data columns a list may show, in the Table's column order, limited to
 * the caller's explicit readable Column selection. */
export function dataColumns<C extends ListColumnDef>(meta: ListTableMeta<C>): C[] {
  const readable = meta.readable_columns ? new Set(meta.readable_columns) : null
  return meta.columns.filter(
    (c) => !NO_COLUMN_TYPES.has(c.column_type) && !c.hidden && (!readable || readable.has(c.column_name)),
  )
}

/** A Table's description with only the columns this person may read, for a control that offers them (Add filter). */
export function withReadableColumns<C extends ListColumnDef, M extends ListTableMeta<C>>(meta: M): M {
  const readable = meta.readable_columns && new Set(meta.readable_columns)
  return readable ? { ...meta, columns: meta.columns.filter((c) => NO_COLUMN_TYPES.has(c.column_type) || readable.has(c.column_name)) } : meta
}

/** The Table's list columns: the flagged ones, or the first two data columns
 *  when none is flagged. */
export function defaultColumnNames(meta: ListTableMeta): Set<string> {
  const data = dataColumns(meta)
  const flagged = data.filter((c) => c.in_list_view)
  if (flagged.length) return new Set(flagged.map((c) => c.column_name))
  // admin-lists 4: with no list columns chosen, an id the list no longer leads
  // with waits in Show Columns. One someone made a list column stays one.
  const id = idTitle(meta)
  const pool = id && listLeader(meta) !== id ? data.filter((c) => c !== id) : data
  return new Set(pool.slice(0, 2).map((c) => c.column_name))
}

/** Whether one data column shows in this person's view. */
export function isShown(name: string, defaults: Set<string>, arrangement: ColumnArrangement): boolean {
  if (arrangement.hiddenCols?.includes(name)) return false
  return defaults.has(name) || Boolean(arrangement.shownCols?.includes(name))
}

/** The title column a list leads with, when the Table names one the caller may read. */
export function titleListColumn<C extends ListColumnDef>(meta: ListTableMeta<C>): C | undefined {
  return meta.title_column && meta.title_column !== 'row_id'
    ? dataColumns(meta).find((c) => c.column_name === meta.title_column)
    : undefined
}

/** The title column when it is the Table's own id (`id_pattern` "field:<it>"):
 *  "LKS-Bags & Silk-2026-11-16" names a row to no one. */
function idTitle<C extends ListColumnDef>(meta: ListTableMeta<C>): C | undefined {
  const title = titleListColumn(meta)
  return title && meta.id_pattern === `field:${title.column_name}` ? title : undefined
}

/** A link table (Job Assignment, Section Subcategory): its title is its own id,
 *  so its rows read by what they link to. A Table with a readable title
 *  (Section, Department, Site) is not one. */
export function isLinkTable(meta: ListTableMeta): boolean {
  return Boolean(idTitle(meta))
}

/** admin-lists 4 (one-app-chrome, 17-Nov): what a list leads with. Its title
 *  column; but where that is the Table's own id, its first readable link
 *  (Section, Employee…), and the id moves to Show Columns. A Table with no
 *  readable link keeps its id: never hide the only identifier. List only:
 *  the row's name elsewhere is unchanged. */
export function listLeader<C extends ListColumnDef>(meta: ListTableMeta<C>): C | undefined {
  const title = titleListColumn(meta)
  if (!title || !isLinkTable(meta)) return title
  return readableLinks(meta).find((c) => c !== title) ?? title
}

/** A Table's readable links: the Reference columns this person may read that
 *  point into one named Table, in column order. What a list leads with
 *  (listLeader) and what a group's row is named by (far-side) are drawn from these. */
export function readableLinks<C extends ListColumnDef>(meta: ListTableMeta<C>): C[] {
  return dataColumns(meta).filter((c) => c.column_type === 'Reference' && Boolean(c.reference_table))
}

/** What this person's list shows: the title column first (the link to the
 *  row), or Row ID when the Table has none, then each shown data column. The
 *  leader is always on. */
export function viewColumns(meta: ListTableMeta, arrangement: ColumnArrangement, defaults = defaultColumnNames(meta)): ListColumn[] {
  const title = listLeader(meta)
  return [
    title ? toListColumn(title) : ROW_ID_COLUMN,
    ...dataColumns(meta)
      .filter((c) => c !== title && isShown(c.column_name, defaults, arrangement))
      .map(toListColumn),
  ]
}

/** The fields to fetch for these columns: always the row's id, which keys,
 *  selects and links each row even when it is not a column. */
export function listFields(columns: ListColumn[]): string[] {
  // #881: a link to a row of any Table needs its Table to read as a link.
  const names = columns.flatMap((c) => (c.table_column ? [c.column_name, c.table_column] : [c.column_name]))
  return ['row_id', ...new Set(names.filter((n) => n !== 'row_id'))]
}

/** Switches one column on or off in this person's view. Switching on takes
 *  it out of hidden and, when it isn't a list column, adds it to shown;
 *  switching off does the reverse — so neither set holds a redundant entry. */
export function switchColumn(
  meta: ListTableMeta,
  arrangement: ColumnArrangement,
  name: string,
  on: boolean,
  /** #1282 A4: the list columns this person starts from, the Table's default's included. */
  defaults = defaultColumnNames(meta),
): Required<ColumnArrangement> {
  const inList = defaults.has(name)
  const shown = (arrangement.shownCols ?? []).filter((c) => c !== name)
  const hidden = (arrangement.hiddenCols ?? []).filter((c) => c !== name)
  if (on && !inList) shown.push(name)
  if (!on && inList) hidden.push(name)
  return { shownCols: shown, hiddenCols: hidden }
}

/** The Table's list columns with its default's columns switched on and off on top: what a person who never
 *  changed their columns sees. */
export function listDefaultsWith(meta: ListTableMeta, td: TableViewSettings): Set<string> {
  const base = defaultColumnNames(meta)
  return new Set(dataColumns(meta).map((c) => c.column_name).filter((c) => isShown(c, base, td)))
}

export interface ListSort { field: string; dir: 'asc' | 'desc' }

/**
 * The order a list shows its rows in (#1282 A4): the person's sort, else the Table's default's, else the Table's
 * own order. The list and the walk through it (#1343) both ask here, so "3 of 12" counts the rows as they were seen.
 *
 * A default sorted by a column this person may not read gives way to the Table's own order (Codex adversarial
 * round 2): the server refuses a sort on a column the viewer can't read, which would fail the whole list.
 */
export function listOrder(meta: ListTableMeta | undefined, own: ListSort | null | undefined, tableDefault: ListSort | null | undefined,
  defaultOrderBy?: string): { shownSort: ListSort | null; orderBy: string | undefined } {
  const readable = (field: string) => ['row_id', 'created_at', 'updated_at'].includes(field)
    || (meta ? dataColumns(meta).some((c) => c.column_name === field) : false)
  const shownSort = own ?? (tableDefault && readable(tableDefault.field) ? tableDefault : null)
  if (shownSort) return { shownSort, orderBy: `${shownSort.field} ${shownSort.dir}` }
  if (defaultOrderBy) return { shownSort, orderBy: defaultOrderBy }
  if (!meta) return { shownSort, orderBy: undefined }
  // A bound table only has updated_at when the source table has a modified column to map (external_modified);
  // sending it as the explicit order makes the server refuse every list load (#176).
  const boundNoRevision = Boolean(meta.data_source && !meta.external_modified)
  const column = boundNoRevision && meta.sort_column === 'updated_at' ? '' : (meta.sort_column ?? '')
  return { shownSort, orderBy: `${column || (boundNoRevision ? 'row_id' : 'updated_at')} ${meta.sort_order || 'desc'}` }
}

/** #1021: the Table a link's values are rows of: a view's base, since a
 *  link to a view stores and opens base rows. */
export function linkRowsTable(column: { reference_table?: string | null; reference_base?: string | null }): string | null {
  return column.reference_base ?? column.reference_table ?? null
}

/** #1237: a Table as people read it, its label ("Ticket"), never its internal
 *  name ("tickets.ticket") unless it has no label. The name while the label loads. */
export function tableLabel(table: string, meta: Pick<ListTableMeta, 'label'> | undefined): string {
  return meta?.label?.trim() || unlabelledWords(table)
}

/** admin-lists 10: an app's Table stored with no label (installed before
 *  labels were kept) reads as its own part in words, "tasker.discussion" as
 *  "Discussion", never the internal name; any other Table is its name. */
function unlabelledWords(table: string): string {
  const dot = table.indexOf('.')
  if (dot < 0) return table
  const words = table.slice(dot + 1).replace(/_/g, ' ').trim()
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : table
}

/** #1282 A4: whether this person sees another list than one who never changed anything does: what Reset to the Table's
 *  Default would undo. Columns are compared as shown, so a choice that changes nothing is no difference. */
export function listDiffers(meta: ListTableMeta, td: TableViewSettings, view: {
  arrangement: ColumnArrangement; shownSort: ListSort | null; compact: boolean; status: ListStatus; narrowOpen: boolean
}): boolean {
  const defaults = listDefaultsWith(meta, td)
  const visible = (arrangement: ColumnArrangement) =>
    dataColumns(meta).map((c) => c.column_name).filter((c) => isShown(c, defaults, arrangement)).join('\u0000')
  return visible(view.arrangement) !== visible({})
    || JSON.stringify(view.shownSort) !== JSON.stringify(td.sort ?? null)
    || view.compact !== (td.compact ?? false)
    || view.status !== 'active' || view.narrowOpen
}
