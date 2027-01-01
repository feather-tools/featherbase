// #1819: the small pieces a list and an app's own parts beside it are drawn with.
import { useEffect, useLayoutEffect, useRef, useState, type ComponentPropsWithRef, type ReactNode, type RefObject } from 'react'
import { useRowSelection } from '../BulkBar'
import { buttonClasses, iconButtonClasses } from '../Button'
import { cx } from '../cx'
import { OPEN_WINDOW, pressedIn, questionIsOpen } from '../open-window'
import { rowsBetween } from './rules'

/** A button that fits on a list's own lines. */
export const smallButtonClasses = (className = '', variant: 'secondary' | 'quiet' | 'danger' = 'secondary') =>
  buttonClasses({ variant, className: cx('min-h-8 px-3 !text-sm whitespace-nowrap', className) })

/** A button that is only a drawing, with its name for whoever cannot see it. `title`: what resting on it says, where that
 *  is not the name; empty, nothing. The rest is a button's own: its size (`className`), whether what it opens is open. */
export function IconButton({ label, title = label, testid, menu, onClick, className, children, ...rest }: {
  label: string; testid?: string; menu?: boolean; onClick: (at: Element) => void; children: ReactNode
} & Omit<ComponentPropsWithRef<'button'>, 'onClick' | 'children' | 'type' | 'aria-label'>) {
  return <button {...rest} type="button" aria-label={label} title={title || undefined} aria-haspopup={menu ? 'menu' : rest['aria-haspopup']} data-testid={testid} className={iconButtonClasses(cx('shrink-0', className ?? 'size-8'))} onClick={(e) => onClick(e.currentTarget)}>{children}</button>
}

/** An icon and its words, level with each other. */
export const Named = ({ icon, children, className }: { icon?: ReactNode; children?: ReactNode; className?: string }) =>
  <span className={cx('inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap', className)}>{icon}{children !== undefined && <span className="min-w-0 truncate">{children}</span>}</span>

/** What a row says in its cell is also the button that changes it. */
export function ChangeButton({ label, testid, menu = 'dialog', onOpen, children }: { label: string; testid?: string; menu?: 'dialog' | 'menu'; onOpen: (at: Element) => void; children: ReactNode }) {
  return <button type="button" aria-label={label} aria-haspopup={menu} data-testid={testid} onClick={(e) => onOpen(e.currentTarget)}
    className="-mx-1 flex h-8 max-w-[calc(100%+0.5rem)] min-w-0 cursor-pointer items-center rounded-control border-0 bg-transparent px-1 text-left text-sm text-ink hover:!bg-fill focus-visible:outline-2 focus-visible:outline-focus">{children}</button>
}

/** How wide something is drawn, kept up to date: a list beside a record has less room than its window says. */
export function useWidth(of: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(1200)
  useLayoutEffect(() => {
    const box = of.current
    if (!box || typeof ResizeObserver === 'undefined') return
    // A page that is laid out nowhere (a test) has no width to go by.
    const read = () => { if (box.clientWidth) setWidth(box.clientWidth) }, watch = new ResizeObserver(read)
    read()
    watch.observe(box)
    return () => watch.disconnect()
  }, [])
  return width
}

const TYPING = 'input:not([type=checkbox]),textarea,select,[contenteditable=true],[role=separator],featherbase-sidebar,featherbase-bar'
const ASKING = `:is(${OPEN_WINDOW},[role=menu],[role=listbox])`

/** The keys that move through a page. Not while somebody types, nor while a menu or a question is open. `keys` says
 *  whether it took the key. */
export function useListKeys(keys: (key: string) => boolean) {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || pressedIn(e, TYPING) || questionIsOpen()) return
      // Asked before the menu itself hears the key and closes. The platform's bar has menus of its own.
      if ([...document.querySelectorAll(ASKING)].some((open) => !open.closest('featherbase-bar,featherbase-sidebar'))) return
      if (keys(e.key)) e.preventDefault()
    }
    window.addEventListener('keydown', press, true)
    return () => window.removeEventListener('keydown', press, true)
  })
}

/** The picked rows, with Shift for every row between two clicks. They are let go once `settled` is another value: a
 *  change that went through is done with them. */
export function useRangeSelection(scope: string, ids: string[], settled: unknown) {
  const { selected, select } = useRowSelection(scope, ids)
  const last = useRef<string | null>(null)
  useEffect(() => { if (settled) select(new Set()) }, [settled])
  function toggle(id: string, range: boolean) {
    const on = !selected.has(id), next = new Set(selected)
    for (const each of range ? rowsBetween(ids, last.current, id) : [id]) if (on) next.add(each); else next.delete(each)
    last.current = id
    select(next)
  }
  return { ids, selected, select, toggle, clear: () => select(new Set()) }
}
export type RangeSelection = ReturnType<typeof useRangeSelection>
