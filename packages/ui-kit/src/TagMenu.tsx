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
import { usePlatformReads } from './platform-reads'
import { PickMenu } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { TagError, tagChipClasses } from './Tags'

/** `row_id`: the tag itself, whose word may have been changed since the list was read. `note`: when to use the tag, as whoever looks after the tags wrote it (#1656).
 *  `former`: the keys of the words it had before. `more`: the Table uses others too, too many to send at once (#1867). */
interface InUse { tags: { row_id?: string; tag: string; note?: string; former?: string[]; count: number }[]; more?: boolean }
/** Where the tags a Table uses are read, each with how many rows this person may read carry it. */
const inUsePath = (table: string) => `/api/tags/${encodeURIComponent(table)}`
const KEPT_FOR = 60_000
/** As many as are drawn; typing finds the rest. */
const DRAWN = 50
/** How long the typing rests before a word is looked for on the server. */
const RESTS = 200

/** Puts a change just made into the list held for the Table, so the next opening shows it without asking again. */
export function useTagCounted(table: string): (tag: string, by: 1 | -1) => void {
  const store = storeOf(usePlatform())
  // One left out of a list cut short has a number this page does not know, so it stays out.
  return (tag, by) => store.saved<InUse>(inUsePath(table), ({ tags, more }) => (more && !tags.some((t) => tagKey(t.tag) === tagKey(tag)) ? { tags, more } : { more,
    tags: (tags.some((t) => tagKey(t.tag) === tagKey(tag)) ? tags : [...tags, { tag, count: 0 }]).map((t) => (tagKey(t.tag) === tagKey(tag) ? { ...t, count: t.count + by } : t)).filter((t) => t.count > 0),
  }))
}

type Option = { row_id?: string; tag: string; former?: string[]; note?: string; count?: number; fresh?: boolean }

/** The tags in use with this word in them, asked for where the list `read` was cut short. */
function useTagsWith(word: string, table: string, read: { data?: InUse }) {
  const [asked, setAsked] = useState('')
  const wanted = read.data?.more ? word : ''
  useEffect(() => {
    if (!wanted) { setAsked(''); return }
    const rest = setTimeout(() => setAsked(wanted), RESTS)
    return () => clearTimeout(rest)
  }, [wanted])
  const [answer] = usePlatformReads<InUse>(asked && asked === wanted ? [`${inUsePath(table)}?find=${encodeURIComponent(asked)}`] : [], [`list:${table}`])
  return { tags: answer?.data?.tags ?? [], searching: Boolean(wanted) && !answer?.data && !answer?.error }
}

export function TagMenu({ table, mine, anchor, opener, error, change, onClose }: { table: string; mine: string[]; anchor: Anchor; opener: HTMLElement | null; error: string | null; change: (tag: string, by: 1 | -1, id?: string) => Promise<boolean>; onClose: () => void }) {
  const read = usePlatformRead<InUse>(inUsePath(table), { keep: KEPT_FOR })
  const [draft, setDraft] = useState('')
  // The option an arrow key chose; none: the one that is the word typed.
  const [arrowed, setArrowed] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => input.current?.focus(), [])

  const word = draft.trim()
  const beyond = useTagsWith(word, table, read)
  const known = (read.data !== undefined || read.error !== undefined) && !beyond.searching
  const ticked = (tag: string) => mine.some((t) => tagKey(t) === tagKey(tag))
  const sent = read.data?.tags ?? []
  const listed = [...sent, ...beyond.tags.filter((t) => !sent.some((s) => tagKey(s.tag) === tagKey(t.tag)))]
  const used: Option[] = [...listed, ...mine.filter((t) => !listed.some((u) => tagKey(u.tag) === tagKey(t))).map((tag) => ({ tag }))]
  // The word typed comes first: the tag in use that it is, however it is spelled, or was before, else a new one.
  const same = word ? used.find((o) => tagKey(o.tag) === tagKey(word)) ?? used.find((o) => o.former?.includes(tagKey(word))) : undefined
  const found = word ? used.filter((o) => o !== same && tagKey(o.tag).includes(tagKey(word))) : used
  const options: Option[] = (same ? [same, ...found] : found).slice(0, DRAWN)
  if (word && known && !same) options.push({ tag: word, fresh: true })
  const at = arrowed ?? (word ? options.findIndex((o) => o === same || o.fresh) : -1)

  const clear = () => { setDraft(''); setArrowed(null) }
  /** The box is emptied at once, so that the next tag can be typed while this one is saved; a refused one comes back. */
  const add = (tag: string, id?: string) => {
    clear()
    void change(tag, 1, id).then((done) => { if (!done) setDraft((now) => now || tag) })
  }
  const toggle = ({ tag, row_id }: Option) => { if (ticked(tag)) { clear(); void change(tag, -1) } else add(tag, row_id) }
  /** What an arrow chose, else the word typed, which one already on the record leaves there. The server gives it the
   *  spelling in use, so nothing waits for the list. */
  function enter() {
    const chosen = arrowed === null ? undefined : options[arrowed]
    if (chosen && !word) toggle(chosen)
    else if (word) add((chosen ?? same)?.tag ?? word, (chosen ?? same)?.row_id)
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
          <div key={o.fresh ? '+' : o.tag} id={`${id}-${i}`} role="option" aria-selected={ticked(o.tag)}
            ref={(el) => { if (i === at) el?.scrollIntoView?.({ block: 'nearest' }) }}
            className={cx('flex cursor-pointer items-start gap-2 rounded-control px-2 py-1.5 text-sm text-ink hover:bg-hover', i === at && 'bg-action-tint')}
            // The box keeps the focus, for the next tag.
            onMouseDown={(e) => e.preventDefault()} onClick={() => toggle(o)}>
            <span className="flex h-5 w-4 shrink-0 items-center">{o.fresh ? <Plus size={15} aria-hidden /> : ticked(o.tag) && <Check size={15} aria-hidden />}</span>
            {o.fresh ? <span className="min-w-0 wrap-anywhere">Add “{o.tag}” as a new tag</span> : <span className="flex min-w-0 flex-col items-start gap-0.5">
              <span className={tagChipClasses(o.tag)} data-chip={chipHue(o.tag)}>{o.tag}</span>
              {o.note && <span className="text-xs text-ink-subtle wrap-anywhere">{o.note}</span>}
            </span>}
            {o.count !== undefined && <span className="ml-auto shrink-0 text-ink-subtle tabular-nums">{fmtCount(o.count)}</span>}
          </div>
        ))}
      </div>
      {!options.length && <p className="m-0 px-2 py-1.5 text-sm text-ink-subtle">{known ? 'Type a tag to add it.' : beyond.searching ? 'Searching…' : 'Loading…'}</p>}
    </PickMenu>
  )
}
