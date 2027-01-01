// #1819: one list with all its pieces: the line above it, its rows as a table, a board or cards, and the open record
// beside it or on the whole page. RecordList.tsx is what a page places.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import type { RecordLayout } from 'shared'
import { cx } from '../cx'
import { EmptyState } from '../EmptyState'
import { X } from '../icons'
import { useRecordOpened } from '../record-opened'
import { useMediaQuery } from '../useMediaQuery'
import { AddingToList } from './AddBox'
import { Header } from './Header'
import { Lanes } from './Lanes'
import { useOpening, type Opening } from './opening'
import { IconButton, useListKeys, useRangeSelection, useWidth } from './parts'
import { RecordPanel } from './RecordPanel'
import { CardRows, TableRows } from './Rows'
import { noGroups } from './groupings'
import { NO_GROUPS, TWO_CLICKS, nextToOpen, offeredLayouts, saysAll, sortRows, stepFrom } from './rules'
import { sortables } from './SortMenu'
import { useAdded } from './added'
import { useListStars } from './stars'
import type { ListAt, ListPlace, ListRoom, RecordAt, RecordGrouping, RecordListPieces, RecordRow } from './types'

const PLAIN = noGroups<never>()

/** What the list remembers while it is on the page: its rows as last drawn, the record last seen open, the last click,
 *  for the second of two, and its picked rows, for when an open record leaves the whole page again. */
interface Memory { picked?: { scope: string; settled: unknown; ids: ReadonlySet<string> }; ids: string[]; seen: string | null; click: { id: string; at: number }; turned: string | null }

