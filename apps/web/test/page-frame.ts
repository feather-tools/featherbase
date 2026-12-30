// #1410: a runtime page without a browser. The page is drawn in a frame, and jsdom loads none; this plays the
// frame's part: for each one the shell puts on screen it says the frame is ready, takes the port the shell answers
// with, and lets the frame's own code (src/page-frame/start.ts) draw the page in the test's document. Everything
// between is real. Module scripts do not run in jsdom: a page in a test writes a plain <script>.
import { PAGE_READY } from 'shared'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { startPage } from '../src/page-frame/start'

/** Call before rendering; the answer puts everything back. `functions`: what the page's script defines for its columns. */
export function drawFramesHere(...functions: string[]): () => void {
  // Vitest's window is not the one jsdom runs a page's script in: each is shown what the other defines.
  const pages = (globalThis as unknown as { jsdom: { window: Window } }).jsdom.window
  Object.defineProperty(pages, 'fb', { get: () => (globalThis as { fb?: unknown }).fb, configurable: true })
  for (const name of functions) Object.defineProperty(globalThis, name, { get: () => (pages as unknown as Record<string, unknown>)[name], configurable: true })
  const drawn = new Map<Element, () => void>()
  const look = () => {
    for (const [frame, stop] of drawn) if (!frame.isConnected) { stop(); drawn.delete(frame) }
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('[data-testid="page-frame"]')) {
      if (drawn.has(frame)) continue
      const root = document.body.appendChild(document.createElement('main'))
      root.setAttribute('aria-label', `Drawn: ${frame.title}`)
      drawn.set(frame, () => { clearInterval(saying); root.remove() })
      const inside = { postMessage: (_ready: unknown, _to: string, [port]: MessagePort[]) => {
        clearInterval(saying)
        // A frame is a document of its own (#1933): nothing the Admin around it said of itself is known there.
        thisPageIsTheAdmin(false)
        const stop = startPage(port!, root)
        drawn.set(frame, () => { stop(); root.remove() })
      } }
      Object.defineProperty(frame, 'contentWindow', { value: inside, configurable: true })
      // Said until the shell answers: here nothing loads, so the frame would be ready before the shell listens.
      const saying = setInterval(() => {
        const ready = new MessageEvent('message', { data: PAGE_READY })
        Object.defineProperty(ready, 'source', { value: inside })
        window.dispatchEvent(ready)
      }, 5)
    }
  }
  const seen = new MutationObserver(look)
  seen.observe(document.body, { childList: true, subtree: true })
  return () => { seen.disconnect(); drawn.forEach((stop) => stop()) }
}
