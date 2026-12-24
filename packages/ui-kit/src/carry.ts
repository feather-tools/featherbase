// #1710: carrying a board's card or a calendar's event with the pointer, picked up anywhere on it, its name too.
import { useEffect, useRef, useState, type DragEvent, type PointerEvent } from 'react'

/** Cursor and text of something that may be carried: its name is a link, and dragging selects no text. */
export const CARRIED_CLASSES = 'cursor-grab select-none [&_a]:cursor-grab'

/**
 * What is being carried, and the props that let a thing be picked up. `drop` hears what was under the pointer when it
 * let go inside `view`; let go anywhere else, the drag just ends. Escape cancels it, and letting go then does nothing.
 * The name is a link: a click still opens it, its menu button does not pick up, and the browser does not drag it.
 */
export function useCarry<T>(view: { current: HTMLElement | null }, drop: (item: T, onto: Element) => void) {
  const [carrying, setCarrying] = useState<T | null>(null)
  const latest = useRef(drop)
  latest.current = drop
  const drag = useRef<AbortController | null>(null)
  useEffect(() => () => drag.current?.abort(), [])

  function pickUp(item: T) {
    drag.current?.abort()
    const { signal } = (drag.current = new AbortController())
    let cancelled = false
    const end = () => { drag.current?.abort(); setCarrying(null) }
    // On the window: the pointer may let go outside the view.
    window.addEventListener('pointerup', (e) => {
      end()
      if (cancelled) return swallowClick()
      const onto = document.elementFromPoint(e.clientX, e.clientY)
      if (onto && view.current?.contains(onto)) latest.current(item, onto)
    }, { signal })
    window.addEventListener('pointercancel', end, { signal })
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || cancelled) return
      // This Escape is the drag's: it closes nothing else.
      e.preventDefault()
      e.stopPropagation()
      cancelled = true
      setCarrying(null)
    }, { signal, capture: true })
    setCarrying(item)
  }

  const carry = (item: T) => ({
    onPointerDown: (e: PointerEvent) => { if (!e.button && !e.ctrlKey) pickUp(item) },
    onDragStart: (e: DragEvent) => e.preventDefault(),
  })
  return [carrying, carry] as const
}

/** The click the browser makes of the release that has just happened, if it makes one, opens nothing. */
function swallowClick() {
  const swallow = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation() }
  window.addEventListener('click', swallow, { capture: true, once: true })
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }))
}
