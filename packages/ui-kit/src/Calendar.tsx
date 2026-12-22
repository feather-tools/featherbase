// UI-021: a Table's rows on a month calendar, the same in the Admin and on any package's page (#1663). It reads and
// saves through the page's PlatformCalls (platform.ts), and asks the list read which rows this person may change on
// their date column, with their own rights (table-views.ts).
import { useState, type ReactNode } from 'react'
import { buttonClasses } from './Button'
import { fmtMonthYear } from './format'
import { Writes } from './LookOnly'
import { RecordLink } from './RecordLink'
import { cx } from './cx'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { changeable, readableColumnsOf, saveAsShown, tablePath, titleColumnOf, viewMetaPath, viewRowsPath, type ViewMeta, type ViewRow, type ViewRows } from './table-views'

/** A day as the API writes a Date: YYYY-MM-DD, in the reader's own calendar. */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/**
 * A Table's rows on a month calendar, each on the day of `dateColumn` (else the Table's first Date column this person
 * can read). `filters` narrow the rows, in the list read's own form. Dragging an event to another day saves the row with
 * that date, through the ordinary save as of what the calendar showed, and its end (`endColumn`, else the next Date
 * column it can read, as the timeline's) as many days later, in the same save (#1710); an event the person may not change can't be
 * picked up, and a refused move stays on its day with the server's words. An event opens its record where this page
 * opens records (RecordPagesProvider), or through `onOpen` on a single-page screen. `title` and `actions` sit above
 * the month (the Admin's heading and its way back to the list).
 */
