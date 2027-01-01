// #1819: the list as lines: a table with its groups as bands, a column of cards beside the open record, or a phone's
// list of cards.
import type { MouseEvent, ReactNode } from 'react'
import { cx } from '../cx'
import { EmptyState } from '../EmptyState'
import { SelectAllRows } from '../BulkBar'
import type { ListSort } from '../list-columns'
import { TABLE_CLASSES, cellClasses, headCellClasses, isNumberKind } from '../TableLook'
import { Named, type RangeSelection } from './parts'
import { PickedBar, useMoreMenu } from './PickedBar'
import { GroupTotals, TotalRow, firstTotal, headingsOver, heldColumn, startsBlock } from './figures'
import { fullLabel, nextListSort } from './rules'
import { StarOf } from './stars'
import type { ListRoom, RecordColumn, RecordGroup, RecordListPieces, RecordRow } from './types'

/** How a row that was just added stands out: a green edge, and green while it is not the open one. Whoever listens hears it
 *  said. */
const ADDED_EDGE = 'shadow-[inset_3px_0_0_var(--color-positive)]'
export const addedClasses = (here: boolean) => cx(ADDED_EDGE, !here && '!bg-positive-tint')
export const JustAdded = () => <span className="sr-only">Just added</span>

/** What a group is, and how many are in it. `cut`: a long name ends in dots, for a place with something beside it. */
export function GroupTitle<R>({ group, cut }: { group: RecordGroup<R>; cut?: boolean }) {
  return (
    <span className={cx('min-w-0 items-center gap-2 text-[13px] font-semibold text-ink', cut ? 'flex' : 'inline-flex')}>
      {cut ? <span className="min-w-0 truncate" title={group.title}>{group.heading ?? group.title}</span> : group.heading ?? group.title}
      <span className="font-normal text-ink-subtle" data-testid="count">{group.rows.length}</span>
    </span>
  )
}