export function OneList<R extends RecordRow>({ list: given }: { list: RecordListPieces<R> }) {
  const groupings = (given.groupings?.length ? given.groupings : [PLAIN]) as RecordGrouping<R>[]
  // What draws the open record. None: nothing here opens, and Cards, which are for the record beside them, are not offered.
  const draw = given.record ?? (given.table ? (row: R, at: RecordAt) => <RecordPanel table={given.table!} row={row.row_id} at={at} /> : false)
  const layouts = offeredLayouts(given.layouts, groupings.map((g) => g.name)).filter((layout) => draw || layout !== 'cards'), box = useRef<HTMLDivElement>(null)
  // The platform's own right side knows by itself whether a comment is half-written.
  const writing = given.writing ?? (given.record ? undefined : () => [...box.current?.querySelectorAll<HTMLTextAreaElement>('[data-testid=record-panel] textarea') ?? []].some((field) => field.value.trim()))
  const columns = given.fixedOrder ? given.columns.map((column) => ({ ...column, sort: undefined })) : given.columns
  const list = { ...given, columns, groupings, layouts, writing }
  const phone = useMediaQuery('(width < 48rem)')
  const [own, setOwn] = useState<ListPlace>({ open: null, full: false, layout: null, group: null })
  const asked = list.place ?? own, place = draw ? asked : { ...asked, open: null, full: false }
  // Kept here: a record on the whole page and back leaves the search as it was.
  const [words, setWords] = useState<string | null>(null)
  const move = (to: Partial<ListPlace>, replace = false) => { if (list.onMove) list.onMove(to, replace); else setOwn((now) => ({ ...now, ...to })) }
  const opening = useOpening({
    name: list.name, table: list.table, start: list.start, besideFor: list.besideFor, layouts, groups: groupings.map((g) => g.name),
    link: { ...(place.layout ? { layout: place.layout } : {}), ...(place.group ? { group: place.group } : {}) },
  })
  const memory = useRef<Memory>({ ids: [], seen: null, click: { id: '', at: 0 }, turned: null })
  const all = useMemo(() => (typeof list.rows === 'function' ? list.rows(false) : list.rows), [given.rows])
  const row = place.open ? all.find((r) => r.row_id === place.open) ?? list.find?.(place.open) : undefined
  useEffect(() => { if (row) memory.current.seen = row.row_id })
  /** The record the list opened by itself: nobody has asked for it until they click it or give it the page. */
  const [unasked, setUnasked] = useState<string | null>(null)
  // Not while it has stepped aside for a list inside it, which shares its address: that one's record is the one opened.
  // Under the Table its name links to, so that a click on the name and the row it is in are one visit.
  useRecordOpened(row && draw && !list.instead && !list.aside && (place.full || unasked !== row.row_id) ? { table: list.table ?? list.starTable, row: row.row_id, name: list.nameOf(row), here: list.addressed ?? Boolean(given.place) } : null)

  const cards = opening.now.layout === 'cards', something = Boolean(place.open) || Boolean(list.instead)
  /** Whether a list opens with a record is only for where one fits beside it: a phone says nothing about that. */
  const keepBeside = (on: boolean) => { if (!phone && opening.now.beside !== on) opening.setBeside(on) }
  const at = { full: false, phone, setFull: (full: boolean) => move({ full }), close() {
    // Closed, the list stops opening with a record until one is clicked again.
    keepBeside(false)
    move({ open: null, full: false })
  } }
  /** The first of two clicks may bring the record up right under the pointer, turn the table into cards, or move another
   *  row there: the second is still for the row the first was on, not for what is there by then. */
  function second(e: MouseEvent) {
    const { click, turned } = memory.current
    if (e.detail < 2 || !place.open || click.id !== place.open || Date.now() - click.at > TWO_CLICKS) return
    const on = (e.target as Element).closest<HTMLElement>('[data-beside],[data-row]')
    if (turned !== place.open && (!on || on.dataset.row === place.open)) return
    e.preventDefault(); e.stopPropagation()
    click.id = ''
    move({ open: place.open, full: true })
  }

  const record = row && draw && draw(row, at)
  if (row && phone && !list.instead) return <Beside phone label={list.recordLabel}><div key={row.row_id} className="contents">{record}</div></Beside>
  if (row && draw && place.full && !list.instead) return <FullPage key={row.row_id} label={list.recordLabel} onLeave={() => move({ full: false })}>{draw(row, { ...at, full: true })}</FullPage>
  const show = (id: string) => { setWords(null); keepBeside(true); move({ open: id, full: false }) }
  const instead = typeof list.instead === 'function' ? list.instead(show) : list.instead
  const beside = something && !phone && (instead || record || <Missing list={list} onClose={at.close} />)
  const share = cards ? opening.now.cardsWidth : opening.now.width
  return (
    <div ref={box} className="flex min-h-0 min-w-0 flex-1" onClickCapture={second}>
      {!(list.aside && row) && <ListPane opens={Boolean(draw)} {...{ list, all, opening, place, row, move, setUnasked, memory, phone, words, setWords, keepBeside, onClose: at.close }} style={cards && beside && share ? { width: `${100 - share}%` } : undefined} />}
      {beside && !(list.aside && row) && <Divider label={cards ? 'Width of the cards' : 'Width of the open record'} now={share} within={cards ? [40, 82] : [28, 70]}
        onChange={cards ? opening.setCardsWidth : opening.setWidth} />}
      {beside && <Beside cards={cards} label={list.recordLabel} style={share && !cards ? { width: `${share}%` } : undefined}><div key={list.instead ? '' : place.open} className="contents">{beside}</div></Beside>}
    </div>
  )
}

const Missing = <R extends RecordRow>({ list, onClose }: { list: RecordListPieces<R>; onClose: () => void }) => <>
  <div className="flex justify-end px-3.5 pt-2"><IconButton label="Close" testid="close" onClick={onClose}><X size={17} aria-hidden /></IconButton></div>
  <EmptyState {...list.missing ?? { title: 'This record is not here', body: 'It was archived or deleted, or the link is wrong.' }} /></>

