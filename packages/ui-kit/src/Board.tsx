// UI-020: a Table's rows as a board, one column per choice, the same in the Admin and on any package's page (#1663).
// It reads and saves through the page's PlatformCalls (platform.ts): the Admin's api there, the kit's page client on
// a package's page. Which cards may move is the server's to say: the list read answers `writable` for the grouping
// column, row by row, with the person's own rights.
import { useState, type ReactNode } from 'react'
import { choiceLabel } from 'shared'
import { fmtCount } from './format'
import { Writes } from './LookOnly'
import { RecordLink } from './RecordLink'
import { pillClasses } from './StatusPill'
import { cx } from './cx'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'

type Row = Record<string, unknown> & { row_id?: unknown }
/** The parts of a Table's metadata a board reads. */
interface BoardMeta {
  title_column?: string | null
  /** The columns this person may read, when that is not every column. */
  readable_columns?: string[] | null
  /** An outside source's Table, and its column for when a row last changed, if it has one. */
  data_source?: string | null
  external_modified?: string | null
  columns?: { column_name: string; column_type: string; label?: string | null; choices?: string | null; choice_labels?: Record<string, string> | null }[]
}

const tablePath = (table: string) => `/api/table/${encodeURIComponent(table)}`
/** Where a board reads a Table's choices. */
export const boardMetaPath = (table: string) => `${tablePath(table)}:meta`

/** Whether the Table keeps when each row last changed: one of the platform's own does; an outside source's, only when it
 *  names a column for it. Asking for `updated_at` where there is none is refused. */
const keepsChangeTime = (meta: BoardMeta | undefined) => !meta?.data_source || !!meta.external_modified

/** Whether this person may read a column: a list asking for one they may not is refused whole. */
const readable = (meta: BoardMeta | undefined, column: string) => !meta?.readable_columns || meta.readable_columns.includes(column)

/** The Choice columns a board may group by, in the Table's order: those this person may read. */
export const boardChoices = (meta: BoardMeta | undefined) =>
  (meta?.columns ?? []).filter((column) => column.column_type === 'Choice' && readable(meta, column.column_name))
/** A Choice column a board may group by. */
export type BoardChoice = ReturnType<typeof boardChoices>[number]

/** One card being dragged, and the column it started in. */
type Dragging = { row: Row; from: string }

/**
 * A Table's rows as a board. `groupBy` names the Choice column the columns follow (else the Table's first);
 * `filters` narrow the rows, in the list read's own form (`[["stage", "=", "Open"]]`). Dropping a card in another
 * column saves the row with that choice, through the ordinary save; a card the person may not change can't be
 * picked up, and a refused move stays where it was with the server's words. A card opens its record where this page
 * opens records (RecordPagesProvider), or through `onOpen` on a single-page screen. `title` and `actions` sit above
 * the columns (the Admin's heading and switches; `actions` may be drawn from the choices the board read and the one
 * it groups by, so a switch arrives with the columns); `translate` turns a choice's words into the reader's language.
 */
