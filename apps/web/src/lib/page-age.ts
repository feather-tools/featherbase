// #1960: the one place that knows this page is from before an update of the site. Everything that acts on it asks here:
// the notice at the top of the page, the button that loads it again, and the pages that load by themselves.
//
// A page is older when the site now serves another copy of a file this page is made of, or runs another version of an
// app this page's calls name. An app added or switched off changes neither. It asks when it opens, when the person comes
// back to the tab, each minute while it is shown, and as soon as an answer says so (deploy-wait.ts).
import { useSyncExternalStore } from 'react'
import { SITE_VERSION_PATH, type SiteVersion } from 'shared'
import { getToken, pinnedAppVersions } from './api'
import { pageLoad } from './page-load'

const ASK_EVERY = 60_000
/** Away this long, a page nobody has touched loads itself again when its person comes back. */
const LONG_AWAY = 30 * 60_000

let older = false
/** The apps' versions when this page first asked. */
let opened: string[] | undefined
let asking: Promise<void> | undefined
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

const isOlder = () => older
/** Whether the site was updated since this page was loaded. */
export const usePageIsOlder = () => useSyncExternalStore(subscribe, isOlder)

/** The files this page was made of, as its own document names them. None in development, where nothing is built. */
function ownFiles(): SiteVersion['files'] {
  const address = (selector: string) => document.querySelector(selector)?.getAttribute('src') ?? null
  return {
    admin: address('script[src^="/assets/"]'),
    bar: address('script[src^="/featherbase/bar.js?"]'),
    modules: /\/featherbase\/modules\/([^/"]+)\//.exec(document.querySelector('script[type=importmap]')?.textContent ?? '')?.[1] ?? null,
  }
}

const nameOf = (identity: string) => identity.slice(0, identity.lastIndexOf('@'))

async function compare(): Promise<void> {
  // Someone signed out has nothing open; asking must not send them to sign in either, so this goes past the page's client.
  const token = getToken()
  if (older || !(token || document.querySelector('featherbase-bar'))) return
  const answer = await fetch(SITE_VERSION_PATH, { cache: 'no-store', headers: token ? { authorization: `Bearer ${token}` } : {} }).catch(() => null)
  const site = answer?.ok ? (await answer.json().catch(() => null)) as SiteVersion | null : null
  // While the site switches over, loading again would bring the old page back.
  if (!site || site.updating) return
  opened ??= site.apps
  const named = [...opened, ...await pinnedAppVersions()]
  const own = ownFiles()
  const changed = (['admin', 'bar', 'modules'] as const).some((file) => own[file] && site.files[file] && own[file] !== site.files[file])
    || named.some((was) => site.apps.some((is) => nameOf(is) === nameOf(was) && is !== was))
  if (!changed) return
  older = true
  listeners.forEach((listener) => listener())
}

/** Asks what the site is now; every question while one is out shares its answer. */
export function checkPageAge(): Promise<void> {
  return asking ??= compare().finally(() => { asking = undefined })
}

// ---- What loading again would lose ----

const typed = new Set<HTMLElement>()
let touched = false
const WRITTEN_IN = 'textarea, [contenteditable=""], [contenteditable=true], input:not([type=search], [type=checkbox], [type=radio], [type=range], [type=file])'

function noteTouch(event: Event) {
  touched = true
  const box = event.composedPath()[0]
  if (event.type === 'input' && box instanceof HTMLElement && box.matches(WRITTEN_IN)) typed.add(box)
}

/** The browser itself asks before this page is left: a form on it holds unsaved changes. */
export function browserAsks(): boolean {
  const leaving = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(leaving)
  return leaving.defaultPrevented
}

/** Words typed in a box that is still on the page, and not ones the page keeps over a load (`data-words-kept`). */
export function typedHere(): boolean {
  for (const box of typed) if (!box.isConnected) typed.delete(box)
  return [...typed].some((box) => Boolean((box as HTMLInputElement).value ?? box.textContent) && !box.closest('[data-words-kept]'))
}

// ---- Loading by itself ----

let path: string | undefined
/** The Admin moves to `next`: whether it should be loaded in full instead, since this page is from before an update. */
export function leavesAnOlderPage(next: string): boolean {
  const was = path
  path = next
  return older && was !== undefined && was !== next && !browserAsks()
}
/** The same for an app's page moved by the platform's bar. */
export const loadsInFull = () => older && !browserAsks()

let hiddenAt: number | undefined
async function shownOrHidden() {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
  const away = hiddenAt === undefined ? 0 : Date.now() - hiddenAt
  hiddenAt = undefined
  await checkPageAge()
  if (older && away >= LONG_AWAY && !touched && !browserAsks()) pageLoad.reload()
}

const TOUCHES = ['input', 'change', 'pointerdown', 'keydown', 'wheel'] as const

/** Starts watching: once per page, by the Admin and by the bar on an app's page. Returns how to stop. */
export function watchPageAge(): () => void {
  for (const touch of TOUCHES) window.addEventListener(touch, noteTouch, { capture: true, passive: true })
  document.addEventListener('visibilitychange', shownOrHidden)
  // A part of this page that only its own version had.
  const gone = () => void checkPageAge()
  window.addEventListener('vite:preloadError', gone)
  const timer = setInterval(() => { if (document.visibilityState !== 'hidden') void checkPageAge() }, ASK_EVERY)
  void checkPageAge()
  return () => {
    for (const touch of TOUCHES) window.removeEventListener(touch, noteTouch, { capture: true })
    document.removeEventListener('visibilitychange', shownOrHidden)
    window.removeEventListener('vite:preloadError', gone)
    clearInterval(timer)
    older = false; opened = undefined; touched = false; path = undefined; hiddenAt = undefined
    typed.clear()
    listeners.forEach((listener) => listener())
  }
}
