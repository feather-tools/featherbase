// What the board, the calendar and the timeline share (#1663): a Table's metadata as they read it, its rows with which
// of them this person may change, and the one way they save a moved card, event or bar. Every read and save goes
// through the page's PlatformCalls, so the server decides who sees and changes what, with the person's own rights.
import type { PlatformCalls } from './platform'

export type ViewRow = Record<string, unknown> & { row_id?: unknown; updated_at?: unknown }

/** The parts of a Table's metadata a view reads. */
export interface ViewMeta {
  title_column?: string | null
  /** The columns this person may read, when that is not every column. */
  readable_columns?: string[] | null
  /** An outside source's Table, and its column for when a row last changed, if it has one. */
  data_source?: string | null
  external_modified?: string | null
  columns?: { column_name: string; column_type: string; label?: string | null; choices?: string | null; choice_labels?: Record<string, string> | null }[]
}

/** A Table's rows, and for each column asked about the rows this person may change in it. */
export interface ViewRows { data: ViewRow[]; writable?: Record<string, string[]> }

export const tablePath = (table: string) => `/api/table/${encodeURIComponent(table)}`
/** Where a view reads a Table's columns. */
export const viewMetaPath = (table: string) => `${tablePath(table)}:meta`

/** Whether the Table keeps when each row last changed: one of the platform's own does; an outside source's, only when it
 *  names a column for it. Asking for `updated_at` where there is none is refused. */
export const keepsChangeTime = (meta: ViewMeta | undefined) => !meta?.data_source || !!meta.external_modified

/** Whether this person may read a column: a list asking for one they may not is refused whole. */
export const readable = (meta: ViewMeta | undefined, column: string) => !meta?.readable_columns || meta.readable_columns.includes(column)

/** The columns of one type this person may read, in the Table's order. */
export const readableColumnsOf = (meta: ViewMeta | undefined, type: string) =>
  (meta?.columns ?? []).filter((column) => column.column_type === type && readable(meta, column.column_name))

/** The column a row is named by: the Table's title, when this person may read it. */
export function titleColumnOf(meta: ViewMeta | undefined): string {
  const named = meta?.title_column
  return named && readable(meta, named) ? named : 'row_id'
}

/** The list read a view makes: the fields it shows, the rows its filters keep, and which rows this person may change in
 *  the `changing` columns. `updated_at` comes with every row where the Table keeps it, so a save is as of what the view
 *  showed. */
export function viewRowsPath(table: string, meta: ViewMeta | undefined, { fields, changing, filters, orderBy, limit }: {
  fields: string[]; changing: string[]; filters?: unknown[]; orderBy: string; limit: number
}): string {
  const query = new URLSearchParams()
  if (filters?.length) query.set('filters', JSON.stringify(filters))
  query.set('fields', JSON.stringify([...new Set(['row_id', ...(keepsChangeTime(meta) ? ['updated_at'] : []), ...fields])]))
  query.set('writable', JSON.stringify(changing))
  query.set('order_by', orderBy)
  query.set('limit_page_length', String(limit))
  return `${tablePath(table)}?${query}`
}

/** The rows this person may change in `column`, as the server said. */
export const changeable = (rows: ViewRows | undefined, column: string) => new Set(rows?.writable?.[column] ?? [])

/**
 * Saves `changes` to one row through the ordinary save, as of the row the view showed: someone else's change since then
 * is refused, not overwritten. It reads first, because a save to a row deleted since the view read it would make it
 * again (#1702). Resolves to the words to show when it was refused, or null when it saved.
 */
export async function saveAsShown(calls: PlatformCalls, table: string, row: ViewRow, changes: Record<string, unknown>, failed: string): Promise<string | null> {
  const at = `${tablePath(table)}/${encodeURIComponent(String(row.row_id))}`
  try {
    await calls.get(at)
    // A Table that keeps no change time saves with none, as the Admin's form does.
    await calls.patch(at, { ...changes, ...(row.updated_at === undefined ? {} : { updated_at: row.updated_at }) })
    return null
  } catch (err) {
    // A refusal says why in the platform's words; anything else was not answered.
    return (err as { status?: number }).status ? (err as Error).message : failed
  }
}
