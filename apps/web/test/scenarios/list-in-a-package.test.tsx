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
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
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

/** The names the list shows, in order: each row's first cell's record link (a retired row's badge stands beside it). */
const names = (list: HTMLElement) =>
  within(within(list).getByTestId('list-rows')).queryAllByRole('row').map((row) => {
    const cell = row.querySelector('td[class*="sticky"]')
    return (cell?.querySelector('[data-row]') ?? cell)?.textContent?.trim()
  })

/** The pantry app installed, its items saved, and a user who reads them through a role of their own. */
async function pantry(admin: TestClient, createUser: CreateUserFn, items: (readonly [string, string, number])[]) {
  expect(await discoverPackages([PANTRY])).toEqual([])
  await admin.post('/api/install_app', { name: 'pantry' })
  for (const [item_name, shelf, quantity] of items) await admin.post('/api/save_row', { table: TABLE, row: { item_name, shelf, quantity } })
  await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_read: true })
  return createUser({ email: 'the.user@example.com', roles: ['Pantry Reader'] })
}

/** The app's page, at its own address, signed in as its own client is (here, the tab's stored sign-in). pageCalls is
 *  named: this test process also loads the Admin's client module, which makes the Admin's the default. */
async function openPage(user: TestClient): Promise<HTMLElement> {
  history.replaceState(null, '', '/pantry/stock')
  localStorage.setItem('fc_token', user.token!)
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><TableList table={TABLE} /></PlatformProvider>)
  return screen.findByTestId('table-list', {}, LONG)
}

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

scenario("A package's list shows a filter it has no box for as a chip", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots", "Beans" and "Cumin" with the quantities 5, 2 and 1', async () => {
    user = await pantry(admin, createUser, [['Beans', 'Top', 2], ['Apricots', 'Top', 5], ['Cumin', 'Bottom', 1]])
  })
  await step('the user adds the filter "Quantity > 1" on the app\'s page with Add filter', async () => {
    list = await openPage(user)
    await waitFor(() => expect(names(list)).toHaveLength(3), LONG)
    await userEvent.click(within(list).getByTestId('filter-toggle'))
    await userEvent.selectOptions(within(list).getByTestId('filter-field'), 'quantity')
    await userEvent.selectOptions(within(list).getByTestId('filter-op'), '>')
    await userEvent.type(within(list).getByTestId('filter-value'), '1')
    await userEvent.click(within(list).getByTestId('filter-add'))
  })
  await step('the app\'s page lists "Apricots" and "Beans"', async () => {
    await waitFor(() => expect(names(list)!.sort()).toEqual(['Apricots', 'Beans']), LONG)
  })
  await step('the filter shows as the chip "Quantity > 1"', async () => {
    expect(within(list).getByTestId('filter-chip')).toHaveTextContent('Quantity > 1')
  })
  await step('its ✕ takes it off, and the app\'s page lists all three items again', async () => {
    await userEvent.click(within(list).getByRole('button', { name: 'Remove Quantity filter' }))
    await waitFor(() => expect(names(list)).toHaveLength(3), LONG)
    expect(within(list).queryByTestId('filter-chip')).not.toBeInTheDocument()
  })
}, 90_000)

scenario("A package's list shows its retired items under Status Retired", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots", "Beans" and "Cumin", of which "Cumin" is retired', async () => {
    user = await pantry(admin, createUser, [['Beans', 'Top', 2], ['Apricots', 'Top', 5], ['Cumin', 'Bottom', 1]])
    const rows = await admin.get<{ data: { row_id: string; item_name: string }[] }>(
      `/api/table/${encodeURIComponent(TABLE)}?fields=${encodeURIComponent(JSON.stringify(['row_id', 'item_name']))}`)
    const cumin = rows.data.find((r) => r.item_name === 'Cumin')!
    await admin.post(`/api/table/${encodeURIComponent(TABLE)}/${encodeURIComponent(cumin.row_id)}:retire`, { reason: 'No longer stocked' })
  })
  await step("the user opens the app's page", async () => {
    list = await openPage(user)
  })
  await step('the app\'s page lists "Apricots" and "Beans"', async () => {
    await waitFor(() => expect(names(list)!.sort()).toEqual(['Apricots', 'Beans']), LONG)
  })
  await step('under the Status "Retired" it lists only "Cumin", marked Retired', async () => {
    await userEvent.click(within(within(list).getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Retired' }))
    await waitFor(() => expect(names(list)).toEqual(['Cumin']), LONG)
    expect(within(within(list).getByTestId('list-rows')).getByTestId('retired-badge')).toHaveTextContent('Retired')
  })
}, 90_000)

/** The items with their suppliers, each a link to its row; the user reads both Tables. */
async function suppliedPantry(admin: TestClient, createUser: CreateUserFn, items: (readonly [string, string, number, string])[]) {
  const user = await pantry(admin, createUser, [])
  await grantRole(admin, { role: 'Pantry Reader', table: 'pantry.supplier', can_read: true })
  const ids = new Map<string, string>()
  for (const name of new Set(items.map(([, , , supplier]) => supplier)))
    ids.set(name, (await admin.post<{ row_id: string }>('/api/save_row', { table: 'pantry.supplier', row: { supplier_name: name } })).row_id)
  for (const [item_name, shelf, quantity, supplier] of items)
    await admin.post('/api/save_row', { table: TABLE, row: { item_name, shelf, quantity, supplier: ids.get(supplier) } })
  return user
}

