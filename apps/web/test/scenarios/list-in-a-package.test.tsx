// #1665: the UI kit's list of a Table on a package's page and the Admin's list, on the same Table and the same rows.
// The package's page is the kit's TableList mounted alone, with nothing declared, at an address of the page's own;
// the Admin is the real Admin's list. Both against the in-process server.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableHref } from 'shared'
import { PlatformProvider, TableList, forgetOpens, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'list-view')
const PANTRY = join(resolve('../..'), 'test-apps/pantry')
const TABLE = 'pantry.item'
const LONG = { timeout: 15_000 }

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  forgetOpens()
  history.replaceState(null, '', '/')
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** The names the list shows, in order: each row's first cell. */
const names = (list: HTMLElement) =>
  within(within(list).getByTestId('list-rows')).queryAllByRole('row').map((row) => row.querySelector('td[class*="sticky"]')?.textContent?.trim())

scenario("A package's page lists what the Admin lists", async ({ admin, createUser }, step) => {
  let user = admin
  await step('the items "Apricots", "Beans" and "Cumin" on the shelves "Top", "Top" and "Bottom"', async () => {
    expect(await discoverPackages([PANTRY])).toEqual([])
    await admin.post('/api/install_app', { name: 'pantry' })
    // Beans first: the Table's own order (the latest change first) then lists Apricots before Beans, so only the sort
    // by quantity puts Beans first.
    for (const [item_name, shelf, quantity] of [['Beans', 'Top', 2], ['Apricots', 'Top', 5], ['Cumin', 'Bottom', 1]] as const)
      await admin.post('/api/save_row', { table: TABLE, row: { item_name, shelf, quantity } })
    // The user reads Items through a role of their own, which also lets them into the Admin.
    await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_read: true })
    user = await createUser({ email: 'the.user@example.com', roles: ['Pantry Reader'] })
  })
  await step('the user narrows the list on the app\'s page to the shelf "Top" and sorts it by quantity', async () => {
    // The app's page, at its own address, signed in as its own client is (here, the tab's stored sign-in).
    history.replaceState(null, '', '/pantry/stock?aisle=3')
    localStorage.setItem('fc_token', user.token!)
    signPageCallsAs({ storedSignIn: true })
    // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
    render(<PlatformProvider calls={pageCalls}><TableList table={TABLE} /></PlatformProvider>)
    const list = await screen.findByTestId('table-list', {}, LONG)
    await waitFor(() => expect(names(list)).toHaveLength(3), LONG)
    await userEvent.selectOptions(within(list).getByTestId('std-filter-shelf'), 'Top')
    await waitFor(() => expect(names(list)).toEqual(['Apricots', 'Beans']), LONG)
    await userEvent.click(within(list).getByTestId('col-quantity'))
  })
  await step('the app\'s page lists "Beans" before "Apricots"', async () => {
    await waitFor(() => expect(names(screen.getByTestId('table-list'))).toEqual(['Beans', 'Apricots']), LONG)
  })
  await step("the page's own address is kept, with the list's filters and sort beside it", async () => {
    expect(location.pathname).toBe('/pantry/stock')
    const address = new URLSearchParams(location.search)
    expect(address.get('aisle')).toBe('3')
    expect(JSON.parse(address.get('list.filters')!)).toEqual([['shelf', '=', 'Top']])
    expect(address.get('list.sort')).toBe('quantity asc')
  })
  await step('the Admin\'s list, with the same filter, lists "Beans" before "Apricots"', async () => {
    // The sort made on the app's page is the person's own, so the Admin's list opens sorted the same way.
    await waitFor(async () => {
      const saved = await user.get<{ settings: { sort?: unknown } | null }>(`/api/user_settings/${encodeURIComponent(TABLE)}`)
      expect(saved.settings?.sort).toEqual({ field: 'quantity', dir: 'asc' })
    }, LONG)
    cleanup()
    localStorage.removeItem('fc_token')
    await renderApp(`${tableHref(TABLE)}?filters=${encodeURIComponent(JSON.stringify([['shelf', '=', 'Top']]))}`, user)
    const list = await screen.findByTestId('list-view', {}, LONG)
    await waitFor(() => expect(names(list)).toEqual(['Beans', 'Apricots']), LONG)
  })
}, 90_000)
