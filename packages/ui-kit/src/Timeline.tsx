// UI-022: a Table's rows on a timeline, a bar from each row's start to its end, the same in the Admin and on any
// app's page (#1663). It reads and saves through the page's PlatformCalls (platform.ts), and asks the list read
// which rows this person may change on their end column, with their own rights (table-views.ts).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Writes } from './LookOnly'
import { RecordLink } from './RecordLink'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { changeable, readableColumnsOf, saveAsShown, tablePath, titleColumnOf, viewMetaPath, viewRowsPath, type ViewMeta, type ViewRow, type ViewRows } from './table-views'

const DAY_MS = 86_400_000
/** Pixels per day. */
const DAY_W = 40

/** A 'YYYY-MM-DD' (or a datetime) as a whole day since the epoch, in UTC, so the bars' sums ignore time zones. */
function dayNum(value: unknown): number | null {
  if (!value) return null
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return null
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}
const fromDayNum = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10)

type Bar = { row: ViewRow; id: string; s: number; e: number }

/**
 * A Table's rows as bars from `startColumn` to `endColumn` (else the Table's first two Date columns this person can
 * read); a row without both dates is not drawn. `filters` narrow the rows, in the list read's own form. Dragging a bar's
 * right edge saves its new end, through the ordinary save as of what the timeline showed; a bar the person may not
 * change has no edge to drag, and a refused change goes back with the server's words. A row's name opens its record
 * where this page opens records (RecordPagesProvider), or through `onOpen`. `title` and `actions` sit above the bars.
 */
