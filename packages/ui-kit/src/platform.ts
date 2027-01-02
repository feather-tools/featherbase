// How a part of the UI kit reads and writes the platform's data, so that one component works in the Admin and on any
// app's page (#1653). The kit cannot import the SDK (the SDK imports the kit), so it names the calls it needs here
// and the page supplies them:
//
//   the Admin       platformCallsForThisPage(platformCallsOf(api)), once, in its client module (lib/api.ts)
//   an app page     nothing: the kit's own page client is used  (pageCalls below), signed in as the SDK's client is
//   a part of a page that needs another client: <PlatformProvider calls={…}>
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
//
// Current while open (#1672). A read that shows one record or a list says so, and is read again when it changes
// elsewhere, and after a dropped connection comes back:
//
//   const task = usePlatformRead(`/api/table/${table}/${row}`, { live: { table, row } })
//
// The server tells a page only about rows its person may read, decided at each change.
//
// What the person may do is asked, not passed in. A part about one record reads `rowCapabilitiesPath(table, row)`
// (Tags.tsx) and offers a change only once the answer says yes; while viewing as someone every answer is no. Its controls
// sit in <Writes> (LookOnly.tsx), so that a page drawing <LookOnly /> stops them too, and a refused change shows the
// platform's words. Tags.tsx is the smallest whole example (#1656).
//
// What is the person's own and not a record's (their unread notices, say) has no `live`: read it with a topic, and with
// `usePlatform().listen` ask for `user:<their id>`, the one such channel the server gives them. A listener hears every
// event the page's socket gets, so act only on that channel's event for this data (`notification`), and on `system`'s
// `reconnected`, since what came meanwhile was missed; then name the topic as changed.
import { createContext, createElement, useContext, useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { CUT_OFF_ANSWER, PLATFORM_CHOICES } from 'shared'
import { RealtimeClient, type RealtimeEvent } from './realtime'

/** The calls a kit component makes; the Admin's `api` has this shape. A refusal rejects with an Error carrying the
 *  platform's words, the HTTP `status`, its `type` and, for a form, the words for each field; a call that never got
 *  an answer rejects without a status. */
export interface PlatformCalls {
  get<T>(path: string): Promise<T>
  post<T>(path: string, body?: unknown): Promise<T>
  patch<T>(path: string, body: unknown): Promise<T>
  /** `keepalive`: a small one that goes on when the page is left meanwhile. */
  put<T>(path: string, body: unknown, options?: { keepalive?: boolean }): Promise<T>
  delete<T>(path: string): Promise<T>
  /** A file, to /api/upload_file: private unless the caller says otherwise. */
  upload<T>(upload: PlatformUpload): Promise<T>
  /** A file the platform serves (a record's PDF, an attachment), with the same sign-in and versions as every call, so
   *  it holds what the person may read. A plain link carries neither, and is refused once an app has had a migration. */
  download(path: string): Promise<PlatformFile>
  /** #1672: asks for the platform's events on `channels` (`row:<Table>:<row>`, `list:<Table>`) until the returned
   *  function is called. `heard` gets every event the page's socket does, other channels' and `system` ones such as
   *  `reconnected` included, so it checks the channel. A client without it keeps no read current. */
  listen?(channels: string[], heard: (event: RealtimeEvent) => void): () => void
}

/** #1672: one record (`row`) or a Table's list, kept current. */
export interface PlatformLive { table: string; row?: string }

const channelOf = ({ table, row }: PlatformLive) => (row === undefined ? `list:${table}` : `row:${table}:${row}`)

/** A file from the platform: its bytes, and the name the platform gave it, when it gave one. `inPlace`: the platform
 *  says a browser may show it; any other file (a web page, an SVG) is only ever saved, or it could run as the page. */
export interface PlatformFile { blob: Blob; name: string | null; inPlace?: boolean }

/** The file in an answer the platform did not refuse. Its name in any script (`filename*=UTF-8''…`) is taken over
 *  the plain one. */
async function fileOf(response: Response): Promise<PlatformFile> {
  const disposition = response.headers.get('content-disposition') ?? ''
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  const plain = /filename="([^"]+)"/.exec(disposition)
  let name = plain?.[1] ?? null
  if (utf8) try { name = decodeURIComponent(utf8[1].trim()) } catch { /* a malformed name: the plain one stands */ }
  return { blob: await response.blob(), name, inPlace: /^inline\b/i.test(disposition) }
}

