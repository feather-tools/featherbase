// #2030: shows only part of a list, such as the tickets that are New. What a list can be grouped by is what it can be
// filtered by, so a page declares nothing for it. Like a search it lasts while the list is on the page, and it reaches
// what only a search reaches: the older finished ones, say.
import { useState } from 'react'
import { cx } from '../cx'
import { FilterChip } from '../FilterChip'
import { ListFilter } from '../icons'
import { Button } from '../Button'
import { smallButtonClasses } from './parts'
import { ChoiceMenu, anchorOf } from './PickMenu'
import { NO_GROUPS } from './rules'
import type { Anchor, RecordGroup, RecordGrouping, RecordRow } from './types'

/** One filter in force: the group its rows are in. */
export interface Kept { by: string; key: string; title: string }

const groupsIn = <R extends RecordRow>(grouping: RecordGrouping<R>, rows: R[]): RecordGroup<R>[] => grouping.groups(rows, { board: false }).filter((g) => g.title && g.rows.length)

/** The rows every filter keeps. */
export function keptRows<R extends RecordRow>(rows: R[], filters: Kept[], groupings: RecordGrouping<R>[]): R[] {
  return filters.reduce((left, { by, key }) => {
    const grouping = groupings.find((g) => g.name === by)
    // The list can no longer be grouped by it, so its filter says nothing either.
    if (!grouping) return left
    const ids = new Set(grouping.groups(left, { board: false }).find((g) => g.key === key)?.rows.map((r) => r.row_id))
    return left.filter((r) => ids.has(r.row_id))
  }, rows)
}

export function FilterMenu<R extends RecordRow>({ groupings, rows, filters, short, onChange, className }: {
  groupings: RecordGrouping<R>[]; /** Every row it can keep, also those only a search reaches. */ rows: () => R[]
  filters: Kept[]; /** Little room: only the icon. */ short: boolean; onChange: (filters: Kept[]) => void; className?: string
}) {
  const offered = groupings.filter((g) => g.name !== NO_GROUPS), [menu, setMenu] = useState<{ at: Anchor; by?: string } | null>(null)
  if (!offered.length) return null
  const by = menu && offered.find((g) => g.name === (menu.by ?? (offered.length === 1 ? offered[0]!.name : null)))
  // Each choice says how many it would leave, with the other filters as they are.
  const groups = by ? groupsIn(by, keptRows(rows(), filters.filter((f) => f.by !== by.name), groupings)) : [], now = by && filters.find((f) => f.by === by.name)
  const close = () => setMenu(null)
  return (<>
    <button type="button" className={smallButtonClasses(cx('shrink-0 gap-1.5 !px-2.5', className))} aria-haspopup="menu" aria-label="Filter" title="Filter this list" data-testid="filter-by" onClick={(e) => setMenu({ at: anchorOf(e.currentTarget) })}>
      <ListFilter size={14} aria-hidden />{!short && 'Filter'}</button>
    {menu && (by
      ? <ChoiceMenu key={by.name} anchor={menu.at} label={`Show only one ${by.label}`} width={240} onClose={close}
        options={groups.length ? groups.map((g) => ({ label: g.title, note: String(g.rows.length), on: g.key === now?.key })) : [{ label: 'Nothing to choose from', disabled: true }]}
        // The one in force, chosen again, is let go.
        onPick={(_, i) => { const g = groups[i]!; close(); onChange([...filters.filter((f) => f.by !== by.name), ...(g.key === now?.key ? [] : [{ by: by.name, key: g.key, title: g.title }])]) }} />
      : <ChoiceMenu key="by" anchor={menu.at} label="Filter by" onClose={close} options={offered.map((g) => ({ label: g.label, icon: g.icon, on: filters.some((f) => f.by === g.name) }))} onPick={(_, i) => setMenu({ at: menu.at, by: offered[i]!.name })} />)}
  </>)
}

/** What the list is filtered by, under the line above it, each with its ✕. */
export function FilterLine<R extends RecordRow>({ groupings, filters, onChange }: { groupings: RecordGrouping<R>[]; filters: Kept[]; onChange: (filters: Kept[]) => void }) {
  if (!filters.length) return null
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-3.5 pb-2" data-testid="filters">
      {filters.map((f) => { const name = groupings.find((g) => g.name === f.by)?.label ?? f.by
        return <FilterChip key={f.by} name={name} tone="picked" onRemove={() => onChange(filters.filter((x) => x !== f))}>{name}: {f.title}</FilterChip> })}
      {filters.length > 1 && <Button variant="quiet" className="min-h-8 px-2 !text-[13px]" onClick={() => onChange([])}>Clear All</Button>}
    </div>
  )
}
