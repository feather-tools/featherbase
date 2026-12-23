import { useQuery } from '@tanstack/react-query'
import { buttonClasses, ExternalLink, type RecordPageFor } from '@featherbase/ui-kit'
import { api } from '../lib/api'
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

function useAppRecordPages(): (table: string, row: string) => { app: string; href: string } | undefined {
  const whoami = useWhoAmI().data
  const catalog = useQuery({
    queryKey: ['app-catalog'],
    queryFn: () => api.get<CatalogApp[]>('/api/app_catalog'),
    enabled: Boolean(whoami),
  })
  return (table, row) => {
    for (const app of catalog.data ?? []) {
      const address = app.recordPages?.[table]
      if (address) return { app: app.title, href: address.replaceAll('{row}', encodeURIComponent(row)) }
    }
    return undefined
  }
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
