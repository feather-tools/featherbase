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
import { changeable, readableColumnsOf, saveAsShown, tablePath, titleColumnOf, viewMetaPath, viewRowsPath, type ViewMeta, type ViewRow, type ViewRows } from './table-views'

type Row = ViewRow

/** Where a board reads a Table's choices. */
export const boardMetaPath = viewMetaPath

/** The Choice columns a board may group by, in the Table's order: those this person may read. */
export const boardChoices = (meta: ViewMeta | undefined) => readableColumnsOf(meta, 'Choice')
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
  const meta = usePlatformRead<ViewMeta>(boardMetaPath(table))
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState<Dragging | null>(null)

  const choices = boardChoices(meta.data)
  const field = groupBy && choices.some((column) => column.column_name === groupBy) ? groupBy : choices[0]?.column_name
  const titleColumn = titleColumnOf(meta.data)

  // The Table's own path is the topic: a move here redraws every board and list of it in this window.
  const rows = usePlatformRead<ViewRows>(
    field ? viewRowsPath(table, meta.data, { fields: [field, titleColumn], changing: [field], filters, orderBy: 'updated_at desc', limit: 500 }) : null,
    { topics: [tablePath(table)] },
  )

  if (meta.loading && !meta.data) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.error) return <p role="alert" className="text-sm text-negative">This Table could not be read.</p>
  if (!field)
    return <p className="text-sm text-ink-muted" data-testid="kanban-no-select">This Table has no Choice column to group by.</p>

  const grouping = choices.find((column) => column.column_name === field)!
  const options = (grouping.choices ?? '').split('\n').map((option) => option.trim()).filter(Boolean)
  const data = rows.data?.data ?? []
  const movable = changeable(rows.data, field)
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
    const refused = await saveAsShown(calls, table, row, { [field!]: to }, 'Move failed')
    if (refused) setError(refused)
    // Read the rows again either way, the words staying on screen: after a refusal, a row changed elsewhere shows where
    // it really is, with the change time a second try needs, and a deleted one goes.
    await changed(tablePath(table))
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