scenario("A value picked in Quick Filter on a package's page narrows its list", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots" and "Beans" supplied by "Hillside Farm", and "Cumin" by "Riverbank Mill"', async () => {
    user = await suppliedPantry(admin, createUser, [['Apricots', 'Top', 5, 'Hillside Farm'], ['Beans', 'Top', 2, 'Hillside Farm'], ['Cumin', 'Bottom', 1, 'Riverbank Mill']])
  })
  await step("the user opens Quick Filter on the app's page and picks \"Hillside Farm\"", async () => {
    list = await openPage(user)
    await userEvent.click(await within(list).findByTestId('narrow-toggle', {}, LONG))
    await userEvent.click(await within(list).findByRole('button', { name: 'Hillside Farm 2' }, LONG))
  })
  await step('the app\'s page lists "Apricots" and "Beans"', async () => {
    await waitFor(() => expect(names(list)!.sort()).toEqual(['Apricots', 'Beans']), LONG)
  })
  await step('the pick shows as the chip "Supplier: Hillside Farm"', async () => {
    await waitFor(() => expect(within(list).getByTestId('filter-chip')).toHaveTextContent('Supplier: Hillside Farm'), LONG)
  })
  await step('the shelf "Bottom" counts 0', async () => {
    expect(await within(list).findByRole('button', { name: 'Bottom 0' }, LONG)).toBeInTheDocument()
  })
}, 90_000)

scenario("Not linked to… on a package's page keeps the rows with no link to the one picked", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots" supplied by "Hillside Farm" and "Cumin" by "Riverbank Mill"', async () => {
    user = await suppliedPantry(admin, createUser, [['Apricots', 'Top', 5, 'Hillside Farm'], ['Cumin', 'Bottom', 1, 'Riverbank Mill']])
  })
  await step('the user adds "Not linked to" the supplier "Hillside Farm" on the app\'s page with Add filter', async () => {
    list = await openPage(user)
    await userEvent.click(await within(list).findByTestId('filter-toggle', {}, LONG))
    await within(list).findByRole('option', { name: 'Not linked to…' }, LONG)
    await userEvent.selectOptions(within(list).getByTestId('filter-field'), 'Not linked to…')
    await within(within(list).getByTestId('linked-table')).findByRole('option', { name: 'Supplier' }, LONG)
    await userEvent.selectOptions(within(list).getByTestId('linked-table'), 'Supplier')
    await userEvent.click(await within(list).findByRole('checkbox', { name: /Hillside Farm/ }, LONG))
    await userEvent.click(within(list).getByTestId('linked-add'))
  })
  await step('the app\'s page lists only "Cumin"', async () => {
    await waitFor(() => expect(names(list)).toEqual(['Cumin']), LONG)
  })
  await step('the filter shows as the chip "Not linked to Supplier: Hillside Farm"', async () => {
    await waitFor(() => expect(within(list).getByTestId('filter-chip')).toHaveTextContent('Not linked to Supplier: Hillside Farm'), LONG)
  })
}, 90_000)

scenario("Columns chosen on a package's page show in the Admin's list too", async ({ admin, createUser }, step) => {
  let user = admin
  await step('the item "Apricots" on the shelf "Top"', async () => {
    user = await pantry(admin, createUser, [['Apricots', 'Top', 5]])
  })
  await step("the user takes the column \"Shelf\" off the app's list with Choose Columns", async () => {
    const list = await openPage(user)
    await waitFor(() => expect(names(list)).toEqual(['Apricots']), LONG)
    await userEvent.click(within(list).getByRole('button', { name: 'Views' }))
    await userEvent.click(within(list).getByTestId('list-columns'))
    await userEvent.click(within(list).getByTestId('list-col-toggle-shelf'))
    await waitFor(() => expect(within(list).queryByTestId('col-shelf')).not.toBeInTheDocument())
  })
  await step('the Admin\'s list of Items has no column "Shelf"', async () => {
    await waitFor(async () => {
      const saved = await user.get<{ settings: { hiddenCols?: string[] } | null }>(`/api/user_settings/${encodeURIComponent(TABLE)}`)
      expect(saved.settings?.hiddenCols).toEqual(['shelf'])
    }, LONG)
    cleanup()
    localStorage.removeItem('fc_token')
    await renderApp(tableHref(TABLE), user)
    const list = await screen.findByTestId('list-view', {}, LONG)
    await waitFor(() => expect(names(list)).toEqual(['Apricots']), LONG)
    expect(within(list).getByTestId('col-quantity')).toBeInTheDocument()
    expect(within(list).queryByTestId('col-shelf')).not.toBeInTheDocument()
  })
}, 90_000)

scenario("A package's list totals the rows its filters keep", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots", "Beans" and "Cumin" on the shelves "Top", "Top" and "Bottom" with the quantities 5, 2 and 1', async () => {
    user = await pantry(admin, createUser, [['Apricots', 'Top', 5], ['Beans', 'Top', 2], ['Cumin', 'Bottom', 1]])
  })
  await step("the user narrows the app's list to the shelf \"Top\"", async () => {
    list = await openPage(user)
    await waitFor(() => expect(within(list).getByTestId('list-sum')).toHaveTextContent('Σ Quantity: 8'), LONG)
    await userEvent.selectOptions(within(list).getByTestId('std-filter-shelf'), 'Top')
  })
  await step('the list says "Σ Quantity: 7"', async () => {
    await waitFor(() => expect(within(list).getByTestId('list-sum')).toHaveTextContent('Σ Quantity: 7'), LONG)
  })
}, 90_000)