export function Board({
  table, groupBy, filters, title, actions, translate, onOpen,
}: {
  table: string
  groupBy?: string
  filters?: unknown[]
  title?: ReactNode
  actions?: ReactNode | ((choices: BoardChoice[], groupedBy: string) => ReactNode)
  translate?: (text: string) => string
  onOpen?: (href: string) => void
}) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const meta = usePlatformRead<BoardMeta>(boardMetaPath(table))
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<Dragging | null>(null)

  const choices = boardChoices(meta.data)
  const field = groupBy && choices.some((column) => column.column_name === groupBy) ? groupBy : choices[0]?.column_name
  const named = meta.data?.title_column
  const titleColumn = named && readable(meta.data, named) ? named : 'row_id'

  const query = new URLSearchParams()
  if (field) {
    if (filters?.length) query.set('filters', JSON.stringify(filters))
    query.set('fields', JSON.stringify([...new Set(['row_id', ...(keepsChangeTime(meta.data) ? ['updated_at'] : []), field, titleColumn])]))
    query.set('writable', JSON.stringify([field]))
    query.set('order_by', 'updated_at desc')
    query.set('limit_page_length', '500')
  }
  // The Table's own path is the topic: a move here redraws every board and list of it in this window.
  const rows = usePlatformRead<{ data: Row[]; writable?: Record<string, string[]> }>(field ? `${tablePath(table)}?${query}` : null, { topics: [tablePath(table)] })

  if (meta.loading && !meta.data) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.error) return <p role="alert" className="text-sm text-negative">This Table could not be read.</p>
  if (!field)
    return <p className="text-sm text-ink-muted" data-testid="kanban-no-select">This Table has no Choice column to group by.</p>

  const grouping = choices.find((column) => column.column_name === field)!
  const options = (grouping.choices ?? '').split('\n').map((option) => option.trim()).filter(Boolean)
  const data = rows.data?.data ?? []
  const movable = new Set(rows.data?.writable?.[field] ?? [])
  const byColumn = new Map<string, Row[]>(options.map((option) => [option, []]))
  for (const row of data) {
    // A row whose value is not one of the choices still shows, in a column of its own.
    const key = String(row[field] ?? '')
    if (!byColumn.has(key)) byColumn.set(key, [])
    byColumn.get(key)!.push(row)
  }

  async function move(row: Row, from: string, to: string) {
    if (from === to) return
    setError(null)
    try {
      const at = `${tablePath(table)}/${encodeURIComponent(String(row.row_id))}`
      // Read first: a row deleted since the board read it is refused here, where a save would make it again.
      await calls.get(at)
      // The ordinary save, as of the row the board showed: someone else's change since then is refused, not overwritten.
      // A Table that keeps no change time saves with none, as the Admin's form does.
      await calls.patch(at, { [field!]: to, ...(row.updated_at === undefined ? {} : { updated_at: row.updated_at }) })
      await changed(tablePath(table))
    } catch (err) {
      // A refusal says why in the platform's words; anything else was not answered.
      setError((err as { status?: number }).status ? (err as Error).message : 'Move failed')
      // Read the rows again, the words staying on screen: a row changed elsewhere shows where it really is, with the
      // change time a second try needs, and a deleted one goes.
      await changed(tablePath(table))
    }
  }

  function drop(e: React.PointerEvent) {
    if (!dragging) return
    const landed = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-column]')
    const to = landed?.getAttribute('data-column')
    const card = dragging
    setDragging(null)
    // Only a choice takes a card: the column for rows with no value, or with one no longer offered, takes none.
    if (to && options.includes(to)) void move(card.row, card.from, to)
  }

  return (
    <div data-testid="kanban-view" onPointerUp={drop}>
      <div className="mb-4 flex items-center justify-between">
        <div>
          {title}
          <span className="text-xs text-ink-muted" data-testid="kanban-total">
            {fmtCount(data.length)} cards
          </span>
        </div>
        {actions && <div className="flex items-center gap-2">{typeof actions === 'function' ? actions(choices, field) : actions}</div>}
      </div>

      {(error || rows.error) && (
        <p className="mb-3 text-sm text-negative" data-testid="kanban-error" role="alert">
          {error ?? 'The rows could not be read.'}
        </p>
      )}

      {/* Moving a card changes the row: while View as only looks, the server marks no card movable. */}
      <Writes>
      <div className="flex gap-4 overflow-x-auto pb-4">
        {[...byColumn.keys()].map((column) => (
          <div
            key={column || '(empty)'}
            data-column={column}
            data-testid={`kanban-column-${column || 'empty'}`}
            className="flex w-64 shrink-0 flex-col rounded-lg border border-border bg-subtle p-2"
          >
            <div className="mb-2 flex items-center justify-between px-1 text-sm font-medium text-ink">
              <span>{column ? choiceLabel(column, grouping.choice_labels, translate) : '(none)'}</span>
              <span className={pillClasses('bg-canvas text-ink-muted')} data-testid={`kanban-count-${column || 'empty'}`}>
                {fmtCount(byColumn.get(column)!.length)}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              {byColumn.get(column)!.map((row) => {
                const id = String(row.row_id)
                const mayMove = movable.has(id)
                return (
                  <div
                    key={id}
                    data-testid="kanban-card"
                    data-card={id}
                    data-movable={String(mayMove)}
                    onPointerDown={mayMove ? () => setDragging({ row, from: column }) : undefined}
                    className={cx(
                      'rounded-md border border-border bg-surface p-2 text-sm shadow-sm',
                      mayMove && 'cursor-grab',
                      dragging?.row.row_id === row.row_id && 'opacity-50',
                    )}
                  >
                    {/* A press on the title opens the record; it does not pick the card up. */}
                    <span onPointerDown={(e) => e.stopPropagation()}>
                      <RecordLink table={table} rowId={id} name={String(row[titleColumn] ?? id)} onNavigate={onOpen} className="text-action hover:underline" />
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      </Writes>
    </div>
  )
}