export function Timeline({
  table, startColumn, endColumn, filters, title, actions, onOpen,
}: {
  table: string
  startColumn?: string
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
  // The bar being stretched, and the end it shows meanwhile.
  const [resize, setResize] = useState<{ bar: Bar; end: number } | null>(null)
  const held = useRef<AbortController | null>(null)
  useEffect(() => () => held.current?.abort(), [])

  const dates = readableColumnsOf(meta.data, 'Date').map((column) => column.column_name)
  // A column the page names is used only where this person can read it, never quietly swapped for another; one it
  // leaves out is the first other Date column, so a bar never starts and ends on the same one.
  const named = (column: string | undefined) => (column && dates.includes(column) ? column : undefined)
  const startField = startColumn ? named(startColumn) : dates.find((column) => column !== endColumn)
  const endField = endColumn ? named(endColumn) : dates.find((column) => column !== startField)
  const titleColumn = titleColumnOf(meta.data)
  // The Table's own path is the topic: a change here redraws every view and list of it in this window.
  const rows = usePlatformRead<ViewRows>(
    startField && endField
      ? viewRowsPath(table, meta.data, { fields: [startField, endField, titleColumn], changing: [endField], filters, orderBy: startField, limit: 1000 })
      : null,
    { topics: [tablePath(table)] },
  )

  if (meta.loading && !meta.data) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.error) return <p role="alert" className="text-sm text-negative">This Table could not be read.</p>
  if (!startField || !endField || startField === endField)
    return <p className="text-sm text-ink-muted" data-testid="gantt-no-dates">This Table needs two Date columns (start and end) for a timeline.</p>

  const movable = changeable(rows.data, endField)
  const bars = (rows.data?.data ?? []).flatMap((row): Bar[] => {
    const s = dayNum(row[startField])
    let e = dayNum(row[endField])
    if (s == null || e == null) return []
    if (e < s) e = s
    // A bar being stretched shows the end it is stretched to.
    if (resize && resize.bar.row.row_id === row.row_id) e = Math.max(s, resize.end)
    return [{ row, id: String(row.row_id), s, e }]
  })

  // A day of room on each side of the bars.
  const today = Math.round(Date.now() / DAY_MS)
  const rangeStart = (bars.length ? Math.min(...bars.map((b) => b.s)) : today) - 1
  const rangeEnd = (bars.length ? Math.max(...bars.map((b) => b.e)) : today) + 1
  const totalDays = rangeEnd - rangeStart + 1
  const days = Array.from({ length: totalDays }, (_, i) => rangeStart + i)

  async function stretch(bar: Bar, end: number) {
    if (end === bar.e) return
    setError(null)
    const refused = await saveAsShown(calls, table, bar.row, { [endField!]: fromDayNum(end) }, 'Resize failed')
    if (refused) setError(refused)
    // Read the rows again either way, the words staying on screen: after a refusal, a row changed elsewhere shows where
    // it really is, with the change time a second try needs, and a deleted one goes.
    await changed(tablePath(table))
  }

  /** The bar's end follows the pointer until it lets go. On the window: the pointer may leave the view meanwhile. */
  function hold(e: React.PointerEvent, bar: Bar) {
    if (e.button) return
    e.preventDefault()
    held.current?.abort()
    const { signal } = (held.current = new AbortController())
    const startX = e.clientX
    let end = bar.e
    const letGo = () => { held.current?.abort(); setResize(null) }
    window.addEventListener('pointermove', (move) => {
      end = bar.e + Math.round((move.clientX - startX) / DAY_W)
      setResize({ bar, end })
    }, { signal })
    window.addEventListener('pointerup', () => { letGo(); void stretch(bar, Math.max(end, bar.s)) }, { signal })
    window.addEventListener('pointercancel', letGo, { signal })
  }

  return (
    <div data-testid="gantt-view">
      <div className="mb-4 flex items-center justify-between">
        <div>{title}</div>
        {actions}
      </div>

      {(error || rows.error) && (
        <p className="mb-3 text-sm text-negative" data-testid="gantt-error" role="alert">{error ?? 'The rows could not be read.'}</p>
      )}

      {bars.length === 0 ? (
        <p className="text-sm text-ink-subtle" data-testid="gantt-empty">No rows with both dates set.</p>
      ) : (
        // Stretching a bar changes the row: while View as only looks, the server marks no bar changeable.
        <Writes>
        <div className="overflow-x-auto rounded-lg border border-border">
          <div style={{ width: totalDays * DAY_W + 200 }}>
            <div className="flex border-b border-border bg-subtle">
              <div className="shrink-0 px-2 py-1 text-xs font-medium text-ink-muted" style={{ width: 200 }}>Task</div>
              {days.map((d) => (
                <div key={d} className="shrink-0 border-l border-border py-1 text-center text-xs text-ink-subtle" style={{ width: DAY_W }}>
                  {fromDayNum(d).slice(5)}
                </div>
              ))}
            </div>
            {bars.map((bar) => {
              const span = bar.e - bar.s + 1
              const mayChange = movable.has(bar.id)
              return (
                <div key={bar.id} className="flex items-center border-b border-border" data-testid={`gantt-row-${bar.id}`}>
                  <div className="shrink-0 truncate px-2 py-1 text-xs text-ink" style={{ width: 200 }}>
                    <RecordLink table={table} rowId={bar.id} name={String(bar.row[titleColumn] ?? bar.id)} onNavigate={onOpen} className="hover:underline" />
                  </div>
                  <div className="relative py-1.5" style={{ width: totalDays * DAY_W, height: 28 }}>
                    <div
                      data-testid={`gantt-bar-${bar.id}`}
                      data-start={fromDayNum(bar.s)}
                      data-end={fromDayNum(bar.e)}
                      data-days={span}
                      data-movable={String(mayChange)}
                      className="absolute top-1.5 flex h-4 items-center rounded bg-action"
                      style={{ left: (bar.s - rangeStart) * DAY_W, width: span * DAY_W }}
                    >
                      <span className="sr-only">{span} days</span>
                      {mayChange && (
                        <div
                          data-testid={`gantt-resize-${bar.id}`}
                          onPointerDown={(e) => hold(e, bar)}
                          className="absolute right-0 top-0 h-4 w-2 cursor-ew-resize rounded-r bg-scrim/35"
                        />
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
        </Writes>
      )}
    </div>
  )
}
