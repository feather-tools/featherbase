// UI-006: the picker for a field that links to another Table's rows, the same in the Admin and on any app's page
// (#1670). It searches through the page's PlatformCalls (platform.ts), so it offers only what the server's search gives
// this person: the list read for most Tables, the people search for people. `pickers.ts` says how each Table is
// searched and named.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { NOT_A_LOGIN, UNSEEN_ROW, personLine } from 'shared'
import { recipe } from './cx'
import { inputClasses } from './Field'
import { pickList } from './Dropdown'
import { Check, ChevronDown } from './icons'
import { useNamedPerson } from './people'
import { pickerFor } from './pickers'
import { usePlatform, usePlatformRead } from './platform'
import { useWayToRecord } from './RecordLink'


const status = (err: unknown) => (err as { status?: number } | undefined)?.status
/** The server said no to this person; a missing row, a conflict or its own failure is something else. */
const refused = (err: unknown) => status(err) === 401 || status(err) === 403

interface PickerMeta {
  title_column?: string | null
  readable_columns?: string[] | null
  columns?: { column_name: string }[]
}

/** The target Table's title column, when it is one of its columns the caller may read: a column the caller was not
 *  granted can be neither searched nor shown. */
function readableTitleColumn(meta: PickerMeta | undefined): string | undefined {
  const title = meta?.title_column
  const column = title ? meta.columns?.find((c) => c.column_name === title) : undefined
  if (!column || (meta?.readable_columns && !meta.readable_columns.includes(column.column_name))) return undefined
  return column.column_name
}

/** Where a floating list goes beside its box: below it, or above it when there is more room there and too little
 *  below; it fits in the window either way. */
function placeFor(rect: DOMRect): { top?: number; bottom?: number; left: number; width: number; maxHeight: number } {
  const below = window.innerHeight - rect.bottom - 8
  const above = rect.top - 8
  const across = { left: rect.left, width: Math.max(rect.width, 224) }
  return below < 240 && above > below
    ? { ...across, bottom: window.innerHeight - rect.top + 4, maxHeight: above }
    : { ...across, top: rect.bottom + 4, maxHeight: below }
}

const tablePath = (table: string) => `/api/table/${encodeURIComponent(table)}`

/** A chosen person as the box shows them: the one line everyone reads (#1810), and their name alone. "…" while it comes,
 *  "Unnamed person" when there is none. `given`: the words the page has already. */
function useChosenPerson(id: string | null, given: string | null | undefined): { line: string | null; name: string | null } {
  const person = useNamedPerson(given === undefined ? id : null)
  if (given !== undefined) return { line: id && given, name: id && given }
  if (!id) return { line: null, name: null }
  if (person === undefined) return { line: '…', name: '…' }
  return person ? { line: personLine(person.name, person.label), name: person.name } : { line: 'Unnamed person', name: 'Unnamed person' }
}

/** A record an app's own search found, as the picker offers it. */
export interface FoundRecord {
  /** Its row id, which `onChange` is given. */
  id: string
  name: string
  /** What tells it from another of the same name, after it: a person's code and job, say. */
  detail?: string
}

