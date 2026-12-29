import { cloneElement, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode, type TextareaHTMLAttributes } from 'react'
import { Button, textButtonClasses } from './Button'
import { cx } from './cx'
import { pickList } from './Dropdown'
import { Field, TextArea, inputClasses } from './Field'
import { WRITE_ATTRIBUTE } from './LookOnly'
import { X } from './icons'
import { menuClasses, menuItemClasses } from './Menu'
import { RecordLink } from './RecordLink'

// The small pieces of the comments and history panel (Conversation.tsx, #1654).

/** A person's first name, for a sentence about them. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0]!

const refusalWords = (err: unknown) => (err instanceof Error && err.message ? err.message : 'That did not go through. Try again.')

/** One call to the page at a time: whether it is out, and the words it was refused with. `run` says whether it went through. */
export function useCall() {
  const [busy, setBusy] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  async function run(call: () => Promise<unknown>): Promise<boolean> {
    setBusy(true)
    setRefusal(null)
    try {
      await call()
      return true
    } catch (err) {
      setRefusal(refusalWords(err))
      return false
    } finally {
      setBusy(false)
    }
  }
  return { busy, refusal, run }
}

/** Whether every field in a form is filled in; the browser points at the first that is not. The panel uses no
 *  <form> of its own, because a page may put it inside one. */
