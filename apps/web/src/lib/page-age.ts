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
  // A later version may answer in a way this page can't read: that is no news. While the site switches over, loading
  // again would bring the old page back.
  if (!site?.apps || !site.files || site.updating) return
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
//
// A page can't know everything its own code holds, so this is the other way round: whatever was written or chosen here
// counts, a box that has since left the page too (a step already passed), unless it is known to be safe. In doubt the
// button asks and nothing loads by itself.

/** Nothing typed here counts: a form the browser asks about, words that only search, a sign-in, or a part that says
 *  itself, with `data-unsaved`, while it holds something. */
const SAFE = '[data-nothing-lost], [type=search], featherbase-bar, featherbase-sidebar'
/** A password is not among them: it counts as a choice, so that no box with one in it is held here. */
const TEXT = 'textarea, [contenteditable]:not([contenteditable=false]), input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=password])'
/** A choice made with the platform's or an app's own controls, which no field tells of. */
const CHOICE = '[role=option], [role=menuitemradio], [role=menuitemcheckbox], [role=checkbox], [role=radio], [role=switch]'
/** The kit's plain buttons that make one. They act as they are pressed, and are often gone before the click. */
const PRESSED = '[data-choice]'
/** The comment boxes' drafts are there again after the load (#1777): the words, not a person, a day or a file beside them. */
const KEPT = '[data-words-kept] textarea'

const written = new Set<HTMLElement>()
let chosen = false
let touched = false

function noteTouch(event: Event) {
  touched = true
  const path = event.composedPath().filter((at) => at instanceof HTMLElement)
  if (path.some((el) => el.matches(SAFE))) return
  const box = path[0]
  if (event.type === 'input' || event.type === 'change') {
    if (box?.matches(TEXT)) written.add(box)
    else chosen = true
  } else if (event.type === 'pointerdown') chosen ||= path.some((el) => el.matches(PRESSED))
  else if (event.type === 'click') chosen ||= path.some((el) => el.matches(CHOICE))
  else if (event.type === 'keydown') {
    const { key } = event as KeyboardEvent
    chosen ||= Boolean(key === 'Enter' && box?.matches('[role=combobox], [role=listbox], [role=option]') || [' ', 'Enter'].includes(key) && box?.matches(PRESSED))
  }
  else if (event.type === 'drop' || event.type === 'paste')
    chosen ||= Boolean(((event as DragEvent).dataTransfer ?? (event as ClipboardEvent).clipboardData)?.files.length)
}

/** The browser itself asks before this page is left: a form on it holds unsaved changes. */
export function browserAsks(): boolean {
  // The browser's own kind of event, which also holds what a page gives back in the older ways (`returnValue`).
  const leaving = document.createEvent('BeforeUnloadEvent')
  leaving.initEvent('beforeunload', false, true)
  window.dispatchEvent(leaving)
  const given: unknown = leaving.returnValue
  return leaving.defaultPrevented || (typeof given === 'string' && given !== '')
}

/** A part that says so, or a frame: its page is another page, and nothing done in it is seen here. */
const AT_RISK = '[data-unsaved], iframe, frame, object, embed'
const showsSomethingAtRisk = (root: Document | ShadowRoot = document): boolean => root.querySelector(AT_RISK) !== null
  || [...root.querySelectorAll('*')].some((el) => el.shadowRoot !== null && showsSomethingAtRisk(el.shadowRoot))

const holdsWords = (box: HTMLElement) => Boolean((box as HTMLInputElement).value ?? box.textContent) && !box.matches(KEPT)

/** Whether loading the page again could lose something its person did on it. */
export const mayLoseSomething = () => chosen || [...written].some(holdsWords) || showsSomethingAtRisk() || browserAsks()

// ---- Loading by itself ----

let path: string | undefined
/** The Admin moves to `next`: whether it should be loaded in full instead, since this page is from before an update. */
export function leavesAnOlderPage(next: string): boolean {
  const was = path
  path = next
  return older && was !== undefined && was !== next && !mayLoseSomething()
}
/** The same for an app's page moved by the platform's bar. */
export const loadsInFull = () => older && !mayLoseSomething()

let hiddenAt: number | undefined
async function shownOrHidden() {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return }
  const away = hiddenAt === undefined ? 0 : Date.now() - hiddenAt
  hiddenAt = undefined
  await checkPageAge()
  if (older && away >= LONG_AWAY && !touched && !mayLoseSomething()) pageLoad.reload()
}

const TOUCHES = ['input', 'change', 'pointerdown', 'click', 'keydown', 'wheel', 'drop', 'paste'] as const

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
    written.clear(); chosen = false
    listeners.forEach((listener) => listener())
  }
}
