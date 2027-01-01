import { useLayoutEffect } from 'react'

/** A window that is open over the page: a dialog, or a question that must be answered (ConfirmDialog, an alertdialog).
 *  The one selector for "a window is open", or "this is inside one": a key handler that stands down for windows uses
 *  this, so a new kind of window is named here once. A selector list: wrap it in `:is()` to join it to others. */
export const OPEN_WINDOW = '[role="dialog"],[role="alertdialog"]'

/** How many questions are open, kept on the page's root element. A selector cannot see into a shadow root (an open
 *  record, the bar), and a page holds two copies of the kit (the bar's and the page's own), so the count is kept where
 *  every copy and every handler can read it. */
const COUNT = 'data-open-questions'

/** Says, for as long as the part that calls it is drawn, that a question is open over the whole page. */
export function useOpenQuestion() {
  useLayoutEffect(() => {
    const page = document.documentElement
    const add = (by: number) => {
      const now = Number(page.getAttribute(COUNT) ?? 0) + by
      if (now > 0) page.setAttribute(COUNT, String(now)); else page.removeAttribute(COUNT)
    }
    add(1)
    return () => add(-1)
  }, [])
}

/** Whether a question that must be answered is open anywhere on the page, a shadow root included. A key handler that
 *  moves the page stands down while one is. */
export const questionIsOpen = () => document.documentElement.hasAttribute(COUNT)

/** Whether a key was pressed in something `selector` names, or inside it. Unlike `target.closest`, it sees through a
 *  shadow root: there the page is told only the host, not the field that was typed in. */
export const pressedIn = (e: Event, selector: string) =>
  e.composedPath().some((part) => part instanceof Element && part.matches(selector))
