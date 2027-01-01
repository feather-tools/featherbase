import { useEffect, useRef } from 'react'
import { FEATHERBASE_ADMIN_DESTINATION, openRecordIn, rowHref, withOpenRecord, withoutOpenRecord } from 'shared'
import { RECORD_OPENED, type OpenedRecord } from '@featherbase/ui-kit/record-opened'
import { getSessionUser } from './api'
import { recordAction, type RecentAction } from './recents'
import { useCapabilities } from './session'
import { sidebarWords } from './sidebar-rail'

// #1549: what a person opens inside an app is a recent place, with nothing
// declared by the app. The platform's bar already knows two things on an app's
// page: the sidebar row that is open now, and every record link (RecordLink
// writes its Table and row on the link). The first is a page, the second a
// record under the identity the Admin gives it, so a record has one entry.

/** An address on this site as a recent's path: the same words for the same place, wherever it was written from. */
function sitePath(address: string): string | undefined {
  const url = new URL(address, window.location.href)
  return url.origin === window.location.origin ? url.pathname + url.search + url.hash : undefined
}

/**
 * The app page the open sidebar rows name. Usually one row is open. Where the app marks several (Tickets' view
 * and the type chosen in it), the page is all of them: their words together, at the address of the one that
 * is the page's own, else of the last. Its identity is the app and those words, not the address, which an
 * app may rewrite as its pickers move (a Dash report keeps the store and month chosen).
 */
export function appPageAction(app: { name: string; title: string }, open: readonly { label: string; address: string }[]): RecentAction | null {
  if (open.length === 0) return null
  const here = withoutOpenRecord(sitePath(window.location.href)!)
  // A row's "#view=mine" is read against the page's address, which may have a record open in it (#1744).
  const paths = open.map((row) => sitePath(row.address)).map((at) => at && withoutOpenRecord(at))
  const path = paths.find((at) => at === here) ?? paths[paths.length - 1]
  if (!path) return null
  const words = open.map((row) => sidebarWords(row.label))
  return { kind: 'page', key: `page:/${app.name}/|${words.join('|')}`, label: words.join(' \u00b7 '), sub: app.title, path }
}

/** The record a clicked link opens on the app's own page, or inside the app beside it (#1744): that one is remembered at
 *  its own page in the Admin for someone who can use it, and at the app's address alone for anyone else, so it opens
 *  again wherever they are. A link to the Admin is the Admin's to record, and one to another app is that app's page once
 *  it loads. `name`: the words the link showed, kept as the record's label for a reader the server gives no title. */
export function recordLinkAction(app: { name: string }, link: { table?: string; row?: string; href: string; name?: string }, mayUseAdmin = false): RecentAction | null {
  const path = sitePath(link.href)
  if (!link.table || !link.row || !path) return null
  const root = `/${app.name}`
  if (path.startsWith(FEATHERBASE_ADMIN_DESTINATION.href) || !(path === root || ['/', '?', '#'].includes(path.charAt(root.length)) && path.startsWith(root))) return null
  return { kind: 'row', key: `row:${link.table}/${link.row}`, label: link.name?.trim() || link.row, sub: link.table,
    path: !openRecordIn(path) ? path : mayUseAdmin ? rowHref(link.table, link.row) : withOpenRecord(`${root}/`, { table: link.table, row: link.row }) }
}

/** #1937: the record a page says was opened, by its row and not by a link: at the page's own address where that names the
 *  record, else where a record without a page of its own is remembered. */
export function openedRecordAction(app: { name: string }, { table, row, name, here: leads }: OpenedRecord, mayUseAdmin = false): RecentAction | null {
  const here = withoutOpenRecord(sitePath(window.location.href)!)
  // A page that says whether its address leads to the record is believed. One that says nothing is read from its address.
  const names = leads ?? [...new URL(here, window.location.origin).searchParams.values(), ...here.split(/[/?#&=]/)].some((part) => part === row || part === encodeURIComponent(row))
  return recordLinkAction(app, { table, row, name, href: names ? here : withOpenRecord(`/${app.name}/`, { table, row }) }, mayUseAdmin)
}

/** Tell every list of recents on the page (the sidebar's, the command bar's) to read again. */
const announce = () => window.dispatchEvent(new Event('navigation-history-updated'))

/** Record the app's open page, each time it changes, and each record link clicked on the page. */
export function useAppVisits(app: { name: string; title: string }, open: readonly { label: string; address: string }[]): void {
  const user = getSessionUser()?.row_id
  const mayUseAdmin = useCapabilities()?.admin === true
  const page = appPageAction(app, open)
  // One visit per move: StrictMode runs the effect twice for the same page.
  const recorded = useRef<string | null>(null)
  useEffect(() => {
    if (!user || !page) {
      recorded.current = null
      return
    }
    const id = `${user}\u0000${page.key}`
    if (recorded.current === id) return
    recorded.current = id
    recordAction(user, page)
    announce()
  }, [user, page?.key]) // eslint-disable-line react-hooks/exhaustive-deps -- the page is its app and its rows' words

  useEffect(() => {
    if (!user) return
    // A click on a name in a list says the record twice, as a link and as the row it is in: one visit.
    let last = { key: '', at: 0 }
    const remember = (action: RecentAction | null) => {
      if (!action || (action.key === last.key && Date.now() - last.at < 1000)) return
      last = { key: action.key, at: Date.now() }
      recordAction(user, action)
      announce()
    }
    const clicked = (event: MouseEvent) => {
      const link = event.composedPath().find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement && el.dataset.recordLink === 'link')
      if (!link) return
      remember(recordLinkAction(app, { table: link.dataset.table, row: link.dataset.row, href: link.href, name: link.firstElementChild?.textContent ?? undefined }, mayUseAdmin))
    }
    const opened = (event: Event) => remember(openedRecordAction(app, (event as CustomEvent<OpenedRecord>).detail, mayUseAdmin))
    // Capture: the page may stop the click on its way up (a single-page app opening the record in place).
    document.addEventListener('click', clicked, true)
    window.addEventListener(RECORD_OPENED, opened)
    return () => { document.removeEventListener('click', clicked, true); window.removeEventListener(RECORD_OPENED, opened) }
  }, [user, app.name, mayUseAdmin]) // eslint-disable-line react-hooks/exhaustive-deps -- an app's name is its identity
}
