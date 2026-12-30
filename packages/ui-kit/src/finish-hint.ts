import { TEXT_BOX, finishButton, installFinishKey } from './finish-key'

// #1908: says that Cmd+Enter works, and what it will press. While somebody is in a box, the keys stand beside the very
// button they would press, found as the press finds it (finish-key.ts), so the two cannot differ. Like the keys, it is put
// on by the platform for the whole page: no screen asks for it.
//
// It is drawn over the page, in empty room only: nothing moves to make place, and nothing is covered. With no room, and
// for a screen reader, the button itself says it, in its title and aria-keyshortcuts.

const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)
export const FINISH_KEYS = MAC ? '⌘ Enter' : 'Ctrl+Enter'
/** A screen with a hint of its own beside the button (SendHint) carries this on it. */
export const FINISH_HINT = 'data-finish-hint'
const GAP = 10
/** How often it looks again while somebody writes: a button wakes up, or a window opens, without the page saying so. */
const EVERY = 250

interface Spot { left: number; top: number }

/** Whether this element draws a box of its own: room outside it is not the button's. */
function drawsBox(element: Element): boolean {
  const { backgroundColor, borderTopWidth, boxShadow, position } = getComputedStyle(element)
  return !/^(transparent|rgba\(.*, 0\))$/.test(backgroundColor) || parseFloat(borderTopWidth) > 0 || (boxShadow !== 'none' && boxShadow !== '') || position === 'fixed'
}

/** Whether nothing is drawn there but what is behind the button itself. */
function isEmpty(button: Element, { left, top }: Spot, width: number, height: number): boolean {
  if (left < 0 || top < 0 || left + width > window.innerWidth || top + height > window.innerHeight) return false
  const root = button.getRootNode() as Document | ShadowRoot
  for (const x of [0, 0.25, 0.5, 0.75, 1]) for (const y of [0, 1]) {
    const there = root.elementFromPoint?.(left + x * width, top + y * height)
    if (!there?.contains(button) || there === button) return false
    for (let inside = button.parentElement; inside && inside !== there; inside = inside.parentElement) if (drawsBox(inside)) return false
    // Words written straight into what is behind it.
    for (const node of there.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      if ([...range.getClientRects()].some((r) => r.left < left + width && r.right > left && r.top < top + height && r.bottom > top)) return false
    }
  }
  return true
}

/** Where the hint goes: before the button, else before or after the buttons in its line, else under it. */
export function hintSpot(button: Element, width: number, height: number): Spot | null {
  const at = button.getBoundingClientRect(), top = at.top + (at.height - height) / 2
  if (!at.width) return null
  const line = [...button.parentElement!.children].map((each) => each.getBoundingClientRect()).filter((r) => r.width && r.top < at.bottom && r.bottom > at.top)
  const spots = [
    { left: at.left - GAP - width, top },
    { left: Math.min(...line.map((r) => r.left)) - GAP - width, top },
    { left: Math.max(...line.map((r) => r.right)) + GAP, top },
    { left: at.right - width, top: at.bottom + 4 },
  ]
  return spots.find((spot) => isEmpty(button, spot, width, height)) ?? null
}

/** The button the keys would press from this box, where that is worth saying. */
function worthSaying(box: Element): HTMLElement | null {
  // Enter alone does it in a form's one-line box.
  if (box.matches('input') && box.closest('form')) return null
  const button = finishButton(box)
  return button && !button.disabled ? button : null
}

/** "⌘ Enter to raise ticket": in the button's own words, since the hint may stand nearer to Cancel. A long name is left out. */
export function hintWords(button: Element): string {
  const name = button.textContent!.replace(/^[^\p{L}\p{N}]+/u, '').trim()
  return name && name.length <= 28 ? `${FINISH_KEYS} to ${name.toLowerCase()}` : FINISH_KEYS
}

interface Shown { button: HTMLElement; title: boolean; keys: boolean }

const ready = new WeakMap<Document, () => void>()
/** Cmd+Enter on a whole page: it presses, and shows, the button that finishes what is being written. The one line each of
 *  the platform's page entries calls; asked again it changes nothing. Answers the way to stop showing it. */
export function installFinishKeys(page: Document): () => void {
  installFinishKey(page)
  if (!ready.has(page)) ready.set(page, showFinishKeys(page))
  return () => { ready.get(page)?.(); ready.delete(page) }
}

function showFinishKeys(page: Document): () => void {
  const window = page.defaultView!
  if (window.matchMedia?.('(pointer: coarse)').matches) return () => {}
  let box: Element | null = null, shown: Shown | null = null, timer: ReturnType<typeof setInterval> | undefined
  const hint = page.createElement('span')
  hint.setAttribute('aria-hidden', 'true')
  hint.dataset.testid = 'finish-hint'
  // Above an open <dialog> too, which only the browser's top layer is.
  hint.setAttribute('popover', 'manual')
  Object.assign(hint.style, { position: 'fixed', inset: 'auto', margin: '0', padding: '0', border: '0', background: 'none', overflow: 'visible', pointerEvents: 'none', whiteSpace: 'nowrap', fontSize: '12px', lineHeight: '16px', opacity: '0.75' })

  function letGo() {
    hint.remove()
    if (shown?.title) shown.button.removeAttribute('title')
    if (shown?.keys) shown.button.removeAttribute('aria-keyshortcuts')
    shown = null
  }
  function look() {
    const button = box?.isConnected ? worthSaying(box) : null
    if (button !== (shown?.button ?? null)) {
      letGo()
      if (button) {
        shown = { button, title: !button.title, keys: !button.hasAttribute('aria-keyshortcuts') }
        if (shown.title) button.title = FINISH_KEYS
        if (shown.keys) button.setAttribute('aria-keyshortcuts', 'Meta+Enter Control+Enter')
      }
    }
    if (!button || button.parentElement!.querySelector(`[${FINISH_HINT}]`)) return hint.remove()
    // As the page writes there, in light and dark, whoever's page it is.
    const { color, fontFamily } = getComputedStyle(button.parentElement!)
    Object.assign(hint.style, { color, fontFamily })
    const words = hintWords(button)
    if (hint.textContent !== words) hint.textContent = words
    if (!hint.isConnected) {
      hint.style.visibility = 'hidden'
      page.body.append(hint)
      hint.showPopover?.()
    }
    const { width, height } = hint.getBoundingClientRect(), spot = hintSpot(button, width, height)
    if (!spot) return hint.remove()
    Object.assign(hint.style, { left: `${spot.left}px`, top: `${spot.top}px`, visibility: 'visible' })
  }
  function enter(event: Event) {
    const to = event.composedPath()[0]
    leave()
    if (!(to instanceof Element) || !to.matches(TEXT_BOX)) return
    box = to
    look()
    timer = setInterval(look, EVERY)
  }
  function leave() {
    clearInterval(timer)
    box = null
    letGo()
  }
  page.addEventListener('focusin', enter)
  page.addEventListener('focusout', leave)
  window.addEventListener('scroll', look, true)
  window.addEventListener('resize', look)
  return () => {
    leave()
    page.removeEventListener('focusin', enter)
    page.removeEventListener('focusout', leave)
    window.removeEventListener('scroll', look, true)
    window.removeEventListener('resize', look)
  }
}
