// #1276: a list's total: the exact sum of one column over every row the filters keep, from the server's scoped
// aggregate, never a sum of the page that happened to load. #1665: the UI kit's, for the Admin's list and a package's.
import type { ListFilter as Filter } from 'shared'
import { formatValue, type DisplaySettings } from './display-values'
import { fmtCount, fmtINR } from './format'
import { useSteadyRead } from './platform-reads'

/** A run time held in milliseconds (last_duration_ms): read as time ("1 min 5 s"), never summed. */
export const isDurationColumn = (col: { column_name: string; column_type: string }) =>
  ['Int', 'Float'].includes(col.column_type) && /_ms$/.test(col.column_name)

/** The one column a list totals under its rows (Σ): its first money column, else its first decimal one, else
 *  its first whole-number one. A run time is never added up. */
export function summableColumn<C extends { column_name: string; column_type: string }>(columns: C[]): C | undefined {
  const candidates = columns.filter((c) => !isDurationColumn(c))
  return ['Currency', 'Float', 'Int'].map((t) => candidates.find((c) => c.column_type === t)).find(Boolean)
}

export function ListTotal({ table, filters, column, settings, refreshedAt }: {
  table: string
  filters: Filter[]
  column: { column_name: string; label: string; column_type: string }
  settings: DisplaySettings
  /** When the list's rows last arrived, on a screen that keeps them itself: the total follows every refresh of them. */
  refreshedAt?: number
}) {
  const total = useSteadyRead<{ count: number; sum: string | null }>(
    `/api/table/${encodeURIComponent(table)}:aggregate?filters=${encodeURIComponent(JSON.stringify(filters))}&sum=${encodeURIComponent(column.column_name)}`,
    { topics: [`list:${table}`], about: `${table} ${column.column_name}`, refreshedAt })
  if (total.data?.sum == null) return null
  const sum = Number(total.data.sum)
  return (
    <span className="text-xs text-ink-muted" data-testid="list-sum">
      {/* A total answers "how big is this?": Indian grouping, the readable ₹ ladder for money (ADR 750). */}
      Σ {column.label}: {column.column_type !== 'Currency' ? fmtCount(sum, column.column_type === 'Int' ? 0 : settings.float_precision)
        : settings.currency === 'INR' ? fmtINR(sum) : formatValue('Currency', sum, settings)}
    </span>
  )
}
