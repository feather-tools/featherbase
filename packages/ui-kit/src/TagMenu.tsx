// #1656: what "+ Tag" opens: the tags the whole Table uses, the most used first, to tick, or a new one to type. It stays
// open for the next tag. Its list is asked for when it opens, never with the page, and kept for a minute.
import { useEffect, useId, useRef, useState } from 'react'
import { tagKey } from 'shared'
import { chipHue } from './Chip'
import { cx } from './cx'
import { SearchInput } from './Field'
import { fmtCount } from './format'
import { Check, Plus } from './icons'
import { storeOf, usePlatform, usePlatformRead } from './platform'
import { useSteadyRead } from './platform-reads'
import { PickMenu } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { TagError, tagChipClasses } from './Tags'

interface InUse { tags: { tag: string; count: number }[] }
/** Where the tags a Table uses are read, each with how many rows this person may read carry it. */
const inUsePath = (table: string) => `/api/tags/${encodeURIComponent(table)}`
const KEPT_FOR = 60_000
/** As many as are drawn; typing finds the rest. */
const DRAWN = 50

/** Puts a change just made into the list held for the Table, so the next opening shows it without asking again. */
export function useTagCounted(table: string): (tag: string, by: 1 | -1) => void {
  const store = storeOf(usePlatform())
  return (tag, by) => store.saved<InUse>(inUsePath(table), ({ tags }) => ({
    tags: (tags.some((t) => tagKey(t.tag) === tagKey(tag)) ? tags : [...tags, { tag, count: 0 }]).map((t) => (tagKey(t.tag) === tagKey(tag) ? { ...t, count: t.count + by } : t)).filter((t) => t.count > 0),
  }))
}

type Option = { tag: string; count?: number; fresh?: boolean }

interface TagListProps {
  /** The tags ticked. */
  mine: string[]
  anchor: Anchor
  opener: HTMLElement | null
  error?: string | null
  /** Ticks a tag (1) or unticks it (-1); false when it was refused. */
  change: (tag: string, by: 1 | -1) => Promise<boolean>
  onClose: () => void
}

/** What "+ Tag" opens: the tags in use on the Table, and the word typed as a new one. */
export function TagMenu({ table, ...rest }: TagListProps & { table: string }) {
  return <TagList {...rest} read={usePlatformRead<InUse>(inUsePath(table), { keep: KEPT_FOR })} adds />
}

/** What a list's Tags button opens (#1867): the tags on the rows the list now holds, `asked` for by its filters, to
 *  narrow it by. */
export function TagFilterMenu({ table, asked, ...rest }: TagListProps & { table: string; asked: string }) {
  // The last list stays while the next one comes, so ticking one does not blank it.
  const { data, error } = useSteadyRead<InUse>(`${inUsePath(table)}?${asked}`, { topics: [`list:${table}`], about: table })
  // Each tag keeps its line while the list is open, at 0 once no row left has it, so a second click never lands on another.
  const lines = useRef<InUse['tags']>([])
  if (data) {
    const now = new Map(data.tags.map((t) => [tagKey(t.tag), t]))
    const held = new Set(lines.current.map((t) => tagKey(t.tag)))
    lines.current = [...lines.current.map((t) => now.get(tagKey(t.tag)) ?? { ...t, count: 0 }), ...data.tags.filter((t) => !held.has(tagKey(t.tag)))]
  }
  return <TagList {...rest} read={{ data: data && { tags: lines.current }, error }} />
}