export interface DrawnList<R extends RecordRow> {
  list: RecordListPieces<R>
  room: ListRoom
  groups: RecordGroup<R>[]
  open: string | null
  /** The row just added, which stands out until the person goes on to another. */
  added?: string | null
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

/** Cards one under the other: narrow beside the open record, or a phone's lines, which are not picked. */
export function CardRows<R extends RecordRow>({ list, room, groups, open, added, onOpen, searching, ...inHand }: DrawnList<R> & { searching: boolean } & RowsInHand) {
  const narrow = room.layout === 'cards' && !room.phone, picks = narrow && Boolean(list.picked), { selection } = inHand, none = saysNothing(groups, searching)
  return (
    <div className={cx('min-h-0 flex-1 overflow-auto', !narrow && 'pb-6')} data-testid="cards">
      {none ? nothing(list, searching) : narrow && <CardsLine {...{ list, groups, selection }} />}
      {groups.map((g) => (
        <section key={g.key} data-testid={g.testid ?? 'group'} aria-label={g.title || list.label}>
          {g.title && <div className="flex h-9 items-center bg-subtle px-3.5"><GroupTitle group={g} /></div>}
          {!g.rows.length && !searching && !none && g.empty}
          {g.rows.map((row) => {
            const id = row.row_id, here = open === id
            return (
              <div key={id} data-testid={list.rowTestid ?? 'row'} data-row={id} aria-current={here || undefined} data-added={added === id || undefined} onClick={onOpen && ((e) => onOpen(e, id))}
                className={cx(added === id && addedClasses(here), room.layout === 'cards' ? cx('mx-1.5 flex min-h-[3.25rem] cursor-pointer gap-3 rounded-lg px-2.5 py-2 text-sm select-none', here || (picks && selection.selected.has(id)) ? 'bg-action-tint' : 'hover:bg-hover')
                  : cx('flex min-h-14 gap-3 border-b border-border px-3.5 py-2.5 text-[15px]', onOpen && 'cursor-pointer'))}>
                {added === id && <JustAdded />}{picks && <span className="shrink-0 pt-0.5"><PickBox id={id} name={list.nameOf(row)} selection={selection} /></span>}
                {list.card(row, room)}<StarOf list={list} row={row} className="flex h-6 shrink-0 items-center self-start" />
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}

/** What the table's headings do, for cards on a page that picks rows: every row's box, or what can be done to the picked
 *  ones in the same place, so the cards stay still. */
function CardsLine<R extends RecordRow>({ list, groups, selection }: Pick<DrawnList<R>, 'list' | 'groups'> & Pick<RowsInHand, 'selection'>) {
  const more = useMoreMenu()
  if (!list.picked) return null
  // The menu is beside the line, not in it: what sticks is under the divider, and the menu has to be over that.
  return (<>
    <div className="sticky top-0 z-10 flex h-9 items-center gap-2.5 bg-surface px-4 text-[13px] text-ink-muted" data-testid="cards-line">
      <PickAll selection={selection} />
      {selection.selected.size > 0 && <PickedBar list={list} groups={groups} selection={selection} onMore={more.onMore} />}
    </div>
    {more.menu}
  </>)
}

export const cell = (className?: string, kind?: RecordColumn<never>['kind'], close?: boolean) =>
  // One line high. The table's own zebra is left out: the bands here are the groups.
  cellClasses({ density: 'compact', kind, className: cx(close ? 'h-[1.875rem] text-[13px]' : 'h-[2.375rem] text-sm', '!align-middle !py-0 group-even:bg-transparent', className) })
const head = (className?: string, kind?: RecordColumn<never>['kind'], close?: boolean) => headCellClasses({ kind, className: cx(close ? 'h-7' : 'h-9', '!py-0 !align-middle', className) })

export function TableRows<R extends RecordRow>({ list, room, groups, open, added, onOpen, searching, sort, onSort, selection }: DrawnList<R> & { searching: boolean } & RowsInHand) {
  const columns = list.columns.filter((c) => c.shows?.(room) ?? true), picks = Boolean(list.picked), stars = Boolean(list.table)
  const across = columns.length + (picks ? 1 : 0) + (stars ? 1 : 0), empty = saysNothing(groups, searching)
  const picked = picks && selection.selected.size > 0, more = useMoreMenu(), close = list.closeRows
  const held = heldColumn(list, { columns, picks, stars, room }), over = headingsOver(columns), totals = firstTotal(columns), figures = held.on || over.length > 0 || Boolean(list.totalRow)
  // The first column keeps the list's own margin where there is no box to pick a row before it.
  const edge = (i: number) => !picks && !stars && i === 0 && '!pl-3.5'
  const tall = over.length && !picked ? 2 : undefined
  const heading = (c: RecordColumn<R>, i: number, rows?: number) => <Heading key={c.name} column={c} rows={rows} close={close} room={room} sort={sort} onSort={() => onSort(nextListSort(sort, c.name, c.newestFirst))} className={cx(edge(i), startsBlock(columns, i) && GAP, i === 0 && held.first)} />
  // Without groups there may be no row at all to hang the words on; a list of cards has no headings to show either.
  if (empty && !groups.length && !searching && room.layout === 'cards') return <div className="min-h-0 flex-1 overflow-auto">{nothing(list, searching)}</div>
  return (<>
    {/* What the arrows step to is not left under what sticks to the top or the bottom. */}
    <div className={cx('min-h-0 flex-1 overflow-auto', figures && cx(over.length ? 'scroll-pt-16' : 'scroll-pt-9', list.totalRow && 'scroll-pb-9'), held.scroller)} onScroll={held.onScroll}>
      <table className={cx(TABLE_CLASSES, 'table-fixed')} style={{ minWidth: held.least }} data-testid="table">
        <colgroup>
          {picks && <col className="w-10" />}
          {stars && <col className="w-8" />}
          {columns.map((c) => <col key={c.name} style={{ width: held.widthOf(c) }} />)}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            {picks && <th rowSpan={tall} className={head(cx('!pr-0 !pl-3.5', held.pick), undefined, close)}>
              <PickAll selection={selection} />
            </th>}
            {stars && <th rowSpan={tall} className={head(cx('!pr-0', picks ? '!pl-2' : '!pl-3.5', held.star), undefined, close)}><span className="sr-only">Starred</span></th>}
            {/* As tall as the headings it takes the place of, so the rows stay where they are. */}
            {picked ? <th colSpan={columns.length} className={head(cx('!pl-2 text-left', over.length > 0 && (close ? '!h-[3.25rem]' : '!h-16')), undefined, close)}>{held.inSight(<PickedBar list={list} groups={groups} selection={selection} onMore={more.onMore} />)}</th>
              : over.length ? over.map(({ words, columns: [first, ...rest], at }) => (words
                ? <th key={first.name} colSpan={rest.length + 1} scope="colgroup" data-testid="over" className={cx(close ? 'h-6' : 'h-7', 'truncate bg-subtle px-3 text-center align-middle text-[12.5px] font-semibold text-ink-muted', startsBlock(columns, at) && GAP)}>{words}</th>
                : [first, ...rest].map((c, i) => heading(c, at + i, 2))))
                : columns.map((c, i) => heading(c, i))}
          </tr>
          {over.length > 0 && !picked && <tr>{columns.map((c, i) => c.over && heading(c, i))}</tr>}
        </thead>
        {empty ? <tbody data-testid={groups[0]?.testid}><tr><td colSpan={across}>{nothing(list, searching)}</td></tr></tbody> : groups.map((g) => (
          <tbody key={g.key} data-testid={g.testid ?? 'group'} aria-label={g.title || list.label}>
            {g.title && (totals > 0 ? <GroupTotals {...{ group: g, columns, room, held, close, before: across - columns.length }} />
              : <tr><th colSpan={across} scope="colgroup" className={cx(close ? 'h-[1.875rem]' : 'h-9', 'bg-subtle px-3.5 text-left align-middle')}>{held.on ? <span className="sticky left-3.5 inline-flex"><GroupTitle group={g} /></span> : <GroupTitle group={g} />}</th></tr>)}
            {!g.rows.length && !searching && g.empty && <tr><td colSpan={across}>{g.empty}</td></tr>}
            {g.rows.map((row) => {
              const id = row.row_id, on = selection.selected.has(id), here = open === id, fill = held.on && (added === id && !here ? '!bg-positive-tint' : here || on ? '!bg-action-tint' : '!bg-surface')
              // A cell that stays has a fill of its own, over the row's: the first one has the row's edge too.
              const side = held.on && added === id && ADDED_EDGE
              return (
                <tr key={id} className={cx('group', onOpen && 'cursor-pointer select-none', here || on ? 'bg-action-tint' : onOpen && 'hover:bg-hover', added === id && addedClasses(here))} data-added={added === id || undefined} data-testid={list.rowTestid ?? 'row'} data-row={id} aria-current={here || undefined} onClick={onOpen && ((e) => onOpen(e, id))}>
                  {picks && <td className={cell(cx('!pr-0 !pl-3.5', held.pick, fill, side), undefined, close)}><PickBox id={id} name={list.nameOf(row)} selection={selection} /></td>}
                  {stars && <td className={cell(cx('!pr-0', picks ? '!pl-2' : '!pl-3.5', held.star, fill, !picks && side), undefined, close)}><StarOf list={list} row={row} className="flex" /></td>}
                  {columns.map((c, i) => <td key={c.name} className={cell(cx(c.bare ? '!px-0' : 'max-w-0', edge(i), startsBlock(columns, i) && '!pl-6', i === 0 && cx(held.first, fill, !picks && !stars && side)), c.kind, close)}>{c.bare ? <span className="flex justify-center">{c.cell(row, room)}</span> : c.cell(row, room)}{added === id && i === columns.length - 1 && <JustAdded />}</td>)}
                </tr>
              )
            })}
          </tbody>
        ))}
        {list.totalRow && !empty && <TotalRow {...{ words: list.totalRow, groups, columns, room, held, close, before: across - columns.length }} />}
      </table>
    </div>
    {more.menu}
  </>)
}

/** Columns under one heading are a block of their own, set apart by a gap in the page's colour, never by a line. */
const GAP = '!border-l-[0.75rem] !border-solid !border-transparent bg-clip-padding'

function Heading<R>({ column, rows, close, room, sort, onSort, className }: { column: RecordColumn<R>; /** How many rows of headings it takes. */ rows?: number; close?: boolean; room: ListRoom; sort: ListSort | null; onSort: () => void; className?: string }) {
  const { name, label, icon, kind, bare, small } = column
  if (bare) return <th rowSpan={rows} className={head(cx('!px-0', className), undefined, close)}><span className="sr-only">{label}</span></th>
  const right = isNumberKind(kind) && 'ml-auto'
  const on = sort?.field === name, few = small?.(room) ?? false
  const words = <Named icon={icon} className="!flex">{few ? undefined : label}{on && !few && <span aria-hidden> {sort.dir === 'asc' ? '↑' : '↓'}</span>}</Named>
  return (
    <th scope="col" rowSpan={rows} aria-sort={on ? sort.dir === 'asc' ? 'ascending' : 'descending' : undefined} className={head(className, kind, close)}>
      {/* In a group every row says the same in its column: there is nothing to sort. */}
      {!column.sort || name === room.group ? <span title={label} className={cx('flex', right && 'justify-end')}>{words}{few && <span className="sr-only">{label}</span>}</span>
        : <button type="button" title={`Sort by ${fullLabel(column)}`} aria-label={fullLabel(column)} data-testid={`sort-${name}`} onClick={onSort}
          className={cx(right, 'flex max-w-full cursor-pointer items-center border-0 bg-transparent p-0 [font:inherit] hover:!text-ink focus-visible:outline-2 focus-visible:outline-focus', on ? 'text-ink' : 'text-inherit')}>{words}</button>}
    </th>
  )
}
