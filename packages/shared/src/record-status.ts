// #1650: what counts as finished, for the server (a finished record leaves the
// Starred list) and for the status chips (grey), so the two always agree.

const FINISHED = new Set(['closed', 'inactive', 'done', 'cancelled', 'canceled', 'completed', 'archived', 'retired', 'resolved', 'ended', 'disabled', 'expired'])

export const isFinishedWord = (value: string): boolean => FINISHED.has(value.trim().toLowerCase())

export interface RecordStatus {
  /** The status as the record holds it, or null when it has none. */
  status: string | null
  finished: boolean
}

const STATUS_NAMES = [/^status$/, /_status$/, /^state$/, /_state$/]

/**
 * A record's status, found from its columns so that no Table has to declare
 * one: a text or choice column named `status` or ending `_status`, else the
 * same for `state`. A ticked yes/no column named after a finished word (`done`,
 * `is_done`) finishes the record too. Pass only the columns the reader may read.
 */
export function recordStatus(columns: readonly { column_name: string; column_type: string }[], row: Record<string, unknown>): RecordStatus {
  const words = columns.filter((c) => c.column_type === 'Choice' || c.column_type === 'Data')
  const column = STATUS_NAMES.map((name) => words.find((c) => name.test(c.column_name))).find(Boolean)
  const status = column ? String(row[column.column_name] ?? '').trim() || null : null
  const ticked = columns.some((c) => c.column_type === 'Check' && row[c.column_name] === true
    && isFinishedWord(c.column_name.replace(/^is_/, '')))
  return { status, finished: ticked || (status !== null && isFinishedWord(status)) }
}