/** A file to upload, and the row it is attached to. `column`: the file column of `table` it was chosen for, so that
 *  whoever may not read the column doesn't see the file (#1704). `private` is the default: a public file is served to anyone with
 *  its address, so it is a choice made in words, never one forgotten. */
export interface PlatformUpload { file: Blob; name?: string; table?: string; row?: string; column?: string; private?: boolean }

/** The form /api/upload_file takes. */
function uploadForm({ file, name, table, row, column, private: isPrivate = true }: PlatformUpload): FormData {
  const form = new FormData()
  form.append('file', file, name ?? (file as File).name ?? 'file')
  form.append('is_private', isPrivate ? '1' : '0')
  if (table) form.append('ref_table', table)
  if (row) form.append('ref_name', row)
  if (table && column) form.append('ref_column', column)
  return form
}

/** PlatformCalls from a client whose upload takes the form itself and whose download answers with the response it was
 *  not refused (the Admin's `api`). Make it once, at module load: the kit keeps one store of answers per calls object. */
/** `client` is called through at each call, never copied, so whatever stands in for one of its methods later (a
 *  test's hold on a read) is what the kit calls. `listen`: the page's socket, if it has one (#1672). */
export function platformCallsOf(client: Omit<PlatformCalls, 'upload' | 'download' | 'listen'> & {
  upload<T>(form: FormData): Promise<T>
  download(path: string): Promise<Response>
}, listen?: PlatformCalls['listen']): PlatformCalls {
  return {
    ...(listen ? { listen: (channels: string[], heard: (event: RealtimeEvent) => void) => listen(channels, heard) } : {}),
    get: (path) => client.get(path), post: (path, body) => client.post(path, body), patch: (path, body) => client.patch(path, body),
    put: (path, body, options) => client.put(path, body, options), delete: (path) => client.delete(path), upload: (upload) => client.upload(uploadForm(upload)),
    download: async (path) => fileOf(await client.download(path)),
  }
}

/** A refusal from the platform: its own words, the HTTP status, its type, the words for each field it names, and
 *  the row it is about, of a change to several. */
export class PlatformRefusal extends Error {
  constructor(message: string, readonly status: number, readonly type = 'InternalError', readonly fields?: Record<string, string>, readonly row?: string) { super(message) }
}

const VERSIONS: unique symbol = Symbol.for('featherbase.app-versions-of-this-page')
type PageVersions = { [VERSIONS]?: Promise<string[]> }

/** #2026: which versions of its apps the instance runs, asked once for one load of the page, by whoever needs it first:
 *  the platform's bar (a separate copy of this kit, with the Admin's client), this kit's own page client, or the SDK.
 *  `ask` is how the caller asks by itself, and is called only when nobody has an answer.
 *
 *  The answer names apps and versions, the same for everyone signed in, and says nothing of what a person may do. It is
 *  held on the window, in memory, and nowhere a later load of the page could read it: a new load asks again. So does
 *  the first call after the page's person changed in place (forgetPlatformReads), and after an ask that failed, which
 *  only its own caller is told of: everyone else then asks in their own way. */
export function appVersionsOfThisPage(ask: () => Promise<string[]>): Promise<string[]> {
  if (typeof window === 'undefined') return ask()
  const page = window as unknown as PageVersions
  const held = page[VERSIONS]
  if (held) return held.catch(() => appVersionsOfThisPage(ask))
  const asked = page[VERSIONS] = ask()
  asked.catch(() => { if (page[VERSIONS] === asked) delete page[VERSIONS] })
  return asked
}

/** The page loads afresh: a person's view must never hold two people's answers. */
export const reloadPage = () => { if (typeof location !== 'undefined') location.reload() }

