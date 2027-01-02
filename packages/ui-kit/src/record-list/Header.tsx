// #1819: the line above a list: its name, the page's own parts, the search, the layouts and the grouping.
import { useState } from 'react'
import type { RecordLayout } from 'shared'
import { cx } from '../cx'
import { inputClasses } from '../Field'
import { ChevronDown, LayoutDashboard, PanelLeft, Rows3, Search, X, type LucideIcon } from '../icons'
import { IconButton, Named, smallButtonClasses } from './parts'
import { ChoiceMenu, anchorOf } from './PickMenu'
import { FilterLine, FilterMenu, type Kept } from './FilterMenu'
import { SortMenu } from './SortMenu'
import type { Anchor, ListAt, RecordGrouping, RecordListPieces, RecordRow } from './types'

const LAYOUTS: Record<RecordLayout, { label: string; icon: LucideIcon }> = {
  table: { label: 'Table', icon: Rows3 }, board: { label: 'Board', icon: LayoutDashboard }, cards: { label: 'Cards', icon: PanelLeft },
}
const LayoutIcon = ({ of }: { of: RecordLayout }) => {
  const { icon: Drawn } = LAYOUTS[of]
  return <span className="inline-grid shrink-0 place-items-center text-ink-subtle" data-icon={of} aria-hidden><Drawn size={14} strokeWidth={2} aria-hidden /></span>
}

// An app's stylesheet stands above this one: its plain `flex-1` would win over a class for small screens here, so what
// differs on a phone is chosen, not overridden. For the same reason a hover's colour is `!` important.
export function Header<R extends RecordRow>({ list, at, groupings, group, words, sorting, filtering, onEntered, onWords, onLayout, onGroup }: {
  list: RecordListPieces<R>; at: ListAt; groupings: RecordGrouping<R>[]; group: string
  /** What is searched for; null while nobody searches. */
  words: string | null; onWords: (words: string | null) => void
  /** What the list can be sorted by, its rows, and how it is sorted now. */
  sorting: Pick<Parameters<typeof SortMenu<R>>[0], 'by' | 'rows' | 'sort' | 'onSort' | 'starred'>
  /** What part of the list shows, and every row it can show. */
  filtering: { groupings: RecordGrouping<R>[]; rows: () => R[]; filters: Kept[]; onChange: (filters: Kept[]) => void }
  /** Enter was pressed in the page's own box that adds a row. */
  onEntered: () => void
  onLayout: (layout: RecordLayout) => void; onGroup: (group: string) => void
}) {
  const { short, thin, room } = at, { phone } = room, layouts = list.layouts ?? []
  const parts = typeof list.header === 'function' ? list.header(at) : list.header ?? {}
  const [menu, setMenu] = useState<Anchor | null>(null)
  const sorts = Boolean(sorting.by.length || sorting.starred)
  const grouped = groupings.find((g) => g.name === group), H = list.inner ? 'h2' : 'h1'
  // A line with nothing but a name and a box to add to stays one line on any page.
  const full = Boolean(list.search || parts.controls || groupings.length > 1 || layouts.length > 1 || sorts)
  return (
    <>
      <header className={cx('flex min-h-[3.25rem] shrink-0 items-center px-3.5 py-2', ((full && phone) || thin || Boolean(parts.entry)) && 'flex-wrap', short ? 'gap-2' : 'gap-3')} data-testid="head">
        {list.back && <button type="button" className={smallButtonClasses('!px-1.5 shrink-0', 'quiet')} data-testid="back" onClick={list.back.go}>‹ {list.back.label}</button>}
        {parts.heading ?? <H className={cx('m-0 min-w-0 text-base font-semibold text-ink', thin && 'flex-1')}><Named icon={list.icon} className="!flex !gap-2">{list.label}</Named></H>}
        {parts.note}
        {thin && <span className="order-1 h-0 basis-full" />}
        {/* The box never gets narrower than this: beside a long name it would lie over the search. What doesn't fit goes on a second line. */}
        <div className={cx('flex', parts.entry ? 'min-w-40' : 'min-w-0', full && phone ? 'order-last grow basis-full' : 'flex-1', thin && 'order-1')} onKeyDownCapture={(e) => { if (e.key === 'Enter') onEntered() }}>{parts.entry}</div>
        {list.search && <SearchBox label={list.searchLabel ?? 'Search this list'} words={words} short={short} phone={phone} onChange={onWords} />}
        {layouts.length > 1 && !room.phone && <LayoutSwitch layouts={layouts} layout={room.layout} short={short} onChange={onLayout} />}
        {parts.controls}
        {/* These words go before the others': the icon, and the line under this one, say as much. */}
        <FilterMenu {...filtering} short={short || room.width < 1100} className={cx(thin && 'order-1')} />
        <SortMenu {...sorting} room={room} short={short} className={cx(phone && 'ml-auto', thin && 'order-1')} />
        {groupings.length > 1 && grouped && <button type="button" className={smallButtonClasses(cx('shrink-0 gap-1.5 !px-2.5', phone && !sorts && 'ml-auto', thin && 'order-1'))} aria-haspopup="menu" aria-label={`Group by ${grouped.label}`} data-testid="group-by" onClick={(e) => setMenu(anchorOf(e.currentTarget))}>
          {!short && room.width >= 1100 && <span className="text-ink-subtle">Group:</span>}{grouped.icon}{(!thin || !grouped.icon) && grouped.label}<ChevronDown size={14} aria-hidden /></button>}
        {parts.more}
      </header>
      {parts.under}
      <FilterLine {...filtering} />
      {menu && <ChoiceMenu anchor={menu} label="Group by" options={groupings.map((g) => ({ label: g.label, icon: g.icon, on: g.name === group }))} onClose={() => setMenu(null)}
        onPick={(label) => { setMenu(null); onGroup(groupings.find((g) => g.label === label)!.name) }} />}
    </>
  )
}

