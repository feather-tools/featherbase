import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { NAVIGATION_SETTINGS, type SidebarRows } from 'shared'
import { getSessionUser } from './api'
import { viewedPerson } from './viewing-as'

// #1385 (slice 5, the owner's choice A, 29-Nov-2026): switching apps loads a new page, and the frame must not
// look rebuilt. The tab remembers what the frame last showed (the person's whoami, the app catalog, the rows each app
// gave its sidebar and, #1768, what the platform's own groups are drawn from), so the next page's frame draws them at once, and the server's answers replace them
// as they come. It lives in the tab only (sessionStorage), per signed-in person, and goes when they sign out.

const PREFIX = 'featherbase:frame:'
/** The queries the frame draws from; each is asked again on the new page, the remembered answer shown meanwhile. */
const REMEMBERED = new Set([
  ['whoami'], ['app-catalog'], ['brand'], ['view-as'], ['unread-count'], ['stars'], ['user-settings', NAVIGATION_SETTINGS],
  ['saved-views', '__sidebar'], ['home-pages'], ['waiting-for-access-count'], ['instance-health'],
].map((key) => JSON.stringify(key)))
/** Queries asked once per name (a record's title, a person's name), of which the newest few are enough. */
const NAMES = new Set(['row-title', 'principal-name'])
const NAMES_KEPT = 60
const isName = (key: string) => NAMES.has(String((JSON.parse(key) as unknown[])[0]))

interface Memory {
  queries: Record<string, unknown>
  rows: Record<string, SidebarRows>
  /** Whatever else a piece of the frame shows, by a key of its own (useRemembered). */
  shown: Record<string, unknown>
}

/** Every piece of the frame reads the memory as it draws: the same text is not parsed twice. */
let parsed: { text: string; memory: Memory } | undefined

/** While someone is viewed as another person (#1222) the frame is that person's, and is remembered apart. */
const placeOf = (user: string) => {
  const viewed = viewedPerson()
  return PREFIX + user + (viewed ? `:as:${viewed.row_id}` : '')
}

function read(user: string): Memory {
  try {
    const text = sessionStorage.getItem(placeOf(user)) ?? 'null'
    if (parsed?.text === text) return parsed.memory
    const saved = JSON.parse(text) as Memory | null
    if (saved && typeof saved === 'object' && saved.queries && saved.rows) {
      const memory = { ...saved, shown: saved.shown ?? {} }
      parsed = { text, memory }
      return memory
    }
  } catch { /* an unreadable or blocked store is an empty one */ }
  return { queries: {}, rows: {}, shown: {} }
}

function write(user: string, change: (memory: Memory) => void) {
  const memory = read(user)
  change(memory)
  parsed = undefined
  try { sessionStorage.setItem(placeOf(user), JSON.stringify(memory)) } catch { /* full or blocked: nothing kept */ }
}

/** Gives the client what the frame last showed this person, marked stale so it is asked again, and keeps what
 *  the server answers from now on. */
export function warmFrame(queryClient: QueryClient, user: string | undefined): () => void {
  if (!user) return () => {}
  const { queries } = read(user)
  for (const [key, saved] of Object.entries(queries)) {
    const queryKey = JSON.parse(key) as unknown[]
    if (queryClient.getQueryData(queryKey) !== undefined) continue
    queryClient.setQueryData(queryKey, saved, { updatedAt: 0 })
    // Asked again whatever its own rule is: a setting read once per page is still read once on this one.
    queryClient.getQueryCache().find({ queryKey })?.invalidate()
  }
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'success') return
    const key = JSON.stringify(event.query.queryKey)
    if (!REMEMBERED.has(key) && !isName(key)) return
    write(user, ({ queries: kept }) => {
      delete kept[key]
      kept[key] = event.query.state.data
      for (const old of Object.keys(kept).filter(isName).slice(0, -NAMES_KEPT)) delete kept[old]
    })
  })
}

/** The rows an app gave its sidebar last, in this tab. */
export function rememberedRows(user: string | undefined, app: string): SidebarRows | undefined {
  return user ? read(user).rows[app] : undefined
}

export function rememberRows(user: string | undefined, app: string, rows: SidebarRows) {
  if (user) write(user, (memory) => { memory.rows[app] = { sections: rows.sections, ...(rows.followsAddress && { followsAddress: true }) } })
}

/** What a piece of the frame shows that no query above holds: the value itself, or the one this tab showed last until
 *  there is one. */
export function useRemembered<T>(key: string, value: T | undefined): T | undefined {
  const user = getSessionUser()?.row_id
  const text = JSON.stringify(value)
  useEffect(() => {
    if (user && text !== undefined) write(user, (memory) => { memory.shown[key] = JSON.parse(text) })
  }, [user, key, text])
  return value ?? (user ? (read(user).shown[key] as T | undefined) : undefined)
}

/** The destinations, by key, of the person's history as this tab last had it from the server: the next page shows these
 *  at once. The browser may keep others, which the server has not confirmed; they wait (navigation-history.ts). */
export const confirmedHistory = (user: string): string[] | undefined => read(user).shown.history as string[] | undefined
export const rememberHistory = (user: string, keys: string[]) => {
  if (JSON.stringify(confirmedHistory(user)) !== JSON.stringify(keys)) write(user, (memory) => { memory.shown.history = keys })
}

/** Whether the page at this address had a sidebar when this tab last showed it (bar/stand-in.ts). */
const sidebarKey = (path: string) => `sidebar:${path}`
export const hadSidebar = (user: string | undefined, path: string): boolean => Boolean(user && read(user).shown[sidebarKey(path)])
export function rememberSidebar(user: string | undefined, path: string, has: boolean): void {
  if (user && hadSidebar(user, path) !== has) write(user, ({ shown }) => { if (has) shown[sidebarKey(path)] = true; else delete shown[sidebarKey(path)] })
}

/** Signing out forgets every person's frame in this tab. */
export function forgetFrames() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key)
  } catch { /* blocked: nothing was kept */ }
}
