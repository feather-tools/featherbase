// How a part of the UI kit reads and writes the platform's data, so that one component works in the Admin and on any
// package's page (#1653). The kit cannot import the SDK (the SDK imports the kit), so it names the calls it needs here
// and the page supplies them:
//
//   the Admin       <PlatformProvider calls={api}>…            (its own client: its sign-in, its pinned versions)
//   a package page  nothing: the kit's own page client is used  (pageCalls below), signed in as the SDK's client is
//
// The server decides who sees what: a component shows exactly what a read answered and never filters it, so nothing a
// person may not see ever reaches the page.
//
// Fresh after a change. A read names the topics it shows (`comments`, say), and a change names the topics it touched:
//
//   const thread = usePlatformRead(`/api/comments/${table}/${row}`, { topics: ['comments'] })
//   const count  = usePlatformRead('/api/comment_counts', { topics: ['comments'] })     // somewhere else on the page
//   const changed = usePlatformChange()
//   await calls.post('/api/comments', { … }); await changed('comments')                 // both draw the new answer
//
// A change reaches every read in the window that shares a topic: in every provider, the platform's own bar (a separate
// copy of the kit, with the Admin's client) included. A shown read is read again at once; one nobody shows is read
// again when it is next shown, drawing its last answer meanwhile. The window regaining focus reads every shown read
// again. A read's own path is always one of its topics.
import { createContext, createElement, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'

/** The calls a kit component makes; the Admin's `api` has this shape. A refusal rejects with an Error carrying the
 *  platform's words, the HTTP `status`, its `type` and, for a form, the words for each field; a call that never got
 *  an answer rejects without a status. */
export interface PlatformCalls {
  get<T>(path: string): Promise<T>
  post<T>(path: string, body?: unknown): Promise<T>
  patch<T>(path: string, body: unknown): Promise<T>
  put<T>(path: string, body: unknown): Promise<T>
  delete<T>(path: string): Promise<T>
  /** A file, to /api/upload_file. */
  upload<T>(body: FormData): Promise<T>
}

/** A refusal from the platform: its own words, the HTTP status, its type, and the words for each field it names. */
export class PlatformRefusal extends Error {
  constructor(message: string, readonly status: number, readonly type = 'InternalError', readonly fields?: Record<string, string>) { super(message) }
}

/** The page loads afresh: a person's view must never hold two people's answers. */
const reloadPage = () => { if (typeof location !== 'undefined') location.reload() }

/** The kit's client on a package's page, with nothing for the package to declare.
 *  - It names every installed app at the version the instance ran when the page first called, the rule the Admin
 *    keeps: a Table of any app is read at the version this page was loaded with, and a page from before an upgrade is
 *    refused (409) and asked to reload. When those versions can't be read, the call fails and the next call asks
 *    again; a call is never sent without them.
 *  - It signs in as the page's own client does: by the cookie, or with `storedSignIn` by the sign-in this tab stored
 *    ahead of it (the SDK's appClient sets which, through signPageCallsAs).
 *  - It reloads the page when View as has ended, as the Admin does. */
export function pageClient({ storedSignIn = false }: { storedSignIn?: boolean } = {}): PlatformCalls {
  let versions: Promise<string> | undefined
  const signIn = (): Record<string, string> => {
    const token = storedSignIn && typeof localStorage !== 'undefined' ? localStorage.getItem('fc_token') : null
    return token ? { Authorization: `Bearer ${token}` } : {}
  }
  const pinned = (): Promise<string> => versions ??= (async () => {
    const response = await fetch('/api/runtime_app_versions', { credentials: 'same-origin', headers: signIn() })
    if (!response.ok) await refused(response)
    const list = await response.json() as unknown
    if (!Array.isArray(list)) throw new PlatformRefusal('The platform did not say which app versions it runs', response.status)
    return list.filter((v): v is string => typeof v === 'string').join(', ')
  })().catch((error: unknown) => { versions = undefined; throw error })
  async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
    const named = await pinned()
    const file = body instanceof FormData
    const response = await fetch(path, {
      method, credentials: 'same-origin',
      headers: { ...(file ? {} : { 'Content-Type': 'application/json' }), ...signIn(), ...(named ? { 'X-Featherbase-App-Version': named } : {}) },
      ...(body === undefined ? {} : { body: file ? body : JSON.stringify(body) }),
    })
    if (!response.ok) await refused(response)
    return await response.json().catch(() => null) as T
  }
  return {
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body ?? {}),
    patch: (path, body) => send('PATCH', path, body),
    put: (path, body) => send('PUT', path, body),
    delete: (path) => send('DELETE', path),
    upload: (body) => send('POST', '/api/upload_file', body),
  }
}

