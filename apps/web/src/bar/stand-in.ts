import { getSessionUser } from '../lib/api'
import { hadSidebar, rememberSidebar } from '../lib/frame-memory'
import { SIDEBAR_DRAWER_QUERY } from '../lib/sidebar-collapsed'

// #1768: an app draws its page, `<featherbase-sidebar>` in it, once its own script has come, and until then the page had
// no sidebar. Where this tab remembers one at this address, the platform draws it at once, in the place every app gives
// it: against the window's left edge, below the bar. When the app's element comes, the same frame moves into it
// (sidebar.tsx, takeOver), so nothing is drawn twice.

/** How long an app has, once its page has loaded, before the sidebar is taken to be gone from it. */
const GRACE = 10_000

const CSS = `
featherbase-sidebar[data-stand-in] { position:fixed !important; left:0; top:var(--featherbase-bar-height, 0px); bottom:0; height:auto !important; }
@media not ${SIDEBAR_DRAWER_QUERY} {
  body:has(> featherbase-sidebar[data-stand-in]) { padding-left:240px !important; }
  body:has(> featherbase-sidebar[data-stand-in][data-collapsed]) { padding-left:56px !important; }
}`

export function standIn(): void {
  const user = getSessionUser()?.row_id
  const path = window.location.pathname
  if (!document.body || document.querySelector('featherbase-sidebar') || !hadSidebar(user, path)) return
  const style = document.createElement('style')
  style.textContent = CSS
  document.head.append(style)
  const element = document.createElement('featherbase-sidebar')
  element.setAttribute('data-stand-in', '')
  document.body.append(element)
  const giveUp = () => {
    if (!element.isConnected) return
    element.remove()
    rememberSidebar(user, path, false)
  }
  const wait = () => setTimeout(giveUp, GRACE)
  if (document.readyState === 'complete') wait()
  else window.addEventListener('load', wait, { once: true })
}
