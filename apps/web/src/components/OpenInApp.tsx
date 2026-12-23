import { useQuery } from '@tanstack/react-query'
import { openRecordIn, withOpenRecord } from 'shared'
import { buttonClasses, ExternalLink, pageOffered, type RecordPageFor } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { useBarAddress } from '../lib/bar-address'
import type { RecentEntry } from '../lib/recents'
import { useCapabilities, useWhoAmI } from '../lib/session'

/** The app catalog's entries this needs (the same query as the app switcher). */
interface CatalogApp {
  name: string
  title: string
  recordPages?: Record<string, string>
}

/** #1237: where the app that owns a Table shows one of its rows, when it has a
 *  page of its own for it and the person can open that app. */
export function useAppRecordPage(table: string, row: string): { app: string; href: string } | undefined {
  return useAppRecordPages()(table, row)
}

function useCatalog(): CatalogApp[] {
  const whoami = useWhoAmI().data
  return useQuery({
    queryKey: ['app-catalog'],
    queryFn: () => api.get<CatalogApp[]>('/api/app_catalog'),
    enabled: Boolean(whoami),
  }).data ?? []
}
const pageIn = (app: CatalogApp, table: string, row: string) => app.recordPages?.[table]?.replaceAll('{row}', encodeURIComponent(row))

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

/** #1683: where this person works with a record. A System Manager opens it in the Admin. Anyone else opens its app's
 *  own page where it has one: a single row shared with a person already lets them into the Admin, so that alone
 *  doesn't mean they work there. Without such a page it opens in the Admin for those who can use it, and nowhere for
 *  the rest, never a link to a page they are refused. */
export function useOwnRecordPages(): RecordPageFor {
  const can = useCapabilities()
  const pageFor = useAppRecordPages()
  return (table, row) => (can && !can.manage && pageFor(table, row)?.href) || (can?.admin ? undefined : null)
}

/** #1744: where a remembered place opens. On an app's page a record opens in that app, wherever it was opened before. */
export function useRecentHref(): (entry: Pick<RecentEntry, 'kind' | 'key' | 'path'>) => string {
  const way = useRecordWayHere()
  return ({ kind, key, path }) => {
    const row = kind === 'row' ? /^row:([^/]+)\/(.+)$/s.exec(key) : null
    const appRoot = `/${window.location.pathname.split('/')[1]}/`
    return (row && (!path.startsWith(appRoot) || openRecordIn(path)) && way(row[1], row[2])) || path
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
