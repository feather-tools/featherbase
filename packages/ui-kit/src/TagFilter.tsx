// #1867: finding a list's rows by their tags, the same in the Admin's list and on any app's page: the Tags button, and
// the tags on a row. Each tag picked is one more of the list's filters, so two keep the rows that carry both, and the
// address, a saved view and the chips keep them as they keep any other.
import { useCallback, useRef, useState, type ReactNode } from 'react'
import { filterTag, tagFilter, tagKey, type ListFilter as Filter } from 'shared'
import { Button } from './Button'
import { chipHue } from './Chip'
import { cx } from './cx'
import { ChevronDown } from './icons'
import type { ListTableMeta } from './list-columns'
import { anchorOf } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { TagFilterMenu } from './TagMenu'
import { tagChipClasses } from './Tags'

const isTag = (filter: Filter, tag: string) => { const on = filterTag(filter); return on !== null && tagKey(on) === tagKey(tag) }

/** The list's filters with this tag on as well; the same ones when it is on already. */
const withTag = (filters: Filter[], tag: string): Filter[] => (filters.some((f) => isTag(f, tag)) ? filters : [...filters, tagFilter(tag)])

/** What clicking a tag on one of the list's rows does: finds the rows that carry it too. Nothing where the rows live in
 *  another database, whose filters know no tags. */
export function tagClick(meta: ListTableMeta | undefined, filters: Filter[] | null | undefined, onChange: ((filters: Filter[]) => void) | undefined): ((tag: string) => void) | undefined {
  if (!meta || meta.data_source || !filters || !onChange) return undefined
  return (tag) => { const next = withTag(filters, tag); if (next !== filters) onChange(next) }
}

/** Whether the list has tags this person may see, as its own answer says (`tagged`), kept while the next answer comes;
 *  undefined until the first (AfterTagged). */
export function useTagged(meta: ListTableMeta | undefined, answer: { tagged?: boolean } | undefined, failed: boolean): boolean | undefined {
  const last = useRef<boolean | undefined>(undefined)
  if (answer) last.current = answer.tagged === true
  if (meta && (meta.data_source || meta.enable_tags === false)) return false
  return last.current ?? (failed ? false : undefined)
}

/** The Tags button and what stands after it in the bar: laid out but not seen until it is known whether there is a button,
 *  so that nothing in the bar, nor the rows under it, moves when the list answers. */
export const AfterTagged = ({ known, children }: { known: boolean; children: ReactNode }) => (
  <div className={known ? 'contents' : 'invisible contents'} data-testid="after-tagged">{children}</div>
)

/** The list's Tags button: the tags on the rows it now holds, each with how many carry it, to tick. */
export function TagFilter({ meta, tagged, filters, pageFilters = [], withRetired = false, onChange }: {
  meta: ListTableMeta
  /** Whether there are any (useTagged): with none there is no button, but while the list is narrowed by one. */
  tagged: boolean | undefined
  /** The person's filters, the tags picked among them. */
  filters: Filter[]
  /** Filters the page always applies. */
  pageFilters?: Filter[]
  withRetired?: boolean
  onChange: (filters: Filter[]) => void
}) {
  const [menu, setMenu] = useState<Anchor | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setMenu(null), [])
  if (meta.data_source || meta.enable_tags === false || (tagged === false && !filters.some((f) => filterTag(f) !== null))) return null
  const asked = new URLSearchParams({ filters: JSON.stringify([...pageFilters, ...filters]), ...(withRetired ? { with_retired: 'true' } : {}) })
  return <>
    <Button ref={button} aria-haspopup="dialog" aria-expanded={!!menu} data-testid="tag-filter"
      onClick={(e) => setMenu(menu ? null : anchorOf(e.currentTarget))}>
      Tags
      <ChevronDown aria-hidden data-chevron size={18} />
    </Button>
    {menu && <TagFilterMenu table={meta.name} asked={String(asked)} anchor={menu} opener={button.current} onClose={close}
      mine={filters.flatMap((f) => filterTag(f) ?? [])}
      change={(tag, by) => { onChange(by === 1 ? withTag(filters, tag) : filters.filter((f) => !isTag(f, tag))); return Promise.resolve(true) }} />}
  </>
}

/** As many as fit beside a name; the rest are counted, and named on hover. */
const SHOWN = 2

/** A row's name with its tags beside it; clicking a tag narrows the list by it. */
export function NameAndTags({ tags, onPick, children }: { tags: string[] | undefined; onPick?: (tag: string) => void; children: ReactNode }) {
  if (!tags?.length) return children
  const look = (tag: string) => cx(tagChipClasses(tag), '!whitespace-nowrap')
  const words = (tag: string) => <span className="max-w-36 truncate">{tag}</span>
  const rest = tags.slice(SHOWN).join(', ')
  return (
    <div className="flex items-center gap-2">
      {children}
      <span className="flex shrink-0 items-center gap-1" data-testid="row-tags">
        {tags.slice(0, SHOWN).map((tag) => (onPick
          ? <button key={tag} type="button" title={`Show rows tagged “${tag}”`} aria-label={`Show rows tagged ${tag}`} data-chip={chipHue(tag)}
              className={cx(look(tag), 'cursor-pointer hover:underline focus-visible:outline-2 focus-visible:outline-focus')} onClick={() => onPick(tag)}>{words(tag)}</button>
          : <span key={tag} title={tag} className={look(tag)} data-chip={chipHue(tag)}>{words(tag)}</span>))}
        {rest && <span className="text-xs text-ink-subtle" title={rest}><span aria-hidden>+{tags.length - SHOWN}</span><span className="sr-only">and {rest}</span></span>}
      </span>
    </div>
  )
}
