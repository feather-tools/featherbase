import { useEffect, useRef } from 'react'
import { adminRecordAt, inAdmin, meansAdmin } from 'shared'

/**
 * #1954: a click on a link to the Admin's page of a record, on a page where such a link means the Admin. Its address says
 * so while the browser follows it, in this tab or a new one, and is as it was afterwards, so a copied one does not. An
 * address somebody wrote in a comment (`noreferrer`) means only the record. `means`: whether this page's link to a record
 * of that Table does. `follow`: opens a plain click's address itself.
 * `inATab`: opens it in a new tab, where the address alone doesn't lead there (an app's own web address).
 */
export function useAdminLinks(means: (slug: string) => boolean, follow?: (href: string) => void, inATab?: (href: string) => void) {
  const latest = useRef({ means, follow, inATab })
  latest.current = { means, follow, inATab }
  useEffect(() => {
    const clicked = (event: MouseEvent) => {
      const link = event.composedPath().find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement)
      if (!link || event.button > 1 || link.relList.contains('noreferrer')) return
      const url = new URL(link.href, window.location.href)
      const address = url.pathname + url.search + url.hash
      const record = url.origin === window.location.origin ? adminRecordAt(address) : null
      const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey && !link.target
      // A plain click on a link that already says so (Open In The Admin, beside an app's page) is that link's own to follow.
      if (!record || !(latest.current.means(record.slug) || (!plain && meansAdmin(address)))) return
      if (plain && latest.current.follow) {
        event.preventDefault()
        return latest.current.follow(inAdmin(address))
      }
      if (!plain && latest.current.inATab) {
        event.preventDefault()
        return latest.current.inATab(inAdmin(address))
      }
      const written = link.getAttribute('href')!
      link.setAttribute('href', inAdmin(address))
      setTimeout(() => link.setAttribute('href', written))
    }
    document.addEventListener('click', clicked, true)
    document.addEventListener('auxclick', clicked, true)
    return () => {
      document.removeEventListener('click', clicked, true)
      document.removeEventListener('auxclick', clicked, true)
    }
  }, [])
}
