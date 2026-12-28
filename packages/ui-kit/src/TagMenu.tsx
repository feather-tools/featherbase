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
import { tagChipClasses } from './Tags'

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

export function TagMenu({ table, mine, anchor, opener, change, onClose }: { table: string; mine: string[]; anchor: Anchor; opener: HTMLElement | null; change: (tag: string, by: 1 | -1) => Promise<boolean>; onClose: () => void }) {
  const read = usePlatformRead<InUse>(inUsePath(table), { keep: KEPT_FOR })
  const [draft, setDraft] = useState('')
  // Which option Enter takes: none until something is typed or an arrow is pressed.
  const [at, setAt] = useState(-1)
  const [busy, setBusy] = useState(false)
  // Enter pressed before the list came, or while the last tag is being saved: it waits, so a word already in use is not
  // added a second way and none is lost.
  const [waiting, setWaiting] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => input.current?.focus(), [])

  const known = read.data !== undefined || read.error !== undefined
  const word = draft.trim()
  const used: Option[] = [...(read.data?.tags ?? []), ...mine.filter((t) => !read.data?.tags.some((u) => u.tag === t)).map((tag) => ({ tag }))]
  const exact = used.some((o) => o.tag === word) ? (o: Option) => o.tag === word : (o: Option) => plain(o.tag) === plain(word)
  const found = word ? used.filter((o) => o.tag.toLowerCase().includes(word.toLowerCase()) || plain(o.tag) === plain(word)) : used
  // The word itself first, then the most used.
  const options: Option[] = (word ? [...found.filter(exact), ...found.filter((o) => !exact(o))] : found).slice(0, DRAWN)
  if (word && known && !used.some(exact)) options.push({ tag: word, fresh: true })

  async function choose(option: Option | undefined) {
    if (!option || busy) return
    setBusy(true)
    const done = await change(option.tag, mine.includes(option.tag) ? -1 : 1)
    setBusy(false)
    // Kept when refused, to try again; and when more was typed meanwhile.
    if (!done) { setWaiting(false); return }
    const more = input.current?.value !== draft
    if (!more) setDraft('')
    setAt(more ? 0 : -1)
  }
  /** Enter. A word typed is to be on the record: one already on it stays, and only a press or an arrow unticks it. */
  function enter() {
    const option = options[word ? Math.max(at, 0) : at]
    if (word && option && mine.includes(option.tag)) { setDraft(''); setAt(-1) } else void choose(option)
  }
  useEffect(() => {
    if (!waiting || !known || busy) return
    setWaiting(false)
    if (word) enter()
  })

  return (
    <PickMenu anchor={anchor} label="Tags" width={280} opener={opener} onClose={onClose}>
      <SearchInput ref={input} value={draft} placeholder="Find or add a tag" aria-label="Find or add a tag" data-testid="tag-input" autoComplete="off"
        role="combobox" aria-expanded aria-controls={id} aria-activedescendant={options[at] ? `${id}-${at}` : undefined}
        onChange={(e) => { setDraft(e.target.value); setAt(e.target.value.trim() ? 0 : -1); setWaiting(false) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            if (options.length) setAt(e.key === 'ArrowDown' ? (at + 1) % options.length : (at <= 0 ? options.length : at) - 1)
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (word && (!known || busy)) setWaiting(true)
            else enter()
          // A held key that has just emptied the box stops there.
          } else if (e.key === 'Backspace' && !draft && !e.repeat && mine.length && !busy) void choose({ tag: mine[mine.length - 1]! })
        }} />
      <div role="listbox" id={id} aria-label="Tags in use" aria-multiselectable className="mt-1 flex max-h-72 flex-col overflow-y-auto">
        {options.map((o, i) => (
          <div key={o.fresh ? '+' : o.tag} id={`${id}-${i}`} role="option" aria-selected={mine.includes(o.tag)}
            ref={(el) => { if (i === at) el?.scrollIntoView?.({ block: 'nearest' }) }}
            className={cx('flex cursor-pointer items-center gap-2 rounded-control px-2 py-1.5 text-sm text-ink hover:bg-hover', i === at && 'bg-action-tint')}
            // The box keeps the focus, for the next tag.
            onMouseDown={(e) => e.preventDefault()} onClick={() => void choose(o)}>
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