/** The kit's client on an app's page, with nothing for the app to declare.
 *  - It names every installed app at the version the instance ran when the page first called, the rule the Admin
 *    keeps: a Table of any app is read at the version this page was loaded with, and a page from before an upgrade is
 *    refused (409) and asked to reload. When those versions can't be read, the call fails and the next call asks
 *    again; a call is never sent without them.
 *  - It signs in as the page's own client does: by the cookie, or with `storedSignIn` by the sign-in this tab stored
 *    ahead of it (the SDK's appClient sets which, through signPageCallsAs).
 *  - It reloads the page when View as has ended, as the Admin does. */
export function pageClient({ storedSignIn = false, app }: PageSignIn = {}): PlatformCalls {
  let versions: Promise<string> | undefined
  const signIn = (): Record<string, string> => {
    const token = storedSignIn && typeof localStorage !== 'undefined' ? localStorage.getItem('fc_token') : null
    return token ? { Authorization: `Bearer ${token}` } : {}
  }
  const pinned = (): Promise<string> => versions ??= (async () => {
    const list = await appVersionsOfThisPage(async () => {
      const response = await fetch('/api/runtime_app_versions', { credentials: 'same-origin', headers: signIn() })
      if (!response.ok) await refused(response)
      const answer = await response.json() as unknown
      if (!Array.isArray(answer)) throw new PlatformRefusal('The platform did not say which app versions it runs', response.status)
      return answer.filter((v): v is string => typeof v === 'string')
    })
    // The page's own app at the version its code was built for, as its own client sends it: a page loaded before an
    // upgrade stays the old version and is asked to reload, even if the kit's first call comes after the upgrade.
    const own = app?.slice(0, app.lastIndexOf('@'))
    const named = list.filter((v) => !own || v.slice(0, v.lastIndexOf('@')) !== own)
    return (app ? [app, ...named] : named).join(', ')
  })().catch((error: unknown) => { versions = undefined; throw error })
  /** The answer to one call the platform did not refuse. */
  async function answer(method: string, path: string, body?: unknown, { keepalive }: { keepalive?: boolean } = {}): Promise<Response> {
    const named = await pinned()
    const file = body instanceof FormData
    const response = await fetch(path, {
      method, credentials: 'same-origin', ...(keepalive ? { keepalive } : {}),
      headers: { ...(file ? {} : { 'Content-Type': 'application/json' }), ...signIn(), ...(named ? { 'X-Featherbase-App-Version': named } : {}) },
      ...(body === undefined ? {} : { body: file ? body : JSON.stringify(body) }),
    })
    if (!response.ok) await refused(response)
    return response
  }
  async function send<T>(method: string, path: string, body?: unknown, options?: { keepalive?: boolean }): Promise<T> {
    const response = await answer(method, path, body, options)
    return await response.json().catch(() => { throw new PlatformRefusal(CUT_OFF_ANSWER, response.status) }) as T
  }
  return {
    get: (path) => send('GET', path),
    post: (path, body) => send('POST', path, body ?? {}),
    patch: (path, body) => send('PATCH', path, body),
    put: (path, body, options) => send('PUT', path, body, options),
    delete: (path) => send('DELETE', path),
    upload: (upload) => send('POST', '/api/upload_file', uploadForm(upload)),
    download: async (path) => fileOf(await answer('GET', path)),
    listen: (channels, heard) => pageSocket.subscribe(channels, heard),
  }
}

/** #1672: an app's page's one socket, whoever its client signs in as: the server authenticates it by the sign-in
 *  cookie, and turns it away when there is none. */
const pageSocket = new RealtimeClient(() => true)

async function refused(response: Response): Promise<never> {
  const answer = await response.json().catch(() => ({})) as { error?: { message?: string; type?: string; fields?: Record<string, string>; row?: string } }
  const message = answer.error?.message ?? `Request failed (${response.status})`
  // #1222: View as just ended on the server; the page reloads so it never shows two people at once.
  if (response.status === 409 && message.startsWith('View as has ended')) reloadPage()
  throw new PlatformRefusal(message, response.status, answer.error?.type, answer.error?.fields, answer.error?.row)
}

// #1255: another tab changing the signed-in account (a switch, a sign-out, a sign-in) reloads this page, as it does
// the Admin, whichever way the page signs in: the cookie changes with the stored sign-in.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => { if (e.key === 'fc_token' && e.oldValue !== e.newValue) reloadPage() })