async function refused(response: Response): Promise<never> {
  const answer = await response.json().catch(() => ({})) as { error?: { message?: string; type?: string; fields?: Record<string, string> } }
  const message = answer.error?.message ?? `Request failed (${response.status})`
  // #1222: View as just ended on the server; the page reloads so it never shows two people at once.
  if (response.status === 409 && message.startsWith('View as has ended')) reloadPage()
  throw new PlatformRefusal(message, response.status, answer.error?.type, answer.error?.fields)
}

// #1255: another tab changing the signed-in account (a switch, a sign-out, a sign-in) reloads this page, as it does
// the Admin, whichever way the page signs in: the cookie changes with the stored sign-in.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => { if (e.key === 'fc_token' && e.oldValue !== e.newValue) reloadPage() })

/** One page's client, made at its first use. */
let pageCallsMade: PlatformCalls | undefined
let pageSignIn = { storedSignIn: false }
const page = () => (pageCallsMade ??= pageClient(pageSignIn))
export const pageCalls: PlatformCalls = {
  get: (path) => page().get(path),
  post: (path, body) => page().post(path, body),
  patch: (path, body) => page().patch(path, body),
  put: (path, body) => page().put(path, body),
  delete: (path) => page().delete(path),
  upload: (body) => page().upload(body),
}

/** How the page's own client signs in, so the kit's calls are the same account's. The SDK's appClient calls it; a
 *  page has nothing to do. A read made before it is set went by the cookie; when it changes the sign-in, every answer
 *  read so far is dropped and what is shown is read again. */
export function signPageCallsAs(signIn: { storedSignIn: boolean }): void {
  if (signIn.storedSignIn === pageSignIn.storedSignIn) return
  pageSignIn = { ...signIn }
  pageCallsMade = undefined
  storeOf(pageCalls).forget()
}

// ---- Reads that stay fresh ----

const CHANGED = 'featherbase:platform-data-changed'
const FORGET = 'featherbase:platform-data-forget'
type Change = { topics: string[]; from?: unknown }

/** One path's read. `stale`: its answer may be old, so the next to show it reads again. */
interface Read { path: string; topics: Set<string>; data?: unknown; error?: Error; out?: Promise<void>; seen: number; stale?: boolean; listeners: Set<() => void> }

/** The reads made through one client: one call per path, however many components show it. */
class Reads {
  private readonly reads = new Map<string, Read>()
  constructor(readonly calls: PlatformCalls) {
    if (typeof window === 'undefined') return
    window.addEventListener(CHANGED, (e) => {
      const change = (e as CustomEvent<Change>).detail
      if (change.from !== this) void this.changed(change.topics)
    })
    window.addEventListener(FORGET, () => this.forget())
    window.addEventListener('focus', () => this.focused())
  }
  entry(path: string, topics: readonly string[] = []): Read {
    let read = this.reads.get(path)
    if (!read) this.reads.set(path, read = { path, topics: new Set([path]), seen: 0, listeners: new Set() })
    for (const topic of topics) read.topics.add(topic)
    return read
  }
  /** Reads `path`. A read already on its way is reused unless `again`: a change's refresh must not take an answer
   *  sent before the change. */
  load(path: string, again = true): Promise<void> {
    const read = this.entry(path)
    if (read.out && !again) return read.out
    read.stale = false
    const out = read.out = this.calls.get(path).then(
      (data) => { if (read.out === out) { read.data = data; read.error = undefined } },
      (error: unknown) => { if (read.out === out) read.error = error instanceof Error ? error : new Error(String(error)) },
    ).finally(() => { if (read.out === out) { read.out = undefined; read.seen++; read.listeners.forEach((l) => l()) } })
    read.listeners.forEach((l) => l())
    return out
  }
  /** Every read sharing a topic: shown ones are read again now, the rest when next shown. */
  changed(topics: readonly string[]): Promise<void> {
    const touched = [...this.reads.values()].filter((read) => topics.some((t) => read.topics.has(t)))
    for (const read of touched) if (!read.listeners.size) read.stale = true
    return Promise.all(touched.filter((read) => read.listeners.size).map((read) => this.load(read.path))).then(() => undefined)
  }
  /** Drops every answer (the person changed); what is shown is read again. */
  forget(): void {
    for (const read of this.reads.values()) {
      read.data = undefined; read.error = undefined; read.out = undefined; read.seen = 0; read.stale = true
      if (read.listeners.size) void this.load(read.path)
      else read.listeners.forEach((l) => l())
    }
  }
  /** The window regained focus: every shown read is read again, once. */
  focused(): void {
    for (const read of this.reads.values()) if (read.listeners.size) void this.load(read.path, false)
  }
}