/** Tags to tick, found by typing. `adds`: a word that is none of them is offered as a new tag. */
function TagList({ read, adds = false, mine, anchor, opener, error, change, onClose }: TagListProps & { read: { data?: InUse; error?: Error }; adds?: boolean }) {
  const find = adds ? 'Find or add a tag' : 'Find a tag'
  const [draft, setDraft] = useState('')
  // The option an arrow key chose; none: the one that is the word typed.
  const [arrowed, setArrowed] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => input.current?.focus(), [])

  const known = read.data !== undefined || read.error !== undefined
  const word = draft.trim()
  const ticked = (tag: string) => mine.some((t) => tagKey(t) === tagKey(tag))
  const listed = read.data?.tags ?? []
  const used: Option[] = [...listed, ...mine.filter((t) => !listed.some((u) => tagKey(u.tag) === tagKey(t))).map((tag) => ({ tag }))]
  // The word typed comes first: the tag in use that it is, however it is spelled, else a new one.
  const same = word ? used.find((o) => tagKey(o.tag) === tagKey(word)) : undefined
  const found = word ? used.filter((o) => o !== same && o.tag.toLowerCase().includes(word.toLowerCase())) : used
  const options: Option[] = (same ? [same, ...found] : found).slice(0, DRAWN)
  if (adds && word && known && !same) options.push({ tag: word, fresh: true })
  const at = arrowed ?? (word ? options.findIndex((o) => o === same || o.fresh) : -1)

  const clear = () => { setDraft(''); setArrowed(null) }
  /** The box is emptied at once, so that the next tag can be typed while this one is saved; a refused one comes back. */
  const add = (tag: string) => {
    clear()
    void change(tag, 1).then((done) => { if (!done) setDraft((now) => now || tag) })
  }
  const toggle = ({ tag }: Option) => { if (ticked(tag)) { clear(); void change(tag, -1) } else add(tag) }
  /** What an arrow chose, else the word typed, which one already on the record leaves there. The server gives it the
   *  spelling in use, so nothing waits for the list. */
  function enter() {
    const chosen = arrowed === null ? undefined : options[arrowed]
    if (chosen && !word) toggle(chosen)
    // Where none may be added, a word that is no tag in use does nothing.
    else if (word && (adds || chosen || same)) add(chosen?.tag ?? (adds ? word : same!.tag))
  }

  return (
    <PickMenu anchor={anchor} label="Tags" width={280} opener={opener} onClose={onClose}>
      <SearchInput ref={input} value={draft} placeholder={find} aria-label={find} data-testid="tag-input" autoComplete="off"
        role="combobox" aria-expanded aria-controls={id} aria-activedescendant={options[at] ? `${id}-${at}` : undefined}
        onChange={(e) => { setDraft(e.target.value); setArrowed(null) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (options.length) setArrowed(e.key === 'ArrowDown' ? (at + 1) % options.length : (at <= 0 ? options.length : at) - 1)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            enter()
          // A held key that has just emptied the box stops there.
          } else if (e.key === 'Backspace' && !draft && !e.repeat && mine.length) void change(mine[mine.length - 1]!, -1)
        }} />
      {error && <TagError>{error}</TagError>}
      <div role="listbox" id={id} aria-label="Tags in use" aria-multiselectable className="mt-1 flex max-h-72 flex-col overflow-y-auto">
        {options.map((o, i) => (
          <div key={o.fresh ? '+' : o.tag} id={`${id}-${i}`} role="option" aria-selected={ticked(o.tag)}
            ref={(el) => { if (i === at) el?.scrollIntoView?.({ block: 'nearest' }) }}
            className={cx('flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-sm text-ink hover:bg-hover', i === at && 'bg-action-tint', o.count === 0 && !ticked(o.tag) && 'opacity-50')}
            // The box keeps the focus, for the next tag.
            onMouseDown={(e) => e.preventDefault()} onClick={() => toggle(o)}>
            <span className="w-4 shrink-0">{o.fresh ? <Plus size={15} aria-hidden /> : ticked(o.tag) && <Check size={15} aria-hidden />}</span>
            {o.fresh ? <span className="min-w-0 wrap-anywhere">Add “{o.tag}” as a new tag</span> : <span className={tagChipClasses(o.tag)} data-chip={chipHue(o.tag)}>{o.tag}</span>}
            {o.count !== undefined && <span className="ml-auto shrink-0 text-ink-subtle tabular-nums">{fmtCount(o.count)}</span>}
          </div>
        ))}
      </div>
      {!options.length && <p className="m-0 px-2 py-1.5 text-sm text-ink-subtle">{!known ? 'Loading…' : adds ? 'Type a tag to add it.' : word ? 'No tag matches.' : 'No tags here yet.'}</p>}
    </PickMenu>
  )
}
