import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Card, EmptyState } from '@featherbase/ui-kit'
import { closedPageAt, needsDutyMessage } from 'shared'
import { CATALOG_ASKED_LATELY, fetchAppCatalog } from '../lib/app-catalog'
import { onHistoryWrite } from '../lib/bar-address'

// #1772: a page of an app that this person's jobs do not include. The server leaves it out of the sidebar and
// refuses its address; this covers what the server cannot see: an address the app moves to without a request
// (pushState), and a page named only by a #hash. It is drawn by the platform's bar, over the app's page, beside
// the sidebar. The app's bundle is the app's own, and could draw under this; the data stays closed either way,
// because the server refuses the page's reads and records.

/** The page's whole address, followed through the browser's history, the app's own writes and its #hash. */
function useWholeAddress(): string {
  const read = () => `${window.location.pathname}${window.location.search}${window.location.hash}`
  const [address, setAddress] = useState(read)
  useEffect(() => {
    const follow = () => setAddress(read())
    follow()
    window.addEventListener('popstate', follow)
    window.addEventListener('hashchange', follow)
    const unhear = onHistoryWrite(follow)
    return () => { window.removeEventListener('popstate', follow); window.removeEventListener('hashchange', follow); unhear() }
  }, [])
  return address
}

/** Where the app's page starts, to the right of the shared sidebar. */
function useSidebarEdge(shown: boolean): number {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!shown) return
    const measure = () => setLeft(Math.max(0, Math.round(document.querySelector('featherbase-sidebar')?.getBoundingClientRect().right ?? 0)))
    measure()
    const timer = window.setInterval(measure, 300)
    window.addEventListener('resize', measure)
    return () => { window.clearInterval(timer); window.removeEventListener('resize', measure) }
  }, [shown])
  return left
}

export function ClosedPageCover({ app }: { app: { name: string; title: string } }) {
  const catalog = useQuery({ queryKey: ['app-catalog'], queryFn: fetchAppCatalog, staleTime: CATALOG_ASKED_LATELY })
  const address = useWholeAddress()
  const closed = closedPageAt(address, catalog.data?.find((entry) => entry.name === app.name)?.closedPages ?? [])
  const left = useSidebarEdge(Boolean(closed))
  // The server already answered this address with the refusal itself: nothing to cover.
  if (!closed || document.querySelector('main [data-testid="needs-duty"]')) return null
  return (
    <div data-testid="closed-page-cover" className="fixed bottom-0 right-0 z-30 overflow-auto bg-canvas p-6"
      style={{ top: 'var(--featherbase-bar-height, 48px)', left }}>
      <Card className="mx-auto mt-10 max-w-md" data-testid="needs-duty">
        <EmptyState title={`You Can't Open ${closed.title}`} body={needsDutyMessage(closed.needs, app.title)} />
      </Card>
    </div>
  )
}
