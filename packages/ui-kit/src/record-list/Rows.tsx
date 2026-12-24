// #1819: the list as lines: a table with its groups as bands, a column of cards beside the open record, or a phone's
// list of cards.
import { Fragment, useState, type MouseEvent, type ReactNode } from 'react'
import { cx } from '../cx'
import { EmptyState } from '../EmptyState'
import { SelectAllRows } from '../BulkBar'
import { ChevronDown, X } from '../icons'
import type { ListSort } from '../list-columns'
import { TABLE_CLASSES, cellClasses, headCellClasses, isNumberKind } from '../TableLook'
import { IconButton, Named, smallButtonClasses, type RangeSelection } from './parts'
import { ChoiceMenu, anchorOf } from './PickMenu'
import { nextListSort } from './rules'
import type { Anchor, ListRoom, RecordColumn, RecordGroup, RecordListPieces, RecordRow } from './types'

/** What a group is, and how many are in it. */
export function GroupTitle<R>({ group }: { group: RecordGroup<R> }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-semibold text-ink">
      {group.heading ?? group.title}
      <span className="font-normal text-ink-subtle" data-testid="count">{group.rows.length}</span>
    </span>
  )
}

export interface DrawnList<R extends RecordRow> {
  list: RecordListPieces<R>
  room: ListRoom
  groups: RecordGroup<R>[]
  open: string | null
  /** Unsaid where a row opens nothing: it is then no more than its words and links. */
  onOpen?: (e: MouseEvent, id: string) => void
}

/** Nothing to list, and why. */
function nothing<R extends RecordRow>(list: RecordListPieces<R>, searching: boolean): ReactNode {
  return searching ? <EmptyState title="Nothing matches" body="Try fewer words, or press Escape to see the whole list." /> : <EmptyState {...list.empty} />
}

/** Whether the list says that it is empty, in place of its groups. Groups that each have words for it say it themselves. */
const saysNothing = <R,>(groups: RecordGroup<R>[], searching: boolean) => !groups.some((g) => g.rows.length || (!searching && g.title && g.empty))

/** How the rows can be sorted and picked: the table's headings and the line above the cards offer the same. */
export interface RowsInHand { sort: ListSort | null; onSort: (sort: ListSort | null) => void; selection: RangeSelection }

const BOX = 'm-0 block size-4 cursor-pointer accent-[var(--color-action)]'
/** The box that picks a row, with Shift for every row since the last one. */
const PickBox = ({ id, name, selection }: { id: string; name: string; selection: RangeSelection }) =>
  <input type="checkbox" checked={selection.selected.has(id)} readOnly aria-label={`Select ${name}`} data-testid="pick" onClick={(e) => selection.toggle(id, e.shiftKey)} className={BOX} />
const PickAll = ({ selection }: { selection: RangeSelection }) =>
  <span className="flex [&_input]:m-0 [&_input]:block [&_input]:size-4 [&_input]:cursor-pointer [&_input]:accent-[var(--color-action)]"><SelectAllRows ids={selection.ids} selected={selection.selected} onSelect={selection.select} /></span>

