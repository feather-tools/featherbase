// #1819: a small menu opened from a row, a card or a button: a short list of choices, or a person to find. It stays
// where it was opened, also when the row it came from has gone.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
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

/** The box itself, for a menu of a page's own: Escape, or a press anywhere else, closes it. */
export function PickMenu({ anchor, label, wide = true, onClose, children }: { anchor: Anchor; label: string; wide?: boolean; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(anchor.bottom + 4)
  useLayoutEffect(() => {
    const height = box.current?.offsetHeight ?? 0
    setTop(Math.max(8, Math.min(anchor.bottom + 4, window.innerHeight - height - 8)))
  }, [anchor])
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    const away = (e: PointerEvent) => {
      const target = e.target as Element | null
      // A picker's own list may float outside the box: a press on it is not a press away.
      if (box.current?.contains(target) || target?.closest?.('[role="listbox"],[role="option"]')) return
      onClose()
    }
    window.addEventListener('keydown', key)
    window.addEventListener('pointerdown', away, true)
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('pointerdown', away, true) }
  }, [onClose])
  return (
    <div ref={box} role="dialog" aria-label={label} data-testid="pick-menu"
      className={raisedClasses(wide ? 'fixed z-40 w-80 p-2' : 'fixed z-40 w-48 p-1.5')} style={{ left: Math.min(anchor.left, window.innerWidth - (wide ? 336 : 208)), top }}>
      {children}
    </div>
  )
}

/** One line of a short menu. `on`: it is the one in force. `bad`: it takes something away. */
export interface PickOption { label: string; icon?: ReactNode; on?: boolean; bad?: boolean }
/** A short list, such as the statuses. The arrow keys move through it. */
export function ChoiceMenu({ anchor, label, options, onPick, onClose }: { anchor: Anchor; label: string; options: PickOption[]; onPick: (label: string, at: number) => void; onClose: () => void }) {
  const [at, setAt] = useState(0)
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  return (
    <PickMenu anchor={anchor} onClose={onClose} label={label} wide={false}>
      <div role="menu" aria-label={label} className="flex flex-col"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const next = (at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length
          setAt(next)
          ;(e.currentTarget.children[next] as HTMLElement | undefined)?.focus()
        }}>
        {options.map(({ label: words, icon, on, bad }, i) => (
          <button key={words} ref={i === 0 ? first : undefined} type="button" role="menuitem" aria-current={on || undefined} className={cx(menuItemClasses(), 'gap-2')}
            onClick={() => onPick(words, i)}>{icon}<span className={cx('flex-1 text-left', bad && 'text-negative')}>{words}</span>{on && <Check size={15} aria-hidden />}</button>
        ))}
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
