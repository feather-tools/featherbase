import { adminRecordAt, closedPageAt, tableSlug } from 'shared'
import { adminIsShown, hasShownAdmin } from './admin-shown'
import { ApiError, api, landingPath } from './api'
import { fetchAppCatalog, type CatalogApp } from './app-catalog'
import { decodePath } from './nav-path'
import type { Capabilities } from './session'

// #1954: a record opens on its app's own page. This is the one place the rule is written.
//
// 1. A Table is an app's own when its name starts with the app's (`tickets.ticket`). Where that app declares a page for
//    it (`recordPages`) and the person may open the app, that page is where the record opens, for everyone. The catalog
//    lists only the apps that are on and that this person may open.
// 2. A link the platform draws (a star, Recently Opened, a search result, a question) carries that page's address.
// 3. The Admin's address of such a record goes on to the page when it is opened from outside the Admin: it is the first
//    page of the Admin this document shows, and the browser did not get to it by a reload, Back or Forward. It goes in
//    place of the address, before anything is drawn.
// 4. It stays in the Admin when the address means the Admin (`inAdmin`: Open in Featherbase, a link on the Admin's own
//    pages, a remembered walk), or asks for what only the Admin shows: a tab of the form, a walk through other records.
// 5. For someone who can use the Admin it also stays when the record is missing or retired, which the app may not show and
//    the Admin says; and when the address was sent on moments ago in this tab and is here again: never back and forth.
//    Someone who can't use the Admin has nothing to stay for: the app says what it has.
//    So too when the person's jobs close that page to them (#1772): the Admin still shows the record, and to anyone
//    without the Admin the app names the job that opens the page.
// 6. It stays when the server hasn't answered all this in three seconds (fifteen for someone who lands in an app), rather than
//    leave the page empty.
//
// On an app's page none of this applies: a record opens inside the app the person is in (#1744).

/** The page of the app a Table belongs to, for one of its rows. `table`: its name, or as an address spells it. `admin`:
 *  whether the person can use the Admin. */
export const ownPage = (apps: readonly CatalogApp[], table: string, row: string, admin: boolean) => ownPageOf(apps, table, row, admin)?.page

/** Whether an app's page is no place to send this person: closed by their jobs, while the Admin shows them the record. */
export const keptInAdmin = (app: CatalogApp, page: string, admin: boolean): boolean => admin && !!closedPageAt(page, app.closedPages ?? [])

function ownPageOf(apps: readonly CatalogApp[], table: string, row: string, admin: boolean): { table: string; page: string } | undefined {
  const slug = tableSlug(table)
  const app = apps.find((one) => slug.startsWith(`${tableSlug(one.name)}.`))
  const declared = Object.entries(app?.recordPages ?? {}).find(([name]) => tableSlug(name) === slug)
  const page = declared?.[1].replaceAll('{row}', encodeURIComponent(row))
  // An app may name the Admin's own page as its page.
  return app && declared && page && !adminRecordAt(page) && !keptInAdmin(app, page, admin) ? { table: declared[0], page } : undefined
}

type AdminRecord = NonNullable<ReturnType<typeof adminRecordAt>>

function onlyInTheAdmin({ slug, row, query }: AdminRecord): boolean {
  if (query.has('in_admin') || query.has('prefill')) return true
  const path = decodePath(query.get('path') ?? undefined)
  if (!path) return false
  const { view = 'form', pane } = path.steps[path.at]
  return view !== 'form' || !!pane || path.steps.some((step) => step.screen === 'row' && (tableSlug(step.table) !== slug || step.row !== row))
}

/** The browser came back to this very address (a reload, Back, Forward), rather than being sent to it. */
function cameBack(address: string): boolean {
  const [load] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  return !!load && load.type !== 'navigate' && new URL(load.name).pathname === address.split(/[?#]/)[0]
}

const SENT_ON = 'featherbase.sent-on'
/** Long enough for an app's page to load and lead back by itself. */
const MOMENTS = 10_000
/** How often an address goes on within moments. Someone who can use the Admin sees it the second time; anyone else may
 *  follow a link again, and only a page that keeps leading back is given up. */
const TIMES = { canStay: 1, cannot: 5 }
function goesOn(address: string, times: number): boolean {
  try {
    const last = JSON.parse(sessionStorage.getItem(SENT_ON) ?? 'null') as { address: string; at: number; times: number } | null
    const again = last?.address === address && Date.now() - last.at < MOMENTS ? last : undefined, before = again?.times ?? 0
    if (before >= times) return false
    sessionStorage.setItem(SENT_ON, JSON.stringify({ address, at: again?.at ?? Date.now(), times: before + 1 }))
    return true
  } catch {
    // With no storage a return can't be told from a first visit: stay.
    return false
  }
}

/** Read as the person, as the Admin's page would. Refused, it says nothing of the row: the app answers for itself. */
const isThere = (table: string, row: string): Promise<boolean> =>
  api.get<{ retired_at?: unknown }>(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}`)
    .then((found) => !found.retired_at, (error) => error instanceof ApiError && error.status === 403)

async function askPage(record: AdminRecord): Promise<{ page: string; times: number } | undefined> {
  const [apps, { capabilities }] = await Promise.all([fetchAppCatalog(), api.get<{ capabilities: Capabilities }>('/api/whoami')])
  const own = ownPageOf(apps, record.slug, record.row, capabilities.admin)
  if (!own) return
  if (!capabilities.admin) return { page: own.page, times: TIMES.cannot }
  if (await isThere(own.table, record.row)) return { page: own.page, times: TIMES.canStay }
}

/** Someone who lands in an app has nothing in the Admin to wait less for. */
const patience = () => (landingPath().startsWith('/featherbase/admin') ? 3_000 : 15_000)
const within = <T>(ms: number, answer: Promise<T>): Promise<T | undefined> => {
  let timer: number
  return Promise.race([answer.catch(() => undefined), new Promise<undefined>((done) => { timer = window.setTimeout(done, ms) })]).finally(() => clearTimeout(timer))
}

/** Where an Admin address leads that is being opened now, when that is the app's own page; else the Admin shows it. */
export async function pageToGoOnTo(address: string): Promise<string | undefined> {
  const record = adminRecordAt(address)
  // Only an app's own Table has a dot in its name, so no other address waits for the server.
  if (record?.slug.includes('.') && !hasShownAdmin() && !onlyInTheAdmin(record) && !cameBack(address)) {
    const own = await within(patience(), askPage(record))
    if (own && goesOn(address, own.times)) return own.page.includes('#') ? own.page : own.page + record.hash
  }
  adminIsShown()
}
