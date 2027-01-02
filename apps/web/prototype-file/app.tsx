// The Admin, started at the prototype's address without using the browser's own (a file has none to speak of).
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'
import { createRoot } from 'react-dom/client'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { routeTree } from '../src/router'
import { paintSavedTheme } from '../src/lib/theme'
import './file.css'

export function start(path: string) {
  thisPageIsTheAdmin()
  paintSavedTheme()
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: [path] }) })
  createRoot(document.getElementById('root')!).render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><RouterProvider router={router} /></QueryClientProvider>,
  )
}
