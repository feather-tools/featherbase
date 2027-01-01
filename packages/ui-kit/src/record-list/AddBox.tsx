// #1904: the box at the top of a list that adds to it. It must never be taken for a search: it starts with a plus, and
// while somebody types, a line under it says what Enter does. The next line searches for the same words, and the last one
// opens a few more fields.
//
//   <AddBox noun="Task" onAdd={async ({ words }) => (await addTask(words)).row_id} />
//   <AddBox noun="Task" table="projects.task" column="title" fields={['person', 'about']} />        saves the row itself
//
// In a shared list's header it needs nothing more: the list searches, and shows what was added.
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from '../Button'
import { raisedClasses } from '../Card'
import { ColumnField } from '../ColumnField'
import { pickList } from '../Dropdown'
import { inputClasses } from '../Field'
import { ChevronDown, Plus, Search, X } from '../icons'
import { usePlatform, usePlatformChange } from '../platform'
import { tablePath } from '../table-views'
import { smallButtonClasses } from './parts'

/** Something found for a word typed after a mark. */
export interface AddMatch { id: string; label: string }
/** A character that picks a record from inside the words: # for a project, say. What is picked leaves the words. */
export interface AddMark { mark: string; /** What it picks, by this name in the entry. */ name: string; label: string; find: (query: string) => AddMatch[] | Promise<AddMatch[]> }
/** What is to be added. `values`: what the further fields hold. */
export interface AddEntry { words: string; picked: Record<string, AddMatch>; values: Record<string, unknown> }

/** What the list around the box does for it. */
export interface AddingTo { added: (id?: string) => void; search?: (words: string) => void }
export const AddingToList = createContext<AddingTo | null>(null)

interface Problems { message: string; fields: Record<string, string> }
const problemsOf = (err: unknown): Problems => {
  const { fields = {}, message = '' } = (err ?? {}) as { fields?: Record<string, string>; message?: string }
  return { fields, message: message || 'That did not go through. Try again.' }
}

/** The mark being typed at the end of the words, if any. */
function markAtEnd(words: string, marks: AddMark[]): { mark: AddMark; query: string; start: number } | null {
  const starts = marks.map((mark) => ({ mark, start: words.lastIndexOf(mark.mark) })).filter(({ start }) => start >= 0 && (start === 0 || /\s/.test(words[start - 1]!)))
    .sort((a, b) => b.start - a.start)[0]
  return starts ? { ...starts, query: words.slice(starts.start + starts.mark.mark.length) } : null
}

export interface AddBoxProps {
  /** What it adds, as on a button: "Task". */
  noun: string
  /** What adding is called here: Raise, for a ticket. */
  verb?: string
  placeholder?: string
  marks?: AddMark[]
  /** The Table a row is added to, for its further fields, and to save it where `onAdd` does not. */
  table?: string
  /** The column the words go in, where the box saves the row. */
  column?: string
  /** The further fields, by their columns. One the platform finds wrong is shown too. */
  fields?: readonly string[]
  /** Values every new row starts with, where the box saves it. */
  set?: Record<string, unknown>
  /** Adds it. Resolves to the new row's id, or to whether it was added; what it throws is said under the box. */
  onAdd?: (entry: AddEntry) => Promise<string | boolean | null | undefined>
  /** Unsaid in a list that searches, it is that search. */
  onSearch?: (words: string) => void
  testid?: string
}