/** The magnifier, and the box it turns into. Escape clears it and puts it away. It says that no button finishes it, so
 *  Cmd+Enter here never presses one of the open record's beside the list (#1894). */
function SearchBox({ label, words, short, phone, onChange }: { label: string; words: string | null; short: boolean; phone: boolean; onChange: (words: string | null) => void }) {
  if (words === null) return <IconButton label={label} testid="search" onClick={() => onChange('')}><Search size={16} aria-hidden /></IconButton>
  return (
    <span className={cx('relative flex shrink-0', phone ? 'order-last w-full' : short ? 'w-36' : 'w-52')} data-testid="searching">
      <input autoFocus value={words} placeholder={label} aria-label={label} autoComplete="off" data-testid="search-box" data-finish-button="" className={inputClasses('min-h-8 w-full !pr-8')}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onChange(null) } }} onBlur={() => { if (!words.trim()) onChange(null) }} />
      <button type="button" aria-label="Clear the search" title="Clear the search" data-testid="search-clear" onClick={() => onChange(null)} className="absolute inset-y-0 right-1 my-auto flex size-6 cursor-pointer items-center justify-center rounded-control border-0 bg-transparent text-ink-subtle hover:!text-ink focus-visible:outline-2 focus-visible:outline-focus"><X size={14} aria-hidden /></button>
    </span>
  )
}

function LayoutSwitch({ layouts, layout, short, onChange }: { layouts: readonly RecordLayout[]; layout: RecordLayout; short: boolean; onChange: (layout: RecordLayout) => void }) {
  return (
    <div role="group" aria-label="Layout" className="flex shrink-0 rounded-control bg-fill p-0.5">
      {layouts.map((l) => <button key={l} type="button" aria-pressed={layout === l} aria-label={LAYOUTS[l].label} title={LAYOUTS[l].label} data-testid={`layout-${l}`} onClick={() => onChange(l)}
        className={cx('inline-flex h-7 cursor-pointer items-center rounded-[calc(var(--radius-control)-2px)] border-0 px-2 text-[13px] focus-visible:outline-2 focus-visible:outline-focus', layout === l ? 'bg-surface font-medium text-ink shadow-sm' : 'bg-transparent text-ink-muted hover:!text-ink')}>
        <Named icon={<LayoutIcon of={l} />}>{short ? undefined : LAYOUTS[l].label}</Named></button>)}
    </div>
  )
}
