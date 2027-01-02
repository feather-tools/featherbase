import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterContextProvider, createMemoryHistory, createRootRoute, createRouter } from '@tanstack/react-router'
import { StrictMode, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { tableSlug } from 'shared'
import { useAdminInATab, useGoTo } from '../components/go-to'
import { TopBar } from '../components/TopBar'
import { useAdminLinks } from '../lib/admin-links'
import { askAgain, getSessionUser } from '../lib/api'
import { warmFrame } from '../lib/frame-memory'
import { moveInApp } from '../lib/app-moves'
import { BarAddressContext, useDocumentAddress } from '../lib/bar-address'
import { followOpenRecord, type OpenRecords } from './open-record'
import { RecordPane } from './RecordPane'
import { ClosedPageCover } from './ClosedPageCover'
import { watchApp } from './app-stopped'
import { LoadAgainNotice, Undrawn } from '../components/LoadAgain'
import { paintSavedTheme } from '../lib/theme'
import { ThemeChoiceProvider } from '../lib/theme-choice'
import { APP_ACCENT_ATTRIBUTE, APP_THEME_ATTRIBUTE, THEME_CHANGE_EVENT, paintOnto } from '@featherbase/ui-kit/theme'
import platformCss from '../index.css?inline'
import { shadowCss } from './style'

// #650 (design D3): the shared top bar over an installed app's own page. The
// served document carries `<featherbase-bar data-app data-title>` first in its
// body (apps/server/src/runtime-shell.ts); this draws the real TopBar into
// that host's shadow root, so the bar is the same component as on every other
// page, and the app's document, styles and navigation stay the app's own:
//
// - styles live in the shadow root, and the theme is painted on the bar's own
//   root, never on the app's <html data-theme>; the app is told the painted
//   theme as `data-featherbase-theme` on its root and the
//   `featherbase:theme-change` event (@featherbase/ui-kit/theme, #668);
// - the bar's router is a private one in memory: it never reads or rewrites
//   the app's address or history state. It has no routes, so every
//   navigation from the bar (Sign-in methods, Log out, Open Admin) leaves the
//   app's page for a full platform page, but for a record: it opens beside the
//   app's page (#1744, RecordPane.tsx), and a page of an app that follows its
//   address opens in it (#1768, lib/app-moves.ts);
// - a bar control keeps its value in the document's own address and announces
//   each choice (lib/bar-address.ts);
// - the bar's height is published on the app's root as
//   `--featherbase-bar-height`, for an app that pins something to the top of
//   the window below the bar.

const BAR_HEIGHT_VARIABLE = '--featherbase-bar-height'

interface Options {
  /** Load a platform page in full (tests watch it instead). */
  leave?: (href: string) => void
}

export function mountBar(host: HTMLElement, { leave = (href) => window.location.assign(href) }: Options = {}) {
  const app = { name: host.dataset.app ?? '', title: host.dataset.title || host.dataset.app || '' }
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = shadowCss(platformCss)
  const root = document.createElement('div')
  root.dataset.testid = 'bar-theme-root'
  root.className = 'font-sans text-ink'
  // #941 (ADR 0019): the app's accent, from the host the server wrote, goes on
  // the element that carries the painted theme, so the accent's dark block
  // (both attributes on one element) matches after a theme switch.
  if (host.dataset.accent) root.setAttribute(APP_ACCENT_ATTRIBUTE, host.dataset.accent)
  shadow.replaceChildren(style, root)
  paintOnto(root)
  paintSavedTheme()
  // #1260: the bar is first in the app's <head>, so while the document is
  // still loading it runs before the app's own module scripts, and the first
  // announcement above comes before the app listens. Say the painted theme
  // again once they have run: DOMContentLoaded fires after every module script.
  const repeatTheme = () => {
    const theme = document.documentElement.getAttribute(APP_THEME_ATTRIBUTE)
    if (theme === 'light' || theme === 'dark')
      window.dispatchEvent(new CustomEvent(THEME_CHANGE_EVENT, { detail: { theme } }))
  }
  if (document.readyState !== 'complete') document.addEventListener('DOMContentLoaded', repeatTheme, { once: true })

  const history = createMemoryHistory({ initialEntries: ['/'] })
  const records = followOpenRecord()
  history.push = (href) => { if (!records.follow(href) && !moveInApp(app.name, href, records.leaving)) leave(href) }
  const router = createRouter({ routeTree: createRootRoute(), history })
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: askAgain },
    },
  })
  // #1385 (slice 5): the frame draws what this tab last showed, at once, and the server's answers replace it.
  const forgetWarmth = warmFrame(queryClient, getSessionUser()?.row_id)
  const reactRoot = createRoot(root)
  // #1768: drawn at once, so the page's first paint has it: the page waits for this script (runtime-shell.ts), and a
  // router that draws its own routes would load them first.
  flushSync(() => reactRoot.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterContextProvider router={router}>
          <Bar app={app} records={records} accent={host.dataset.accent} />
        </RouterContextProvider>
      </QueryClientProvider>
    </StrictMode>,
  ))

  const observer = typeof ResizeObserver === 'function'
    ? new ResizeObserver(([entry]) => {
        document.documentElement.style.setProperty(BAR_HEIGHT_VARIABLE, `${Math.round(entry.contentRect.height)}px`)
      })
    : undefined
  observer?.observe(host)

  return {
    unmount() {
      document.removeEventListener('DOMContentLoaded', repeatTheme)
      observer?.disconnect()
      records.stop()
      forgetWarmth()
      reactRoot.unmount()
    },
  }
}

/** #1954: a link on an app's page to the Admin's page of the app's own record means the Admin. It goes the bar's way, which
 *  from an app's own address is the sign-in hand-off. */
function LinksToTheAdmin({ app }: { app: string }) {
  useAdminLinks((slug) => slug.startsWith(`${tableSlug(app)}.`), useGoTo(), useAdminInATab())
  return null
}

/** #1960: the app's page drew nothing more after an error of its own: the bar says so where the page was. */
function AppStopped({ app }: { app: string }) {
  const [stopped, setStopped] = useState(false)
  useEffect(() => watchApp(app, () => setStopped(true)), [app])
  return stopped ? <LoadAgainNotice tone="negative" words="This page stopped working. Load it again to go on." /> : null
}

function Bar({ app, records, accent }: { app: { name: string; title: string }; records: OpenRecords; accent?: string }) {
  const address = useDocumentAddress()
  return (
    <BarAddressContext.Provider value={address}>
      <ThemeChoiceProvider>
        {/* A bar that can't draw itself leaves the app's page working, and says how to have it back. */}
        <Undrawn page={`/${app.name}/$bar`} instead={<LoadAgainNotice tone="negative" words="The top of this page stopped working. Load the page again to have it back." />}>
          <TopBar app={app} />
          <AppStopped app={app.name} />
        </Undrawn>
        <LinksToTheAdmin app={app.name} />
        <RecordPane app={app.title} records={records} accent={accent} />
        <ClosedPageCover app={app} />
      </ThemeChoiceProvider>
    </BarAddressContext.Provider>
  )
}
