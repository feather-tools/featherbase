import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react'
import { ADDRESS_CHANGE_EVENT, rowHref, withOpenRecord } from 'shared'
import { cx } from './cx'

// The navigation rule (owner, 16-Nov-2026, #1227): "everything that is a record
// in FB has to be presented as a link". Every Featherbase record shown on any
// screen is a RecordLink; a plain-text record name is a bug. It is presentational
// on purpose, so the Admin, the account pages and every app bundle use the same
// one: the caller knows the record's name, who it is (#1216's identity line)
// and whether the viewer may open it.

/** Where a record opens when an app has a page of its own for its Table (a
 *  Dash section, a Tasker task); `undefined` opens the record inside the app the person is in, and `null` says the
 *  viewer has no page to open it on, so its name is plain text. */
export type RecordPageFor = (table: string, rowId: string) => string | null | undefined

const RecordPages = createContext<RecordPageFor>(() => undefined)

/** An app maps its own Tables to its own pages, once, around its screens. `offer={false}` keeps the mapping to what is
 *  inside it: the platform's own parts on an app's page say it. */
export function RecordPagesProvider({ pageFor, offer = true, children }: { pageFor: RecordPageFor; offer?: boolean; children: ReactNode }) {
  const outer = useContext(RecordPages)
  const both: RecordPageFor = (table, rowId) => {
    const page = pageFor(table, rowId)
    return page === undefined ? outer(table, rowId) : page
  }
  const latest = useRef(both)
  latest.current = both
  useEffect(() => {
    if (inTheAdmin || !offer) return
    const page: RecordPageFor = (table, rowId) => latest.current(table, rowId)
    const offers = offeredPages()
    offers.add(page)
    return () => { offers.delete(page) }
  }, [offer])
  return <RecordPages.Provider value={both}>{children}</RecordPages.Provider>
}

// The platform's bar draws an open record beside the app's page with a copy of this kit of its own, which cannot see
// the app's providers. So each is offered on the window, and the bar's links go where the app's do.
const OFFERED = Symbol.for('featherbase.record-pages')
function offeredPages(): Set<RecordPageFor> {
  const holder = window as unknown as { [OFFERED]?: Set<RecordPageFor> }
  return (holder[OFFERED] ??= new Set())
}
/** Where the app on this page opens a record, as its `RecordPagesProvider`s say; `undefined` where none does. */
export const pageOffered: RecordPageFor = (table, rowId) => {
  for (const offer of offeredPages()) {
    const page = offer(table, rowId)
    if (page !== undefined) return page
  }
  return undefined
}

// #1744: a person stays in the app they're in. In the Admin a record opens on its own page there; on an app's page it
// opens inside that app: the address of the page as it is now, with the record open in it (shared's open-record.ts),
// which the platform's bar draws beside the page. The Admin says once that it is the Admin; the bar on an app's page
// never does, though it shares the Admin's client.
let inTheAdmin = false
/** The Admin's entry calls this once: every record link there opens on the Admin's own page for it. */
export function thisPageIsTheAdmin(yes = true): void { inTheAdmin = yes }

const MOVES = ['popstate', 'hashchange', ADDRESS_CHANGE_EVENT]
function onMove(moved: () => void): () => void {
  if (inTheAdmin) return () => {}
  for (const move of MOVES) window.addEventListener(move, moved)
  return () => { for (const move of MOVES) window.removeEventListener(move, moved) }
}
const addressNow = () => (inTheAdmin ? '' : window.location.pathname + window.location.search + window.location.hash)
/** Drawn to HTML with no browser there is no address: the link is said from the page it lands on. */
const noAddress = () => ''

/** Where a record opens when no page of the app's own is named for it. */
function useUsualWay(table: string, rowId: string): string {
  const here = useSyncExternalStore(onMove, addressNow, noAddress)
  return inTheAdmin ? rowHref(table, rowId) : withOpenRecord(here, { table, row: rowId })
}

/** Where a record opens: an app's own page for it, else beside the page the person is on (in the Admin, its record). */
export function useRecordHref(table: string, rowId: string): string {
  const usual = useUsualWay(table, rowId)
  return useContext(RecordPages)(table, rowId) ?? usual
}

