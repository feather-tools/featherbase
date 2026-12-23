// made-apps' scenarios a person reads on screen (#1757). Each test is one fenced scenario of the made-apps spec, step
// by step, rendered in jsdom against the real in-process server; who may make an app, who sees it and saving it as
// code are in apps/server/test/scenarios/. Made-up data: a shop that plans next month's reorder.
//
// The router is made here, as src/main.tsx makes it: an app's address is read as the Admin's route (madeAppRewrite),
// which the shared test render does not set up.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { makeTable, tableRef } from 'server/test/fixtures'
import { keepHistoryInMadeApp, madeAppRewrite } from '../../src/lib/made-app'
import { routeTree } from '../../src/router'
import { test, expect } from '../pg-test'
import { drawFramesHere } from '../page-frame'
import { bridgeRealtime } from '../realtime-bridge'

const scenario = scenarioFor(test, 'made-apps')
const APP = '/featherbase/app/shop_planning'
const WAIT = { timeout: 8000 }

/** The window at `path`, signed in as `as`. The answer says where the window is now. */
function open(path: string, as: TestClient): () => string {
  localStorage.setItem('fc_token', as.token!)
  localStorage.setItem('fc_user', JSON.stringify({ row_id: as.user, email: as.user, full_name: null }))
  const history = keepHistoryInMadeApp(createMemoryHistory({ initialEntries: [path] }))
  const router = createRouter({ routeTree, history, rewrite: madeAppRewrite })
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}><RouterProvider router={router as never} /></QueryClientProvider>)
  return () => history.location.pathname
}

const shopPlanning = (admin: TestClient, sidebar: unknown[] = []) => admin.post('/api/table/App', { row_id: 'shop_planning', title: 'Shop Planning', sidebar })
async function reorderLine(admin: TestClient) {
  await makeTable(admin, { name: 'Reorder Line', module: 'Shop Planning', title_column: 'item', columns: ['item', 'sold_qty:Int'] })
  await admin.post(tableRef('Reorder Line').url, { item: 'Notebook A5', sold_qty: 820 })
}
const sidebar = () => screen.findByTestId('made-app-nav', undefined, WAIT)

let stop: (() => void)[] = []
beforeEach(() => { stop = [bridgeRealtime(), drawFramesHere()] })
afterEach(() => stop.forEach((each) => each()))

