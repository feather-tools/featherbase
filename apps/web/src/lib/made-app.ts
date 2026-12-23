// #1757 (ADR 0034): an app made inside Featherbase, in the browser. Its address is /featherbase/app/<name>/…, and
// every screen under it is the Admin's own screen at /featherbase/admin/…: the router reads one as the other
// (`madeAppRewrite`), so a list, a record, the Table builder and the import all open inside the app, with nothing
// built twice. Which app the window is in is read from its address.
import { useSyncExternalStore } from 'react'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { MADE_APP_ROOT, type MadeApp, type MadeAppItem } from 'shared'
import { api } from './api'

const ADMIN = '/featherbase/admin'
const INSIDE = new RegExp(`^${MADE_APP_ROOT}/([a-z][a-z0-9_]*)(/.*)?$`)

let current: string | null = null
const heard = new Set<() => void>()
function enter(name: string | null) {
  if (name === current) return
  current = name
  heard.forEach((each) => each())
}

/** The router's `rewrite`: an app's address in, the Admin's route; an Admin address out, the app's while in one. */
export const madeAppRewrite = {
  input: ({ url }: { url: URL }) => {
    // The router asks this of addresses it is only building, too: which app the window is in is read from the
    // window's own address (keepHistoryInMadeApp), never here.
    const found = INSIDE.exec(url.pathname)
    if (!found) return undefined
    url.pathname = `${ADMIN}${found[2] ?? ''}`
    return url
  },
  output: ({ url }: { url: URL }) => {
    if (!current || !(url.pathname === ADMIN || url.pathname.startsWith(`${ADMIN}/`))) return undefined
    url.pathname = `${MADE_APP_ROOT}/${current}${url.pathname.slice(ADMIN.length)}`
    return url
  },
}

/** An Admin address as it is inside the app the window is in; any other address, and every address outside an app,
 *  as it is. */
export function insideMadeApp(href: string): string {
  if (!current || !/^\/featherbase\/admin(?:[/?#]|$)/.test(href)) return href
  return `${MADE_APP_ROOT}/${current}${href.slice(ADMIN.length)}`
}

/** Ties the window's history to the app it is in: the app is the one its address names, and an Admin address opened
 *  through the history itself, past the router's rewrite, stays in that app. Call it once, where the router is made. */
export function keepHistoryInMadeApp<H extends {
  location: { pathname: string }
  subscribe: (heard: (change: { location: { pathname: string } }) => void) => unknown
  push: (path: string, ...rest: never[]) => unknown
  replace: (path: string, ...rest: never[]) => unknown
}>(history: H): H {
  const at = (pathname: string) => enter(INSIDE.exec(pathname)?.[1] ?? null)
  at(history.location.pathname)
  history.subscribe(({ location }) => at(location.pathname))
  for (const name of ['push', 'replace'] as const) {
    const was = history[name].bind(history) as (path: string, ...rest: unknown[]) => unknown
    history[name] = ((path: string, ...rest: unknown[]) => was(insideMadeApp(path), ...rest)) as H[typeof name]
  }
  return history
}

/** Puts the window in an app before going to its address: the next Admin address the router writes is the app's. */
export const enterMadeApp = (name: string) => enter(name)

/** The name of the made app this window is in, or null in the Admin. */
export const useMadeAppName = (): string | null => useSyncExternalStore((changed) => { heard.add(changed); return () => heard.delete(changed) }, () => current)
export const madeAppName = () => current

const key = (name: string | null) => ['made-app', name]
const fetchApp = (name: string) => api.get<MadeApp>(`/api/made_apps/${encodeURIComponent(name)}`)

/** The made app this window is in, as the person looking may see it. */
export function useMadeApp() {
  const name = useMadeAppName()
  const read = useQuery({ queryKey: key(name), queryFn: () => fetchApp(name!), enabled: name !== null })
  return { name, app: name ? read.data : undefined, error: name ? read.error : null }
}

/** Saves the app's sidebar as `items` says, from the app as it is now. */
export async function saveSidebar(client: QueryClient, name: string, change: (items: MadeAppItem[]) => MadeAppItem[]): Promise<void> {
  const app = await fetchApp(name)
  await api.patch(`/api/table/App/${encodeURIComponent(name)}`, { sidebar: change(app.items ?? []), updated_at: app.updated_at })
  await client.invalidateQueries({ queryKey: key(name) })
}

/** Puts a page or a Table made inside an app in that app's sidebar. Outside an app, nothing. */
export async function addToMadeApp(client: QueryClient, item: MadeAppItem): Promise<void> {
  const name = current
  if (!name) return
  // Making the thing worked; a sidebar that could not be saved is put right from Existing Page Or Table.
  await saveSidebar(client, name, (items) => (items.some((had) => had.kind === item.kind && had.name === item.name) ? items : [...items, item])).catch(() => {})
}
