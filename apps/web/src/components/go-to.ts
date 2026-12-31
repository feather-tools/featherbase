import { useRouter } from '@tanstack/react-router'
import type { MouseEvent } from 'react'
import { APP_ROOT_PATTERN, inAdmin, rowHref } from 'shared'
import { api } from '../lib/api'
import { useOnAppAddress } from './TopBar'
import { useBarAddress } from '../lib/bar-address'
import { pageLoad } from '../lib/page-load'

const ADMIN_PATH = /^\/featherbase\/admin(?:[/?#]|$)/
const APP_PATH = new RegExp(APP_ROOT_PATTERN)

/** #1385: the platform's one way to open an address from its shared chrome (the command bar, the
 *  sidebar's defaults). It goes through the page's router: the Admin's moves within the Admin; an
 *  app page's bar router loads each address in full (bar/mount.tsx). On an app's own address the
 *  Admin is another address: an Admin destination opens there through the sign-in hand-off, which
 *  carries the page chosen (Open Admin's route). */
export function useGoTo(): (href: string) => void {
  const router = useRouter()
  const onAppAddress = useOnAppAddress()
  // Over an app's page the bar's own router already loads each address in full.
  const overAppPage = useBarAddress() !== null
  return (href: string) => {
    // #1549: an app's page is its own document: from the Admin or an account page it opens with a full page load.
    if (!overAppPage && APP_PATH.test(href)) return pageLoad.assign(href)
    if (!onAppAddress || !ADMIN_PATH.test(href)) return router.history.push(href)
    void api.post<{ handoff?: string; landing?: string }>('/api/open_admin', { next: href }).then(
      (to) => (to.handoff ? window.location.assign(to.handoff) : router.history.push(to.landing ?? href)),
      () => router.history.push(href),
    )
  }
}

/** #1954: an Admin address opened in a new tab from an app's own web address, where only the hand-off leads to the Admin.
 *  The tab opens in the click itself, or the browser would stop it. Undefined where the address leads there by itself. */
export function useAdminInATab(): ((href: string) => void) | undefined {
  if (!useOnAppAddress()) return undefined
  return (href) => {
    const tab = window.open('', '_blank')
    if (!tab) return
    tab.opener = null
    void api.post<{ handoff?: string; landing?: string }>('/api/open_admin', { next: href })
      .then((to) => { tab.location.href = to.handoff ?? to.landing ?? href }, () => tab.close())
  }
}

/** #1744: the one way from a record open inside an app to its page in the Admin, as a link's attributes. */
export function useOpenInTheAdmin(table: string, row: string) {
  const go = useGoTo()
  const href = inAdmin(rowHref(table, row))
  return {
    href,
    onClick: (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
      event.preventDefault()
      go(href)
    },
  }
}
