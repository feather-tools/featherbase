// The app's one page. Its address says what shows (layouts/logic.ts, readRoute): ?all (or nothing) is every ticket;
// ?mine, ?urgent, ?raised and ?nobody the shorter lists; ?type=access one type; &ticket=TKT-00001 a ticket beside its
// list, and &full that ticket on the whole page. ?ticket= alone is what emails link to. Every screen reads the same
// tickets, loaded once, so a count in the sidebar and its list always agree.
import { createElement, useEffect, useRef, useState, type ReactNode } from 'react'
import { ChangeSaid, EmptyState, RecordPagesProvider, ToastProvider, setSidebarRows, useMediaQuery, type SidebarIcon, type SidebarRows, Button } from '@featherbase/ui-kit'
import type { Ticket } from './api'
import { NewTicket } from './NewTicket'
import { LISTS, addressOf, isList, leftIn, ofType, othersIn, readRoute, urgentFirst, type List, type Route } from './layouts/logic'
import { mayLeave } from './layouts/half-written'
import type { Raising, Screen } from './layouts/parts'
import { TicketsPage } from './layouts/TicketsPage'
import { configuredTypes, kindLabel } from './ticket-words'
import { useTickets, useWork } from './work'

const ICONS: Record<List, SidebarIcon> = { all: 'inbox', mine: 'person-check', urgent: 'alert', raised: 'person', nobody: 'people' }
const count = (n: number) => (n ? { count: n } : {})
const ticketPage = (table: string, row: string) => (table === 'tickets.ticket' || table === 'tickets.request' ? `${location.pathname}?ticket=${encodeURIComponent(row)}` : undefined)

export function App() {
  return <ToastProvider><RecordPagesProvider pageFor={ticketPage}><Page /></RecordPagesProvider></ToastProvider>
}