/** One page's client, made at its first use. */
let pageCallsMade: PlatformCalls | undefined
/** How an app's page signs in, and its own app as `name@version`. */
export interface PageSignIn { storedSignIn?: boolean; app?: string }
let pageSignIn: PageSignIn = {}
const page = () => (pageCallsMade ??= pageClient(pageSignIn))
export const pageCalls: PlatformCalls = {
  get: (path) => page().get(path),
  post: (path, body) => page().post(path, body),
  patch: (path, body) => page().patch(path, body),
  put: (path, body, options) => page().put(path, body, options),
  delete: (path) => page().delete(path),
  upload: (body) => page().upload(body),
  download: (path) => page().download(path),
  listen: (channels, heard) => page().listen!(channels, heard),
}

/** How the page's own client signs in, and its own app at the version its code was built for, so the kit's calls are
 *  the same account's and the same version's. The SDK's appClient calls it; a page has nothing to do. A read made
 *  before it is set went by the cookie and the instance's versions; when it changes either, every answer read so far
 *  is dropped and what is shown is read again. */
export function signPageCallsAs(signIn: PageSignIn): void {
  if (!!signIn.storedSignIn === !!pageSignIn.storedSignIn && signIn.app === pageSignIn.app) return
  pageSignIn = { ...signIn }
  pageCallsMade = undefined
  storeOf(pageCalls).forget()
  const served = servedApp() !== undefined
  for (const listener of signInListeners) listener(served)
}
const signInListeners = new Set<(served: boolean) => void>()
/** For saved-choice.ts: calls `listener` when how the page signs in was said. `served`: on a page the platform serves
 *  for an app. */
export function onPageSignIn(listener: (served: boolean) => void): void { signInListeners.add(listener) }

/** The app whose page this is, as the platform's bar on it says (apps/server/src/runtime-shell.ts). */
const servedApp = () => (typeof document === 'undefined' ? undefined : document.querySelector<HTMLElement>('featherbase-bar')?.dataset.app || undefined)

/** For saved-choice.ts: this page's client, and whose page it is: an app's, by its name; the platform's own (the Admin,
 *  and the bar over an app's page, a copy of the kit with the Admin's client); or neither (a story). */
export const whosePage = (): { calls: PlatformCalls; app: string | undefined } => ({
  calls: thisPage,
  app: thisPage !== pageCalls ? PLATFORM_CHOICES : servedApp() ?? pageSignIn.app?.split('@')[0],
})

// ---- Reads that stay fresh ----

const CHANGED = 'featherbase:platform-data-changed'
const FORGET = 'featherbase:platform-data-forget'
type Change = { topics: string[]; from?: unknown }

/** One path's read. `stale`: its answer may be old, so the next to show it reads again. `ask`: how it is read, when not
 *  by a GET of its path (platform-reads.ts). `at`: when its last answer came. `keep`: for how long it is good enough. */
interface Read { path: string; topics: Set<string>; data?: unknown; error?: Error; out?: Promise<void>; seen: number; stale?: boolean; at?: number; keep?: number; following?: boolean; ask?: () => Promise<unknown>; listeners: Set<() => void> }

/** Read so lately, or being read, that it need not be read again, for a read that says how long that is. */
const kept = (read: Read) => read.keep !== undefined && (!!read.out || (read.at !== undefined && !read.error && Date.now() - read.at < read.keep))

/** The reads that describe a Table: its columns, and the Tables linking to it. */
const DESCRIPTION = /:(meta|backlinks)$/