describe('made-apps', () => {
  scenario('A new app opens its own workspace', async ({ admin }, step) => {
    let where!: () => string
    await step('the user may build Tables', () => {})
    await step('the user makes an app titled "Shop Planning"', async () => {
      where = open('/featherbase/admin/new-app', admin)
      await userEvent.type(await screen.findByRole('textbox', { name: 'Title' }, WAIT), 'Shop Planning')
      await userEvent.click(screen.getByRole('button', { name: 'Make App' }))
    })
    await step('the app "Shop Planning" is listed among the apps', async () => {
      await sidebar()
      expect((await admin.get<{ title: string; href: string }[]>('/api/app_catalog')).find((app) => app.title === 'Shop Planning')?.href).toBe(APP)
    })
    await step('opening it shows its own sidebar, with nothing in it yet', async () => {
      expect(where()).toBe(APP)
      expect(await sidebar()).toHaveTextContent('Nothing here yet')
      // The Admin's own groups are not the app's.
      expect(screen.queryByTestId('home-page-nav')).toBeNull()
      expect(screen.queryByTestId('settings-link')).toBeNull()
    })
    await step('it offers a new page, a new Table, an import and an existing page or Table', async () => {
      const build = within(await screen.findByTestId('made-app-build'))
      for (const name of ['New Page', 'Existing Page Or Table', 'Arrange Sidebar']) expect(build.getByRole('button', { name })).toBeInTheDocument()
      for (const name of ['New Table', 'Import From Excel Or CSV', 'Save As Code']) expect(build.getByRole('link', { name })).toBeInTheDocument()
      expect(build.getByRole('link', { name: 'New Table' })).toHaveAttribute('href', `${APP}/new-table`)
      expect(within(screen.getByTestId('made-app-start')).getByRole('heading', { name: 'Shop Planning' })).toBeInTheDocument()
    })
  })

  scenario('A new page is listed in the app\'s sidebar', async ({ admin }, step) => {
    let where!: () => string
    await step('the user has the app "Shop Planning" open', async () => {
      await shopPlanning(admin)
      where = open(APP, admin)
      await sidebar()
    })
    await step('the user adds a new page titled "Reorder Plan"', async () => {
      await userEvent.click(within(await screen.findByTestId('made-app-build')).getByRole('button', { name: 'New Page' }))
      await userEvent.type(within(screen.getByRole('dialog', { name: 'New Page' })).getByRole('textbox', { name: 'Title' }), 'Reorder Plan')
      await userEvent.click(screen.getByRole('button', { name: 'Make Page' }))
    })
    await step('the page opens inside the app', async () => {
      expect(await screen.findByRole('heading', { name: 'Reorder Plan' }, WAIT)).toBeInTheDocument()
      expect(where()).toBe(`${APP}/page/reorder-plan`)
    })
    await step('"Reorder Plan" is in the app\'s sidebar', async () => {
      const link = await within(await sidebar()).findByRole('link', { name: /Reorder Plan/ }, WAIT)
      expect(link).toHaveAttribute('href', `${APP}/page/reorder-plan`)
      expect(link).toHaveTextContent('Draft')
    })
  })

  scenario('An existing Table is added to the sidebar', async ({ admin }, step) => {
    let where!: () => string
    await step('a Table "Reorder Line"', () => reorderLine(admin))
    await step('the user has the app "Shop Planning" open', async () => {
      await shopPlanning(admin)
      where = open(APP, admin)
      await sidebar()
    })
    await step('the user adds the existing Table "Reorder Line"', async () => {
      await userEvent.click(within(await screen.findByTestId('made-app-build')).getByRole('button', { name: 'Existing Page Or Table' }))
      const dialog = within(screen.getByRole('dialog', { name: 'Existing Page Or Table' }))
      await userEvent.click(await dialog.findByRole('button', { name: 'Add Reorder Line' }, WAIT))
      await waitFor(() => expect(dialog.queryByRole('button', { name: 'Add Reorder Line' })).toBeNull(), WAIT)
      await userEvent.click(dialog.getByRole('button', { name: 'Done' }))
    })
    await step('"Reorder Line" is in the app\'s sidebar', async () =>
      expect(await within(await sidebar()).findByRole('link', { name: 'Reorder Line' }, WAIT)).toHaveAttribute('href', `${APP}/table/reorder-line`))
    await step('opening it shows its rows inside the app', async () => {
      await userEvent.click(within(await sidebar()).getByRole('link', { name: 'Reorder Line' }))
      expect(await screen.findByRole('link', { name: 'Notebook A5' }, WAIT)).toBeInTheDocument()
      expect(where()).toBe(`${APP}/table/reorder-line`)
    })
  })

  scenario('Opening a row keeps the app around it', async ({ admin }, step) => {
    let where!: () => string
    await step('the app "Shop Planning" with the Table "Reorder Line" in its sidebar', async () => {
      await reorderLine(admin)
      await shopPlanning(admin, [{ kind: 'Table', name: 'Reorder Line' }])
    })
    await step('the user opens the row "Notebook A5" from the app', async () => {
      where = open(APP, admin)
      await userEvent.click(await screen.findByRole('link', { name: 'Notebook A5' }, WAIT))
    })
    await step('the row is shown', async () => {
      await waitFor(() => expect(where()).toMatch(new RegExp(`^${APP}/table/reorder-line/.+`)), WAIT)
      expect(await screen.findByDisplayValue('Notebook A5', undefined, WAIT)).toBeInTheDocument()
    })
    await step('the app\'s sidebar is still there', async () => {
      expect(within(await sidebar()).getByRole('link', { name: 'Reorder Line' })).toBeInTheDocument()
      expect(screen.queryByTestId('home-page-nav')).toBeNull()
    })
  })

  const HOURS = "import { PageHeader } from '@featherbase/ui-kit'\nexport default function Page() {\n  return <PageHeader title=\"Opening Hours\" status=\"Open 09:00 to 21:00\" />\n}\n"
  const withHours = async (admin: TestClient, open_to: 'Builders' | 'Everyone') => {
    await admin.post('/api/table/Page', { row_id: 'opening-hours', title: 'Opening Hours', module: 'Shop Planning', source: HOURS })
    await admin.post('/api/table/App', { row_id: 'shop_planning', title: 'Shop Planning', open_to, sidebar: [{ kind: 'Page', name: 'opening-hours' }] })
  }

  test('someone with no Table to read opens an app that is open to everyone, and sees its published page', async ({ admin, createUser }) => {
    await withHours(admin, 'Everyone')
    const where = open(APP, await createUser())
    expect(await screen.findByRole('heading', { name: 'Opening Hours' }, WAIT)).toBeInTheDocument()
    expect(where()).toBe(`${APP}/page/opening-hours`)
    expect(within(await sidebar()).getByRole('link', { name: 'Opening Hours' })).toBeInTheDocument()
    // Nothing to build with is offered to them.
    expect(screen.queryByTestId('made-app-build')).toBeNull()
  })

  test('an app still open to builders only is not there for anyone else', async ({ admin, createUser }) => {
    await withHours(admin, 'Builders')
    open(APP, await createUser())
    // The page says so in the app's own words, and offers the way back: it is not a refusal of Featherbase.
    expect(await screen.findByTestId('made-app-gone', undefined, WAIT)).toHaveTextContent('This App Isn’t Here')
    expect(screen.queryByTestId('made-app-nav')).toBeNull()
  })
})
