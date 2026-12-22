// How a part of the UI kit reads and writes the platform's data, so that one component works in the Admin and on any
// package's page (#1653). The kit cannot import the SDK (the SDK imports the kit), so it names the few calls it needs
// here and the page supplies them:
//
//   the Admin       <PlatformProvider calls={api}>…            (its own client: its sign-in, its pinned versions)
//   a package page  nothing: the kit's own page client is used  (pageCalls below), signed in as the SDK's client is
//
// A component reads with usePlatformRead and writes through usePlatform; after a write it refreshes the read, and
// every component on the page showing that read draws the new answer. Reads also refresh when the window regains focus.
import { createContext, createElement, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react'

/** The calls a kit component makes. A refusal rejects with an Error whose message is the platform's own words and
 *  whose `status` is the HTTP status; a call that never got an answer rejects without a status. */
export interface PlatformCalls {
  get<T>(path: string): Promise<T>
  post<T>(path: string, body?: unknown): Promise<T>
  delete<T>(path: string): Promise<T>
}

/** A refusal from the platform: its own words, with the HTTP status. */
export class PlatformRefusal extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}

/** The kit's client on a package's page, with nothing for the package to declare. It names every installed app at
 *  the version the instance ran when the page made its first call, the rule the Admin keeps: a Table of any app is
 *  read at the version this page was loaded with, and a page from before an upgrade is refused (409) and asked to
 *  reload, never shown data shaped for the new version. It signs in as the page's own client does: by the cookie, or
 *  with `storedSignIn` by the sign-in this tab stored ahead of it (the SDK's appClient sets it for the page). */
export function pageClient({ storedSignIn = false }: { storedSignIn?: boolean } = {}): PlatformCalls {
  let versions: Promise<string> | undefined
  const signIn = (): Record<string, string> => {
    const token = storedSignIn && typeof localStorage !== 'undefined' ? localStorage.getItem('fc_token') : null
    return token ? { Authorization: `Bearer ${token}` } : {}
  }
  const pinned = () => versions ??= fetch('/api/runtime_app_versions', { credentials: 'same-origin', headers: signIn() })
    .then((response) => (response.ok ? response.json() : []) as Promise<unknown>)
    .then((list) => Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string').join(', ') : '')
    .catch(() => '')
  async function send<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
    const named = await pinned()
    const response = await fetch(path, {
      method, credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...signIn(), ...(named ? { 'X-Featherbase-App-Version': named } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const answer = await response.json().catch(() => ({})) as { error?: { message?: string } }
    if (!response.ok) throw new PlatformRefusal(answer.error?.message ?? 'The platform refused this', response.status)
    return answer as T
  }
  return { get: (path) => send('GET', path), post: (path, body) => send('POST', path, body ?? {}), delete: (path) => send('DELETE', path) }
}

/** One page's client, made at its first use. */
let pageCallsMade: PlatformCalls | undefined
let pageSignIn = { storedSignIn: false }
/** How the page's own client signs in, so the kit's calls are the same account's. The SDK's appClient calls it; a
 *  page has nothing to do. */
export function signPageCallsAs(signIn: { storedSignIn: boolean }): void {
  if (signIn.storedSignIn !== pageSignIn.storedSignIn) { pageSignIn = { ...signIn }; pageCallsMade = undefined }
}
const page = () => (pageCallsMade ??= pageClient(pageSignIn))
export const pageCalls: PlatformCalls = {
  get: (path) => page().get(path),
  post: (path, body) => page().post(path, body),
  delete: (path) => page().delete(path),
}

// ---- Reads that stay fresh ----

/** One path's read. `stale`: nobody has shown it since its last answer, so the next to show it reads again. */
interface Read { data?: unknown; error?: Error; out?: Promise<void>; seen: number; stale?: boolean; listeners: Set<() => void> }

/** The reads one provider's components share: one call per path, however many components show it. */
class Reads {
  private readonly reads = new Map<string, Read>()
  constructor(readonly calls: PlatformCalls) {}
  entry(path: string): Read {
    let read = this.reads.get(path)
    if (!read) this.reads.set(path, read = { seen: 0, listeners: new Set() })
    return read
  }
  /** Reads `path`. A read already on its way is reused unless `again`: a write's refresh must not take an answer
   *  sent before the write. */
  load(path: string, again = true): Promise<void> {
    const read = this.entry(path)
    if (read.out && !again) return read.out
    const out = read.out = this.calls.get(path).then(
      (data) => { if (read.out === out) { read.data = data; read.error = undefined } },
      (error: unknown) => { if (read.out === out) read.error = error instanceof Error ? error : new Error(String(error)) },
    ).finally(() => { if (read.out === out) { read.out = undefined; read.seen++; read.listeners.forEach((l) => l()) } })
    read.listeners.forEach((l) => l())
    return out
  }
  /** Reads every shown path that `which` picks again; resolves once they have answered. */
  refresh(which: (path: string) => boolean = () => true): Promise<void> {
    return Promise.all([...this.reads].filter(([path, read]) => read.listeners.size && which(path)).map(([path]) => this.load(path))).then(() => undefined)
  }
}

const defaultReads = new Reads(pageCalls)
const Platform = createContext<Reads>(defaultReads)

/** Gives the components inside it the page's own client. The Admin passes its `api`. */
export function PlatformProvider({ calls, children }: { calls: PlatformCalls; children: ReactNode }) {
  const reads = useMemo(() => new Reads(calls), [calls])
  return createElement(Platform.Provider, { value: reads }, children)
}

/** The calls of the page this component is on. */
export const usePlatform = (): PlatformCalls => useContext(Platform).calls

/** Reads every shown path `which` picks again (all of them when it picks none): for a write that changes what other
 *  components on the page show. */
export function useRefreshPlatformReads(): (which?: (path: string) => boolean) => Promise<void> {
  const reads = useContext(Platform)
  return (which) => reads.refresh(which)
}

/** One GET, shared by every component on the page that shows `path` (null: nothing to read yet). `refresh` reads it
 *  again for all of them; so does the window regaining focus. */
export function usePlatformRead<T>(path: string | null): { data: T | undefined; error: Error | undefined; loading: boolean; refresh: () => Promise<void> } {
  const reads = useContext(Platform)
  const read = path === null ? undefined : reads.entry(path)
  const subscribe = useMemo(() => (changed: () => void) => {
    if (!read) return () => {}
    read.listeners.add(changed)
    return () => { read.listeners.delete(changed); if (!read.listeners.size) read.stale = true }
  }, [read])
  // The entry is changed in place; this stamp is what React compares.
  useSyncExternalStore(subscribe, () => (read ? `${read.seen}:${read.out ? 1 : 0}` : ''))
  useEffect(() => {
    if (!read || !path) return
    // A path shown for the first time, or again after nobody showed it, is read; meanwhile the last answer shows.
    if (read.seen === 0 || read.stale) { read.stale = false; void reads.load(path, false) }
    // Every component showing the path listens; the first one's read is shared by the rest.
    const again = () => { void reads.load(path, false) }
    window.addEventListener('focus', again)
    return () => window.removeEventListener('focus', again)
  }, [reads, path, read])
  return {
    data: read?.data as T | undefined,
    error: read?.error,
    loading: !!read && (read.seen === 0 || !!read.out),
    refresh: () => (path ? reads.load(path) : Promise.resolve()),
  }
}