/** The reads made through one client: one call per path, however many components show it. */
class Reads {
  private readonly reads = new Map<string, Read>()
  constructor(readonly calls: PlatformCalls) {
    // An app's own tests make its client, and draw its pages, with no browser.
    if (typeof window === 'undefined') return
    window.addEventListener(CHANGED, (e) => {
      const change = (e as CustomEvent<Change>).detail
      if (change.from !== this) void this.changed(change.topics)
    })
    window.addEventListener(FORGET, () => this.forget())
    window.addEventListener('focus', () => this.focused())
  }
  entry(path: string, topics: readonly string[] = [], ask?: () => Promise<unknown>): Read {
    let read = this.reads.get(path)
    if (!read) this.reads.set(path, read = { path, topics: new Set([path]), seen: 0, ask, listeners: new Set() })
    for (const topic of topics) read.topics.add(topic)
    return read
  }
  /** Reads `path`. A read already on its way is reused unless `again`: a change's refresh must not take an answer
   *  sent before the change. A read overtaken by a newer one is done when that one is, so whoever waits for it finds
   *  the newest answer drawn. */
  load(path: string, again = true): Promise<void> {
    const read = this.entry(path)
    if (read.out && !again) return read.out
    read.stale = false
    const out: Promise<void> = read.out = (read.ask ? read.ask() : this.calls.get(path)).then(
      (data) => { if (read.out === out) { read.data = data; read.error = undefined; read.at = Date.now() } },
      (error: unknown) => { if (read.out === out) read.error = error instanceof Error ? error : new Error(String(error)) },
    ).then(() => {
      if (read.out !== out) return read.out
      read.out = undefined; read.seen++; read.listeners.forEach((l) => l())
    })
    read.listeners.forEach((l) => l())
    return out
  }
  /** #1672: a change heard elsewhere. A bulk edit or an undo is heard once per row, so these are grouped: with a read
   *  out, one more follows it however many are heard meanwhile, and the last change is always drawn. A page's own
   *  change goes through `load`, which reads again at once. */
  heard(path: string): void {
    const read = this.entry(path)
    if (!read.out) { void this.load(path); return }
    if (read.following) return
    read.following = true
    void read.out.then(() => { read.following = false; void this.load(path) })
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
    }
  }
  /** Puts what was just saved into the answer already held for `path`, so the next to show it never starts from the one
   *  before the save. */
  saved<T>(path: string, update: (held: T) => T): void {
    const read = this.reads.get(path)
    if (read?.data === undefined) return
    read.data = update(read.data as T); read.seen++; read.listeners.forEach((l) => l())
  }
  /** The window regained focus: every shown read is read again, once. A Table's description seldom changes and a list
   *  asks for that of every Table linked to it, so one read within the last minute is left as it is. */
  focused(): void {
    for (const read of this.reads.values()) if (read.listeners.size && !kept(read) && !(DESCRIPTION.test(read.path) && Date.now() - (read.at ?? 0) < 60_000)) void this.load(read.path, false)
  }
}

/** One store per client, so every component using the Admin's `api` shares its reads, however many providers. */
const stores = new WeakMap<PlatformCalls, Reads>()
/** For the kit's own read hooks (platform-reads.ts); not public. */
export function storeOf(calls: PlatformCalls): Reads {
  let store = stores.get(calls)
  if (!store) stores.set(calls, store = new Reads(calls))
  return store
}

let thisPage: PlatformCalls = pageCalls
/** The client every kit component in this build uses unless a PlatformProvider says otherwise. The Admin names its
 *  own once, where its client is made, so no Admin screen falls back to the app page's client. */
export function platformCallsForThisPage(calls: PlatformCalls): void { thisPage = calls }

const Platform = createContext<PlatformCalls | null>(null)

/** Gives the components inside it another client than the page's. */
export function PlatformProvider({ calls, children }: { calls: PlatformCalls; children: ReactNode }) {
  return createElement(Platform.Provider, { value: calls }, children)
}

/** The calls of the page this component is on. */
export const usePlatform = (): PlatformCalls => useContext(Platform) ?? thisPage

/** Tells every read in the window sharing one of `topics` that the data changed; resolves once the shown reads made
 *  through this component's client have answered again. */
export function usePlatformChange(): (...topics: string[]) => Promise<void> {
  const store = storeOf(usePlatform())
  return (...topics) => {
    const own = store.changed(topics)
    // the window's other stores (another client, the platform's bar) hear it as an event
    window.dispatchEvent(new CustomEvent<Change>(CHANGED, { detail: { topics, from: store } }))
    return own
  }
}

