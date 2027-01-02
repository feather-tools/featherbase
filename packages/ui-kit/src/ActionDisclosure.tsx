import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { buttonClasses } from './Button'
import { ChevronDown } from './icons'
import { menuClasses } from './Menu'
import { OPEN_WINDOW } from './open-window'
import { menuAlign, menuEdge, visibleSpan, type MenuAlign } from './menu-placement'

/** Ordinary links/buttons keep their native keyboard behavior inside the disclosure. */
export function ActionDisclosure({ label, ariaLabel, compact = false, children, open: controlledOpen, onOpenChange }: {
  label: string
  /** The button's name when its label is only a symbol (the sidebar rail's "+", #1248). */
  ariaLabel?: string
  /** No chevron: the button is a square (the sidebar rail, #1248). */
  compact?: boolean
  children: ReactNode
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [localOpen, setLocalOpen] = useState(false)
  const open = controlledOpen ?? localOpen
  const setOpen = onOpenChange ?? setLocalOpen
  const button = useRef<HTMLButtonElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [align, setAlign] = useState<MenuAlign>('end')
  // #1242 (verifier, round 3): the menu is placed fixed under its button, so a
  // scrolling or clipping ancestor (the list's column) never cuts it off; a
  // long menu scrolls inside the window instead.
  const [place, setPlace] = useState<{ top: number; left?: number; right?: number; maxHeight: number }>()
  const id = useId()
  // #1185: measured before the browser paints, so the menu never shows on the clipped side first.
  useLayoutEffect(() => {
    if (!open) return
    const measure = () => {
      // Both are there while it is open: the listeners leave with the menu.
      const box = root.current!.getBoundingClientRect()
      const { width } = menu.current!.getBoundingClientRect(), side = menuAlign(box, width, visibleSpan(root.current!))
      setAlign(side)
      const top = box.bottom + 4
      setPlace({ top, maxHeight: Math.max(160, window.innerHeight - top - 8), ...menuEdge(side, box, width, window.innerWidth) })
    }
    measure()
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [open])
  // #2017: an item that closed the menu is gone, and the focus with it. It goes to the button, so a window the item opened
  // gives it back there. Not when the person went elsewhere, which closes the menu too.
  const wentElsewhere = useRef(false)
  useLayoutEffect(() => {
    if (!open) return
    wentElsewhere.current = false
    const at = button.current!
    return () => {
      const page = at.getRootNode() as Document | ShadowRoot
      if (wentElsewhere.current || !at.isConnected) return
      const held = page.activeElement
      if (!held || held === document.body || !held.isConnected || root.current?.contains(held)) at.focus({ preventScroll: true })
    }
  }, [open])
  return (
    <div
      ref={root}
      className="relative"
      onBlur={(e) => {
        // A dialog opened from this menu renders inside it: closing the menu
        // would take the dialog and anything it has to say with it.
        if (e.currentTarget.querySelector(OPEN_WINDOW)) return
        if (!e.currentTarget.contains(e.relatedTarget)) { wentElsewhere.current = true; setOpen(false) }
      }}
      onKeyDown={(e) => {
        // Closed, it has nothing to close: the key is for the window an item opened.
        if (e.key !== 'Escape' || !open) return
        setOpen(false)
        button.current?.focus()
        e.stopPropagation()
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        aria-label={ariaLabel}
        className={buttonClasses()}
      >
        {label}
        {!compact && <ChevronDown aria-hidden data-chevron size={18} />}
      </button>
      {open && (
        <div
          id={id}
          ref={menu}
          role="group"
          aria-label={ariaLabel ?? label}
          data-align={align}
          style={place ? { position: 'fixed', top: place.top, left: place.left, right: place.right, maxHeight: place.maxHeight, maxWidth: 'calc(100vw - 1rem)' } : undefined}
          className={menuClasses(`${place ? '' : `absolute ${align === 'end' ? 'right-0' : 'left-0'} mt-1 `}z-40 overflow-y-auto`)}
        >
          {children}
        </div>
      )}
    </div>
  )
}
