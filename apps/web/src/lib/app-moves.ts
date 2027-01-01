import { SIDEBAR_ROWS_GLOBAL, appHref, type SidebarRows } from 'shared'
import { getSessionUser } from './api'
import { rememberedRows } from './frame-memory'
import { loadsInFull } from './page-age'

// #1768: an app says once, with its sidebar's rows, that its page follows its address (`followsAddress`): it shows what
// the address names when the browser goes back or forward. The platform can then go to any page of that app as the
// browser would, one step on in its history, and the page, the sidebar in it included, is never loaded again.

/** The rows that say how the app's page works: the ones it gave, else the ones this tab remembers of it. */
export const rowsOf = (app: string): SidebarRows | undefined =>
  (window as Window & { [SIDEBAR_ROWS_GLOBAL]?: SidebarRows })[SIDEBAR_ROWS_GLOBAL] ?? rememberedRows(getSessionUser()?.row_id, app)

const partsOf = (url: URL | Location) => url.pathname + url.search
/** A file the app serves is not one of its pages (the server answers every other address under the app with its page). */
const FILE = /\.[^/]+$/

/**
 * Goes to `href` inside the app's page, and says whether it did: not for an app that doesn't follow its address, nor for
 * an address that isn't this app's, nor for one that differs after the `#` alone, where the browser loads nothing itself
 * (it does when the new address has no `#` at all).
 * Nor while the page is from before an update (#1960): moving is when it can load the new version and lose nothing.
 * `leaving` asks first about unsaved changes in a record open beside the page.
 */
export function moveInApp(app: string, href: string, leaving: (move: () => void) => void): boolean {
  if (!rowsOf(app)?.followsAddress) return false
  const to = new URL(href, window.location.href)
  const from = new URL(window.location.href)
  if (to.origin !== from.origin || !to.pathname.startsWith(appHref(app)) || FILE.test(to.pathname)) return false
  if (to.href === from.href) return true
  if (partsOf(to) === partsOf(from) && to.href.includes('#')) return false
  if (loadsInFull()) return false
  leaving(() => {
    window.history.pushState(null, '', to.href)
    // What the browser says after a step back or forward, in its order.
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
    if (to.hash !== from.hash) window.dispatchEvent(new HashChangeEvent('hashchange', { oldURL: from.href, newURL: to.href }))
    // A page opened from a link starts at its top.
    if (document.scrollingElement) document.scrollingElement.scrollTop = 0
  })
  return true
}
