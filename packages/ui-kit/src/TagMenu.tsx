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
import { usePlatformReads, useSteadyRead } from './platform-reads'
import { PickMenu } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { TagError, tagChipClasses } from './Tags'

/** `row_id`: the tag itself, whose word may have been changed since the list was read. `note`: when to use the tag, as
 *  whoever looks after the tags wrote it (#1656). `former`: the keys of the words it had before. `more`: the Table uses
 *  others too, too many to send at once. */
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

interface TagListProps {
  /** The tags ticked. */
  mine: string[]
  anchor: Anchor
  opener: HTMLElement | null
  error?: string | null
  /** Ticks a tag (1), with its `id` where it is known, or unticks it (-1); false when it was refused. */
  change: (tag: string, by: 1 | -1, id?: string) => Promise<boolean>
  onClose: () => void
}

/** What "+ Tag" opens: the tags in use on the Table, and the word typed as a new one. */
export function TagMenu({ table, ...rest }: TagListProps & { table: string }) {
  return <TagList {...rest} table={table} path={inUsePath(table)} read={usePlatformRead<InUse>(inUsePath(table), { keep: KEPT_FOR })} adds />
}

/** What a list's Tags button opens (#1867): the tags on the rows the list now holds, `asked` for by its filters, to
 *  narrow it by. */
export function TagFilterMenu({ table, asked, ...rest }: TagListProps & { table: string; asked: string }) {
  const path = `${inUsePath(table)}?${asked}`
  // The last list stays while the next one comes, so ticking one does not blank it.
  return <TagList {...rest} table={table} path={path} read={useSteadyRead<InUse>(path, { topics: [`list:${table}`], about: table })} />
}

/** Tags with this word in them. Where the list `read` was cut short the server is asked, under the same `path`. */
function useTagsWith(word: string, table: string, path: string, read: { data?: InUse }) {
  const [asked, setAsked] = useState('')
  const wanted = read.data?.more ? word : ''
  useEffect(() => {
    if (!wanted) { setAsked(''); return }
    const rest = setTimeout(() => setAsked(wanted), RESTS)
    return () => clearTimeout(rest)
  }, [wanted])
  const [answer] = usePlatformReads<InUse>(asked && asked === wanted ? [`${path}${path.includes('?') ? '&' : '?'}find=${encodeURIComponent(asked)}`] : [], [`list:${table}`])
  return { tags: answer?.data?.tags ?? [], searching: Boolean(wanted) && !answer?.data && !answer?.error, error: answer?.error }
}

/** The tags of a list's menu, each on a line of its own that stays where it is while the menu is open, at 0 once no row
 *  left carries it: a tick never moves another tag under the pointer. The ticked ones lead as the menu opens, and again
 *  when another word is typed. */
function useStillLines(used: Option[], word: string, ticked: (tag: string) => boolean, read: { data?: InUse }): Option[] {
  const held = useRef<{ word: string; lines: Option[] } | null>(null)
  if (!read.data) return used
  if (held.current?.word !== word) held.current = { word, lines: [...used.filter((o) => ticked(o.tag)), ...used.filter((o) => !ticked(o.tag))] }
  else {
    // The same tag, though it was renamed meanwhile.
    const now = new Set(used)
    const lines = held.current.lines.map((o) => {
      const line = used.find((u) => (u.row_id && o.row_id ? u.row_id === o.row_id : tagKey(u.tag) === tagKey(o.tag)))
      if (line) now.delete(line)
      // Left out of a list cut short, it may still be on some row: no number is said.
      return line ?? { ...o, count: read.data!.more ? undefined : 0 }
    })
    held.current = { word, lines: [...lines, ...now] }
  }
  return held.current.lines
}

