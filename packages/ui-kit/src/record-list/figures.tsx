// #2009: what makes the table one of figures: totals in the bands and at its end, headings over several columns, and a
// first column that stays while the rest scrolls sideways. A list that asks for none of it is not touched by it.
import type { ReactNode, UIEvent } from 'react'
import { cx } from '../cx'
import { GroupTitle, cell } from './Rows'
import type { ListRoom, RecordColumn, RecordGroup, RecordListPieces, RecordRow } from './types'

/** Columns next to each other with the same words over them; `words` unsaid, those with none. */
interface Over<R> { words?: string; columns: [RecordColumn<R>, ...RecordColumn<R>[]]; /** Where its first column is. */ at: number }

/** The upper row of headings, from left to right. Nothing where no column has one. */
export function headingsOver<R>(columns: RecordColumn<R>[]): Over<R>[] {
  if (!columns.some((column) => column.over)) return []
  const all: Over<R>[] = []
  columns.forEach((column, at) => {
    const last = all.at(-1)
    if (last && last.words === column.over) last.columns.push(column)
    else all.push({ words: column.over, columns: [column], at })
  })
  return all
}

/** Whether a column is the first under its heading, or the first after one. */
export const startsBlock = <R,>(columns: RecordColumn<R>[], i: number) => i > 0 && columns[i]!.over !== columns[i - 1]!.over

/** Where the totals begin: a group's name has the room before that. 0: there are none. */
export const firstTotal = <R,>(columns: RecordColumn<R>[]) => Math.max(0, columns.findIndex((column, i) => i > 0 && column.total))

/** What a first column that stays needs, or, where none was asked for, nothing at all. */
export interface Held<R> {
  on: boolean
  /** The least width of the table. */
  least?: string
  widthOf: (column: RecordColumn<R>) => string | undefined
  /** For what scrolls. */
  scroller?: string
  onScroll?: (e: UIEvent<HTMLElement>) => void
  /** For the cells that stay: the box, the star and the first column. */
  pick?: string; star?: string; first?: string
  /** Keeps something as wide as the table in sight. */
  inSight: (children: ReactNode) => ReactNode
}

const STAYS = 'sticky z-[1] group-hover:!bg-hover'
/** A shade beside the first column once something has gone under it: one line down the table, whatever the rows are. */
const OVER_THE_REST = "after:pointer-events-none after:absolute after:inset-y-0 after:left-full after:hidden after:w-2 after:bg-linear-to-r after:from-border after:to-transparent after:content-[''] group-data-[scrolled]/figures:after:block"

export function heldColumn<R extends RecordRow>(list: RecordListPieces<R>, { columns, picks, stars, room }: { columns: RecordColumn<R>[]; picks: boolean; stars: boolean; room: ListRoom }): Held<R> {
  const own = ({ width }: RecordColumn<R>) => (typeof width === 'function' ? width(room) : width)
  if (!list.holdsFirst) return { on: false, widthOf: own, inSight: (children) => children }
  const widthOf = (column: RecordColumn<R>) => (column === columns[0] ? undefined : own(column) ?? '6rem')
  const before = (picks ? 2.5 : 0) + (stars ? 2 : 0)
  return {
    on: true, widthOf, scroller: 'group/figures [container-type:inline-size]',
    least: `calc(${[list.holdsFirst, ...(before ? [`${before}rem`] : []), ...columns.slice(1).map(widthOf)].join(' + ')})`,
    onScroll: (e) => { e.currentTarget.toggleAttribute('data-scrolled', e.currentTarget.scrollLeft > 0) },
    pick: cx(STAYS, 'left-0'), star: cx(STAYS, picks ? 'left-10' : 'left-0'),
    first: cx(STAYS, OVER_THE_REST, picks && stars ? 'left-[4.5rem]' : picks ? 'left-10' : stars ? 'left-8' : 'left-0'),
    inSight: (children) => <div className="sticky flex" style={{ left: `${before + 0.5}rem`, width: `calc(100cqw - ${before + 1.25}rem)` }}>{children}</div>,
  }
}

interface Figures<R> { columns: RecordColumn<R>[]; room: ListRoom; held: Held<R>; /** The cells before the first column: the box and the star. */ before: number; close?: boolean }

/** A line of totals: what it is for, in the room before the first of them, and each under its own column. */
function Totals<R>({ rows, columns, room, held, before, close, testid, children }: Figures<R> & { rows: R[]; testid: string; children: ReactNode }) {
  // A column that stays cannot lie over the next ones, so there the name has only the first.
  const names = held.on ? 1 : firstTotal(columns) || columns.length
  return (
    <tr data-testid={testid}>
      <th scope="row" colSpan={before + names} className={cx(close ? 'h-[1.875rem]' : 'h-9', 'max-w-0 bg-subtle px-3.5 text-left align-middle', held.on && cx('sticky left-0 z-[1]', OVER_THE_REST))}>{children}</th>
      {columns.slice(names).map((column) => <td key={column.name} className={cell(cx(!close && '!h-9', 'max-w-0 truncate !bg-subtle font-semibold text-ink'), column.kind, close)}>{column.total?.(rows, room)}</td>)}
    </tr>
  )
}

/** A group's band with its totals. */
export const GroupTotals = <R,>({ group, ...at }: Figures<R> & { group: RecordGroup<R> }) => <Totals {...at} rows={group.rows} testid="group-totals"><GroupTitle group={group} cut /></Totals>

/** The last row, in sight however long the list is: the totals of every row shown, each counted once. */
export const TotalRow = <R extends RecordRow>({ words, groups, ...at }: Figures<R> & { words: string; groups: RecordGroup<R>[] }) => (
  <tfoot className="sticky bottom-0 z-10">
    <Totals {...at} rows={[...new Map(groups.flatMap((group) => group.rows).map((row) => [row.row_id, row])).values()]} testid="total-row"><span className="block truncate text-[13px] font-semibold text-ink">{words}</span></Totals>
  </tfoot>
)
