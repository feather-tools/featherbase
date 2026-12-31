import { adminRecordAt, tableSlug } from 'shared'
import { adminIsShown, hasShownAdmin } from './admin-shown'
import { fetchAppCatalog, type CatalogApp } from './app-catalog'
import { decodePath } from './nav-path'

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
// 5. Never back and forth: an address sent on moments ago in this tab, and here again, stays.
//
// On an app's page none of this applies: a record opens inside the app the person is in (#1744).

/** The page of the app a Table belongs to, for one of its rows. `table`: its name, or as an address spells it. */
export function ownPage(apps: readonly CatalogApp[], table: string, row: string): string | undefined {
  const slug = tableSlug(table)
  const app = apps.find((one) => slug.startsWith(`${tableSlug(one.name)}.`))
  const page = Object.entries(app?.recordPages ?? {}).find(([name]) => tableSlug(name) === slug)?.[1].replaceAll('{row}', encodeURIComponent(row))
  // An app may name the Admin's own page as its page.
  return page && !adminRecordAt(page) ? page : undefined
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
function justSentOn(address: string): boolean {
  try {
    const last = JSON.parse(sessionStorage.getItem(SENT_ON) ?? 'null') as { address: string; at: number } | null
    if (last?.address === address && Date.now() - last.at < MOMENTS) return true
    sessionStorage.setItem(SENT_ON, JSON.stringify({ address, at: Date.now() }))
    return false
  } catch {
    // With no storage a return can't be told from a first visit: stay.
    return true
  }
}

/** Where an Admin address leads that is being opened now, when that is the app's own page; else the Admin shows it. */
export async function pageToGoOnTo(address: string): Promise<string | undefined> {
  const record = adminRecordAt(address)
  // Only an app's own Table has a dot in its name, so no other address waits for the catalog.
  if (record?.slug.includes('.') && !hasShownAdmin() && !onlyInTheAdmin(record) && !cameBack(address)) {
    const page = ownPage(await fetchAppCatalog().catch(() => []), record.slug, record.row)
    if (page && !justSentOn(address)) return page.includes('#') ? page : page + record.hash
  }
  adminIsShown()
}