/** Tags to tick, found by typing. `adds`: a word that is none of them is offered as a new tag. */
function TagList({ table, path, read, adds = false, mine, anchor, opener, error, change, onClose }: TagListProps & { table: string; path: string; read: { data?: InUse; error?: Error }; adds?: boolean }) {
  const find = adds ? 'Find or add a tag' : 'Find a tag'
  const [draft, setDraft] = useState('')
  // The option an arrow key chose; none: the one that is the word typed.
  const [arrowed, setArrowed] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const id = useId()
  useEffect(() => input.current?.focus(), [])

  const word = draft.trim()
  const beyond = useTagsWith(word, table, path, read)
  const known = (read.data !== undefined || read.error !== undefined) && !beyond.searching
  const ticked = (tag: string) => mine.some((t) => tagKey(t) === tagKey(tag))
  const sent = read.data?.tags ?? []
  const listed = [...sent, ...beyond.tags.filter((t) => !sent.some((s) => tagKey(s.tag) === tagKey(t.tag)))]
  const inUse: Option[] = [...listed, ...mine.filter((t) => !listed.some((u) => tagKey(u.tag) === tagKey(t))).map((tag) => ({ tag }))]
  const still = useStillLines(inUse, word, ticked, read)
  const used = adds ? inUse : still
  // The word typed comes first: the tag in use that it is, however it is spelled, or was before, else a new one.
  const same = word ? used.find((o) => tagKey(o.tag) === tagKey(word)) ?? used.find((o) => o.former?.includes(tagKey(word))) : undefined
  const found = word ? used.filter((o) => o !== same && tagKey(o.tag).includes(tagKey(word))) : used
  const options: Option[] = (same ? [same, ...found] : found).slice(0, DRAWN)
  if (adds && word && known && !same) options.push({ tag: word, fresh: true })
  const at = arrowed ?? (word ? options.findIndex((o) => o === same || o.fresh) : -1)

  const clear = () => { setDraft(''); setArrowed(null) }
  /** The box is emptied at once, so that the next tag can be typed while this one is saved; a refused one comes back. */
  const add = (tag: string, id?: string) => {
    clear()
    void change(tag, 1, id).then((done) => { if (!done) setDraft((now) => now || tag) })
  }
  const toggle = ({ tag, row_id }: Option) => { if (ticked(tag)) { clear(); void change(tag, -1) } else add(tag, row_id) }
  // Entered before the tags were known: it counts once they are.
  const [entered, setEntered] = useState<string | null>(null)
  useEffect(() => {
    if (!entered || !known) return
    setEntered(null)
    if (same && entered === word) add(same.tag)
  })
  /** What an arrow chose, else the word typed, which one already on the record leaves there. The server gives it the
   *  spelling in use, so nothing waits for the list. */
  function enter() {
    const chosen = arrowed === null ? undefined : options[arrowed]
    if (chosen && !word) toggle(chosen)
    // Where none may be added, a word that is no tag in use does nothing.
    else if (word && (adds || chosen || same)) add((chosen ?? same)?.tag ?? word, (chosen ?? same)?.row_id)
    else if (word && !known) setEntered(word)
  }

  return (
    <PickMenu anchor={anchor} label="Tags" width={280} opener={opener} onClose={onClose}>
      <SearchInput ref={input} value={draft} placeholder={find} aria-label={find} data-testid="tag-input" autoComplete="off"
        role="combobox" aria-expanded aria-controls={id} aria-activedescendant={options[at] ? `${id}-${at}` : undefined}
        onChange={(e) => { setDraft(e.target.value); setArrowed(null); setEntered(null) }}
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
            className={cx('flex cursor-pointer items-start gap-2 rounded-control px-2 py-1.5 text-sm text-ink hover:bg-hover', i === at && 'bg-action-tint', o.count === 0 && 'opacity-50')}
            // The box keeps the focus, for the next tag.
            // The second click of a double click is not one more: ticking a tag found by typing brings the whole list back under it.
            onMouseDown={(e) => e.preventDefault()} onClick={(e) => { if (e.detail < 2) toggle(o) }}>
            <span className="flex h-5 w-4 shrink-0 items-center">{o.fresh ? <Plus size={15} aria-hidden /> : ticked(o.tag) && <Check size={15} aria-hidden />}</span>
            {o.fresh ? <span className="min-w-0 wrap-anywhere">Add “{o.tag}” as a new tag</span> : <span className="flex min-w-0 flex-col items-start gap-0.5">
              <span className={tagChipClasses(o.tag)} data-chip={chipHue(o.tag)}>{o.tag}</span>
              {o.note && <span className="text-xs text-ink-subtle wrap-anywhere">{o.note}</span>}
            </span>}
            {o.count !== undefined && <span className="ml-auto shrink-0 text-ink-subtle tabular-nums">{fmtCount(o.count)}</span>}
          </div>
        ))}
      </div>
      {!options.length && <p className="m-0 px-2 py-1.5 text-sm text-ink-subtle">{beyond.searching ? 'Searching…' : !known ? 'Loading…' : adds ? 'Type a tag to add it.' : read.error || beyond.error ? 'Tags could not be read.' : word ? 'No tag matches.' : 'No tags here yet.'}</p>}
    </PickMenu>
  )
}