function Page() {
  const [route, setRoute] = useState<Route>(() => readRoute(location.search, location.hash))
  const [raising, setRaising] = useState<Raising | null>(null)
  const phone = useMediaQuery('(width < 48rem)'), store = useTickets(), { session } = store, me = session?.user.row_id ?? ''
  const tickets: Ticket[] = urgentFirst(store.tickets ?? []), work = useWork(session, store.reload)
  useEffect(() => {
    const back = () => { work.setSaid(null); setRaising(null); setRoute(readRoute(location.search, location.hash)) }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  const ticket = route.ticket ? tickets.find((t) => t.row_id === route.ticket) : undefined
  // A link to a ticket alone opens it over every ticket.
  const at: Route = route.screen === 'ticket' && ticket ? { ...route, screen: 'all' } : route
  function show(next: Route, replace: boolean) {
    // Another ticket, another list or the other size draws the ticket anew.
    if ((next.ticket !== at.ticket || next.full !== at.full || next.screen !== at.screen || next.type !== at.type) && !mayLeave()) return
    // A link to one comment keeps its end: Comments looks for it.
    const end = replace && next.ticket === route.ticket && location.hash.startsWith('#comment-') ? location.hash : ''
    // The same place said anew keeps what the platform has in the address and on this step of the history; a new place
    // starts without it, which closes a record open beside the page.
    const to = [addressOf(next), ...(replace ? othersIn(location.search) : [])].join('&')
    if (to !== location.search || location.hash !== end) history[replace ? 'replaceState' : 'pushState'](replace ? history.state : null, '', `${location.pathname}${to}${end}`)
    if (!replace) work.setSaid(null)
    if (next.ticket !== at.ticket || next.screen !== at.screen || next.type !== at.type) setRaising(null)
    setRoute(next)
  }
  const showNow = useRef(show)
  showNow.current = show
  const go = (to: Partial<Route>, replace = false) => show({ screen: 'all', type: null, layout: null, group: null, ticket: null, full: false, ...to }, replace)
  const move = (to: Partial<Route>, replace = false) => { if (to.ticket !== undefined) setRaising(null); show({ ...at, ...to }, replace) }
  useEffect(() => { if (at !== route) show(at, true) }, [route, ticket])
  // A click in the shared sidebar on a place in this app goes there in the page. Left to the browser it would load the
  // whole page again, and the sidebar with it. What others did meanwhile is still read again. Heard on the way down,
  // before the platform's own move, which knows nothing of half-written words; it leaves alone a click handled here.
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const link = e.composedPath().find((x): x is HTMLAnchorElement => x instanceof HTMLAnchorElement)
      if (!link || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      if (!((link.getRootNode() as ShadowRoot).host?.matches?.('featherbase-sidebar'))) return
      const to = new URL(link.href)
      if (to.origin !== location.origin || to.pathname !== location.pathname) return
      // A record of the platform's, over this page: the platform opens it.
      if (othersIn(to.search).length) return
      e.preventDefault()
      setRaising(null)
      showNow.current(readRoute(to.search, to.hash), false)
      void store.reload()
    }
    document.addEventListener('click', click, true)
    return () => document.removeEventListener('click', click, true)
  }, [])

  // The shared sidebar: the lists, then a row for each type there are tickets of. It is given its rows only once they are
  // known, and again only when they change: until then it keeps the ones it had, instead of emptying and filling again.
  const support = session?.capabilities.support, types = [...new Set([...Object.values(configuredTypes).filter((t) => t.enabled !== false).map((t) => t.key), ...tickets.map((t) => t.kind), ...(at.type ? [at.type] : [])])]
  const rows: SidebarRows | null = session && store.tickets ? {
    // #1768: the page shows what its address names, so the platform opens a list or a ticket in it, never loading it again.
    followsAddress: true,
    current: at.type ? `?type=${encodeURIComponent(at.type)}` : `?${isList(at.screen) ? at.screen : 'all'}`,
    sections: [{ id: 'work', items: (Object.keys(LISTS) as List[]).filter((id) => id !== 'nobody' || support).map((id) => (
      { id, label: LISTS[id].title, address: `?${id}`, icon: ICONS[id], ...count(leftIn(LISTS[id].pick(tickets, me))) })) },
    ...(types.length ? [{ id: 'types', title: 'Types', icon: 'tag' as const, items: types.sort((a, b) => kindLabel(a).localeCompare(kindLabel(b))).map((type) => (
      { id: `type-${type}`, label: kindLabel(type).slice(0, 48), address: `?type=${encodeURIComponent(type)}`, icon: 'tag' as const, ...count(leftIn(ofType(tickets, type))) })) }] : []),
    ],
  } : null
  const rowsKey = JSON.stringify(rows)
  useEffect(() => { if (rows) setSidebarRows(rows) }, [rowsKey])

  const missing = <EmptyState title="This ticket is not here" body="The link is wrong, or the ticket was removed." action={<a className="text-action" href="?all">Go to All Tickets</a>} />
  let body: ReactNode
  if (store.error && (!store.tickets || store.outOfDate)) body = <div className="grid justify-items-start gap-3 p-5"><p role="alert" className="m-0 text-sm text-negative">{store.error}</p>{!store.outOfDate && <Button className="min-h-8 !text-sm" data-testid="try-again" onClick={() => void store.reload()}>Try Again</Button>}</div>
  else if (!session || !store.tickets) body = <p className="m-0 p-5 text-sm text-ink-muted">Loading…</p>
  else {
    const screen: Screen = {
      me, session, tickets, turn: store.turn, reload: store.reload, at, phone, work, go, move, raising, setRaising,
    }
    if (at.screen === 'ticket') body = missing
    else if (raising && phone) body = <NewTicket s={screen} start={raising} />
    else body = at.type ? <TicketsPage key={at.type} s={screen} type={at.type} /> : <TicketsPage key={at.screen} s={screen} list={isList(at.screen) ? at.screen : 'all'} />
  }
  return (
    // The platform's shared sidebar (app switcher, search, the rows above) beside the work.
    <div className="tickets-shell">
      {createElement('featherbase-sidebar', { className: 'tickets-sidebar', 'aria-label': 'Tickets' })}
      <main className="tickets-main flex flex-col" data-testid="tickets-app"><div className="flex min-h-0 flex-1 flex-col">{body}</div><ChangeSaid said={work.said} onUndo={() => void work.undo()} /></main>
      {work.menus}
    </div>
  )
}