export function Calendar({
  table, dateColumn, endColumn, filters, title, actions, onOpen,
}: {
  table: string
  dateColumn?: string
  /** Where an event ends, moved with its start so it keeps its length. */
  endColumn?: string
  filters?: unknown[]
  title?: ReactNode
  actions?: ReactNode
  onOpen?: (href: string) => void
}) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const meta = usePlatformRead<ViewMeta>(viewMetaPath(table))
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<{ row: ViewRow; from: string } | null>(null)
  // The month shown, as its first day; this month to begin with.
  const [view, setView] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1))

  const dates = readableColumnsOf(meta.data, 'Date')
  // A column the page names is followed only where this person can read it: never quietly another one.
  const field = dateColumn ? (dates.some((column) => column.column_name === dateColumn) ? dateColumn : undefined) : dates[0]?.column_name
  // The end, as the timeline finds it: the column named, where this person can read it, else the next Date column.
  const endField = endColumn
    ? (dates.some((column) => column.column_name === endColumn) && endColumn !== field ? endColumn : undefined)
    : dates.find((column) => column.column_name !== field)?.column_name
  const titleColumn = titleColumnOf(meta.data)
  // The Table's own path is the topic: a move here redraws every view and list of it in this window.
  const rows = usePlatformRead<ViewRows>(
    field ? viewRowsPath(table, meta.data, { fields: [field, ...(endField ? [endField] : []), titleColumn], changing: [field], filters, orderBy: field, limit: 1000 }) : null,
    { topics: [tablePath(table)] },
  )

  if (meta.loading && !meta.data) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.error) return <p role="alert" className="text-sm text-negative">This Table could not be read.</p>
  if (!field)
    return <p className="text-sm text-ink-muted" data-testid="calendar-no-date">This Table has no Date column.</p>

  // Six weeks, from the Sunday on or before the first.
  const gridStart = new Date(view)
  gridStart.setDate(1 - view.getDay())
  const cells = Array.from({ length: 42 }, (_, i) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i))

  const byDate = new Map<string, ViewRow[]>()
  for (const row of rows.data?.data ?? []) {
    const value = row[field]
    if (!value) continue
    const key = String(value).slice(0, 10)
    byDate.set(key, [...(byDate.get(key) ?? []), row])
  }
  const movable = changeable(rows.data, field)

  async function move(row: ViewRow, from: string, to: string) {
    if (from === to) return
    setError(null)
    // The end moves by as many days, so the event keeps its length; both in one save, so a refusal leaves both.
    const days = daysBetween(from, to)
    const end = endField ? row[endField] : null
    const changes = { [field!]: shiftDays(String(row[field!]), days), ...(endField && end ? { [endField]: shiftDays(String(end), days) } : {}) }
    const refused = await saveAsShown(calls, table, row, changes, 'Move failed')
    if (refused) setError(refused)
    // Read the rows again either way, the words staying on screen: after a refusal, a row changed elsewhere shows where
    // it really is, with the change time a second try needs, and a deleted one goes.
    await changed(tablePath(table))
  }

  function drop(e: React.PointerEvent) {
    if (!dragging) return
    const to = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-date]')?.getAttribute('data-date')
    const event = dragging
    setDragging(null)
    if (to) void move(event.row, event.from, to)
  }

  const shiftMonth = (delta: number) => setView(new Date(view.getFullYear(), view.getMonth() + delta, 1))

  return (
    <div data-testid="calendar-view" onPointerUp={drop}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {title}
          <div className="flex items-center gap-1">
            <button onClick={() => shiftMonth(-1)} className={buttonClasses()} data-testid="cal-prev" aria-label="Previous month">‹</button>
            <span className="min-w-40 text-center text-sm font-medium" data-testid="cal-month">{fmtMonthYear(view)}</span>
            <button onClick={() => shiftMonth(1)} className={buttonClasses()} data-testid="cal-next" aria-label="Next month">›</button>
          </div>
        </div>
        {actions}
      </div>

      {(error || rows.error) && (
        <p className="mb-3 text-sm text-negative" data-testid="calendar-error" role="alert">{error ?? 'The rows could not be read.'}</p>
      )}

      {/* Moving an event changes the row: while View as only looks, the server marks no event movable. */}
      <Writes>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-lg border border-border bg-border">
        {WEEKDAYS.map((weekday) => (
          <div key={weekday} className="bg-subtle px-2 py-1 text-center text-xs font-medium text-ink-muted">{weekday}</div>
        ))}
        {cells.map((d) => {
          const key = ymd(d)
          return (
            <div key={key} data-date={key} data-testid={`cal-cell-${key}`} className={cx('min-h-24 bg-surface p-1', d.getMonth() !== view.getMonth() && 'opacity-50')}>
              <div className="mb-1 text-right text-xs text-ink-subtle">{d.getDate()}</div>
              <div className="flex flex-col gap-1">
                {(byDate.get(key) ?? []).map((row) => {
                  const id = String(row.row_id)
                  const mayMove = movable.has(id)
                  return (
                    <div
                      key={id}
                      data-testid="cal-event"
                      data-event={id}
                      data-movable={String(mayMove)}
                      onPointerDown={mayMove ? () => setDragging({ row, from: key }) : undefined}
                      className={cx('truncate rounded bg-action-tint px-1 py-0.5 text-xs text-action', mayMove && 'cursor-grab', dragging?.row.row_id === row.row_id && 'opacity-50')}
                    >
                      {/* A press on the name opens the record; it does not pick the event up. */}
                      <span onPointerDown={(e) => e.stopPropagation()}>
                        <RecordLink table={table} rowId={id} name={String(row[titleColumn] ?? id)} onNavigate={onOpen} className="hover:underline" />
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
      </Writes>
    </div>
  )
}

/** Whole days from one YYYY-MM-DD to another, counted on the calendar, never across a clock change. */
function daysBetween(from: string, to: string): number {
  const at = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)))
  return Math.round((at(to) - at(from)) / 86_400_000)
}

/** A date moved by whole days, keeping any time of day after it. */
function shiftDays(value: string, days: number): string {
  const moved = new Date(Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)) + days))
  return moved.toISOString().slice(0, 10) + value.slice(10)
}
