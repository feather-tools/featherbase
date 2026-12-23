// What a page reads and saves with (ADR 0034). The same names work in a page saved at run time and in an app's page
// built from a folder, so a page moves from one to the other unchanged.
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Button, dataColumns, metaPath, pageCalls, platformChanged, usePlatformRead, useToast, type ListTableMeta } from '@featherbase/ui-kit'

export type PageRow = Record<string, unknown>
/** One condition on a Table's rows: ['status', '!=', 'Done']. */
export type RowCondition = readonly [column: string, operator: string, value: unknown]
export interface RowsAsked {
  where?: readonly RowCondition[]
  /** The columns to read; without it, all the Table's own. */
  columns?: readonly string[]
  /** "due_on desc", or a column's name for ascending. */
  sort?: string
  /** At most 500. */
  limit?: number
}

const at = (table: string, row?: string) => `/api/table/${encodeURIComponent(table)}${row === undefined ? '' : `/${encodeURIComponent(row)}`}`
const EMPTY: PageRow[] = []

/** Rows of a Table, read again when they change, here or anywhere. `total` is how many there are, beyond `limit`. */
export function useRows(table: string, { where, columns, sort, limit = 500 }: RowsAsked = {}): { rows: PageRow[]; total: number; loading: boolean; error: Error | undefined; refresh: () => Promise<void> } {
  const meta = usePlatformRead<ListTableMeta>(columns ? null : metaPath(table))
  const wanted = columns ?? (meta.data ? dataColumns(meta.data).map((column) => column.column_name) : null)
  const query = new URLSearchParams({ limit_page_length: String(limit) })
  if (where?.length) query.set('filters', JSON.stringify(where))
  if (wanted) query.set('fields', JSON.stringify([...new Set(['row_id', 'updated_at', ...wanted])]))
  if (sort) query.set('order_by', /\s(asc|desc)$/.test(sort) ? sort : `${sort} asc`)
  const read = usePlatformRead<{ data: PageRow[]; total: number }>(wanted ? `${at(table)}?${query}` : null, { topics: [`list:${table}`], live: { table } })
  const error = read.error ?? meta.error
  return { rows: read.data?.data ?? EMPTY, total: read.data?.total ?? 0, loading: read.data === undefined && !error, error, refresh: read.refresh }
}

/** One row, with its sub-table rows, kept current. */
export function useRow(table: string, row: string | null | undefined): { row: PageRow | undefined; loading: boolean; error: Error | undefined } {
  const read = usePlatformRead<PageRow>(row ? at(table, row) : null, { topics: [`list:${table}`], live: row ? { table, row } : undefined })
  return { row: read.data, loading: !!row && read.data === undefined && !read.error, error: read.error }
}

/** Adds a row, through every rule of its Table. Throws what the server refused. */
export async function createRow(table: string, values: PageRow): Promise<PageRow> {
  const made = await pageCalls.post<PageRow>(at(table), values)
  void platformChanged(pageCalls, `list:${table}`)
  return made
}

/** Saves `values` to a row. `row` is the row as it was read, so a change made meanwhile is never overwritten. */
export async function saveRow(table: string, row: PageRow, values: PageRow): Promise<PageRow> {
  try {
    return await pageCalls.patch<PageRow>(at(table, String(row.row_id)), { ...values, updated_at: row.updated_at })
  } finally {
    // Refused or not, the rows are read again: a refusal often means someone else changed the row.
    void platformChanged(pageCalls, `list:${table}`)
  }
}

/** What a refusal said, its fields first. */
const refusalOf = (error: unknown): string => {
  const { message, fields } = error as { message?: string; fields?: Record<string, string> }
  return fields && Object.keys(fields).length ? Object.values(fields).join('. ') : message ?? String(error)
}

/** A button on a row. With `set` it saves those values to the row and says so; with `onPress` the click is the page's. */
export function RowButton({ table, row, set, onPress, primary, disabled, children }: {
  table: string
  row: PageRow
  set?: PageRow
  onPress?: (row: PageRow) => void | Promise<void>
  primary?: boolean
  disabled?: boolean
  children: ReactNode
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const press = async () => {
    setBusy(true)
    try {
      if (set) { await saveRow(table, row, set); toast({ tone: 'positive', message: 'Saved' }) }
      else await onPress?.(row)
    } catch (error) {
      toast({ tone: 'negative', message: refusalOf(error) })
    } finally {
      setBusy(false)
    }
  }
  return <Button variant={primary ? 'primary' : 'secondary'} disabled={busy || disabled} onClick={() => void press()}>{children}</Button>
}

/** The person looking: their id, as a person column holds it, and their name. Null while it is read. */
export function useMe(): { id: string; name: string } | null {
  const { data } = usePlatformRead<{ row_id: string; full_name?: string | null }>('/api/whoami')
  return data ? { id: data.row_id, name: data.full_name || data.row_id } : null
}

const PARAM_CHANGED = 'featherbase-page-param'
const hearAddress = (changed: () => void) => {
  window.addEventListener('popstate', changed)
  window.addEventListener(PARAM_CHANGED, changed)
  return () => { window.removeEventListener('popstate', changed); window.removeEventListener(PARAM_CHANGED, changed) }
}

/** A choice the page keeps in its address, so a reload or a shared link opens it the same. */
export function usePageParam(name: string): [string | null, (value: string | null) => void] {
  const value = useSyncExternalStore(hearAddress, () => new URLSearchParams(location.search).get(name))
  const set = (next: string | null) => {
    const search = new URLSearchParams(location.search)
    if (next === null || next === '') search.delete(name); else search.set(name, next)
    history.replaceState(history.state, '', `${location.pathname}${search.size ? `?${search}` : ''}${location.hash}`)
    window.dispatchEvent(new Event(PARAM_CHANGED))
  }
  return [value, set]
}

/** One of an installed app's own actions: runAction('tickets/close', { ticket }). */
export const runAction = (action: string, payload: PageRow = {}) => pageCalls.post<PageRow>(`/api/app_actions/${action}`, { idempotencyKey: crypto.randomUUID(), payload })
/** One of an installed app's own reads: readFrom('tickets/queue'). */
export const readFrom = (read: string, payload: PageRow = {}) => pageCalls.post<PageRow>(`/api/app_reads/${read}`, payload)

/** Runs `heard` when a Table's rows change, here or anywhere: for a page that keeps its own data. */
export function useRowsChanged(table: string, heard: () => void): void {
  useEffect(() => pageCalls.listen?.([`list:${table}`], (event) => {
    if (event.channel === `list:${table}` || event.event === 'reconnected') heard()
  }), [table]) // eslint-disable-line react-hooks/exhaustive-deps
}
