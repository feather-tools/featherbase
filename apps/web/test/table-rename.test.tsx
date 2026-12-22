// #871: a System Manager renames a custom Table from its list. Its rows come
// along, and the old address says where the Table went.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { test, expect, renderApp } from './pg-test'
import { holdResponses } from './held-requests'
import { openListMenu } from './list-menus'
import { resolve } from 'node:path'
import { tableSlug } from 'shared'
import { discoverPackages } from 'server/src/runtime-packages'
import { sql } from 'server/src/db'
import { bothInstalled, removeRulePackages } from 'server/test/package-rules-world'

type Admin = Parameters<typeof renderApp>[1]
const OLD = 'Twr SAP Plant'
const NEW = 'Twr Plant'
const pathOf = (r: { router: unknown }) => (r.router as { state: { location: { pathname: string } } }).state.location.pathname

async function seed(admin: Admin) {
  await admin.post('/api/table_def', { name: OLD, columns: [{ column_name: 'city', column_type: 'Data', label: 'City' }] })
  await admin.post('/api/save_row', { table: OLD, row: { city: 'Chennai' } })
}

test('renaming a Table from its list opens it under the new name, with its rows', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  const app = await renderApp('/featherbase/admin/table/twr-sap-plant', admin)
  await openListMenu('Table administration')
  await user.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
  const dialog = await screen.findByTestId('rename-table-dialog')
  expect(dialog).toHaveTextContent(`Rename ${OLD}`)
  const input = within(dialog).getByTestId('rename-table-input')
  expect(input).toHaveValue(OLD)
  await user.clear(input)
  await user.type(input, NEW)
  await user.click(within(dialog).getByTestId('rename-table-confirm'))

  await waitFor(() => expect(pathOf(app)).toBe('/featherbase/admin/table/twr-plant'))
  expect(await screen.findByRole('heading', { level: 1, name: NEW }, { timeout: 10_000 })).toBeInTheDocument()
  expect(await screen.findByText('Chennai', undefined, { timeout: 10_000 })).toBeInTheDocument()
})

test('the list just opened stays in recently opened under the new name', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await renderApp('/featherbase/admin/table/twr-sap-plant', admin)
  await openListMenu('Table administration')
  await user.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
  const input = screen.getByTestId('rename-table-input')
  await user.clear(input)
  await user.type(input, NEW)
  await user.click(screen.getByTestId('rename-table-confirm'))
  await screen.findByRole('heading', { level: 1, name: NEW }, { timeout: 10_000 })
  const cached = JSON.parse(localStorage.getItem(`fc-recents:${admin.user}`) ?? '[]') as { key: string; label: string; path: string }[]
  expect(cached.map((e) => e.key)).not.toContain(`list:${OLD}?`)
  expect(cached).toContainEqual(expect.objectContaining({ key: `list:${NEW}?`, label: NEW, path: '/featherbase/admin/table/twr-plant' }))
})

test('a name already in use is refused in the dialog, and nothing changes', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.post('/api/table_def', { name: NEW, columns: [{ column_name: 'code', column_type: 'Data' }] })
  await renderApp('/featherbase/admin/table/twr-sap-plant', admin)
  await openListMenu('Table administration')
  await user.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
  const input = screen.getByTestId('rename-table-input')
  await user.clear(input)
  await user.type(input, NEW)
  await user.click(screen.getByTestId('rename-table-confirm'))
  expect(await screen.findByTestId('rename-table-error')).toHaveTextContent(`Table ${NEW} already exists`)
  expect(screen.getByTestId('rename-table-dialog')).toBeInTheDocument()
  expect(await admin.get(`/api/table/${encodeURIComponent(OLD)}:meta`)).toMatchObject({ name: OLD })
})

test('the old address says the Table was renamed and links to it', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.post(`/api/table_def/${encodeURIComponent(OLD)}/rename`, { to: NEW })
  const app = await renderApp('/featherbase/admin/table/twr-sap-plant', admin)
  const moved = await screen.findByTestId('table-renamed', undefined, { timeout: 10_000 })
  expect(moved).toHaveTextContent(`${OLD} is now called ${NEW}`)
  expect(moved).toHaveTextContent('Renamed by Administrator on')
  await user.click(within(moved).getByRole('link', { name: `Open ${NEW}` }))
  await waitFor(() => expect(pathOf(app)).toBe('/featherbase/admin/table/twr-plant'))
})

