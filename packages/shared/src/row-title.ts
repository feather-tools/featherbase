// What a person reads for a row wherever it is referenced (Home, Recent, the
// activity feed). The Table's title column wins; without one, a readable
// stand-in built from the row's own values — never the internal row id alone.

import { fmtCalendarDay, fmtInstantIST } from './dates'
import { personName } from './person-label'

export interface TitleColumn {
  column_name: string
  column_type: string
  hidden?: boolean | null
}

export interface TitleMeta {
  name: string
  title_column?: string | null
  columns: TitleColumn[]
}

const VALUE_TYPES = new Set(['Data', 'Choice', 'Reference', 'Int', 'Text'])
/** A person's or service account's id (`psn_…`): opaque, never shown where a name exists. */
export const OPAQUE_ID = /^(psn|svc)_[a-z2-7]{20}$/
/** What a row the viewer cannot read is called: never its id (#910 D3). */
export const UNSEEN_ROW = 'A row you cannot see'
const MAX_LENGTH = 80
const SEPARATOR = ' · '

const hasLetter = (v: string) => /\p{L}/u.test(v)

function cap(v: string): string {
  return v.length > MAX_LENGTH ? `${v.slice(0, MAX_LENGTH - 1)}…` : v
}

/** The columns a row's name is read from, for a query that wants only names: its title column, and a person's Display
 *  Name too (#1813). None for a Table without a title column. */
export function nameColumns(meta: { name: string; title_column?: string | null } | undefined): string[] {
  if (!meta?.title_column || meta.title_column === 'row_id') return []
  return meta.name === 'Person' && meta.title_column === 'full_name' ? ['full_name', 'display_name'] : [meta.title_column]
}

/**
 * The row's display title. A title column of `row_id` means "show the id",
 * the migrated default, so it counts as none. Without a title column: a
 * name-like first value stands alone; a leading code follows the first
 * name-like value after it ("Kurti Z · 1517", #910 D5: name first); only codes → the first two;
 * nothing at all → "<Table> · <key parts>".
 */
export function rowDisplayTitle(meta: TitleMeta, row: Record<string, unknown>, rowId: string): string {
  const titleColumn = meta.title_column && meta.title_column !== 'row_id' ? meta.title_column : null
  if (titleColumn) {
    const v = nameColumns(meta).length > 1 ? personName(row.full_name, row.display_name)
      : titleValue(meta.columns.find((c) => c.column_name === titleColumn)?.column_type, row[titleColumn])
    if (v) return cap(v)
  }
  // Settings on one Table otherwise all read as the Table's name. Use only
  // readable, visible columns: row-title callers may pass a scoped metadata set.
  if (meta.name === 'Metadata Override'
    && ['table_name', 'column_name', 'property'].every(name => meta.columns.some(c => c.column_name === name && !c.hidden))
    && row.table_name && row.property) {
    return cap([row.table_name, row.column_name || 'Whole Table', row.property].join(SEPARATOR))
  }
  const values = meta.columns
    .filter((c) => VALUE_TYPES.has(c.column_type) && !c.hidden && c.column_name !== 'row_id')
    .map((c) => String(row[c.column_name] ?? '').trim())
    .filter((v) => v && !OPAQUE_ID.test(v))
  if (values.length > 0) {
    const [first, ...rest] = values
    if (hasLetter(first)) return cap(first)
    const name = rest.find(hasLetter)
    return cap(name ? `${name}${SEPARATOR}${first}` : values.slice(0, 2).join(SEPARATOR))
  }
  return cap([meta.name, ...rowId.split('|').filter(Boolean)].join(SEPARATOR))
}

// A date title reads as a date, not the timestamp it travels as.
function titleValue(columnType: string | undefined, value: unknown): string {
  if (value == null || value === '') return ''
  const when = value instanceof Date ? value : String(value)
  if (columnType === 'Date') return fmtCalendarDay(when)
  if (columnType === 'Datetime') return fmtInstantIST(when)
  return String(value).trim()
}