/** Cards one under the other: narrow beside the open record, or a phone's lines, which are neither picked nor sorted. */
export function CardRows<R extends RecordRow>({ list, room, groups, open, onOpen, searching, ...inHand }: DrawnList<R> & { searching: boolean } & RowsInHand) {
  const narrow = room.layout === 'cards' && !room.phone, picks = narrow && Boolean(list.picked), { selection } = inHand, none = saysNothing(groups, searching)
  return (
    <div className={cx('min-h-0 flex-1 overflow-auto', !narrow && 'pb-6')} data-testid="cards">
      {none ? nothing(list, searching) : narrow && <CardsLine {...{ list, room, groups, ...inHand }} />}
      {groups.map((g) => (
        <section key={g.key} data-testid={g.testid ?? 'group'} aria-label={g.title || list.label}>
          {g.title && <div className="flex h-9 items-center bg-subtle px-3.5"><GroupTitle group={g} /></div>}
          {!g.rows.length && !searching && !none && g.empty}
          {g.rows.map((row) => {
            const id = row.row_id, here = open === id
            return (
              <div key={id} data-testid={list.rowTestid ?? 'row'} data-row={id} aria-current={here || undefined} onClick={onOpen && ((e) => onOpen(e, id))}
                className={room.layout === 'cards' ? cx('mx-1.5 flex min-h-[3.25rem] cursor-pointer gap-3 rounded-lg px-2.5 py-2 text-sm select-none', here || (picks && selection.selected.has(id)) ? 'bg-action-tint' : 'hover:bg-hover')
                  : cx('flex min-h-14 gap-3 border-b border-border px-3.5 py-2.5 text-[15px]', onOpen && 'cursor-pointer')}>
                {picks && <span className="shrink-0 pt-0.5"><PickBox id={id} name={list.nameOf(row)} selection={selection} /></span>}
                {list.card(row, room)}
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

/** What the table's headings do, for cards: every row's box and what they are sorted by, or what can be done to the
 *  picked ones in the same place, so the cards stay still. Without either there is no line. */
function CardsLine<R extends RecordRow>({ list, room, groups, sort, onSort, selection }: Pick<DrawnList<R>, 'list' | 'room' | 'groups'> & RowsInHand) {
  const [menu, setMenu] = useState<Anchor | null>(null)
  const picks = Boolean(list.picked), picked = picks && selection.selected.size > 0
  // Those the table has where it has the whole page. In a group every row says the same in its column.
  const whole: ListRoom = { ...room, layout: 'table', beside: false, width: 1600 }
  const sorts = list.columns.filter((c) => c.sort && c.name !== room.group && (c.shows?.(whole) ?? true)), by = list.columns.find((c) => c.sort && c.name === sort?.field)
  if (!picks && !sorts.length) return null
  const ways = [
    ...sorts.map((c) => ({ label: c.label, icon: c.icon, on: c === by, to: c === by ? sort : nextListSort(null, c.name, c.newestFirst) })),
    ...(sort && by ? [{ label: 'Reverse The Order', to: { ...sort, dir: sort.dir === 'asc' ? 'desc' as const : 'asc' as const } }, { label: 'The List\u2019s Own Order', to: null }] : []),
  ]
  // The menu is beside the line, not in it: what sticks is under the divider, and the menu has to be over that.
  return (<>
    <div className="sticky top-0 z-10 flex h-9 items-center gap-2.5 bg-surface px-4 text-[13px] text-ink-muted" data-testid="cards-line">
      {picks && <PickAll selection={selection} />}
      {picked ? <PickedBar list={list} groups={groups} selection={selection} />
        : sorts.length > 0 && <button type="button" className={smallButtonClasses('ml-auto max-w-full min-w-0 gap-1.5 !min-h-7 !px-2 !text-[13px]', 'quiet')} aria-haspopup="menu" data-testid="sort-by"
          aria-label={sort && by ? `Sorted by ${by.label}, ${sort.dir === 'asc' ? 'ascending' : 'descending'}` : 'Sort'} onClick={(e) => setMenu(anchorOf(e.currentTarget))}>
          {sort && by ? <><span className="truncate">{by.label}</span><span aria-hidden>{sort.dir === 'asc' ? '\u2191' : '\u2193'}</span></> : 'Sort'}<ChevronDown size={14} aria-hidden /></button>}
    </div>
    {menu && <ChoiceMenu anchor={menu} label="Sort by" width={208} options={ways} onClose={() => setMenu(null)} onPick={(_, i) => { setMenu(null); onSort(ways[i]!.to) }} />}
  </>)
}

const cell = (className?: string, kind?: RecordColumn<never>['kind']) =>
  // One line high. The table's own zebra is left out: the bands here are the groups.
  cellClasses({ density: 'compact', kind, className: cx('h-[2.375rem] !align-middle !py-0 text-sm group-even:bg-transparent', className) })
const head = (className?: string, kind?: RecordColumn<never>['kind']) => headCellClasses({ kind, className: cx('h-9 !py-0 !align-middle', className) })

export function TableRows<R extends RecordRow>({ list, room, groups, open, onOpen, searching, sort, onSort, selection }: DrawnList<R> & { searching: boolean } & RowsInHand) {
  const columns = list.columns.filter((c) => c.shows?.(room) ?? true), picks = Boolean(list.picked)
  const across = columns.length + (picks ? 1 : 0), empty = saysNothing(groups, searching)
  const picked = picks && selection.selected.size > 0
  // The first column keeps the list's own margin where there is no box to pick a row before it.
  const edge = (i: number) => !picks && i === 0 && '!pl-3.5'
  // Without groups there may be no row at all to hang the words on; a list of cards has no headings to show either.
  if (empty && !groups.length && !searching && room.layout === 'cards') return <div className="min-h-0 flex-1 overflow-auto">{nothing(list, searching)}</div>
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className={cx(TABLE_CLASSES, 'table-fixed')} data-testid="table">
        <colgroup>
          {picks && <col className="w-10" />}
          {columns.map((c) => <col key={c.name} style={{ width: typeof c.width === 'function' ? c.width(room) : c.width }} />)}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            {picks && <th className={head('!pr-0 !pl-3.5')}>
              <PickAll selection={selection} />
            </th>}
            {picked ? <th colSpan={columns.length} className={head('!pl-2 text-left')}><PickedBar list={list} groups={groups} selection={selection} /></th>
              : columns.map((c, i) => <Heading key={c.name} column={c} room={room} sort={sort} onSort={() => onSort(nextListSort(sort, c.name, c.newestFirst))} className={cx(edge(i))} />)}
          </tr>
        </thead>
        {empty ? <tbody data-testid={groups[0]?.testid}><tr><td colSpan={across}>{nothing(list, searching)}</td></tr></tbody> : groups.map((g) => (
          <tbody key={g.key} data-testid={g.testid ?? 'group'} aria-label={g.title || list.label}>
            {g.title && <tr><th colSpan={across} scope="colgroup" className="h-9 bg-subtle px-3.5 text-left align-middle"><GroupTitle group={g} /></th></tr>}
            {!g.rows.length && !searching && g.empty && <tr><td colSpan={across}>{g.empty}</td></tr>}
            {g.rows.map((row) => {
              const id = row.row_id, on = selection.selected.has(id), here = open === id
              return (
                <tr key={id} className={cx('group', onOpen && 'cursor-pointer select-none', here || on ? 'bg-action-tint' : onOpen && 'hover:bg-hover')} data-testid={list.rowTestid ?? 'row'} data-row={id} aria-current={here || undefined} onClick={onOpen && ((e) => onOpen(e, id))}>
                  {picks && <td className={cell('!pr-0 !pl-3.5')}><PickBox id={id} name={list.nameOf(row)} selection={selection} /></td>}
                  {columns.map((c, i) => <td key={c.name} className={cell(cx(c.bare ? '!px-0' : 'max-w-0', edge(i)), c.kind)}>{c.bare ? <span className="flex justify-center">{c.cell(row, room)}</span> : c.cell(row, room)}</td>)}
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
  )
}

function Heading<R>({ column, room, sort, onSort, className }: { column: RecordColumn<R>; room: ListRoom; sort: ListSort | null; onSort: () => void; className?: string }) {
  const { name, label, icon, kind, bare, small } = column
  if (bare) return <th className={head('!px-0')}><span className="sr-only">{label}</span></th>
  const right = isNumberKind(kind) && 'ml-auto'
  const on = sort?.field === name, few = small?.(room) ?? false
  const words = <Named icon={icon} className="!flex">{few ? undefined : label}{on && !few && <span aria-hidden> {sort.dir === 'asc' ? '↑' : '↓'}</span>}</Named>
  return (
    <th scope="col" aria-sort={on ? sort.dir === 'asc' ? 'ascending' : 'descending' : undefined} className={head(className, kind)}>
      {/* In a group every row says the same in its column: there is nothing to sort. */}
      {!column.sort || name === room.group ? <span title={label} className={cx('flex', right && 'justify-end')}>{words}{few && <span className="sr-only">{label}</span>}</span>
        : <button type="button" title={`Sort by ${label}`} aria-label={label} data-testid={`sort-${name}`} onClick={onSort}
          className={cx(right, 'flex max-w-full cursor-pointer items-center border-0 bg-transparent p-0 [font:inherit] hover:!text-ink focus-visible:outline-2 focus-visible:outline-focus', on ? 'text-ink' : 'text-inherit')}>{words}</button>}
    </th>
  )
}

/** What can be done to the picked rows, in the place of the headings: both are as tall, so the list stays still. What
 *  does not fit is scrolled to; the way out always shows. */
function PickedBar<R extends RecordRow>({ list, groups, selection }: { list: RecordListPieces<R>; groups: RecordGroup<R>[]; selection: RangeSelection }) {
  const rows = groups.flatMap((g) => g.rows).filter((row) => selection.selected.has(row.row_id))
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm" data-testid="selection-bar">
      <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
        <b className="mr-1 font-semibold whitespace-nowrap text-ink">{selection.selected.size} selected</b>
        <Fragment>{list.picked!({ rows, clear: selection.clear })}</Fragment>
      </div>
      <IconButton label="Clear the selection" testid="clear" onClick={selection.clear}><X size={16} aria-hidden /></IconButton>
    </div>
  )
}