export interface RecordPickerProps {
  /** The Table whose rows are offered. */
  table: string
  /** Where the value is a row, when that is not `table`: a link to a view picks among the view's rows but holds a row
   *  of its base (#1021). */
  rowsTable?: string
  value: unknown
  /** The picked row's id and its name as shown; null when a grid cell is emptied. */
  onChange: (value: string | null, label?: string) => void
  /** The field's column name, for the controls' test ids. */
  name?: string
  /** The field's label, for the search box's name. */
  label?: string
  placeholder?: string
  className?: string
  /** The box's own attributes (its id, its name for assistive tools). */
  inputProps?: Record<string, unknown>
  /** A list filter: it only picks existing rows, and shows only what it filters by. */
  forFilter?: boolean
  /** #1273: only picks an existing row; typed text that was never picked goes. */
  pickOnly?: boolean
  /** Inside a scrolling frame (a grid of nested rows): the list is placed over the page under the box, so the frame
   *  cannot cut it off. */
  floating?: boolean
  /** The app's own search, in place of the platform's, for a page that offers fewer records than the person could find
   *  elsewhere. The app's server decides who or what is found; nothing else is offered. Null: too little is typed to
   *  search by, and the list says `words.start`. */
  find?: (typed: string) => Promise<readonly FoundRecord[] | null>
  /** Filters every search carries besides the picker's own (#881). */
  filters?: unknown[]
  /** Rows the page has already chosen, left out of what is offered. */
  exclude?: readonly string[]
  /** A link to a row of any Table: a row of a Table the person can't read is shown as "<Table> (no access)" (#881). */
  anyTable?: boolean
  /** The chosen value's name, when the page already has it (the Admin batches them). For a person, leave it out: the
   *  box then shows who they are, as the list did. */
  valueLabel?: string | null
  /** Whether the chosen row is one this person can't read, when the page already knows. */
  unseen?: boolean
  /** The page's own ways to the chosen row, drawn beside it (the Admin's "show in the pane" and "open"), in place of the
   *  platform's one: a link to the row's record, where the person may open its Table. */
  ends?: ReactNode
  /** The page's own way to make a new row, at the end of the list. */
  createNew?: ReactNode
  /** What the list says when nothing was found, when the search was refused, and when it failed. A search refused or
   *  failed with no words given offers nothing, as the Admin does. */
  words?: { none?: string; refused?: string; failed?: string; start?: string }
}

