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
import { nextListSort } from './rules'
import { StarOf } from './stars'
import type { ListRoom, RecordColumn, RecordGroup, RecordListPieces, RecordRow } from './types'

/** How a row that was just added stands out: a green edge, and green while it is not the open one. Whoever listens hears it
 *  said. */
export const addedClasses = (here: boolean) => cx('shadow-[inset_3px_0_0_var(--color-positive)]', !here && '!bg-positive-tint')
export const JustAdded = () => <span className="sr-only">Just added</span>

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

const cell = (className?: string, kind?: RecordColumn<never>['kind']) =>
  // One line high. The table's own zebra is left out: the bands here are the groups.
  cellClasses({ density: 'compact', kind, className: cx('h-[2.375rem] !align-middle !py-0 text-sm group-even:bg-transparent', className) })
/** Which ends of the band of headings a cell is: those are round. `joined`: a group's band is right under it. */
interface Ends { first?: boolean; last?: boolean; joined: boolean }
const head = (className?: string, kind?: RecordColumn<never>['kind'], ends?: Ends) => headCellClasses({ ...ends, kind, className: cx('h-9 !py-0 !align-middle', className) })

export function TableRows<R extends RecordRow>({ list, room, groups, open, added, onOpen, searching, sort, onSort, selection }: DrawnList<R> & { searching: boolean } & RowsInHand) {
  const columns = list.columns.filter((c) => c.shows?.(room) ?? true), picks = Boolean(list.picked), stars = Boolean(list.table)
  const across = columns.length + (picks ? 1 : 0) + (stars ? 1 : 0), empty = saysNothing(groups, searching)
  const picked = picks && selection.selected.size > 0, more = useMoreMenu()
  const joined = !empty && Boolean(groups[0]?.title)
  // The first column keeps the list's own margin where there is no box to pick a row before it.
  const edge = (i: number) => !picks && !stars && i === 0 && '!pl-3.5'
  // Without groups there may be no row at all to hang the words on; a list of cards has no headings to show either.
  if (empty && !groups.length && !searching && room.layout === 'cards') return <div className="min-h-0 flex-1 overflow-auto">{nothing(list, searching)}</div>
  return (<>
    <div className="min-h-0 flex-1 overflow-auto">
      <table className={cx(TABLE_CLASSES, 'table-fixed')} data-testid="table">
        <colgroup>
          {picks && <col className="w-10" />}
          {stars && <col className="w-8" />}
          {columns.map((c) => <col key={c.name} style={{ width: typeof c.width === 'function' ? c.width(room) : c.width }} />)}
        </colgroup>
        <thead className="sticky top-0 z-10 bg-surface">
          <tr>
            {picks && <th className={head('!pr-0 !pl-3.5', undefined, { first: true, joined })}>
              <PickAll selection={selection} />
            </th>}
            {stars && <th className={head(cx('!pr-0', picks ? '!pl-2' : '!pl-3.5'), undefined, { first: !picks, joined })}><span className="sr-only">Starred</span></th>}
            {picked ? <th colSpan={columns.length} className={head('!pl-2 text-left', undefined, { last: true, joined })}><PickedBar list={list} groups={groups} selection={selection} onMore={more.onMore} /></th>
              : columns.map((c, i) => <Heading key={c.name} column={c} room={room} sort={sort} onSort={() => onSort(nextListSort(sort, c.name, c.newestFirst))} className={cx(edge(i))} ends={{ first: !picks && !stars && i === 0, last: i === columns.length - 1, joined }} />)}
          </tr>
        </thead>
        {empty ? <tbody data-testid={groups[0]?.testid}><tr><td colSpan={across}>{nothing(list, searching)}</td></tr></tbody> : groups.map((g) => (
          <tbody key={g.key} data-testid={g.testid ?? 'group'} aria-label={g.title || list.label}>
            {g.title && <tr><th colSpan={across} scope="colgroup" className="h-9 bg-subtle px-3.5 text-left align-middle"><GroupTitle group={g} /></th></tr>}
            {!g.rows.length && !searching && g.empty && <tr><td colSpan={across}>{g.empty}</td></tr>}
            {g.rows.map((row) => {
              const id = row.row_id, on = selection.selected.has(id), here = open === id
              return (
                <tr key={id} className={cx('group', onOpen && 'cursor-pointer select-none', here || on ? 'bg-action-tint' : onOpen && 'hover:bg-hover', added === id && addedClasses(here))} data-added={added === id || undefined} data-testid={list.rowTestid ?? 'row'} data-row={id} aria-current={here || undefined} onClick={onOpen && ((e) => onOpen(e, id))}>
                  {picks && <td className={cell('!pr-0 !pl-3.5')}><PickBox id={id} name={list.nameOf(row)} selection={selection} /></td>}
                  {stars && <td className={cell(cx('!pr-0', picks ? '!pl-2' : '!pl-3.5'))}><StarOf list={list} row={row} className="flex" /></td>}
                  {columns.map((c, i) => <td key={c.name} className={cell(cx(c.bare ? '!px-0' : 'max-w-0', edge(i)), c.kind)}>{c.bare ? <span className="flex justify-center">{c.cell(row, room)}</span> : c.cell(row, room)}{added === id && i === columns.length - 1 && <JustAdded />}</td>)}
                </tr>
              )
            })}
          </tbody>
        ))}
      </table>
    </div>
    {more.menu}
  </>)
}

function Heading<R>({ column, room, sort, onSort, className, ends }: { column: RecordColumn<R>; room: ListRoom; sort: ListSort | null; onSort: () => void; className?: string; ends: Ends }) {
  const { name, label, icon, kind, bare, small } = column
  if (bare) return <th className={head('!px-0', undefined, ends)}><span className="sr-only">{label}</span></th>
  const right = isNumberKind(kind) && 'ml-auto'
  const on = sort?.field === name, few = small?.(room) ?? false
  const words = <Named icon={icon} className="!flex">{few ? undefined : label}{on && !few && <span aria-hidden> {sort.dir === 'asc' ? '↑' : '↓'}</span>}</Named>
  return (
    <th scope="col" aria-sort={on ? sort.dir === 'asc' ? 'ascending' : 'descending' : undefined} className={head(className, kind, ends)}>
      {/* In a group every row says the same in its column: there is nothing to sort. */}
      {!column.sort || name === room.group ? <span title={label} className={cx('flex', right && 'justify-end')}>{words}{few && <span className="sr-only">{label}</span>}</span>
        : <button type="button" title={`Sort by ${label}`} aria-label={label} data-testid={`sort-${name}`} onClick={onSort}
          className={cx(right, 'flex max-w-full cursor-pointer items-center border-0 bg-transparent p-0 [font:inherit] hover:!text-ink focus-visible:outline-2 focus-visible:outline-focus', on ? 'text-ink' : 'text-inherit')}>{words}</button>}
    </th>
  )
}