export function AddBox({ noun, verb = 'Add', placeholder, marks = [], table, column, fields = [], set, onAdd, onSearch, testid = 'add' }: AddBoxProps) {
  const list = useContext(AddingToList), calls = usePlatform(), changed = usePlatformChange()
  const search = onSearch ?? list?.search
  const [words, setWords] = useState(''), [picked, setPicked] = useState<Record<string, AddMatch>>({}), [values, setValues] = useState<Record<string, unknown>>({})
  const [open, setOpen] = useState(false), [more, setMore] = useState(false), [at, setAt] = useState(0), [busy, setBusy] = useState(false)
  const [problems, setProblems] = useState<Problems | null>(null)
  const [found, setFound] = useState<{ asks: string; matches: AddMatch[] }>({ asks: '', matches: [] })
  /** The mark whose matches were put away with Escape. */
  const [shut, setShut] = useState('')
  const box = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null), id = useId()
  /** Enter came before the matches did: the first is picked once they are here. */
  const waiting = useRef(false)

  const naming = markAtEnd(words, marks), asks = naming ? naming.mark.mark + naming.query : '', picking = Boolean(naming) && asks !== shut
  // What the page has already is there with the letter that asks for it, so that two quick Enters pick and add.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- asked once for each word typed after a mark
  const answered = useMemo(() => naming?.mark.find(naming.query.trim()), [asks]), here = Array.isArray(answered)
  useEffect(() => {
    waiting.current = false
    setAt(0)
    if (!naming || here) return
    let wanted = true
    const answer = (matches: AddMatch[]) => { if (wanted) { setFound({ asks, matches: matches.slice(0, 8) }); setAt(0); if (waiting.current && matches[0]) pick(matches[0]) } }
    void Promise.resolve(answered!).then(answer, () => answer([]))
    return () => { wanted = false }
  }, [asks]) // eslint-disable-line react-hooks/exhaustive-deps
  const waits = Boolean(naming) && !here && found.asks !== asks
  const matches = !picking || waits ? [] : here ? answered.slice(0, 8) : found.matches

  function pick(match: AddMatch) {
    setPicked((was) => ({ ...was, [naming!.mark.name]: { ...match, label: match.label.split(' · ')[0]! } }))
    setWords(words.slice(0, naming!.start).trimEnd() + (naming!.start > 0 ? ' ' : ''))
    box.current?.focus()
  }
  function clear() {
    setWords(''); setPicked({}); setValues({}); setMore(false); setProblems(null); setOpen(false)
  }
  /** The box saves the row by itself: the ordinary save, with what the marks picked under their names. */
  async function save({ words, picked, values }: AddEntry): Promise<string> {
    const made = await calls.post<{ row_id: string }>(tablePath(table!), { ...set, ...values, ...Object.fromEntries(Object.entries(picked).map(([name, { id }]) => [name, id])), [column!]: words })
    // Whoever lists the Table's rows, by either of the names they are read under.
    await changed(`list:${table}`, tablePath(table!))
    return made.row_id
  }
  async function add() {
    if (!words.trim() || busy) return
    setBusy(true); setProblems(null)
    try {
      const made = await (onAdd ?? save)({ words: words.trim(), picked, values })
      if (made) { clear(); list?.added(typeof made === 'string' ? made : undefined) }
    } catch (err) {
      const said = problemsOf(err)
      setProblems(said)
      // A field it cannot do without is there to fill.
      if (table && Object.keys(said.fields).some((name) => name !== column)) setMore(true)
    }
    setBusy(false)
    // Ready for the next one.
    box.current?.focus()
  }

  const said = words.trim(), short = said.length > 40 ? `${said.slice(0, 39)}…` : said, takesMore = Boolean(table) && fields.length > 0
  const offers: { label: ReactNode; key: string; icon: ReactNode; keys?: string; does: () => void }[] = matches.length
    ? matches.map((match) => ({ key: match.id, label: match.label, icon: <span aria-hidden className="w-[15px] text-center text-ink-subtle">{naming!.mark.mark}</span>, does: () => pick(match) }))
    : !said || (picking && waits) ? [] : [
      { key: 'add', label: <>{verb} {noun} <b className="font-semibold">“{short}”</b></>, icon: <Plus size={15} aria-hidden />, keys: 'Enter', does: () => void add() },
      ...(search ? [{ key: 'search', label: <>Search for <b className="font-semibold">“{short}”</b></>, icon: <Search size={15} aria-hidden />, does: () => { search(said); clear() } }] : []),
      ...(takesMore ? [{ key: 'more', label: `${verb} With More Details`, icon: <ChevronDown size={15} aria-hidden />, does: () => { setMore(true); setAt(0) } }] : []),
    ]
  const shown = open && !more && offers.length > 0
  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (step && shown) { e.preventDefault(); return setAt((at + step + offers.length) % offers.length) }
    if (e.key === 'Enter') {
      e.preventDefault()
      if (e.repeat) return
      if (picking && waits) waiting.current = true
      else if (shown) offers[at]?.does()
      else void add()
    } else if (e.key === 'Escape' && (shown || more || said)) {
      // Closes what is open here, and nothing around it; pressed again it empties the box.
      e.preventDefault(); e.stopPropagation()
      if (more) setMore(false)
      else if (matches.length) setShut(asks)
      else if (shown) setOpen(false)
      else clear()
    }
  }
  const asked = [...new Set([...fields, ...Object.keys(problems?.fields ?? {}).filter((name) => name !== column)])]
  return (
    <div ref={root} className="relative flex min-w-0 flex-1 items-center gap-2" data-testid={testid}
      // #1960: what is here is a row once it is added, so only what is not added yet would be lost with the page.
      data-nothing-lost="" data-unsaved={said || Object.keys(picked).length || Object.keys(values).length ? '' : undefined}
      // Left altogether, the lines under it go; what is written stays.
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false) }}>
      <span className="relative flex min-w-0 flex-1">
        <Plus aria-hidden size={16} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-action" />
        <input ref={box} value={words} readOnly={busy} autoComplete="off" placeholder={placeholder ?? `${verb} ${/^[aeio]/i.test(noun) ? 'an' : 'a'} ${noun.toLowerCase()}`} aria-label={`${verb} ${noun}`} data-testid={`${testid}-box`}
          role="combobox" aria-expanded={shown} aria-controls={id} aria-autocomplete="list" aria-activedescendant={shown ? `${id}-${at}` : undefined} aria-invalid={problems?.fields[column ?? ''] ? true : undefined}
          className={inputClasses('min-h-8 min-w-0 flex-1 pl-8')} onFocus={() => setOpen(true)}
          onChange={(e) => { setWords(e.target.value); setOpen(true); setAt(0); setProblems(null) }} onKeyDown={onKeyDown}
          // It adds by itself, so the keys press no other button, nor is one shown for them.
          data-finish-button="" />
      </span>
      {Object.entries(picked).map(([name, { label }]) => (
        <button key={name} type="button" className={smallButtonClasses('shrink-0 gap-1')} aria-label={`Remove ${label}`} data-testid={`${testid}-chosen`}
          onClick={() => { setPicked(({ [name]: _, ...rest }) => rest); box.current?.focus() }}>{marks.find((mark) => mark.name === name)!.mark}{label} <X size={14} aria-hidden /></button>
      ))}
      {shown && (
        <div id={id} role="listbox" aria-label={matches.length ? naming!.mark.label : `${verb} or search`} data-testid={`${testid}-${matches.length ? 'matches' : 'offers'}`} className={pickList.panel('absolute top-full left-0 z-30 mt-1 w-full min-w-72 max-w-md')}>
          {offers.map(({ key, label, icon, keys, does }, i) => (
            <div key={key} id={`${id}-${i}`} role="option" aria-selected={i === at}
              // The press must not take the focus from the box, which would close the lines first.
              onMouseDown={(e) => e.preventDefault()} onClick={does} className={pickList.choice(i === at, 'flex items-center gap-2')}>
              <span className="shrink-0 text-ink-subtle">{icon}</span><span className="min-w-0 flex-1 truncate">{label}</span>{keys && <kbd className="shrink-0 text-xs text-ink-subtle [font-family:inherit]">{keys}</kbd>}
            </div>
          ))}
        </div>
      )}
      {(more || problems) && (
        <div role="group" aria-label={more ? `More about this ${noun.toLowerCase()}` : undefined} data-testid={`${testid}-more`} className={raisedClasses('absolute top-full left-0 z-30 mt-1 flex w-full min-w-72 max-w-md flex-col gap-3 p-3')}
          onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.stopPropagation(); setMore(false); box.current?.focus() } }}>
          {problems && <p role="alert" className="m-0 text-sm text-negative">{more && Object.keys(problems.fields).some((name) => name !== column) ? 'Fill in what is missing, then add it.' : problems.message}</p>}
          {more && <>
            {asked.map((name) => <ColumnField key={name} table={table!} column={name} value={values[name]} values={values} error={problems?.fields[name]} onChange={(value) => setValues((was) => ({ ...was, [name]: value }))} />)}
            <div className="flex justify-end gap-2">
              <Button variant="quiet" disabled={busy} onClick={() => { setMore(false); box.current?.focus() }}>Fewer Details</Button>
              <Button variant="primary" loading={busy} disabled={!said} onClick={() => void add()}>{verb} {noun}</Button>
            </div>
          </>}
        </div>
      )}
    </div>
  )
}
