import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import {
  RouterProvider,
  createRouter,
  defaultStringifySearch,
} from '@tanstack/react-router'
import { StrictMode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { routeTree } from './router'
import { askAgain, getSessionUser } from './lib/api'
import { warmFrame } from './lib/frame-memory'
import './index.css'
// Paints the theme before anything renders, so even the sign-in page follows
// the device. No module paints as it loads (lib/theme.ts says why).
import { paintSavedTheme } from './lib/theme'
import { installDeployWait } from './lib/deploy-wait'
import { checkPageAge, watchPageAge } from './lib/page-age'
import { AdminPageStopped } from './components/LoadAgain'
import { installRequestTrail } from './lib/request-trail'
import { startFinishKey } from './lib/finish-key'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'

// #1260: a deploy's few seconds without a server are waited out, with a
// notice, instead of failing whatever the page was asking for.
installDeployWait(window, document, checkPageAge)
watchPageAge()
// #1468: every call says which click it started from, for the Request Log.
installRequestTrail(window, document)
// #1894: Cmd+Enter saves or sends from every text box.
startFinishKey()
// #1703: a record link here opens in the Admin this person is using; the bar on an app's page asks who they are.
thisPageIsTheAdmin()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: askAgain },
  },
})
// #1385 (slice 5): arriving from an app, the Admin's frame draws what this tab last showed, at once.
warmFrame(queryClient, getSessionUser()?.row_id)
// Empirical workaround (#106 review): with the default stringifySearch, a
// search VALUE containing a space (e.g. a filter naming the sub-table
// "PO Line") reproducibly reaches route components with the space replaced
// by a literal '+', in the real browser, on the pinned router versions —
// A/B verified both ways (revert → corrupts, patch → exact). The isolated
// codec (defaultStringifySearch + defaultParseSearch) round-trips the same
// value CORRECTLY in Node and the served bundle contains the correct
// URLSearchParams-based decode, so the loss happens somewhere in the
// router's runtime navigation path, not in the codec functions — root
// mechanism unidentified. The rewrite below is provably safe regardless:
// the default stringifier emits a literal '+' as %2B, so a raw '+' in its
// output can only ever mean a space (pinned by search-stringify.test.ts).
paintSavedTheme()

const router = createRouter({
  routeTree,
  // #1960: a page that can't draw itself says so inside the Admin's frame.
  defaultErrorComponent: AdminPageStopped,
  stringifySearch: (search) => defaultStringifySearch(search).replace(/\+/g, '%20'),
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// #1768: the route is known before the first draw, and that draw is done at once, so the page's first paint has the
// sidebar in it. A route that fails to load is the router's to show.
const draw = () => flushSync(() => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
))
void router.load().then(draw, draw)