export function RecordPicker({
  table: target, rowsTable: base, value, onChange, name, label, placeholder, className = inputClasses(), inputProps = {},
  forFilter = false, pickOnly = false, floating = false, find, filters: extraFilters = [], exclude = [], anyTable = false,
  valueLabel: givenLabel, unseen: givenUnseen, ends, createNew, words = {},
}: RecordPickerProps) {
  const calls = usePlatform()
  const rowsTable = base ?? target
  const column = name ?? target
  const fieldName = label ?? column
  const box = useRef<HTMLInputElement>(null)
  const searchBox = useRef<HTMLInputElement>(null)
  // A click means "show me the list": the typing goes to its search box (#1019).
  // Tabbing in stays on the box, so the keyboard walks a form as before.
  const clicked = useRef(false)
  const listBox = useRef<HTMLDivElement>(null)
  // Focus handed back to the box from its list is not a new search (#1019).
  const handingBack = useRef(false)
  function backToBox() {
    clearTimeout(timer.current)
    searchVersion.current++
    handingBack.current = true
    box.current?.focus()
    handingBack.current = false
  }
  const [place, setPlace] = useState<{ top?: number; bottom?: number; left: number; width: number; maxHeight: number } | null>(null)
  // #793: a Table with no picker of its own is searched and shown by its title column, never by its row id — only
  // when the caller may read that column; otherwise it stays searched and shown by row id.
  const own = pickerFor(target)
  // People are searched and named through the people directory, so their Table's details are never needed.
  const targetMeta = usePlatformRead<PickerMeta>(target && !own.peopleSearch ? `${tablePath(target)}:meta` : null)
  const metaPending = Boolean(target) && !own.peopleSearch && targetMeta.loading && !targetMeta.data && !targetMeta.error
  const title = readableTitleColumn(targetMeta.data)
  const picker = own.labelField === null && own.searchField === 'row_id' && !own.peopleSearch && title
    ? { ...own, searchField: title, labelField: title }
    : own
  const [query, setQuery] = useState<string | null>(null) // null = not searching
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<{ value: string; label: string; detail?: string }[]>([])
  // The app's own search has too little to go by.
  const [tooLittle, setTooLittle] = useState(false)
  // Why the last search offered nothing, when it was refused or failed and the page has words for it.
  const [trouble, setTrouble] = useState<string | null>(null)
  // The chosen row, read as this person: its title names it, and a refusal means they can't read it. Not read when
  // the page has said both already, or has said whether it's readable and there is no title to name it by.
  const told = givenUnseen !== undefined && (givenLabel !== undefined || picker.labelField === null)
  const chosen = usePlatformRead<Record<string, unknown>>(
    !picker.peopleSearch && !told && value && rowsTable ? `${tablePath(rowsTable)}/${encodeURIComponent(String(value))}` : null,
  )
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const blurTimer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const searchVersion = useRef(0)
  useEffect(() => () => {
    clearTimeout(timer.current)
    clearTimeout(blurTimer.current)
    searchVersion.current++
  }, [])
  // A filter has its own clear control and stays a filter.
  const hasValue = Boolean(value) && query === null && !forFilter && !pickOnly && !(anyTable && targetMeta.error)

  // The floating list is drawn beside the box. When the page scrolls or the window resizes it follows the box, and
  // closes only once the box has left the window: a field near the bottom edge is nudged into view as it takes focus,
  // and that small scroll must not close the list it just opened (#1249's tours).
  useEffect(() => {
    if (!floating || !open) return
    const follow = (event: Event) => {
      // The list's own scrolling isn't the page moving away from it.
      if (event.target instanceof Node && listBox.current?.contains(event.target)) return
      const rect = box.current?.getBoundingClientRect()
      if (!rect || rect.bottom < 0 || rect.top > window.innerHeight) setOpen(false)
      else setPlace(placeFor(rect))
    }
    window.addEventListener('scroll', follow, true)
    window.addEventListener('resize', follow)
    // The page can also move the box with no scroll at all (a bar or banner drawn above it as data arrives): each
    // frame, a box that moved takes its list with it, so the list never stays where the box used to be.
    let seen = ''
    let frame = requestAnimationFrame(function track() {
      const rect = box.current?.getBoundingClientRect()
      const at = rect ? `${rect.top} ${rect.bottom} ${rect.left} ${rect.width} ${window.innerHeight}` : ''
      if (rect && at !== seen) setPlace(placeFor(rect))
      seen = at
      frame = requestAnimationFrame(track)
    })
    return () => {
      window.removeEventListener('scroll', follow, true)
      window.removeEventListener('resize', follow)
      cancelAnimationFrame(frame)
    }
  }, [floating, open])

  useEffect(() => {
    if (open && clicked.current && query === null) searchBox.current?.focus()
    clicked.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  function openList() {
    // A box partly outside the window is brought in first: a list placed beside a box nobody can see is a list
    // nobody can reach.
    const seen = floating ? box.current?.getBoundingClientRect() : undefined
    if (seen && (seen.top < 0 || seen.bottom > window.innerHeight)) box.current?.scrollIntoView?.({ block: 'nearest' })
    const rect = floating ? box.current?.getBoundingClientRect() : undefined
    setPlace(rect ? placeFor(rect) : null)
    setOpen(true)
  }

  // A click can beat the target's details here: the search reads the picker as it is by then, and runs again if the
  // name column arrives after it.
  const latestPicker = useRef(picker)
  latestPicker.current = picker
  // A Table named by its title column is searched only once its details have settled: before then the options could
  // only be bare row ids ("TN", "KL"), which a slow connection left on screen (the #1259 flake). Until then the list
  // says Loading….
  const waitsForTitle = !find && own.labelField === null && own.searchField === 'row_id' && !own.peopleSearch
  const titleSettled = !waitsForTitle || !metaPending
  const latestSettled = useRef(titleSettled)
  latestSettled.current = titleSettled
  // A list opened only to say Loading…, which a refused search closes again.
  const openedToWait = useRef(false)
  useEffect(() => {
    if (open) search(query ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picker.labelField, titleSettled])

  function search(q: string) {
    const version = ++searchVersion.current
    clearTimeout(timer.current)
    // Open, saying Loading…; asked again once the title is known (the effect above).
    if (!latestSettled.current) { openedToWait.current = true; openList(); return }
    timer.current = setTimeout(async () => {
      const picker = latestPicker.current
      const left = new Set(exclude)
      try {
        if (find) {
          const found = await find(q)
          if (version !== searchVersion.current) return
          setOptions((found ?? []).filter((each) => !left.has(each.id)).map(({ id, name, detail }) => ({ value: id, label: name, detail })))
          setTooLittle(!found)
          setTrouble(null)
          openList()
          return
        }
        if (picker.peopleSearch) {
          // Name or email address — never the id. The search answers a few at most, so a page that
          // has left out many may see fewer.
          const res = await calls.get<{ people: { row_id: string; label: string }[] }>(`/api/people/pick?q=${encodeURIComponent(q)}`)
          if (version !== searchVersion.current) return
          setOptions(res.people.filter((p) => !left.has(p.row_id)).map((p) => ({ value: p.row_id, label: p.label })))
          setTrouble(null)
          openList()
          return
        }
        const label = picker.labelField
        const ask = new URLSearchParams()
        // The rows the page has chosen already are left out by the search itself, so the ten it answers are all new.
        const filters = [...picker.filters, ...extraFilters, ...(exclude.length ? [['row_id', 'not in', exclude]] : []),
          ...(q ? [[picker.searchField, 'like', `%${q}%`]] : [])]
        if (filters.length) ask.set('filters', JSON.stringify(filters))
        ask.set('fields', JSON.stringify(label ? ['row_id', label] : ['row_id']))
        // #1019: by the name shown. Row ids alone keep the list's own fast order.
        if (label) ask.set('order_by', `${label} asc`)
        ask.set('limit_page_length', '10')
        const res = await calls.get<{ data: (Record<string, unknown> & { row_id: string })[] }>(`${tablePath(target)}?${ask}`)
        if (version !== searchVersion.current) return
        setOptions(res.data.filter((r) => !left.has(r.row_id))
          .map((r) => ({ value: r.row_id, label: label ? String(r[label] ?? '') || r.row_id : r.row_id })))
        setTrouble(null)
        openList()
      } catch (err) {
        if (version !== searchVersion.current) return
        setOptions([])
        // Only a refusal means the person may not; anything else, the server's own failure included, was not answered.
        const said = refused(err) ? words.refused : words.failed
        setTrouble(said ?? null)
        // Where the page has words for it, the list says them; otherwise a Table this person may not read lists
        // nothing, not even an empty list.
        if (said) openList()
        else if (openedToWait.current) setOpen(false)
      } finally {
        if (version === searchVersion.current) openedToWait.current = false
      }
    }, 150)
  }

  const person = useChosenPerson(picker.peopleSearch && value ? String(value) : null, givenLabel)
  // The box keeps the words its person was just picked by: they told two of a name apart. A page read afresh asks again.
  const [picked, setPicked] = useState<{ value: string; label: string; detail?: string } | null>(null)
  const line = givenLabel === undefined && picked && picked.value === value ? [picked.label, picked.detail].filter(Boolean).join(' · ') : person.line
  const valueLabel = picker.peopleSearch
    // A list filter keeps the name alone.
    ? (forFilter ? person.name : line)
    : givenLabel !== undefined ? givenLabel
    : picker.labelField && chosen.data ? String(chosen.data[picker.labelField] ?? '') || null : null
  // #881: the Table is the reader's only clue; the row's name stays private.
  const noAccess = anyTable && Boolean(value) && Boolean(targetMeta.error)
  // #910 D3: a row the viewer cannot read is named neutrally, never by its id, and offers no way to it.
  const unseen = !picker.peopleSearch && Boolean(value) && !noAccess
    && (givenUnseen ?? (refused(chosen.error) || status(chosen.error) === 404))
  const shown = query ?? (noAccess ? `${target} (no access)` : null) ?? (unseen ? UNSEEN_ROW : valueLabel ?? String(value ?? ''))
  // Every record shown is a way to it (#1227): where the page gives no ways of its own, the chosen row opens on the
  // app's own page for it, else its Featherbase record, where the person can open it: a record link's rule (#1703).
  const ownWay = ends === undefined && !forFilter && hasValue && Boolean(rowsTable)
  const wayTo = useWayToRecord(rowsTable ?? '', String(value ?? ''), ownWay ? 'ask' : false)
  const theEnds = ends !== undefined ? ends : ownWay && wayTo !== null && !unseen && !noAccess ? (
    <a href={wayTo} aria-label={`Open ${(picker.peopleSearch ? person.name : valueLabel) ?? 'the chosen record'}`} title="Open" data-testid={`link-open-${column}`}
      className="rounded px-1 text-sm text-ink-subtle hover:text-action">↗</a>
  ) : null
  const showEnds = hasValue && !unseen && theEnds != null

  // A link the person cannot see is not theirs to change: neutral words, no box and no picker, and the stored link is
  // saved as it was.
  if (unseen && !forFilter)
    return (
      <div id={typeof inputProps.id === 'string' ? inputProps.id : undefined} aria-label={typeof inputProps['aria-label'] === 'string' ? inputProps['aria-label'] : undefined}
        className="flex min-h-9 items-center text-sm italic text-ink-muted" data-testid={`link-unseen-${column}`}>
        {UNSEEN_ROW}
      </div>
    )

  function pick(option: { value: string; label: string; detail?: string }) {
    setPicked(option)
    onChange(option.value, option.label)
    setQuery(null)
    setOpen(false)
  }

  // #1019: the arrows walk the list and Escape closes it; Tab leaves the box for the next field, so the list's own
  // controls are off the Tab order.
  function moveThroughList(event: KeyboardEvent<HTMLDivElement>) {
    if (!open) {
      // A grid's arrows move between its cells.
      if (event.key === 'ArrowDown' && !floating) search(query ?? '')
      return
    }
    if (event.key === 'Escape') {
      event.stopPropagation()
      setOpen(false)
      // Whatever was being searched for was never picked.
      setQuery(null)
      backToBox()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      event.stopPropagation()
      const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-testid="link-option"],[data-testid="link-create-new"]')]
      const at = items.indexOf(document.activeElement as HTMLElement)
      const next = event.key === 'ArrowDown' ? at + 1 : at - 1
      if (next >= items.length) return
      if (next < 0) searchBox.current?.focus()
      else items[next].focus()
    }
  }

  function leave() {
    // A search still waiting must not reopen the list on a cell left behind.
    clearTimeout(timer.current)
    searchVersion.current++
    clearTimeout(blurTimer.current)
    blurTimer.current = setTimeout(() => {
      setOpen(false)
      // A filter shows only what it filters by, and a grid cell what will be saved: text typed but never picked goes.
      if (forFilter || floating || pickOnly) setQuery(null)
    }, 150)
  }

  return (
    <div className="relative" onKeyDown={moveThroughList}>
      <input
        ref={box}
        type="text"
        role="combobox"
        aria-expanded={open}
        placeholder={forFilter ? `Filter ${fieldName}…` : placeholder ?? `Search ${fieldName}…`}
        value={shown}
        // A person's line can be longer than its box.
        title={picker.peopleSearch && query === null ? line ?? undefined : undefined}
        onMouseDown={() => { clicked.current = true }}
        // Focus doesn't fire again on a box that kept it, as after Escape.
        onClick={() => { if (!open) search(query ?? (picker.labelField ? '' : shown)) }}
        onFocus={() => {
          clearTimeout(blurTimer.current)
          if (!handingBack.current) search(query ?? (picker.labelField ? '' : shown))
        }}
        onBlur={leave}
        onChange={(e) => {
          setQuery(e.target.value)
          // In a grid, emptying the cell removes the link (Codex on #874); other typed text still has to be picked.
          if (floating && e.target.value === '') onChange(null)
          search(e.target.value)
        }}
        className={recipe(className, showEnds ? 'pr-14 text-ellipsis' : 'pr-8 text-ellipsis')}
        {...NOT_A_LOGIN}
        {...inputProps}
      />
      {/* It reads as a picker, not a box to know the value for (#1019). */}
      {!showEnds && (
        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-ink-subtle" data-testid={`link-chevron-${column}`}>
          <ChevronDown aria-hidden size={16} />
        </span>
      )}
      {showEnds && <span className="absolute inset-y-0 right-2 flex items-center gap-0.5">{theEnds}</span>}
      {open && (
        <div
          ref={listBox}
          // Off the Tab order, which a browser otherwise gives a list that scrolls.
          tabIndex={-1}
          className={place
            ? pickList.panel('fixed z-30 overflow-y-auto')
            : pickList.panel('absolute z-10 mt-1 max-h-80 w-full min-w-56 overflow-y-auto')}
          style={place ?? undefined}
          onFocus={() => clearTimeout(blurTimer.current)}
          onBlur={leave}
          data-testid={`link-options-${column}`}
        >
          {/* Pick-only: the field above is the search, so a second box would only echo it. */}
          {!pickOnly && <input
            ref={searchBox}
            type="search"
            aria-label={`Search ${fieldName}`}
            placeholder="Search…"
            value={query ?? ''}
            tabIndex={-1}
            onChange={(e) => {
              setQuery(e.target.value)
              search(e.target.value)
            }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }}
            data-testid="link-search"
            className={pickList.search}
            {...NOT_A_LOGIN}
          />}
          {titleSettled && options.map((o) => (
            <button
              key={o.value}
              type="button"
              tabIndex={-1}
              // A filter is no part of a record; anything else picked may not be saved yet (#1960).
              data-choice={forFilter ? undefined : ''}
              onMouseDown={() => pick(o)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' && e.key !== ' ') return
                e.preventDefault()
                pick(o)
                backToBox()
              }}
              className={pickList.choice(false, 'shrink-0 hover:bg-hover focus-visible:bg-hover focus-visible:outline-none')}
              data-testid="link-option"
            >
              <span className="min-w-0 flex-1 break-words">{o.label}{o.detail && <span className="text-ink-muted"> · {o.detail}</span>}</span>
              {o.value === value && <Check aria-hidden size={16} className="shrink-0 text-action" />}
            </button>
          ))}
          {!titleSettled && (
            <p className={pickList.empty} data-testid="link-options-loading">Loading…</p>
          )}
          {titleSettled && trouble && (
            <p role="alert" className="px-3 py-1.5 text-sm text-negative">{trouble}</p>
          )}
          {titleSettled && !trouble && !options.length && (
            <p className={pickList.empty}>{tooLittle ? words.start ?? 'Type to search' : words.none ?? 'No matches'}</p>
          )}
          {!forFilter && !pickOnly && createNew}
        </div>
      )}
    </div>
  )
}

/** The one picker for a person (#1670): found by name or email address through the people search, which answers anyone
 *  signed in (#1771), also by @username or employee code for whoever may read those, and shown by the one line everyone reads (#1810), never by id. The same in the Admin, in assigning and sharing, and on any app's page. */
export function PersonPicker({ name = 'person', label = 'Person', placeholder = 'Name or email', words, ...props }:
  Omit<RecordPickerProps, 'table' | 'rowsTable' | 'anyTable'>) {
  // A search that was not answered says so, rather than showing an empty list.
  const said = { refused: 'People could not be read.', failed: 'People could not be read.', ...words }
  return <RecordPicker table="Person" name={name} label={label} placeholder={placeholder} words={said} {...props} />
}
