import { useQuery } from '@tanstack/react-query'
import { adminRecordAt, openRecordIn, tableSlug, withOpenRecord } from 'shared'
import { buttonClasses, ExternalLink, pageOffered, type RecordPageFor } from '@featherbase/ui-kit'
import { fetchAppCatalog, type CatalogApp } from '../lib/app-catalog'
import { useBarAddress } from '../lib/bar-address'
import { ownPage } from '../lib/own-page'
import type { RecentEntry } from '../lib/recents'
import { useCapabilities, useWhoAmI } from '../lib/session'

/** #1237: where the app that owns a Table shows one of its rows, when it has a
 *  page of its own for it and the person can open that app. */
export function useAppRecordPage(table: string, row: string): { app: string; href: string } | undefined {
  return useAppRecordPages()(table, row)
}

function useCatalog(): CatalogApp[] {
  const whoami = useWhoAmI().data
  return useQuery({
    queryKey: ['app-catalog'],
    queryFn: fetchAppCatalog,
    enabled: Boolean(whoami),
  }).data ?? []
}
const pageIn = (app: CatalogApp, table: string, row: string) =>
  Object.entries(app.recordPages ?? {}).find(([name]) => tableSlug(name) === tableSlug(table))?.[1].replaceAll('{row}', encodeURIComponent(row))

function useAppRecordPages(): (table: string, row: string) => { app: string; href: string } | undefined {
  const catalog = useCatalog()
  return (table, row) => {
    for (const app of catalog) {
      const href = pageIn(app, table, row)
      if (href) return { app: app.title, href }
    }
    return undefined
  }
}

/** #1744: the pages the app this one belongs to has of its own for a record: the ones its screens name, else the ones
 *  its manifest declares. */
export function useRecordPagesHere(): RecordPageFor {
  const catalog = useCatalog()
  return (table, row) => {
    const named = pageOffered(table, row)
    if (named !== undefined) return named
    const app = catalog.find((one) => window.location.pathname.startsWith(`/${one.name}/`))
    return app && pageIn(app, table, row)
  }
}

/** #1744: where the platform's own links on an app's page (the search, Recently Opened, Starred) open a record: inside
 *  that app, like the app's own. Undefined off an app's page, where each has its own rule. */
export function useRecordWayHere(): (table: string, row: string) => string | undefined {
  const address = useBarAddress()
  const pages = useRecordPagesHere()
  return (table, row) => (address ? pages(table, row) ?? withOpenRecord(window.location.pathname + window.location.search + window.location.hash, { table, row }) : undefined)
}

/** Where a record opens off an app's page: on its app's own page, for everyone (#1954, lib/own-page.ts). A record that is
 *  no app's own, though an app has a page for it, opens there for anyone but a System Manager (#1683: a single row shared
 *  with a person already lets them into the Admin, so that alone doesn't mean they work there). Without such a page it
 *  opens in the Admin for those who can use it, and nowhere for the rest, never a link to a page they are refused. */
export function useOwnRecordPages(): RecordPageFor {
  const can = useCapabilities()
  const catalog = useCatalog()
  const pageFor = useAppRecordPages()
  return (table, row) => ownPage(catalog, table, row) || (can && !can.manage && pageFor(table, row)?.href) || (can?.admin ? undefined : null)
}

/** Where the platform's own frame opens a record, for all the links in one of its parts: inside the app whose page this
 *  is, else on the record's own page. For a RecordPagesProvider. */
export function useRecordPagesInTheFrame(): RecordPageFor {
  const onAppPage = useBarAddress() !== null
  const here = useRecordPagesHere(), own = useOwnRecordPages()
  return onAppPage ? here : own
}

/** #1954: where a remembered address leads, off an app's page: a record's, to where the record opens; any other, as it is. */
export function useOwnAddress(): (address: string) => string {
  const pages = useOwnRecordPages()
  return (address) => {
    const inTheAdmin = adminRecordAt(address), inAnApp = openRecordIn(address)
    return (inTheAdmin ? pages(inTheAdmin.slug, inTheAdmin.row) : inAnApp && pages(inAnApp.table, inAnApp.row)) || address
  }
}

/** #1744: where a remembered place opens. On an app's page a record opens in that app, wherever it was opened before. */
export function useRecentHref(): (entry: Pick<RecentEntry, 'key' | 'path'>) => string {
  const way = useRecordWayHere()
  const onAppPage = useBarAddress() !== null
  const own = useOwnAddress()
  return ({ key, path }) => {
    const row = /^row:([^/]+)\/(.+)$/s.exec(key)
    const appRoot = `/${window.location.pathname.split('/')[1]}/`
    return (row && (!path.startsWith(appRoot) || openRecordIn(path)) && way(row[1], row[2])) || (onAppPage ? path : own(path))
  }
}

/** "Open in Tickets" at the top right of a record page whose app has its own
 *  readable view of the row (ticket-page item 17). It loads the app's page. */
export function OpenInApp({ table, row }: { table: string; row: string }) {
  const page = useAppRecordPage(table, row)
  if (!page) return null
  return (
    <a href={page.href} data-testid="open-in-app" className={buttonClasses({ className: 'gap-1.5' })}>
      Open in {page.app}
      <ExternalLink aria-hidden size={14} />
    </a>
  )
}