export function filledIn(form: HTMLElement | null): boolean {
  return [...form!.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')].every((field) => field.reportValidity())
}

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
const withCommand = (event: KeyboardEvent) => event.metaKey || event.ctrlKey

/**
 * Sending from the keyboard (#1783): `onKeyDown` goes on what holds the boxes, `button` on the button that sends them.
 * Cmd+Enter is the whole page's (finish-key.ts), and finds the button by itself. `oneLine`: there are no lines to make,
 * so Enter alone sends too; it presses the button, so whatever stops a press stops it.
 */
export function useSendKeys({ oneLine = false } = {}) {
  const button = useRef<HTMLButtonElement>(null)
  function onKeyDown(event: KeyboardEvent) {
    // A list of people open under the box has already used the key; an input method uses Enter to finish a word.
    if (!oneLine || withCommand(event) || event.key !== 'Enter' || event.defaultPrevented || event.nativeEvent.isComposing) return
    if (!(event.target as Element).matches('input, textarea')) return
    event.preventDefault()
    // Enter held a moment too long after opening a form is not a second press.
    if (!event.repeat) button.current?.click()
  }
  return { button: { ref: button, 'aria-keyshortcuts': 'Meta+Enter Control+Enter' }, onKeyDown }
}

/** The keys that send, beside the button they press; a touch screen has none. */
export function SendHint({ oneLine = false, verb = 'send' }: { oneLine?: boolean; verb?: 'send' | 'save' | 'close' }) {
  return <span className="text-xs whitespace-nowrap text-ink-subtle pointer-coarse:hidden">{oneLine ? 'Enter' : MAC ? '⌘ Enter' : 'Ctrl+Enter'} to {verb}</span>
}

/** A person to name with an @: `mention` goes after the @. `sharing`: how many have
 *  that name; a name several share reaches nobody. */
export interface FoundMention extends FoundPerson { mention: string; sharing: number }

/** A box to write in that suggests people after an @. */
export function MentionArea({ value, onText, findMentions, ...rest }: Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value' | 'onChange'> & {
  value: string
  onText: (text: string) => void
  findMentions?: (query: string) => Promise<FoundMention[]>
  bare?: boolean
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  /** The @word being typed, up to the caret. */
  const [naming, setNaming] = useState<{ query: string; at: number } | null>(null)
  const [found, setFound] = useState<FoundMention[]>([])
  const [active, setActive] = useState(0)
  const [shared, setShared] = useState<{ name: string; sharing: number } | null>(null)
  const list = useId()
  const query = naming?.query
  /** Where the caret goes once a chosen name is in the box: before the next key is typed. */
  const caretTo = useRef<number | null>(null)
  useLayoutEffect(() => {
    if (caretTo.current === null) return
    box.current?.focus()
    box.current?.setSelectionRange(caretTo.current, caretTo.current)
    caretTo.current = null
  }, [value])

  useEffect(() => {
    if (query === undefined || !findMentions) return setFound([])
    let live = true
    const timer = setTimeout(() => {
      // A search that is not answered leaves the words to be written without suggestions.
      findMentions(query).catch(() => []).then((people) => { if (live) { setFound(people); setActive(0) } })
    }, 150)
    return () => { live = false; clearTimeout(timer) }
    // A page may pass a new function on every render; only a new query looks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query])

  function choose(person: FoundMention) {
    const { query, at } = naming!
    onText(`${value.slice(0, at)}@${person.mention} ${value.slice(at + query.length + 1)}`)
    setShared(person.sharing > 1 ? { name: person.mention.slice(1, -1), sharing: person.sharing } : null)
    setNaming(null)
    caretTo.current = at + person.mention.length + 2
  }
  function onKeyDown(event: KeyboardEvent) {
    if (!naming || !found.length) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) setActive((active + step + found.length) % found.length)
    else if (event.key === 'Enter' || event.key === 'Tab') choose(found[active]!)
    // Escape puts the list away, and only the list: a pane around it stays open.
    else if (event.key === 'Escape') { event.stopPropagation(); setNaming(null) }
    else return
    event.preventDefault()
  }
  return (
    <div className="relative">
      <TextArea ref={box} {...rest} value={value} aria-controls={naming && found.length ? list : undefined}
        aria-activedescendant={naming && found.length ? `${list}-${active}` : undefined}
        onKeyDown={onKeyDown} onBlur={() => setNaming(null)}
        onChange={(event) => {
          const { value: text, selectionStart: caret } = event.target
          onText(text)
          if (!text) setShared(null)
          const word = text.slice(0, caret).match(/(?<![\w.@-])@([\w.@-]*)$/)
          setNaming(word ? { query: word[1]!, at: caret - word[0].length } : null)
        }} />
      {naming && found.length > 0 && (
        <div role="listbox" id={list} aria-label="People to name" data-testid="mention-list" className={pickList.panel('absolute top-full z-20 mt-1 w-80 max-w-full')}>
          {found.map((person, i) => (
            <div key={person.row_id} id={`${list}-${i}`} role="option" aria-selected={i === active} data-testid="mention-option"
              // the list may open below the edge of the screen, and is walked with the arrow keys
              ref={i === active ? (option) => option?.scrollIntoView?.({ block: 'nearest' }) : undefined}
              // The press must not take the focus from the box, which would close the list first.
              onMouseDown={(event) => event.preventDefault()} onClick={() => choose(person)}
              className={pickList.choice(i === active)}>
              {person.label}
            </div>
          ))}
        </div>
      )}
      {shared && <p role="status" data-testid="mention-warning" className="mt-1 text-xs text-caution">{shared.sharing} people are named {shared.name}, so this mention will notify nobody. Ask them to set a username, or name them by it.</p>}
    </div>
  )
}

export interface MenuItem {
  label: string
  /** What choosing it means, under the label. */
  hint?: string
  /** For a choice among several: whether it is the present one. */
  checked?: boolean
  /** It changes something, so while viewing as someone it explains instead. */
  writes?: boolean
  onPick: () => void
}

/** A button that opens a menu under it. It closes on a pick, Escape, or a press elsewhere. */
export function MenuButton({ label, icon, items, align = 'left', small = false, busy = false, className }: {
  label: string
  icon?: ReactNode
  items: MenuItem[]
  align?: 'left' | 'right'
  /** Only its icon, in grey, on a line of text. */
  small?: boolean
  busy?: boolean
  className?: string
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLSpanElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    menu.current!.querySelector('button')!.focus()
    const close = (event: MouseEvent) => { if (!box.current!.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  function shut() {
    setOpen(false)
    box.current!.querySelector('button')!.focus()
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.stopPropagation(); return shut() }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const rows = [...menu.current!.querySelectorAll('button')]
    rows[(rows.indexOf(document.activeElement as HTMLButtonElement) + step + rows.length) % rows.length]!.focus()
  }
  return (
    <span ref={box} className={cx('relative inline-flex', className)}>
      {small
        ? <button type="button" aria-label={label} aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)} className={textButtonClasses({ quiet: true })}>{icon}</button>
        : <Button aria-haspopup="menu" aria-expanded={open} disabled={busy} onClick={() => setOpen(!open)}>{label}{icon}</Button>}
      {open && (
        <div ref={menu} role="menu" aria-label={label} onKeyDown={onKeyDown}
          className={menuClasses(cx('absolute top-full z-20 mt-1', align === 'right' ? 'right-0' : 'left-0'))}>
          {items.map((item) => (
            <button key={item.label} type="button" role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked}
              {...(item.writes && { [WRITE_ATTRIBUTE]: '' })}
              className={menuItemClasses({ className: item.hint ? 'py-1.5' : undefined })}
              onClick={() => { shut(); item.onPick() }}>
              {item.hint
                ? <span><span className="font-semibold">{item.checked && '✓ '}{item.label}</span><span className="block text-xs text-ink-muted">{item.hint}</span></span>
                : item.label}
            </button>
          ))}
        </div>
      )}
    </span>
  )
}

/** `label`: the person in one line, their name first (`personLine`). `can_open`: whether the reader may open them;
 *  missing means yes. */
export interface FoundPerson { row_id: string; label: string; can_open?: boolean }

const DOT = ' · '
const nameOf = (person: FoundPerson) => person.label.split(DOT)[0]!
/** A person in a list to choose from: the name, then who they are in grey. */
function PersonLine({ person }: { person: FoundPerson }) {
  const name = nameOf(person)
  return <span>{name} <span className="text-xs text-ink-muted">{person.label.slice(name.length).trimStart()}</span></span>
}

/** A control among the words of a sentence: named for whoever hears it, and what went wrong under it. */
function InSentence({ label, error, children }: { label: string; error: string | null; children: ReactElement<{ 'aria-label'?: string }> }) {
  return <>{cloneElement(children, { 'aria-label': label })}{error && <span role="alert" className="mt-1 block text-xs text-negative">{error}</span>}</>
}

/** Finds one person by typing part of their name. Only somebody chosen from the list counts. `inSentence`: among words,
 *  so the label is only heard, and whoever is chosen reads as a name. */
export function PersonField({ label, chosen, onChoose, findPeople, disabled, inSentence = false }: {
  label: string
  inSentence?: boolean
  chosen: FoundPerson | null
  onChoose: (person: FoundPerson | null) => void
  findPeople: (query: string) => Promise<FoundPerson[]>
  disabled?: boolean
}) {
  const [typed, setTyped] = useState(chosen?.label ?? '')
  const [open, setOpen] = useState(false)
  const [found, setFound] = useState<FoundPerson[] | null>(null)
  const [active, setActive] = useState(0)
  const [problem, setProblem] = useState<string | null>(null)
  /** The arrows went to someone in the list since it opened. */
  const walked = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const list = useId()
  const [again, setAgain] = useState(false)
  useEffect(() => { if (!open) walked.current = false }, [open])
  // Opened again on somebody chosen, it offers everyone, not only the one it already has.
  const query = chosen ? '' : typed.trim()

  useEffect(() => { input.current?.setCustomValidity(typed && !chosen ? 'Choose someone from the list.' : '') }, [typed, chosen])

  useEffect(() => {
    if (!open) return
    let live = true
    // A short wait, so a name typed quickly is looked up once.
    const timer = setTimeout(async () => {
      let people: FoundPerson[] = []
      let refused: string | null = null
      try { people = await findPeople(query) } catch (err) { refused = refusalWords(err) }
      if (!live) return
      setFound(people)
      setProblem(refused)
      setActive(0)
    }, 150)
    return () => { live = false; clearTimeout(timer) }
    // A page may pass a new function on every render; only a new query looks again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, query])

  function choose(person: FoundPerson) {
    onChoose(person)
    setTyped(person.label)
    setOpen(false)
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') { if (open) event.stopPropagation(); return setOpen(false) }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) {
      event.preventDefault()
      if (open && found?.length) { setActive((active + step + found.length) % found.length); walked.current = true }
      setOpen(true)
    }
    // With somebody chosen, Cmd+Enter sends (#1783) rather than choose again from a list that only reopened.
    if (event.key === 'Enter' && !(chosen && withCommand(event) && !walked.current)) {
      event.preventDefault()
      const person = open && found?.[active]
      if (person) choose(person)
    }
  }
  if (inSentence && chosen) return (
    <span title={chosen.label} className="inline-flex min-h-8 max-w-full items-center gap-0.5 rounded-control bg-chip-violet pl-2.5 text-sm">
      <RecordLink table="Person" rowId={chosen.row_id} name={nameOf(chosen)} canOpen={chosen.can_open ?? true} />
      <button type="button" aria-label="Choose Someone Else" disabled={disabled} onClick={() => { onChoose(null); setTyped(''); setAgain(true) }} className={textButtonClasses({ quiet: true })}><X aria-hidden size={14} /></button>
    </span>
  )
  const Around = inSentence ? InSentence : Field
  return (
    <div className={cx('relative', inSentence && 'w-56 max-w-full')}>
      <Around label={label} error={problem}>
        <input ref={input} autoFocus={again} className={inputClasses()} role="combobox" autoComplete="off" required disabled={disabled} placeholder="Type a name" value={typed}
          aria-expanded={open} aria-controls={list} aria-autocomplete="list" aria-activedescendant={open && found?.length ? `${list}-${active}` : undefined}
          onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown}
          onChange={(event) => { setTyped(event.target.value); onChoose(null); setOpen(true) }} />
      </Around>
      {open && !problem && (
        <div className={pickList.panel(cx('absolute top-full z-20 mt-1 max-h-64 min-w-full overflow-y-auto', inSentence ? 'w-80 max-w-[80vw]' : 'w-full'))}>
          {!found?.length
            ? <p className={pickList.empty}>{found ? 'Nobody by that name can open this record.' : 'Looking…'}</p>
            : (
              <div role="listbox" id={list} aria-label={label}>
                {found.map((person, i) => (
                  <div key={person.row_id} id={`${list}-${i}`} role="option" aria-selected={i === active}
                    // the list may open below the edge of the screen, and is walked with the arrow keys
              ref={i === active ? (option) => option?.scrollIntoView?.({ block: 'nearest' }) : undefined}
              // The press must not take the focus from the box, which would close the list first.
                    onMouseDown={(event) => event.preventDefault()} onClick={() => choose(person)}
                    className={pickList.choice(i === active)}>
                    <PersonLine person={person} />
                  </div>
                ))}
              </div>
            )}
        </div>
      )}
    </div>
  )
}
