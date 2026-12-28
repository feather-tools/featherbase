// #1656: what "+ Tag" opens: the tags the whole Table uses, the most used first, to tick, or a new one to type. It stays
// open for the next tag. Its list is asked for when it opens, never with the page, and kept for a minute.
import { useEffect, useId, useRef, useState } from 'react'
import { chipHue } from './Chip'
import { cx } from './cx'
import { SearchInput } from './Field'
import { fmtCount } from './format'
import { Check, Plus } from './icons'
import { storeOf, usePlatform, usePlatformRead } from './platform'
import { PickMenu } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { TagError, tagChipClasses } from './Tags'

interface InUse { tags: { tag: string; count: number }[] }
/** Where the tags a Table uses are read, each with how many rows this person may read carry it. */
const inUsePath = (table: string) => `/api/tags/${encodeURIComponent(table)}`
const KEPT_FOR = 60_000
/** As many as are drawn; typing finds the rest. */
const DRAWN = 50

/** "Email", "email" and "E-mail" are one tag. */
const plain = (tag: string) => tag.toLowerCase().replace(/[\s_-]/g, '') || tag.trim()

/** Puts a change just made into the list held for the Table, so the next opening shows it without asking again. */
export function useTagCounted(table: string): (tag: string, by: 1 | -1) => void {
  const store = storeOf(usePlatform())
  return (tag, by) => store.saved<InUse>(inUsePath(table), ({ tags }) => ({
    tags: (tags.some((t) => t.tag === tag) ? tags : [...tags, { tag, count: 0 }]).map((t) => (t.tag === tag ? { tag, count: t.count + by } : t)).filter((t) => t.count > 0),
  }))
}

type Option = { tag: string; count?: number; fresh?: boolean }

export function TagMenu({ table, mine, anchor, opener, error, change, onClose }: { table: string; mine: string[]; anchor: Anchor; opener: HTMLElement | null; error: string | null; change: (tag: string, by: 1 | -1) => Promise<boolean>; onClose: () => void }) {
  const read = usePlatformRead<InUse>(inUsePath(table), { keep: KEPT_FOR })
  const [draft, setDraft] = useState('')
  // The option an arrow key chose; none: the one that is the word typed.
  const [arrowed, setArrowed] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => input.current?.focus(), [])

  const known = read.data !== undefined || read.error !== undefined
  const word = draft.trim()
  const used: Option[] = [...(read.data?.tags ?? []), ...mine.filter((t) => !read.data?.tags.some((u) => u.tag === t)).map((tag) => ({ tag }))]
  /** The tag in use that `typed` is, however it is spelled. */
  const same = (typed: string) => used.find((o) => o.tag === typed) ?? used.find((o) => plain(o.tag) === plain(typed))
  /** What Enter makes of a word: that tag; else the most used one that begins with it, still to be added; else a new one. */
  const meant = (typed: string) => (same(typed) ?? used.find((o) => !mine.includes(o.tag) && o.tag.toLowerCase().startsWith(typed.toLowerCase())))?.tag ?? typed
  const first = word ? same(word) : undefined
  const found = word ? used.filter((o) => o !== first && (o.tag.toLowerCase().includes(word.toLowerCase()) || plain(o.tag) === plain(word))) : used
  const options: Option[] = (first ? [first, ...found] : found).slice(0, DRAWN)
  if (word && known && !first) options.push({ tag: word, fresh: true })
  const at = arrowed ?? (word ? options.findIndex((o) => o.tag === meant(word)) : -1)

  const add = (tag: string) => {
    void change(tag, 1).then((done) => { if (!done) setDraft((now) => now || tag) })
  }
  // Words entered before the list came wait for it, so one already in use is not added a second way. They are not lost
  // when the list is closed first.
  const early = useRef<string[]>([])
  const addEarly = useRef(() => {})
  addEarly.current = () => { for (const typed of early.current.splice(0)) add(meant(typed)) }
  useEffect(() => { if (known) addEarly.current() }, [known])
  useEffect(() => () => addEarly.current(), [])

  /** A press on an option, or Enter on one an arrow chose with nothing typed: ticks or unticks it. */
  const toggle = ({ tag }: Option) => (mine.includes(tag) ? void change(tag, -1) : add(tag))
  const clear = () => { setDraft(''); setArrowed(null) }
  /** The box is emptied at once, so that the next tag can be typed while this one is saved. A word typed is to be on the
   *  record: one already on it stays. */
  function enter() {
    const option = options[at]
    if (!word) { if (option) toggle(option); return }
    if (!known) early.current.push(word)
    else if (option && !mine.includes(option.tag)) add(option.tag)
    clear()
  }

  return (
    <PickMenu anchor={anchor} label="Tags" width={280} opener={opener} onClose={onClose}>
      <SearchInput ref={input} value={draft} placeholder="Find or add a tag" aria-label="Find or add a tag" data-testid="tag-input" autoComplete="off"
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
          <div key={o.fresh ? '+' : o.tag} id={`${id}-${i}`} role="option" aria-selected={mine.includes(o.tag)}
            ref={(el) => { if (i === at) el?.scrollIntoView?.({ block: 'nearest' }) }}
            className={cx('flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-sm text-ink hover:bg-hover', i === at && 'bg-action-tint')}
            // The box keeps the focus, for the next tag.
            onMouseDown={(e) => e.preventDefault()} onClick={() => { toggle(o); clear() }}>
            <span className="w-4 shrink-0">{o.fresh ? <Plus size={15} aria-hidden /> : mine.includes(o.tag) && <Check size={15} aria-hidden />}</span>
            {o.fresh ? <span className="min-w-0 wrap-anywhere">Add “{o.tag}” as a new tag</span> : <span className={tagChipClasses(o.tag)} data-chip={chipHue(o.tag)}>{o.tag}</span>}
            {o.count !== undefined && <span className="ml-auto shrink-0 text-ink-subtle tabular-nums">{fmtCount(o.count)}</span>}
          </div>
        ))}
      </div>
      {!options.length && <p className="m-0 px-2 py-1.5 text-sm text-ink-subtle">{known ? 'Type a tag to add it.' : 'Loading…'}</p>}
    </PickMenu>
  )
}
