// #1799: the one dropdown. A real <select> is the field, so forms, labels, required checks and screen readers work as
// the browser gives them; only the list it opens is ours. The list is read from the select's own options, so a page
// writes plain <option>s and <optgroup>s; `data-dot={statusHue(value)}` gives a status its colour. A finger still gets the device's list, which is better there than ours.
import {
  useEffect, useId, useLayoutEffect, useRef, useState,
  type CSSProperties, type KeyboardEvent, type PointerEvent, type MouseEvent, type Ref, type SelectHTMLAttributes,
} from 'react'
import { cx } from './cx'
import { raisedClasses } from './Card'
import { statusDotClasses } from './Chip'
import { Check } from './icons'
import { useTopLayer } from './TopLayer'

/** A list longer than this gets a search box. */
const SEARCH_FROM = 7
/** Letters typed closer together than this, in milliseconds, are one word. */
const WORD_PAUSE = 800

/** The look of a list to pick from, shared by every picker: the panel, its search box, a group's heading, a choice. */
export const pickList = {
  panel: (className?: string) => raisedClasses(cx('flex flex-col overflow-hidden whitespace-normal p-1.5 font-normal text-ink', className)),
  search: 'sticky -top-1.5 z-10 block w-full shrink-0 border-0 border-b border-border bg-raised px-3 pt-1.5 pb-2.5 text-sm text-ink outline-none placeholder:text-ink-subtle focus-visible:border-focus',
  heading: 'px-3 pt-2 pb-0.5 text-xs font-medium text-ink-muted',
  /** `active` is the choice the arrow keys are on. */
  choice: (active = false, className?: string) => cx(
    'flex min-h-[34px] w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-1 text-left text-sm text-ink',
    active && 'bg-hover', className,
  ),
  empty: 'px-3 py-2 text-sm text-ink-muted',
}

const CHEVRON: CSSProperties = {
  appearance: 'none',
  backgroundImage: 'var(--image-chevron)',
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 0.625rem center',
  backgroundSize: '16px',
}

interface Choice { at: number; label: string; group: string; disabled: boolean; dot?: string }

const choicesOf = (select: HTMLSelectElement): Choice[] =>
  [...select.options].flatMap((o, at) => {
    if (o.hidden) return []
    const group = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement : null
    return [{ at, label: o.label.trim() || 'None', group: group?.label ?? '', disabled: o.disabled || Boolean(group?.disabled), dot: o.dataset.dot }]
  })

/** What the field is called on the page. A label wrapped around the select holds its options too: those are left out. */
function nameOf(select: HTMLSelectElement): string {
  const named = select.getAttribute('aria-label')
  if (named) return named
  const root = select.getRootNode() as Document | ShadowRoot
  const by = select.getAttribute('aria-labelledby')?.split(/\s+/).map((id) => root.getElementById(id)) ?? [...(select.labels ?? [])]
  return by.map((label) => {
    const copy = label?.cloneNode(true) as HTMLElement | undefined
    copy?.querySelectorAll('select, [popover], [role=listbox]').forEach((part) => part.remove())
    return copy?.textContent?.trim() ?? ''
  }).filter(Boolean).join(' ')
}

