import { PAGE_READY } from 'shared'
import { startPage } from './start'

// #1410 (ADR 0032): the module of the empty document a page is drawn in (apps/server/src/page-frame.ts). The frame is
// not a wall: a page is trusted, as a package is. It keeps the page's styles off the shell, and a changed page starts
// in a new document.

window.addEventListener('message', function first(event) {
  if (event.source !== window.parent || event.origin !== location.origin || !event.ports[0]) return
  window.removeEventListener('message', first)
  startPage(event.ports[0], document.body)
})
window.parent.postMessage(PAGE_READY, location.origin)
