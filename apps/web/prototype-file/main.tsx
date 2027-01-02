// #2034: a prototype as one file (`pnpm prototype <name> --file`). It is the Admin itself, with no server: every answer
// comes from what the live local site answered when the file was made (scripts/prototype-look.mjs), put into the page
// as window.__PROTOTYPE_RECORDING__. Nothing is sent anywhere and nothing is kept: the browser's own storage is not
// touched, so the file opens wherever it is sent. This runs first, before the app reads its session.
interface Recording { path: string; storage: Record<string, string>; answers: { method: string; path: string; status: number; body: unknown }[] }
const recording = (window as unknown as { __PROTOTYPE_RECORDING__: Recording }).__PROTOTYPE_RECORDING__

const kept = new Map(Object.entries(recording.storage))
const storage: Storage = {
  getItem: (key) => kept.get(key) ?? null,
  setItem: (key, value) => void kept.set(key, String(value)),
  removeItem: (key) => void kept.delete(key),
  clear: () => kept.clear(),
  key: (index) => [...kept.keys()][index] ?? null,
  get length() { return kept.size },
}
Object.defineProperty(window, 'localStorage', { value: storage, configurable: true })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const pathOnly = (path: string) => path.split('?')[0]
// The answer recorded for the same method and address; else the last one for the same path, whatever was asked of it.
// A read never recorded is "not found"; a write is acknowledged and changes nothing.
window.fetch = async (input, init) => {
  const address = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, 'http://prototype.invalid')
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  const asked = address.pathname + address.search
  const found = recording.answers.find((answer) => answer.method === method && answer.path === asked)
    ?? [...recording.answers].reverse().find((answer) => answer.method === method && pathOnly(answer.path) === address.pathname)
  if (found) return json(found.body, found.status)
  return method === 'GET' ? json({ error: { type: 'NotFoundError', message: 'Not in this copy of the prototype' } }, 404) : json({ ok: true })
}
// No live updates in a file: a socket that never opens and never complains.
class NoSocket { readyState = 3; onopen = null; onmessage = null; onclose = null; onerror = null; send() {} close() {} addEventListener() {} removeEventListener() {} }
Object.defineProperty(window, 'WebSocket', { value: NoSocket, configurable: true })

const { start } = await import('./app')
start(recording.path)
export {}