/** #1410: the same for code outside React, whose components read through `calls`. */
export function platformChanged(calls: PlatformCalls, ...topics: string[]): Promise<void> { return storeOf(calls).changed(topics) }

/** Drops every answer the kit holds in this window, in every store: for a page whose person changed in place. The
 *  Admin calls it when its session is set or cleared. */
export function forgetPlatformReads(): void {
  window.dispatchEvent(new Event(FORGET))
}

// #2026: the app versions asked for the person before are not the next person's to be told.
if (typeof window !== 'undefined') window.addEventListener(FORGET, () => { delete (window as unknown as PageVersions)[VERSIONS] })

/** For saved-choice.ts: calls `listener` when the page's person changed in place. */
export function onForget(listener: () => void): void {
  if (typeof window !== 'undefined') window.addEventListener(FORGET, listener)
}

/** Calls `listen` with the topics of each change in this window: for a screen that keeps the same data elsewhere
 *  (a react-query cache, say) and must drop it too. */
export function onPlatformChange(listen: (topics: string[]) => void): () => void {
  const heard = (e: Event) => listen((e as CustomEvent<Change>).detail.topics)
  window.addEventListener(CHANGED, heard)
  return () => window.removeEventListener(CHANGED, heard)
}

/** One GET, shared by every component in the window that shows `path` through the same client (null: nothing to read
 *  yet). `topics` are what it shows, for usePlatformChange. `keep`: for this many milliseconds the last answer is good
 *  enough, so showing it again asks nothing; after that it is drawn while it is read again. For what may be a little old
 *  (the tags in use), never for a record. `refresh` reads it again for all of them. */
export function usePlatformRead<T>(path: string | null, { topics = [], live, keep }: { topics?: readonly string[]; live?: PlatformLive; keep?: number } = {}): { data: T | undefined; error: Error | undefined; loading: boolean; refresh: () => Promise<void> } {
  const store = storeOf(usePlatform())
  // #1672: read again when it changes elsewhere, and once a dropped connection is back.
  usePlatformLive(path === null ? null : live ?? null, () => { if (path !== null) store.heard(path) })
  const read = path === null ? undefined : store.entry(path, topics)
  if (read && keep !== undefined) read.keep = keep
  const subscribe = useMemo(() => (changed: () => void) => {
    if (!read) return () => {}
    if (!read.listeners.size && read.seen > 0 && read.keep !== undefined && !kept(read)) read.stale = true
    read.listeners.add(changed)
    return () => { read.listeners.delete(changed); if (!read.listeners.size && !kept(read)) read.stale = true }
  }, [read])
  // The entry is changed in place; this stamp is what React compares.
  const stamp = () => (read ? `${read.seen}:${read.out ? 1 : 0}:${read.stale ? 1 : 0}` : '')
  useSyncExternalStore(subscribe, stamp, stamp)
  useEffect(() => {
    // Shown for the first time, after a change while hidden, or again after nobody showed it: read now, drawing the
    // last answer meanwhile.
    if (read && (read.seen === 0 || read.stale)) void store.load(read.path, false)
  })
  return {
    data: read?.data as T | undefined,
    error: read?.error,
    loading: !!read && (read.seen === 0 || !!read.out || !!read.stale),
    refresh: () => (read ? store.changed([read.path]) : Promise.resolve()),
  }
}

/** #1672: calls `changed` when one record or a Table's list changes elsewhere (null: nothing to watch), and once a
 *  dropped connection is back, since a change made meanwhile was missed. For a page that keeps its own data; a kit
 *  read says `live` instead, which groups a burst of changes into at most two reads; this calls `changed` once per
 *  change heard, so a page that reads in it groups them itself. The server tells a page only about rows its person
 *  may read. */
export function usePlatformLive(live: PlatformLive | null, changed: () => void): void {
  const calls = usePlatform()
  const latest = useRef(changed)
  latest.current = changed
  const channel = live ? channelOf(live) : null
  useEffect(() => {
    if (!channel || !calls.listen) return
    return calls.listen([channel], (event) => {
      if (event.channel === channel || (event.channel === 'system' && event.event === 'reconnected')) latest.current()
    })
  }, [calls, channel])
}