/** The open record's place: beside the list; next to the cards all that they leave; on a phone, the page. */
function Beside({ phone, cards, label = 'Record', style, children }: { phone?: boolean; cards?: boolean; label?: string; style?: { width: string }; children: ReactNode }) {
  return <section aria-label={label} data-testid={cards ? 'beside-cards' : 'beside'} data-beside="" style={style}
    className={cx('flex min-h-0 flex-col bg-surface', phone || cards ? 'min-w-0 flex-1' : 'min-w-[24rem] shrink-0 border-l border-border', !phone && !cards && !style && 'w-[45%]')}>{children}</section>
}

function FullPage({ label = 'Record', onLeave, children }: { label?: string; onLeave: () => void; children: ReactNode }) {
  useListKeys((key) => { if (key !== 'Escape') return false; onLeave(); return true })
  // Its width is asked for by [container-type:inline-size], not by Tailwind's own class for it: a name label inside has
  // that class too, and a page's own would win.
  return <section aria-label={label} data-testid="full-page" className="[container-type:inline-size] flex min-h-0 min-w-0 flex-1 flex-col bg-surface">{children}</section>
}

/** The line between the list and the open record: dragged, or moved with the arrow keys. Two clicks put it back. */
function Divider({ label, now, within: [least, most], onChange }: { label: string; now?: number; within: [number, number]; onChange: (share: number | null) => void }) {
  const line = useRef<HTMLDivElement>(null), dragging = useRef(false)
  const to = (share: number) => onChange(Math.round(Math.max(least, Math.min(most, share)) * 10) / 10)
  const shareAt = (x: number) => { const { right, width } = line.current!.parentElement!.getBoundingClientRect(); return width ? ((right - x) / width) * 100 : least }
  const isNow = () => now ?? shareAt(line.current!.getBoundingClientRect().left)
  function key(e: KeyboardEvent) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    to(isNow() + (e.key === 'ArrowLeft' ? 2 : -2))
  }
  return (
    <div ref={line} role="separator" aria-orientation="vertical" aria-label={label} aria-valuemin={least} aria-valuemax={most} aria-valuenow={now ? Math.round(now) : undefined} tabIndex={0} title="Drag to resize. Two clicks for the usual width"
      data-testid="divider" className="group/divider relative z-20 w-0 shrink-0 outline-none" onKeyDown={key} onDoubleClick={() => onChange(null)}>
      <div className="absolute inset-y-0 -left-1 w-2 cursor-col-resize touch-none"
        onPointerDown={(e) => { if (e.button) return; dragging.current = true; e.currentTarget.setPointerCapture?.(e.pointerId); e.preventDefault() }}
        onPointerMove={(e) => { if (dragging.current) to(shareAt(e.clientX)) }}
        onPointerUp={() => { dragging.current = false }} onPointerCancel={() => { dragging.current = false }}>
        <div className="mx-auto h-full w-0.5 group-hover/divider:bg-focus group-focus-visible/divider:bg-focus" />
      </div>
    </div>
  )
}

