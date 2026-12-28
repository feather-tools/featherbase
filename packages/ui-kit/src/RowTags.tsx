// #1867: a list row's tags, beside its name, the same in the Admin's list and on any app's page. Finding rows by them is
// Quick Filter's list of tags (narrow.ts).
import { useRef, type ReactNode } from 'react'
import { filterTags, tagFilter, type ListFilter as Filter } from 'shared'
import { chipHue } from './Chip'
import { cx } from './cx'
import type { ListTableMeta } from './list-columns'
import { tagChipClasses } from './Tags'

/** What clicking a tag on one of the list's rows does: it becomes the only one picked, beside the list's other filters.
 *  Nothing where the rows live in another database, whose filters know no tags. */
export function tagClick(meta: ListTableMeta | undefined, filters: Filter[] | null | undefined, onChange: ((filters: Filter[]) => void) | undefined): ((tag: string) => void) | undefined {
  if (!meta || meta.data_source || !filters || !onChange) return undefined
  return (tag) => onChange([...filters.filter((f) => !filterTags(f)), tagFilter([tag])])
}

/** The list's filters with each tag by the word it has now, as the list's own answer says (`tag_words`), kept while the
 *  next answer comes. The address and a saved view keep the word they have. */
export function usePresentTags(answer: { tag_words?: Record<string, string> } | undefined): (filters: Filter[]) => Filter[] {
  const words = useRef<Record<string, string>>({})
  if (answer) words.current = answer.tag_words ?? {}
  const now = (word: string) => (Object.hasOwn(words.current, word) ? words.current[word]! : word)
  return (filters) => filters.map((f) => { const tags = filterTags(f); return tags ? tagFilter([...new Set(tags.map(now))]) : f })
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
