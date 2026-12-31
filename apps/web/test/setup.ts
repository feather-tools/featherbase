import { createRequire } from 'node:module'
import '@testing-library/jest-dom/vitest'
import { afterEach, vi } from 'vitest'
import { forgetPlatformReads } from '@featherbase/ui-kit'
<<<<<<< HEAD
import { act, cleanup, configure } from '@testing-library/react'
import { forgetAdminShown } from '../src/lib/admin-shown'
=======
import { act, cleanup, configure, getConfig } from '@testing-library/react'
>>>>>>> origin/main
import { unmountPages } from './page-roots'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'

// #1703: these tests draw the Admin's screens, as its entry (src/main.tsx) does: a record link opens in the Admin its
// viewer is using. A test of a package's page says otherwise for itself (tickets-page.ts, say).
thisPageIsTheAdmin()

// Records every root a page makes for itself (test/page-roots.ts).
vi.mock('react-dom/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('react-dom/client')>()
  const { trackRoot } = await import('./page-roots')
  return { ...real, createRoot: ((container, options) => trackRoot(real.createRoot(container, options), container)) as typeof real.createRoot }
})

// #527: a first render warms the in-process server and Vite's transform cache,
// which on a busy machine takes longer than Testing Library's 1s default. CI's
// component lanes run three to a runner (tools/ci-lanes.mjs), where a lane
// planned at 88 s takes up to 210 s and a screen can take past 5 s to appear,
// so every find*/waitFor waits up to 10 s. A missing element still fails then.
// A call that passes its own shorter `timeout` opts out of this.
configure({ asyncUtilTimeout: 10_000 })

// #1474: the forms tell a person's click and typing from a script's by `isTrusted`, which jsdom leaves false on every
// dispatched event. user-event and fireEvent stand for the person, so theirs are trusted, as a browser's would be. An
// event a test dispatches itself stays a script's. (dispatchEvent clears the mark, so it is set as the event arrives.)
// The page can't write the mark, so it is set on jsdom's own object behind the event.
const { implForWrapper } = createRequire(import.meta.url)('jsdom/lib/generated/idl/utils.js') as { implForWrapper(e: Event): { isTrusted: boolean } }
let byThePerson = false
const { eventWrapper } = getConfig()
configure({
  eventWrapper: (dispatch) => eventWrapper(() => {
    byThePerson = true
    try { return dispatch() } finally { byThePerson = false }
  }),
})
for (const type of ['pointerdown', 'keydown', 'input'])
  window.addEventListener(type, (e) => {
    if (byThePerson) implForWrapper(e).isTrusted = true
  }, true)

// The Admin opens a realtime WebSocket on mount. In jsdom that would attempt
// a real TCP connection (refused → close → 1s reconnect loop). This stub
// stays CONNECTING forever: the client neither errors nor reconnects, and
// never sends (it only sends when OPEN).
class SilentWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = SilentWebSocket.CONNECTING
  onopen: unknown = null
  onmessage: unknown = null
  onclose: unknown = null
  onerror: unknown = null
  constructor(_url: string) {}
  send(_data: string) {}
  close() {
    this.readyState = SilentWebSocket.CLOSED
  }
  addEventListener() {}
  removeEventListener() {}
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
;(globalThis as any).WebSocket = SilentWebSocket

// jsdom reports what it cannot do (a full-page load: "Not implemented:
// navigation") as a jsdomError. Under Vitest 5 its console is not the one a
// test spies on, so tests that spot a page load through console.error saw
// nothing. Send each report to whatever console.error is at that moment.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jsdomConsole = (window as any)._settings.virtualConsole as { removeAllListeners(e: string): void; on(e: string, f: (err: Error) => void): void }
jsdomConsole.removeAllListeners('jsdomError')
jsdomConsole.on('jsdomError', (err) => console.error(err))

// jsdom has no matchMedia, and Vitest 4+ refuses vi.spyOn on a missing
// property. This one never matches, which is what the app reads from an
// absent matchMedia (useMediaQuery, theme-paint), so a phone-width test can
// spy on it and vi.restoreAllMocks() returns it here.
window.matchMedia = (query: string) =>
  ({
    matches: false, media: query, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  }) as MediaQueryList

afterEach(() => {
  cleanup()
  act(() => unmountPages())
  // Each test is a page of its own: the kit's answers from the last one are not this one's.
  window.dispatchEvent(new Event('featherbase:platform-data-forget'))
  localStorage.clear()
  sessionStorage.clear()
  // The UI kit holds its answers apart from react-query, one store per client for the whole run: like each test's
  // fresh QueryClient, one test's answers must not be drawn first by the next, whose Table may share a name (#1663).
  forgetPlatformReads()
  thisPageIsTheAdmin()
  forgetAdminShown() // #1954
  // A spy one test leaves on would be the next test's "real" function, and
  // Vitest 4+ re-spies a spy in place instead of wrapping it, so a pass-through
  // spy (`real = globalThis.fetch; spyOn(...)(() => real(...))`) calls itself.
  vi.restoreAllMocks()
})
