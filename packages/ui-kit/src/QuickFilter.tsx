// #1289 option C, #1623: Quick Filter as a list places it: its button, its lists beside the table (a sheet on a phone),
// and one green chip per picked value. #1665: the UI kit's, so the Admin's list and an app's place the same one; the
// list keeps the filters and whether it is open.
import { useState, type ReactNode } from 'react'
import type { ListFilter as Filter } from 'shared'
import { Button } from './Button'
import { NARROW_QUERY } from './DataList'
import type { ListTableMeta } from './list-columns'
import { QUICK_FILTER, setPick, splitPicks } from './narrow'
import { NarrowPanel, NarrowPickWords, useNarrowCounts, useNarrowLists } from './NarrowPanel'
import { useMediaQuery } from './useMediaQuery'

export interface QuickFilterParts {
  /** Its button, for the filter row; nothing on a list with nothing to pick by. */
  button: ReactNode
  /** Its lists, for the left of the rows (QuickFilterBeside); null while closed, and on a phone. */
  panel: ReactNode
  /** On a phone, the sheet its lists open in. */
  sheet: ReactNode
  /** What FilterChips takes for the picked filters: a chip per value, and Clear All in place when only picks are on. */
  chips: { picked?: Map<number, { key: string; name: string; words: ReactNode; onRemove: () => void }[]>; onClearAll?: () => void }
}

export function useQuickFilter({ table, meta, filters, pageFilters, withRetired, refreshedAt, enabled = true, tags = false, open, onOpenChange, onChange, canOpen }: {
  table: string
  meta: ListTableMeta | undefined
  /** The person's filters, picks among them. */
  filters: Filter[]
  /** Filters the page always applies (#1173). */
  pageFilters?: Filter[]
  withRetired?: boolean
  /** When the list last read its rows, on a screen that keeps them itself. */
  refreshedAt?: number
  /** False where the page leaves Quick Filter out. */
  enabled?: boolean
  /** Whether the rows' tags are one of its lists (#1867). */
  tags?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Narrows the list in place: a pick is not a step to go back over. */
  onChange: (filters: Filter[]) => void
  /** Whether the viewer may open a picked record; a page that does not know leaves it out, and the platform is asked. */
  canOpen?: boolean
}): QuickFilterParts {
  const phone = useMediaQuery(NARROW_QUERY)
  const [sheetOpen, setSheetOpen] = useState(false)
  const lists = useNarrowLists(table, meta, enabled, tags)
  // A list with nothing else to pick by has a button only once there are tags, so there they are counted while it is closed.
  const onlyTags = lists?.length === 1 && lists[0]!.kind === 'tags' ? lists : []
  const counted = useNarrowCounts(table, onlyTags, filters, pageFilters ?? [], withRetired ?? false, refreshedAt ?? 0)
  if (!lists?.length || (onlyTags.length && !counted.data?.lists[0]?.values.length && !splitPicks(lists, filters).picks[0])) return { button: null, panel: null, sheet: null, chips: {} }
  const { base, picks, owner } = splitPicks(lists, filters)
  // One green chip per picked value, as board A draws them; removing one keeps the list's other picks.
  const picked = new Map(owner.flatMap((i, k) => {
    if (i === null) return []
    const list = lists[i]
    const pick = picks[i]
    const values: (string | null)[] = pick === 'none' ? [null] : pick ?? []
    return [[k, values.map((v) => ({
      key: v ?? '\u0000none',
      name: list.label,
      words: <NarrowPickWords list={list} value={v} canOpen={canOpen} />,
      onRemove: () => onChange(setPick(lists, filters, i, v === null || !Array.isArray(pick) ? null : pick.filter((x) => x !== v))),
    }))] as const]
  }))
  const panel = (columns: 1 | 2, className?: string) => (
    <NarrowPanel table={table} lists={lists} filters={filters} baseFilters={pageFilters} withRetired={withRetired} refreshedAt={refreshedAt}
      onFiltersChange={onChange} columns={columns} className={className} />
  )
  return {
    button: phone
      ? <Button aria-expanded={sheetOpen} onClick={() => setSheetOpen(true)} data-testid="narrow-sheet-open" className="whitespace-nowrap">{QUICK_FILTER}</Button>
      : <Button aria-expanded={open} onClick={() => onOpenChange(!open)} data-testid="narrow-toggle"
          className={`whitespace-nowrap ${open ? 'bg-action-tint text-action' : ''}`}>{QUICK_FILTER}</Button>,
    panel: !phone && open ? panel(2, 'min-w-[300px] flex-[0_1_576px]') : null,
    sheet: phone && sheetOpen ? (
      <div className="fixed inset-0 z-50 bg-scrim/40" onClick={() => setSheetOpen(false)}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={QUICK_FILTER}
          className="absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col gap-3 rounded-t-card bg-surface p-4 shadow-lg"
          onClick={(e) => e.stopPropagation()}
          data-testid="narrow-sheet"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-ink">{QUICK_FILTER}</h2>
            <Button onClick={() => setSheetOpen(false)} data-testid="narrow-sheet-done">Done</Button>
          </div>
          <div className="min-h-0 overflow-y-auto">{panel(1)}</div>
        </div>
      </div>
    ) : null,
    chips: { picked, onClearAll: base.length === 0 ? () => onChange([]) : undefined },
  }
}

/** #1289 option C (board A): the open panel left of the rows, 18px apart; the rows alone while it is closed. */
export function QuickFilterBeside({ panel, children }: { panel: ReactNode; children: ReactNode }) {
  return (
    <div className={panel ? 'flex items-start gap-[18px]' : undefined}>
      {panel}
      <div className={panel ? 'min-w-0 flex-[1_1_520px]' : undefined}>{children}</div>
    </div>
  )
}
