// #1902: how a list is sorted, chosen at its top, like a mail program's: by what, and which way round. The one place for it,
// the same as a table, a board, cards or on a phone; a click on a table's heading is the same choice.
import { useState } from 'react'
import { cx } from '../cx'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, Star } from '../icons'
import type { ListSort } from '../list-columns'
import { isNumberKind } from '../TableLook'
import { smallButtonClasses } from './parts'
import { ChoiceMenu, anchorOf, type PickOption } from './PickMenu'
import { fullLabel, nextListSort } from './rules'
import type { Anchor, ListRoom, RecordColumn, RecordRow } from './types'

type Sortable<R> = Pick<RecordColumn<R>, 'name' | 'label' | 'icon' | 'kind' | 'newestFirst' | 'shows'> & { sort: NonNullable<RecordColumn<R>['sort']> }

const stamp = (row: RecordRow, name: string) => (row as unknown as Record<string, string | null | undefined>)[name]
/** What every record has beside its own columns, for a list whose rows carry it: the newest one is what people look for. */
const STAMPS = [['created_at', 'Created'], ['updated_at', 'Last Updated']] as const

/** Everything a list can be sorted by. One none of whose columns sorts has an order of its own, and keeps it. */
export function sortables<R extends RecordRow>(columns: RecordColumn<R>[], rows: R[]): Sortable<R>[] {
  const own = columns.filter((column): column is RecordColumn<R> & Sortable<R> => Boolean(column.sort))
  if (!own.length) return []
  return [...own.map((column) => ({ ...column, label: fullLabel(column) })), ...STAMPS.filter(([name]) => !columns.some((column) => column.name === name) && rows.some((row) => stamp(row, name)))
    .map(([name, label]): Sortable<R> => ({ name, label, newestFirst: true, sort: (row) => stamp(row, name) }))]
}

/** Both ways round, in the words for what is sorted: the first is the one it starts with. */
function ways<R extends RecordRow>({ kind, newestFirst, sort }: Sortable<R>, rows: R[]): [label: string, dir: ListSort['dir']][] {
  if (newestFirst || kind === 'date') return [['Newest First', 'desc'], ['Oldest First', 'asc']]
  if (kind && isNumberKind(kind)) return [['Smallest First', 'asc'], ['Largest First', 'desc']]
  // A place in an order, such as a status: its steps, not its letters.
  if (rows.some((row) => typeof sort(row) === 'number')) return [['In Order', 'asc'], ['In Reverse Order', 'desc']]
  return [['A To Z', 'asc'], ['Z To A', 'desc']]
}

export function SortMenu<R extends RecordRow>({ by, rows, room, short, sort, onSort, starred, className }: {
  by: Sortable<R>[]; rows: R[]; room: ListRoom; /** Little room: only the arrow. */ short: boolean
  sort: ListSort | null; onSort: (sort: ListSort | null) => void
  /** The person's starred rows before the others, whatever the sort. Unsaid where nothing can be starred. */
  starred?: { first: boolean; onFirst: (first: boolean) => void }; className?: string
}) {
  const [menu, setMenu] = useState<Anchor | null>(null)
  // Those the table has where it has the whole page. In a group every row says the same in its column.
  const whole: ListRoom = { ...room, layout: 'table', beside: false, width: 1600 }
  const offered = by.filter((each) => each.name !== room.group && (each.shows?.(whole) ?? true)), now = by.find((each) => each.name === sort?.field)
  if (!offered.length && !starred) return null
  const options: (PickOption & { does: () => void })[] = [
    ...(starred ? [{ label: 'Starred First', icon: <Star size={14} aria-hidden />, on: starred.first, does: () => starred.onFirst(!starred.first) }] : []),
    ...offered.map((each, i) => ({ ...(starred && i === 0 && { under: 'Then By' }), label: each.label, icon: each.icon, on: each === now, does: () => onSort(each === now ? sort : nextListSort(null, each.name, each.newestFirst)) })),
    ...(sort && now ? [
      ...ways(now, rows).map(([label, dir], i) => ({ label, on: dir === sort.dir, does: () => onSort({ field: now.name, dir }), ...(i === 0 && { under: 'Order' }) })),
      { label: 'The List\u2019s Own Order', does: () => onSort(null) },
    ] : []),
  ]
  const first = starred?.first, says = sort && now ? `Sorted by ${now.label}, ${sort.dir === 'asc' ? 'ascending' : 'descending'}` : ''
  const Way = sort?.dir === 'asc' ? ArrowUp : ArrowDown
  return (<>
    <button type="button" className={smallButtonClasses(cx('min-w-0 shrink-0 gap-1.5 !px-2.5', className))} aria-haspopup="menu" data-testid="sort-by"
      aria-label={first ? `Starred first. ${says || 'Sort'}` : says || 'Sort'} title={[first && 'Starred First', sort && now && `${now.label}: ${ways(now, rows).find(([, dir]) => dir === sort.dir)![0]}`].filter(Boolean).join(', ') || 'Sort this list'}
      onClick={(e) => setMenu(anchorOf(e.currentTarget))}>
      {first && <Star size={14} aria-hidden className="fill-current text-group-amber" />}
      {sort && now ? <>{!short && <><span className="text-ink-subtle">Sort:</span><span className="max-w-32 truncate">{now.label}</span></>}<Way size={14} aria-hidden /></>
        : first ? !short && 'Starred First' : <><ArrowUpDown size={14} aria-hidden />{!short && 'Sort'}</>}
      {!short && <ChevronDown size={14} aria-hidden />}</button>
    {menu && <ChoiceMenu anchor={menu} label="Sort by" width={208} options={options} onClose={() => setMenu(null)} onPick={(_, i) => { setMenu(null); options[i]!.does() }} />}
  </>)
}
