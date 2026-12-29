// #1891: tells the server when a view of an app became ready, was hidden, came back and ended. An app opens one, says
// when it is ready, and ends it when the person opens something else in the same page; hiding, returning and leaving
// are heard here. Nothing waits on a report and nothing fails for one: a blocked call only leaves a blank.
import { APP_VIEW_PATH, type AppViewReport } from 'shared'
import { viewingAs } from './app-client'

export interface OpenView {
  /** This opening's own id, for tying other records to it (a report engine's session, say). */
  readonly id: string
  /** The view finished loading. `loaded` when only its frame's load says so, which the view's own word later replaces.
   *  Otherwise the first counts. */
  ready(by?: 'said_ready' | 'loaded'): void
  /** The person opened something else in the same page. Leaving the page is heard without this. */
  end(): void
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => (byte % 36).toString(36)).join('')

export function openView(app: string, view: string, headers: () => Record<string, string>): OpenView {
  const id = newId()
  // While a tester views as someone, the opening is nobody's use of the app: nothing is reported.
  if (typeof document === 'undefined' || viewingAs()) return { id, ready() {}, end() {} }

  const openedAt = Date.now()
  const told: Pick<AppViewReport, 'ready' | 'ready_by' | 'hidden' | 'returned' | 'ended' | 'ended_by'> = {}
  let report = 0
  let visible = 0
  let shownAt: number | undefined = document.visibilityState === 'hidden' ? undefined : openedAt
  const age = () => Math.max(0, Date.now() - openedAt)

  const send = () => {
    report += 1
    const body: AppViewReport = { app, id, view, report, age: age(), visible: visible + (shownAt === undefined ? 0 : Math.max(0, Date.now() - shownAt)), ...told }
    try {
      // keepalive: the call outlives the page, as a beacon does, and carries the page's own sign-in.
      void fetch(APP_VIEW_PATH, { method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'Content-Type': 'application/json', ...headers() }, body: JSON.stringify(body) }).catch(() => {})
    } catch { /* a blocked call never reaches the page */ }
  }
  const pause = () => {
    if (shownAt !== undefined) visible += Math.max(0, Date.now() - shownAt)
    shownAt = undefined
  }
  const hide = () => {
    if (shownAt === undefined) return
    pause()
    told.hidden = age()
    send()
  }
  const show = () => {
    if (shownAt !== undefined) return
    shownAt = Date.now()
    told.returned = age()
    // Back from the browser's own page cache: they had not left after all.
    delete told.ended
    delete told.ended_by
    send()
  }
  const finish = (by: 'left' | 'moved_on') => {
    pause()
    told.ended = age()
    told.ended_by = by
    send()
  }
  const onVisibility = () => (document.visibilityState === 'hidden' ? hide() : show())
  const onLeave = () => finish('left')
  const onBack = (event: PageTransitionEvent) => { if (event.persisted && document.visibilityState !== 'hidden') show() }
  const stop = () => {
    document.removeEventListener('visibilitychange', onVisibility)
    window.removeEventListener('pagehide', onLeave)
    window.removeEventListener('pageshow', onBack)
  }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pagehide', onLeave)
  window.addEventListener('pageshow', onBack)
  send()

  let over = false
  return {
    id,
    ready(by = 'said_ready') {
      if (over || (told.ready !== undefined && !(told.ready_by === 'loaded' && by === 'said_ready'))) return
      told.ready = age()
      told.ready_by = by
      send()
    },
    end() {
      if (over) return
      over = true
      stop()
      finish('moved_on')
    },
  }
}