// Whether the viewer may open a Table's records (#1542): asked once per page of the platform's own list of the Tables
// the person may read (/api/navigable_tables), which answers without refusing. Never of a Table's description: for
// someone who may not read the Table, that leaves a refusal in the Request Log on every page load (#1499).
let readable: Promise<Set<string>> | null = null
function readableTables(): Promise<Set<string>> {
  readable ??= fetch('/api/navigable_tables', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : { tables: [] }) as Promise<{ tables?: unknown }>)
    .then(body => new Set(Array.isArray(body.tables) ? body.tables.map(String) : []))
    .catch(() => { readable = null; return new Set<string>() })
  return readable
}
/** Whether the signed-in person may open a Table's records. Unknown, or a failed answer, counts as no. */
export const canOpenTable = (table: string): Promise<boolean> => readableTables().then(tables => tables.has(table))
/** For tests: forget the answer, as a new page would. */
export const forgetOpens = () => { readable = null }
/** The same for a screen: false until the platform says yes. `ask={false}` asks nothing. */
export function useCanOpen(table: string, ask = true): boolean {
  const [can, setCan] = useState(false)
  useEffect(() => {
    if (!ask) return
    let live = true
    void canOpenTable(table).then(ok => { if (live) setCan(ok) })
    return () => { live = false }
  }, [table, ask])
  return ask && can
}

/** Where this viewer opens a record, or null where they can't: `address` (a page the caller names), else the app's own
 *  page for it, else inside the app they are in. `given` is whether they may read the record, as RecordLink's
 *  `canOpen`; nothing else decides. The one place that decides, for every link the kit draws to a record. */
export function useWayToRecord(table: string, rowId: string, given: boolean | 'ask', address?: string): string | null {
  const asked = useCanOpen(table, given === 'ask')
  const page = useContext(RecordPages)(table, rowId)
  const usual = useUsualWay(table, rowId)
  const own = address ?? page // null: the app says the viewer has no page to open it on
  return own === null || !(given === 'ask' ? asked : given) ? null : own ?? usual
}

/**
 * One Featherbase record, as a link to it.
 *
 * - `name` is the record's readable name; never pass an opaque id as it (a
 *   person's `psn_…`): without a name the link says "Unnamed record".
 * - `detail` is who or what it is, beside the name (#1216: "E1001 · Team
 *   Leader at Lakeside"). `layout="two-lines"` puts it under the name where
 *   there is room; `inline` (the default) after a middle dot.
 * - `canOpen={false}` (the viewer may not open it) is the one case drawn as
 *   plain text, the same words, with no link. `canOpen="ask"` asks the
 *   platform (an app's screen, which does not know): plain text until it says yes.
 * - `inLink` draws the same words inside a row that is itself the link to
 *   this record (a search result): a link may not hold another.
 * - `href` names the destination outright; otherwise an app's page for the
 *   Table (RecordPagesProvider), else the record opens inside the app the
 *   person is in, beside its page (#1744); in the Admin, on its own page.
 * - `onNavigate` lets a single-page screen open it in place; modified clicks
 *   (new tab, new window) stay the browser's.
 */
export function RecordLink({
  table, rowId, name, detail, canOpen: given = true, inLink = false, href, layout = 'inline', onNavigate, className,
}: {
  table: string
  rowId: string
  name?: string | null
  /** Words, or a node of them (PersonLabel marks each part so a narrow space can drop one). */
  detail?: ReactNode
  canOpen?: boolean | 'ask'
  inLink?: boolean
  href?: string
  layout?: 'inline' | 'two-lines'
  onNavigate?: (href: string) => void
  className?: string
}) {
  const to = useWayToRecord(table, rowId, given, href)
  const canOpen = to !== null
  const label = name?.trim() || 'Unnamed record'
  const words = (
    <>
      <span className={cx('min-w-0 wrap-anywhere', canOpen && 'font-medium')}>{label}</span>
      {detail && (layout === 'two-lines'
        ? <span className="block text-xs text-ink-muted" data-testid="record-detail">{detail}</span>
        : <>{' '}<span className="text-ink-muted" data-testid="record-detail">· {detail}</span></>)}
    </>
  )
  const shape = layout === 'two-lines' ? 'inline-flex min-w-0 flex-col' : 'min-w-0'
  if (inLink && canOpen)
    return <span className={cx(shape, 'text-ink', className)} data-record-link="in-link" data-table={table} data-row={rowId}>{words}</span>
  if (to === null)
    return <span className={cx(shape, 'text-ink', className)} data-record-link="text" data-table={table} data-row={rowId}>{words}</span>
  return (
    <a
      href={to}
      data-record-link="link"
      data-table={table}
      data-row={rowId}
      onClick={onNavigate ? (event: MouseEvent<HTMLAnchorElement>) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        onNavigate(to)
      } : undefined}
      className={cx(shape, 'rounded-control text-action underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus', className)}
    >
      {words}
    </a>
  )
}
