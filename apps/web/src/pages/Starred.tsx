import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Card, ChevronDown, ChevronRight, EmptyState, GripVertical, PageHeader, ProblemPage, Star as StarIcon, cx, fmtCount } from '@featherbase/ui-kit'
import { Indicator } from '../components/Indicator'
import { RowStar } from '../components/RowStar'
import { StarredLink } from '../components/StarredLink'
import { useGoTo } from '../components/go-to'
import { tableLabel, useMeta } from '../lib/meta'
import { usePageTitle } from '../lib/page-title'
import { moved, starKey, useStarChange, useStars, useWaitingStars, type Star } from '../lib/stars'

// #1650: every record the person starred, from all Tables, in the order they choose. Finished ones step aside into
// a folded group; their place is kept for when they are reopened.

const ROW = 'grid grid-cols-[1.5rem_1.25rem_minmax(0,1fr)_10rem_9rem] items-center gap-3 rounded-lg px-2 py-2 text-sm'

export function Starred() {
  usePageTitle('Starred')
  const stars = useStars()
  const change = useStarChange()
  const waiting = useWaitingStars().length > 0
  const [finishedOpen, setFinishedOpen] = useState(false)
  if (stars.isPending) return <PageHeader title="Starred" status="Loading…" />
  if (!stars.data) return (
    <ProblemPage kind="failed" title="Your starred records couldn’t be loaded" body="The server didn’t answer. Try again in a moment."
      action={<Button onClick={() => void stars.refetch()}>Try Again</Button>} />
  )
  const toDo = stars.data.filter((s) => !s.finished)
  const finished = stars.data.filter((s) => s.finished)
  const Fold = finishedOpen ? ChevronDown : ChevronRight
  return (
    <div className="flex flex-col gap-4" data-testid="starred-page">
      <PageHeader title="Starred" count={toDo.length > 0 && fmtCount(toDo.length)}
        status={toDo.length > 1 ? 'Only you see this list. Drag a row to put the next thing to do first.' : 'Only you see this list.'} />
      {waiting && <p role="status" className="text-sm text-ink-muted">More starred records are still loading…</p>}
      {toDo.length > 0 ? <ToDo stars={toDo} onMove={change.move} /> : !waiting && (
        <EmptyState icon={StarIcon} title={finished.length ? 'Nothing Left To Do' : 'Nothing Starred'}
          body="Star a record on its page or on its row in a list, and it shows here." />
      )}
      {finished.length > 0 && (
        <Card className="px-0 py-2">
          <div className="flex items-center justify-between gap-2 px-2">
            <button type="button" aria-expanded={finishedOpen} onClick={() => setFinishedOpen(!finishedOpen)}
              className="flex items-center gap-2 rounded-control px-2 py-1 text-sm text-ink hover:text-action focus-visible:outline-2 focus-visible:outline-focus">
              <Fold aria-hidden size={16} className="text-ink-subtle" />
              Finished <span className="tabular-nums text-ink-subtle">{fmtCount(finished.length)}</span>
            </button>
            <Button onClick={change.clearFinished} title="Take your star off every finished record">Clear Stars</Button>
          </div>
          {finishedOpen && (
            <ul aria-label="Finished" className="mt-1">
              {finished.map((s) => <li key={starKey(s)} className={ROW}><span /><StarredRecord star={s} /></li>)}
            </ul>
          )}
        </Card>
      )}
    </div>
  )
}

