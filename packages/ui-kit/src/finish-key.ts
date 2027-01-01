// #1894: Cmd+Enter, or Ctrl+Enter, finishes what is being written: it presses the button a person would press next. One
// listener for the whole page, put on by the platform's own entries (the Admin, the bar every app page loads, and the
// frame of a page made in Featherbase), so no screen and no app sets anything up.
//
// Which button, going outwards from the box and stopping at the first answer:
//   1. the one a screen names: `data-finish-button="<the button's id>"` on the box or anything round it. Empty: none, for a
//      box that uses Enter itself, such as one that picks the first match.
//   2. the one primary (or, without one, danger) button after the box, in the smallest part of the page that has one
//   3. in a form, its submit button
// A button counts only for the boxes it stands with: "Post Comment" under a comment is never pressed from the record's
// description above it. Where several could be meant, none is pressed: a wrong guess is worse than a key that does
// nothing. With no button to press, a long text is left, as by clicking elsewhere, which saves one that saves when left.
// A box that has a use of its own for the key says so as always, with preventDefault.

import { OPEN_WINDOW } from './open-window'

export const TEXT_BOX = 'textarea, select, [contenteditable]:not([contenteditable="false"]), input:not([type=button], [type=checkbox], [type=color], [type=file], [type=image], [type=radio], [type=range], [type=reset], [type=submit])'
/** Past one of these, a button belongs to something else on the page. */
const EDGE = `dialog, ${OPEN_WINDOW}, main, nav, aside, body`
/** The kit's buttons carry these words (buttonClasses); an app that draws its own uses the plain ones. */
const LOOKS = ['button.is-primary, button.primary', 'button.is-danger, button.danger']

/** Whether the button stands with this box, and not with another one nearer to it. */
function standsWith(button: Element, box: Element): boolean {
  let around = button.parentElement
  while (around && ![...around.querySelectorAll(TEXT_BOX)].some((each) => !each.matches('[type=search]'))) around = around.parentElement
  return !around || around.contains(box)
}

const shows = (button: HTMLElement) => !button.closest('[hidden], [inert]') && (button.checkVisibility?.() ?? true)

/** The button that finishes what is written in this box. `null`: there is none, or it isn't clear which. */
export function finishButton(box: Element): HTMLButtonElement | HTMLInputElement | null {
  /** The box, or the shadow root's host it is in: what a button is after. */
  let from = box
  for (let at: Element | null = box; at;) {
    const named = at.getAttribute('data-finish-button')
    if (named !== null) return named ? (at.getRootNode() as Document | ShadowRoot).getElementById(named) as HTMLButtonElement | null : null
    if (at instanceof HTMLFormElement) return submitOf(at)
    // What is typed to search finishes nothing but its own form.
    if (!box.matches('[type=search]')) {
      for (const look of LOOKS) {
        const after = [...at.querySelectorAll<HTMLButtonElement>(look)]
          .filter((button) => shows(button) && from.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING && standsWith(button, from))
        if (after.length === 1) return after[0]!
        // In a form its submit button still says which.
        if (after.length > 1) { if (at.closest('form')) break; return null }
      }
    }
    if (at.matches(EDGE) && !at.closest('form')) return null
    const root: Node = at.getRootNode()
    if (!at.parentElement && root instanceof ShadowRoot) at = from = root.host
    else at = at.parentElement
  }
  return null
}

/** The button the browser itself would press for Enter in this form. */
const submitOf = (form: HTMLFormElement) =>
  [...form.elements].find((e): e is HTMLButtonElement | HTMLInputElement => (e instanceof HTMLButtonElement || e instanceof HTMLInputElement) && (e.type === 'submit' || e.type === 'image')) ?? null

/** Listens on a whole page, once however often it is asked. A page entry calls installFinishKeys (finish-hint.ts), which
 *  shows the keys too. */
export function installFinishKey(page: Document): void {
  // The same function each time, so a second listener is the first.
  page.addEventListener('keydown', onKeyDown)
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return
  // Used already (a list open under the box), or an input method is finishing a word with it.
  if (event.defaultPrevented || event.isComposing) return
  // Into any shadow root: the shared bar and the platform's parts on an app's page draw in one.
  const box = event.composedPath()[0]
  if (!(box instanceof Element) || !box.matches(TEXT_BOX)) return
  const button = finishButton(box)
  // A form without a submit button is still sent by Enter. Not where a screen has said that nothing finishes this box.
  const none = !button && box.closest('[data-finish-button=""]'), form = !button && !none ? box.closest('form') : null
  const leaves = !button && !none && box.matches('textarea, [contenteditable]')
  if (!button && !(form && !submitOf(form)) && !leaves) return
  event.preventDefault()
  // Held a moment too long is not a second press.
  if (event.repeat) return
  // A press, not a call of its own: whatever stops the button (busy, disabled, View as) stops this too.
  if (button) button.click()
  else if (form && !submitOf(form)) form.requestSubmit()
  else (box as HTMLElement).blur()
}