/** The dropdown with the page's own classes for the field. `Select` is the same with the kit's field style. */
export function Dropdown({ ref, style, children, onPointerDown, onMouseDown, onKeyDown, ...rest }:
  SelectHTMLAttributes<HTMLSelectElement> & { ref?: Ref<HTMLSelectElement> }) {
  const select = useRef<HTMLSelectElement | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const byFinger = useRef(false)
  const word = useRef({ text: '', at: 0 }) // typed on a list with no search box
  const [open, setOpen] = useState(false)
  const [choices, setChoices] = useState<Choice[]>([])
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1) // the choice's place among the select's options
  const searchable = choices.length > SEARCH_FROM
  const needle = query.trim().toLocaleLowerCase()
  const shown = needle ? choices.filter((c) => `${c.group} ${c.label}`.toLocaleLowerCase().includes(needle)) : choices
  const optionId = (at: number) => `${id}-${at}`
  const current = select.current?.selectedIndex ?? -1
  const dotted = choices.some((c) => c.dot)

  useTopLayer(open, panel, select, 'list')

  // Choices can arrive while the list is open.
  useLayoutEffect(() => { if (open && select.current) setChoices(choicesOf(select.current)) }, [open, children])
  useEffect(() => { if (open) (searchable ? search : list).current?.focus({ preventScroll: true }) }, [open, searchable])
  useEffect(() => {
    if (open) panel.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, query])
  useEffect(() => {
    if (!open) return
    const away = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(panel.current!) && !path.includes(select.current!)) setOpen(false)
    }
    window.addEventListener('mousedown', away, true)
    return () => window.removeEventListener('mousedown', away, true)
  }, [open])

  // On the window, before a dialog around the field that listens on the document: Escape closes only the list.
  useEffect(() => {
    if (!open) return
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || !event.composedPath().includes(panel.current!)) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [open])

  const firstOf = (list: Choice[]) => list.find((c) => !c.disabled)?.at ?? -1

  function show(typed = '') {
    const all = choicesOf(select.current!)
    const starts = (c: Choice) => !c.disabled && c.label.toLocaleLowerCase().startsWith(typed.toLocaleLowerCase())
    const long = all.length > SEARCH_FROM
    setChoices(all)
    setQuery(long ? typed : '')
    setActive(!typed ? select.current!.selectedIndex : long
      ? firstOf(all.filter((c) => `${c.group} ${c.label}`.toLocaleLowerCase().includes(typed.toLocaleLowerCase())))
      : all.find(starts)?.at ?? select.current!.selectedIndex)
    setOpen(true)
  }
  function close() {
    setOpen(false)
    select.current?.focus({ preventScroll: true })
  }
  function pick(choice: Choice | undefined) {
    if (!choice || choice.disabled) return
    close()
    const field = select.current!
    if (field.selectedIndex === choice.at) return
    // Changed as the browser would change it, so the page's own onChange, and a form, hear of it.
    field.selectedIndex = choice.at
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }

  /** The keys of the closed field. */
  function fieldKeys(event: KeyboardEvent<HTMLSelectElement>) {
    onKeyDown?.(event)
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || rest.disabled) return
    const letter = event.key.length === 1 && event.key !== ' ' && !event.altKey
    // Off a Mac the browser opens its own list on Enter and F4. On a Mac Enter sends the form.
    const opens = ['ArrowDown', 'ArrowUp', ' ', ...(/Win|Linux|CrOS/.test(navigator.platform) ? ['Enter', 'F4'] : [])]
    if (!letter && !opens.includes(event.key)) return
    event.preventDefault()
    word.current = { text: letter ? event.key.toLocaleLowerCase() : '', at: Date.now() }
    show(letter ? event.key : '')
  }
  /** The keys of the open list. None of them reaches the page: a letter is not a shortcut, Escape closes only this. */
  function listKeys(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return
    if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
    const open = shown.filter((c) => !c.disabled)
    const at = open.findIndex((c) => c.at === active)
    const typing = word.current.text !== '' && Date.now() - word.current.at < WORD_PAUSE
    const to: Record<string, number> = {
      ArrowDown: Math.min(open.length - 1, at + 1), ArrowUp: Math.max(0, at - 1),
      PageDown: Math.min(open.length - 1, at + 8), PageUp: Math.max(0, at - 8),
      // In the search box Home and End move the caret.
      ...(searchable ? {} : { Home: 0, End: open.length - 1 }),
    }
    if (event.key in to) setActive(open[to[event.key]]?.at ?? -1)
    else if (event.key === 'Enter' || (event.key === ' ' && !searchable && !typing)) pick(open[at])
    // The browser then moves on from the field, as Tab would have from it.
    else if (event.key === 'Tab') return close()
    else if (!searchable && event.key.length === 1) {
      const text = (typing ? word.current.text : '') + event.key.toLocaleLowerCase()
      word.current = { text, at: Date.now() }
      // One letter, or the same one again, goes on to the next choice; a word may already be on its choice.
      const again = [...text].every((letter) => letter === text[0])
      const next = [...open.slice(again ? at + 1 : Math.max(0, at)), ...open]
        .find((c) => c.label.toLocaleLowerCase().startsWith(again ? text[0] : text))
      if (next) setActive(next.at)
    } else return
    event.preventDefault()
  }

  const name = open && select.current ? nameOf(select.current) : ''
  return (
    <>
      <select
        ref={(el) => { select.current = el; if (typeof ref === 'function') return ref(el); if (ref) ref.current = el }}
        style={{ ...CHEVRON, ...style }}
        onPointerDown={(event: PointerEvent<HTMLSelectElement>) => { byFinger.current = event.pointerType === 'touch'; onPointerDown?.(event) }}
        onMouseDown={(event: MouseEvent<HTMLSelectElement>) => {
          onMouseDown?.(event)
          if (byFinger.current || event.button !== 0 || rest.disabled) return
          event.preventDefault()
          if (open) return close()
          select.current?.focus({ preventScroll: true })
          show()
        }}
        onKeyDown={fieldKeys}
        {...rest}
      >
        {children}
      </select>
      {open && (
        <div
          ref={panel}
          // platform-part: an app's own stylesheet stops here (Tickets).
          className={pickList.panel('platform-part absolute z-50 m-0 border-0')}
          onKeyDown={listKeys}
          // The list may be drawn inside the field's label, whose click would go to the field.
          onClick={(event) => event.preventDefault()}
          onBlur={(event) => {
            const to = event.relatedTarget
            if (to instanceof Node && (panel.current?.contains(to) || to === select.current)) return
            // Nothing took the focus: the window lost it, or the list was pressed.
            if (to) setOpen(false)
          }}
        >
          {searchable && (
            <input ref={search} type="search" autoComplete="off" data-1p-ignore data-lpignore="true" value={query} aria-label={`Search ${name}`.trim()} placeholder={name ? `${name}…` : 'Search…'}
              aria-controls={`${id}-list`} aria-activedescendant={active >= 0 ? optionId(active) : undefined}
              onChange={(event) => {
                // The search is ours: a form or page around the field hears only of a pick.
                event.stopPropagation()
                const typed = event.target.value
                setQuery(typed)
                const word = typed.trim().toLocaleLowerCase()
                setActive(word ? firstOf(choices.filter((c) => `${c.group} ${c.label}`.toLocaleLowerCase().includes(word))) : current)
              }}
              className={pickList.search} />
          )}
          <div ref={list} id={`${id}-list`} role="listbox" aria-label={name || undefined} tabIndex={-1}
            aria-activedescendant={!searchable && active >= 0 ? optionId(active) : undefined}
            onMouseDown={(event) => event.preventDefault()}
            className={cx('min-h-0 flex-1 overflow-y-auto outline-none', searchable && 'pt-1')}>
            {groupsOf(shown).map(({ group, choices: inGroup }) => {
              const rows = inGroup.map((c) => (
                <div key={c.at} id={optionId(c.at)} role="option" aria-selected={c.at === current} aria-disabled={c.disabled || undefined}
                  data-active={c.at === active || undefined}
                  onMouseMove={() => { if (!c.disabled && c.at !== active) setActive(c.at) }}
                  onClick={() => pick(c)}
                  className={pickList.choice(c.at === active, c.disabled ? 'cursor-not-allowed opacity-50' : undefined)}>
                  {dotted && <span aria-hidden data-choice-dot={c.dot} className={cx('size-2 shrink-0 rounded-full', statusDotClasses(c.dot))} />}
                  <span className="min-w-0 flex-1 break-words">{c.label}</span>
                  {c.at === current && <Check aria-hidden size={16} className="shrink-0 text-action" />}
                </div>
              ))
              return group ? (
                <div key={`${group}-${inGroup[0].at}`} role="group" aria-label={group}>
                  <div aria-hidden className={pickList.heading}>{group}</div>
                  {rows}
                </div>
              ) : rows
            })}
          </div>
          {!shown.length && <p role="status" className={pickList.empty}>{needle ? `Nothing matches “${query.trim()}”` : 'Nothing to choose'}</p>}
        </div>
      )}
    </>
  )
}

/** Choices in their order, side by side ones of one group together. */
function groupsOf(choices: Choice[]): { group: string; choices: Choice[] }[] {
  const groups: { group: string; choices: Choice[] }[] = []
  for (const choice of choices) {
    const last = groups.at(-1)
    if (last && last.group === choice.group) last.choices.push(choice)
    else groups.push({ group: choice.group, choices: [choice] })
  }
  return groups
}