/** The list the person puts in order: by dragging a row's handle, or with the arrow keys while it has the focus. */
function ToDo({ stars, onMove }: { stars: Star[]; onMove: (star: Star, above: Star | null) => void }) {
  // While a row is dragged the list shows the order a drop would make.
  const [drag, setDrag] = useState<{ star: Star; order: Star[] } | null>(null)
  const [said, setSaid] = useState('')
  const list = useRef<HTMLUListElement>(null)
  // A row moved by the keyboard keeps the focus, before the next key can arrive, so it can be moved again.
  const refocus = useRef<string | null>(null)
  useLayoutEffect(() => {
    if (!refocus.current) return
    list.current?.querySelector<HTMLElement>(`[data-star-key="${CSS.escape(refocus.current)}"] [data-handle]`)?.focus()
    refocus.current = null
  }, [stars])
  const shown = drag?.order ?? stars

  function step(star: Star, by: -1 | 1) {
    const at = stars.indexOf(star)
    const to = at + by
    if (to < 0 || to >= stars.length) return
    refocus.current = starKey(star)
    setSaid(`${star.title}: ${to + 1} of ${stars.length}`)
    onMove(star, by < 0 ? stars[to]! : stars[to + 1] ?? null)
  }
  function over(star: Star) {
    if (!drag || starKey(star) === starKey(drag.star)) return
    const from = drag.order.findIndex((s) => starKey(s) === starKey(drag.star))
    const to = drag.order.indexOf(star)
    setDrag({ ...drag, order: moved(drag.order, drag.star, from < to ? drag.order[to + 1] ?? null : star) })
  }
  function drop(drag: { star: Star; order: Star[] }) {
    // What it sits above, if anything, in a list. Read from each list by itself: the stars may have changed meanwhile.
    const above = (order: Star[]) => order[order.findIndex((s) => starKey(s) === starKey(drag.star)) + 1] ?? null
    const [was, now] = [above(stars), above(drag.order)]
    if ((was && starKey(was)) !== (now && starKey(now))) onMove(drag.star, now)
    setDrag(null)
  }
  // The row lands where the list shows it, wherever on the page it is let go: people overshoot the first and last row.
  // Escape, or letting go outside the page, leaves it where it was.
  useEffect(() => {
    if (!drag) return
    const allow = (e: DragEvent) => e.preventDefault()
    const land = (e: DragEvent) => { e.preventDefault(); drop(drag) }
    window.addEventListener('dragover', allow)
    window.addEventListener('drop', land)
    return () => { window.removeEventListener('dragover', allow); window.removeEventListener('drop', land) }
  })
  return (
    <>
      <ul ref={list} aria-label="Starred records">
        {shown.map((s) => (
          <li key={starKey(s)} data-star-key={starKey(s)} onDragEnter={() => over(s)}
            className={cx(ROW, drag && starKey(drag.star) === starKey(s) ? 'bg-action-tint' : 'hover:bg-subtle')}>
            <button type="button" data-handle draggable aria-label={`Move ${s.title}`} title="Drag, or press the up and down arrow keys"
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', s.title)
                const row = e.currentTarget.closest('li')
                if (row) e.dataTransfer.setDragImage(row, 16, row.offsetHeight / 2)
                setDrag({ star: s, order: stars })
              }}
              onDragEnd={() => setDrag(null)}
              onKeyDown={(e) => {
                if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                e.preventDefault()
                step(s, e.key === 'ArrowUp' ? -1 : 1)
              }}
              className="grid size-6 cursor-grab place-items-center rounded-control text-ink-subtle hover:text-ink focus-visible:outline-2 focus-visible:outline-focus">
              <GripVertical aria-hidden size={16} />
            </button>
            <StarredRecord star={s} />
          </li>
        ))}
      </ul>
      <p className="sr-only" role="status">{said}</p>
    </>
  )
}

/** The star, the record's link, its Table and its status: the same for a row to do and a finished one. */
function StarredRecord({ star }: { star: Star }) {
  const go = useGoTo()
  return (
    <>
      <RowStar table={star.table} rowId={star.row_id} name={star.title} />
      <StarredLink star={star} onNavigate={go} className="justify-self-start truncate" />
      <span className="truncate text-ink-muted" data-testid="star-table">{tableLabel(star.table, useMeta(star.table).data)}</span>
      <span data-testid="star-status">{star.status && <Indicator value={star.status} label={star.status} />}</span>
    </>
  )
}