/** One store per client, so every component using the Admin's `api` shares its reads, however many providers. */
const stores = new WeakMap<PlatformCalls, Reads>()
function storeOf(calls: PlatformCalls): Reads {
  let store = stores.get(calls)
  if (!store) stores.set(calls, store = new Reads(calls))
  return store
}

const Platform = createContext<PlatformCalls>(pageCalls)

/** Gives the components inside it the page's own client. The Admin passes its `api`. */
export function PlatformProvider({ calls, children }: { calls: PlatformCalls; children: ReactNode }) {
  return createElement(Platform.Provider, { value: calls }, children)
}

/** The calls of the page this component is on. */
export const usePlatform = (): PlatformCalls => useContext(Platform)

/** Tells every read in the window sharing one of `topics` that the data changed; resolves once the shown reads made
 *  through this component's client have answered again. */
export function usePlatformChange(): (...topics: string[]) => Promise<void> {
  const store = storeOf(useContext(Platform))
  return (...topics) => {
    const own = store.changed(topics)
    // the window's other stores (another client, the platform's bar) hear it as an event
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent<Change>(CHANGED, { detail: { topics, from: store } }))
    return own
  }
}

/** Drops every answer the kit holds in this window, in every store: for a page whose person changed in place. The
 *  Admin calls it when its session is set or cleared. */
export function forgetPlatformReads(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FORGET))
}

/** Calls `listen` with the topics of each change in this window: for a screen that keeps the same data elsewhere
 *  (a react-query cache, say) and must drop it too. */
export function onPlatformChange(listen: (topics: string[]) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const heard = (e: Event) => listen((e as CustomEvent<Change>).detail.topics)
  window.addEventListener(CHANGED, heard)
  return () => window.removeEventListener(CHANGED, heard)
}

/** One GET, shared by every component in the window that shows `path` through the same client (null: nothing to read
 *  yet). `topics` are what it shows, for usePlatformChange. `refresh` reads it again for all of them. */
export function usePlatformRead<T>(path: string | null, { topics = [] }: { topics?: readonly string[] } = {}): { data: T | undefined; error: Error | undefined; loading: boolean; refresh: () => Promise<void> } {
  const store = storeOf(useContext(Platform))
  const read = path === null ? undefined : store.entry(path, topics)
  const subscribe = useMemo(() => (changed: () => void) => {
    if (!read) return () => {}
    read.listeners.add(changed)
    return () => { read.listeners.delete(changed); if (!read.listeners.size) read.stale = true }
  }, [read])
  // The entry is changed in place; this stamp is what React compares.
  useSyncExternalStore(subscribe, () => (read ? `${read.seen}:${read.out ? 1 : 0}:${read.stale ? 1 : 0}` : ''))
  useEffect(() => {
    // Shown for the first time, after a change while hidden, or again after nobody showed it: read now, drawing the
    // last answer meanwhile.
    if (read && (read.seen === 0 || read.stale)) void store.load(read.path, false)
  })
  return {
    data: read?.data as T | undefined,
    error: read?.error,
    loading: !!read && (read.seen === 0 || !!read.out),
    refresh: () => (read ? store.changed([read.path]) : Promise.resolve()),
  }
}