test('a platform Table offers no Rename', async ({ admin }) => {
  await renderApp('/featherbase/admin/table/comment', admin)
  await screen.findByTestId('list-view', undefined, { timeout: 10_000 })
  expect(screen.queryByTestId('rename-table')).not.toBeInTheDocument()
})

// #1523: an app's Table offers Rename too; it stays the app's, under the app's prefix.
test("an app's Table is renamed from its list and stays the app's", async ({ admin, createUser }) => {
  const user = userEvent.setup()
  await discoverPackages([resolve('../..', 'example-apps/tickets')])
  await admin.post('/api/install_app', { name: 'tickets' })
  const manager = await createUser({ roles: ['System Manager'] })
  const app = await renderApp(`/featherbase/admin/table/${tableSlug('tickets.ticket')}`, manager)
  await openListMenu('Table administration', screen, { timeout: 10_000 })
  await user.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
  const input = within(await screen.findByTestId('rename-table-dialog')).getByTestId('rename-table-input')
  await user.clear(input)
  await user.type(input, 'chore')
  await user.click(screen.getByTestId('rename-table-confirm'))
  await waitFor(() => expect(pathOf(app)).toBe(`/featherbase/admin/table/${tableSlug('tickets.chore')}`), { timeout: 10_000 })
  expect(await sql`select owner_app from table_def where name = 'tickets.chore'`).toEqual([{ owner_app: 'tickets' }])
}, 40_000)

async function openRename(admin: Admin) {
  await seed(admin)
  await renderApp('/featherbase/admin/table/twr-sap-plant', admin)
  await openListMenu('Table administration', screen, { timeout: 10_000 })
  await userEvent.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
  return screen.findByTestId('rename-table-dialog')
}

test('Cancel closes the Rename dialog, renaming nothing', async ({ admin }) => {
  const dialog = await openRename(admin)
  await userEvent.click(within(dialog).getByTestId('rename-table-cancel'))
  expect(screen.queryByTestId('rename-table-dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: OLD })).toBeInTheDocument()
})

test('a click outside the Rename dialog while it renames keeps it open', async ({ admin }) => {
  const dialog = await openRename(admin)
  const input = within(dialog).getByTestId('rename-table-input')
  await userEvent.clear(input)
  await userEvent.type(input, NEW)
  const renaming = holdResponses('/rename')
  await userEvent.click(within(dialog).getByTestId('rename-table-confirm'))
  await renaming.asked
  await userEvent.click(dialog.parentElement!)
  expect(screen.getByTestId('rename-table-dialog')).toBeInTheDocument()
  await act(async () => { renaming.release() })
  expect(await screen.findByRole('heading', { level: 1, name: NEW }, { timeout: 10_000 })).toBeInTheDocument()
})

// Review of #1632, round 1: a rename stops other packages' rules on the Table, so the dialog names them first.
test("the rename dialog names the rules from other packages that stop running", async ({ admin }) => {
  const user = userEvent.setup()
  try {
    await bothInstalled(admin, ['alpha', 'zeta'])
    await renderApp('/featherbase/admin/table/shop-store', admin)
    await openListMenu('Table administration')
    await user.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
    const dialog = await screen.findByTestId('rename-table-dialog')
    const stopping = await within(dialog).findByRole('list', { name: 'Rules that stop running' })
    expect(within(stopping).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Alpha rules: Every store needs a code',
      'Zeta rules: Marks the trail · Keeps a store that has a code',
    ])
    expect(dialog).toHaveTextContent('These rules from other apps stop running under the new name')
  } finally {
    await removeRulePackages()
  }
})

test('the rename dialog of a Table no package adds rules to names none', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await renderApp('/featherbase/admin/table/twr-sap-plant', admin)
  await openListMenu('Table administration')
  await user.click(await screen.findByTestId('rename-table', undefined, { timeout: 10_000 }))
  const dialog = await screen.findByTestId('rename-table-dialog')
  await waitFor(() => expect(within(dialog).queryByRole('list', { name: 'Rules that stop running' })).toBeNull())
  expect(dialog).not.toHaveTextContent('stop running')
})
