import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'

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

// Node 25+ ships its own global `localStorage`/`sessionStorage` (Web Storage,
// on by default). Vitest's jsdom environment only copies a window property
// onto the global when the global lacks it, so Node's accessor wins — and
// without `--localstorage-file` it yields `undefined`. Point both back at
// jsdom's storage. On older Node the globals already are jsdom's, so this is
// a no-op there.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const jsdomWindow = (globalThis as any).jsdom?.window
for (const key of ['localStorage', 'sessionStorage'] as const) {
  if (jsdomWindow && globalThis[key] !== jsdomWindow[key]) {
    Object.defineProperty(globalThis, key, {
      value: jsdomWindow[key],
      configurable: true,
      writable: true,
    })
  }
}

afterEach(() => {
  cleanup()
  localStorage.clear()
})