interface PaneProps<R extends RecordRow> {
  list: RecordListPieces<R> & { groupings: RecordGrouping<R>[]; layouts: readonly RecordLayout[] }
  /** Its rows, before any search. */ all: R[]
  /** Whether a row opens its record. */ opens: boolean
  opening: Opening; place: ListPlace; /** The open record, while it is here. */ row?: R; move: (to: Partial<ListPlace>, replace?: boolean) => void
  setUnasked: (id: string | null) => void
  memory: { current: Memory }; phone: boolean; words: string | null; setWords: (words: string | null) => void; onClose: () => void; keepBeside: (on: boolean) => void; style?: { width: string }
}
function ListPane<R extends RecordRow>({ list, all, opens, opening, place, row, move, setUnasked, memory, phone, words, setWords, onClose, keepBeside, style }: PaneProps<R>) {
  const { groupings, layouts, instead } = list, { layout, group, sort } = opening.now, { open } = place
  const area = useRef<HTMLElement>(null), width = useWidth(area)
  const added = useAdded(all.map((r) => r.row_id), open)
  const seeking = (words ?? '').trim()

  const board = layout === 'board' && !phone, cards = layout === 'cards', beside = !phone && Boolean(open || instead)
  const grouping = groupings.find((g) => g.name === group) ?? groupings[0]!
  const by = sortables(list.columns, all), sorts = by.find((each) => each.name === sort?.field)?.sort
  const stars = useListStars<R>(list, opening), settled = opening.settled && stars.settled
  const sorted = (rows: R[]) => stars.order(sort && sorts ? sortRows(rows, sort.dir, sorts) : rows)
  const groupsOf = (rows: R[]) => grouping.groups(rows, { board })
  const rowsNow = typeof list.rows === 'function' ? list.rows(Boolean(seeking)) : list.rows
  const groups = groupsOf(sorted(seeking && list.search ? rowsNow.filter((r) => saysAll(seeking, list.search!(r))) : rowsNow))
  const shown = groups.flatMap((g) => g.rows), ids = shown.map((r) => r.row_id)
  // What a search hides has not left the list.
  const whole = seeking ? groupsOf(sorted(typeof list.rows === 'function' ? list.rows(false) : list.rows)).flatMap((g) => g.rows.map((r) => r.row_id)) : ids
  const scope = `${list.name}:${group}`, selection = useRangeSelection(scope, board ? [] : ids, list.settled), before = useRef(memory.current.picked)
  useEffect(() => { if (before.current?.scope === scope && before.current.settled === list.settled) selection.select(before.current.ids) }, [])
  useEffect(() => { memory.current.picked = { scope, settled: list.settled, ids: selection.selected } })

  const byItself = (to: Partial<ListPlace>, replace: boolean) => { setUnasked(to.open ?? null); move(to, replace) }

  // A list opens with its first record beside it, until somebody closes that. A board keeps its room for the columns.
  useEffect(() => { if (opens && settled && !phone && opening.now.beside && !board && list.opensFirst !== false && !open && !instead && ids[0]) byItself({ open: ids[0] }, true) }, [settled])
  // Once the open record has left the list (archived, moved, given away) the one after it opens, or none, where the page
  // says so. Neither is a step for Back, which would bring up a record that is gone.
  const key = whole.join(), closes = list.whenGone === 'close', gone = useRef<string | null>(null)
  useLayoutEffect(() => {
    const was = memory.current
    if (open && !(row && list.writing?.()) && !whole.includes(open) && (was.ids.includes(open) || (!row && was.seen === open))) {
      if (closes) gone.current = open
      byItself({ open: phone || closes ? null : nextToOpen(was.ids, whole, open), full: false }, true)
    }
    was.ids = whole
  }, [key, open])
  // The button that was pressed went with the record: the keyboard goes on from the list, unless it is somewhere already.
  useEffect(() => {
    if (!gone.current || gone.current === open) return
    gone.current = null
    if (!open && document.activeElement === document.body) area.current?.focus({ preventScroll: true })
  }, [open])

  // What was just added is brought into sight, and opened where this list opens its records beside it. The keyboard stays in
  // the box, ready for the next one; and a record being written in stays open.
  useEffect(() => {
    if (!added.id || !ids.includes(added.id)) return
    if (opens && !phone && !instead && (open || (opening.now.beside && !board)) && open !== added.id && !(row && list.writing?.())) byItself({ open: added.id, full: false }, Boolean(open))
    const id = added.id
    requestAnimationFrame(() => area.current?.querySelector(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView?.({ block: 'nearest' }))
  }, [added.id, ids.includes(added.id ?? '')])

  useListKeys((pressed) => {
    if (pressed === '/' && list.search) {
      setWords(words ?? '')
      requestAnimationFrame(() => area.current?.querySelector<HTMLElement>('[data-testid=search-box]')?.focus())
      return true
    }
    if (!open || instead) return false
    if (pressed === 'Escape') { onClose(); return true }
    if (pressed === 'Enter' && [document.body, area.current].includes(document.activeElement as HTMLElement)) { move({ full: true }); return true }
    const to = pressed === 'ArrowDown' || pressed === 'ArrowUp' ? stepFrom(ids, open, pressed === 'ArrowDown' ? 1 : -1) : null
    if (!to) return false
    byItself({ open: to }, true)
    requestAnimationFrame(() => area.current?.querySelector('[data-row][aria-current]')?.scrollIntoView?.({ block: 'nearest' }))
    return true
  })
  /** A click shows the record beside the list; two clicks, or Enter on the open one, give it the whole page. */
  function onOpen(e: MouseEvent, id: string) {
    if (e.metaKey || e.ctrlKey || (e.target as Element).closest('button,input,textarea,[data-elsewhere]')) return
    const was = memory.current, now = Date.now(), twice = was.click.id === id && now - was.click.at < TWO_CLICKS
    was.click = { id: twice ? '' : id, at: now }
    was.turned = cards && !open ? id : null
    setUnasked(null)
    keepBeside(true)
    if (twice || phone || (e.detail === 0 && open === id)) move({ open: id, full: true })
    else if (open !== id || instead) move({ open: id, full: false }, Boolean(open))
  }

  // `short`: the open record leaves the list little room, so words that have an icon go. `thin`: what a list is for, its
  // names, keeps the room, and the box that adds a row gets a line of its own.
  const addedNow = (id?: string) => { setWords(null); added.now(id) }
  const sortable = Boolean(by.length || stars.choice), busy = Boolean(list.search || groupings.length > 1 || layouts.length > 1 || sortable), room: ListRoom = { width, beside, phone, layout, group }
  const at: ListAt = { room, short: busy && width < (list.back ? 760 : 660) + (sortable ? 150 : 0), thin: busy && !phone && width < 440, added: addedNow, toDefault: opening.chosen ? opening.toDefault : undefined }
  /** Keeps the choice for this person. The address says only what is out of the ordinary, so that a link to it shows the same. */
  function reshape(to: { layout?: RecordLayout; group?: string }) {
    if (to.layout) opening.setLayout(to.layout)
    if (to.group) opening.setGroup(to.group)
    const next = { layout, group: opening.now.chosenGroup, ...to }, { ordinary } = opening
    // Cards are for looking through the records one after the other: the first is there at once.
    const first = to.layout === 'cards' && !open && ids[0] ? { open: ids[0] } : {}
    // Opened by the list, not by the person: it is in nobody's Recently Opened for that.
    ;(first.open ? byItself : move)({ layout: next.layout === ordinary.layout ? null : next.layout, group: next.group === ordinary.chosenGroup ? null : next.group, ...first }, true)
  }
  const drawn = { list, room, groups, open: instead ? null : open, added: added.id, onOpen: opens ? onOpen : undefined }, inHand = { sort, onSort: opening.setSort, selection }, narrow = cards && beside
  return (
    <section ref={area} tabIndex={closes ? -1 : undefined} aria-label={list.label} data-testid={list.testid ?? 'record-list'} style={style}
      className={cx('flex min-h-0 flex-col bg-surface', closes && 'outline-none', narrow ? cx('shrink-0 border-r border-border', !style && 'w-80') : 'min-w-0 flex-1')}>
      <AddingToList value={{ added: addedNow, ...(list.search && { search: (typed) => setWords(typed) }) }}><Header list={list} at={at} groupings={groupings.filter((g) => !board || g.name !== NO_GROUPS)} group={group} words={words} onWords={setWords} sorting={{ by, rows: all, sort, onSort: opening.setSort, starred: stars.choice }} onEntered={added.expect}
        onLayout={(to) => reshape({ layout: to })} onGroup={(to) => reshape({ group: to })} /></AddingToList>
      {board && !(seeking && !ids.length) ? <Lanes {...drawn} grouping={grouping} />
        : phone || narrow ? <CardRows {...drawn} {...inHand} searching={Boolean(seeking)} />
          : <TableRows {...drawn} {...inHand} searching={Boolean(seeking)} />}
    </section>
  )
}
