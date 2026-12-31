// #1819: a small menu opened from a row, a card or a button: a short list of choices, or a person to find. It stays
// where it was opened, also when the row it came from has gone.
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { raisedClasses } from '../Card'
import { cx } from '../cx'
import { Check } from '../icons'
import { menuItemClasses } from '../Menu'
import { PersonPicker } from '../RecordPicker'
import type { Anchor } from './types'

export const anchorOf = (element: Element): Anchor => {
  const { left, top, bottom } = element.getBoundingClientRect()
  return { left, top, bottom }
}

/** Between the box and the window's edges, in pixels. */
const EDGE = 8

/** Places the box under its anchor, and again whenever what is in it changes or the window does: higher up where there
 *  is too little room below, and scrolling where the window is not as tall as it is. It is only moved, never drawn anew,
 *  so what is typed in it and the focus stay. */
function keepInWindow(box: HTMLElement, anchor: Anchor, least: number, grows = false): () => void {
  let width = least
  const { style } = box
  let lowest = Infinity
  function place() {
    const room = window.innerHeight - 2 * EDGE, read = box.scrollTop
    if (grows) { style.width = 'max-content'; width = Math.max(least, Math.ceil(box.getBoundingClientRect().width)) }
    style.width = `${Math.min(width, window.innerWidth - 2 * EDGE)}px`
    style.left = `${Math.max(EDGE, Math.min(anchor.left, window.innerWidth - width - 2 * EDGE))}px`
    // As tall as it wants to be, with a list that floats out of it, as a picker's does.
    style.height = style.overflowY = ''
    const height = Math.max(box.offsetHeight, box.scrollHeight + box.offsetHeight - box.clientHeight)
    if (height > room) { style.height = `${room}px`; style.overflowY = 'auto'; box.scrollTop = read }
    // Once it has gone up it stays there: a search that finds fewer does not pull the box from under the person.
    lowest = Math.max(EDGE, Math.min(lowest, anchor.bottom + 4, window.innerHeight - height - EDGE))
    style.top = `${lowest}px`
  }
  const resized = () => { lowest = Infinity; place() }
  const changed = new MutationObserver(place), grown = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place)
  place()
  // A text box that grows as it is typed in changes nothing but its size.
  grown?.observe(box)
  changed.observe(box, { childList: true, subtree: true, characterData: true })
  window.addEventListener('resize', resized)
  return () => { changed.disconnect(); grown?.disconnect(); window.removeEventListener('resize', resized) }
}

/** The box itself, for a menu of a page's own: Escape, or a press anywhere else, closes it. `held`: something is typed
 *  in it, so a press elsewhere does not throw that away. `scrolls`: it may be taller than the window; a picker's list
 *  inside it then has to float. `opener`: the button that opens and closes it, so a press on that is not a press
 *  away, and Escape goes back to it. */
export function PickMenu({ anchor, label, width = 320, grows = false, held = false, scrolls = false, opener, onClose, children }: { anchor: Anchor; label: string; /** In pixels. */ width?: number; /** As wide as its longest line needs, and at least `width`. */ grows?: boolean; held?: boolean; scrolls?: boolean; opener?: HTMLElement | null; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => keepInWindow(box.current!, anchor, width, grows), [anchor, width, grows])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { onClose(); opener?.focus() } }
    const away = (e: PointerEvent) => {
      const target = e.target as Element | null
      // A picker's own list may float outside the box: a press on it is not a press away.
      if (box.current?.contains(target) || opener?.contains(target) || target?.closest?.('[role="listbox"],[role="option"]')) return
      if (!held) onClose()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', away, true)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', away, true) }
  }, [onClose, held, opener])
  return (
    <div ref={box} role="dialog" aria-label={label} data-testid="pick-menu"
      className={raisedClasses(cx('fixed z-40', width < 240 ? 'p-1.5' : 'p-2', scrolls && 'max-h-[calc(100vh-1rem)] overflow-y-auto'))} >
      {children}
    </div>
  )
}

/** One line of a short menu. `on`: it is the one in force. `bad`: it takes something away. `under`: it starts a part of the
 *  menu, under a line and this heading. */
export interface PickOption { label: string; under?: string; icon?: ReactNode; on?: boolean; bad?: boolean; disabled?: boolean }
/** A short list, such as the statuses. The arrow keys move through it. */
export function ChoiceMenu({ anchor, label, options, width = 192, onPick, onClose }: { anchor: Anchor; label: string; options: PickOption[]; width?: number; onPick: (label: string, at: number) => void; onClose: () => void }) {
  const [at, setAt] = useState(0)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  return (
    <PickMenu anchor={anchor} onClose={onClose} label={label} width={width} grows>
      <div role="menu" aria-label={label} className="flex flex-col"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
          setAt(next)
          ;e.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]')[next]?.focus()
        }}>
        {options.map(({ label: words, under, icon, on, bad, disabled }, i) => (<Fragment key={words}>
          {under && <div role="presentation" className="mt-1 border-t border-border px-3 pt-2 pb-1 text-xs text-ink-subtle">{under}</div>}
          <button ref={i === 0 ? first : undefined} type="button" role="menuitem" aria-disabled={disabled || undefined} aria-current={on || undefined} className={cx(menuItemClasses(), 'gap-2', disabled && 'opacity-50')}
            onClick={() => { if (!disabled) onPick(words, i) }}>{icon}<span className={cx('flex-1 text-left', bad && 'text-negative')}>{words}</span>{on && <Check size={15} aria-hidden />}</button>
        </Fragment>))}
      </div>
    </PickMenu>
  )
}

/** Finds a person, with the platform's own picker. */
export function PersonMenu({ anchor, label = 'Find a person', onPick, onClose }: { anchor: Anchor; label?: string; onPick: (person: string, name: string) => void; onClose: () => void }) {
  return (
    <PickMenu anchor={anchor} onClose={onClose} label={label}>
      <PersonPicker value={null} label={label} placeholder={label} pickOnly inputProps={{ autoFocus: true, 'data-testid': 'pick-person' }}
        onChange={(id, name) => { if (id) onPick(id, (name ?? 'them').split(' · ')[0]!) }} />
    </PickMenu>
  )
}
