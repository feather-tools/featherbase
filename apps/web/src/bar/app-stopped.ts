// #1960: an app's page that failed while drawing goes blank: React takes down what it drew and tells the window. The bar
// is a page of its own above it, so it can say so.
import { reportCrash } from '../lib/page-crash'

const PLATFORM = 'featherbase-bar, featherbase-sidebar, featherbase-record, featherbase-updating, script, style, link, template, noscript'
const SEEN = 'img, svg, canvas, video, iframe, input, textarea, select'
/** Whether anything of the app's own can be seen in `el`; the platform's sidebar inside the app's page is not the app's. */
const drawn = (el: Element): boolean => !el.matches(PLATFORM) && (el.matches(SEEN)
  || [...el.childNodes].some((node) => (node instanceof Element ? drawn(node) : node.nodeType === Node.TEXT_NODE && Boolean(node.nodeValue?.trim()))))
/** How long the app's page has to draw something after an error before it counts as gone. */
const SETTLES = 500

/** Calls `stopped` once the app's page is blank after an error of its own. Returns how to stop watching. */
export function watchApp(app: string, stopped: () => void): () => void {
  const heard = (event: Event) => {
    // An error its code threw, or a script of the page that didn't load; a picture that didn't is no failure.
    const error = event instanceof ErrorEvent ? event.error : event.target instanceof HTMLScriptElement ? new Error('A script of the page did not load') : null
    if (!error) return
    setTimeout(() => {
      if (drawn(document.body)) return
      window.removeEventListener('error', heard, true)
      reportCrash(error, `/${app}/`)
      stopped()
    }, SETTLES)
  }
  window.addEventListener('error', heard, true)
  return () => window.removeEventListener('error', heard, true)
}
