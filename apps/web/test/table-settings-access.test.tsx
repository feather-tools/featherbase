// SET-003: who may read, change, add and delete a Table's rows, on Table Settings' Who Can Use It list (#1623, which
// replaced the old Permissions page). Each tick saves at once. Assertions read the stored Permission rows back
// through the API, not just the ticks. What table-settings.test.tsx leaves out: a grant stored and changed, someone
// who is not a System Manager, a role deleted meanwhile, and the network dropping. Made-up names throughout.
import { tableHref } from 'shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { test, expect, renderApp } from './pg-test'
import { grantRole } from 'server/test/fixtures'
import type { TestClient } from 'feather-testing-postgres'

const DT = 'Pm Depots'
const ENC = encodeURIComponent(DT)
const ROLE = 'Pm Depot Clerk'
const W = { timeout: 10_000 }

type Perms = { roles: string[]; perms: { role: string; can_read: boolean; can_write: boolean }[] }

afterEach(() => { vi.restoreAllMocks() })

async function seed(admin: TestClient, { granted = false } = {}) {
  await admin.post('/api/table_def', { name: DT, columns: [{ column_name: 'depot', column_type: 'Data' }] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: ROLE } })
  if (granted) await grantRole(admin, { table: DT, role: ROLE, can_read: true })
}
async function openSettings(client: TestClient) {
  await renderApp(`${tableHref(DT)}/settings`, client)
  await screen.findByTestId('table-settings', {}, W)
}
const access = () => within(screen.getByRole('region', { name: 'Who Can Use It' }))
/** A tick in the Who Can Use It list, once the list has loaded. */
const accessTick = async (name: string) => within(await screen.findByRole('region', { name: 'Who Can Use It' }, W)).findByRole('checkbox', { name }, W)
const stored = async (admin: TestClient) => ((await admin.get(`/api/permissions/${ENC}`)) as Perms).perms.filter((p) => p.role === ROLE)

test('a right given to a role is stored, and a tick changed after updates the same grant', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await user.click(await screen.findByTestId('add-role', {}, W))
  const add = within(screen.getByRole('complementary', { name: 'Add Role' }))
  await user.selectOptions(add.getByTestId('add-role-role'), ROLE)
  expect(add.getByRole('checkbox', { name: 'Read' })).toBeChecked()
  await user.click(add.getByRole('checkbox', { name: 'Change' }))
  await user.click(add.getByTestId('add-role-go'))
  await waitFor(async () => expect(await stored(admin)).toEqual([expect.objectContaining({ can_read: true, can_write: true })]), W)

  const change = await accessTick(`Change: ${ROLE}`)
  await waitFor(() => expect(change).toBeChecked())
  await waitFor(() => expect(change).not.toHaveAttribute('aria-busy'))
  await user.click(change)
  await waitFor(async () => expect(await stored(admin)).toEqual([expect.objectContaining({ can_read: true, can_write: false })]), W)
  await waitFor(() => expect(access().getByRole('checkbox', { name: `Change: ${ROLE}` })).not.toBeChecked())
})

test('a stored grant shows ticked when Table Settings opens', async ({ admin }) => {
  await seed(admin, { granted: true })
  await openSettings(admin)
  expect(await accessTick(`Read: ${ROLE}`)).toBeChecked()
  expect(access().getByRole('checkbox', { name: `Change: ${ROLE}` })).not.toBeChecked()
})

test('someone who is not a System Manager sees no Who Can Use It list', async ({ admin, createUser }) => {
  await seed(admin)
  // Person opens the Admin (#410); Table read resolves metadata but does not grant manager access.
  await grantRole(admin, { table: 'Person', role: ROLE, can_read: true })
  await grantRole(admin, { table: DT, role: ROLE, can_read: true })
  const clerk = await createUser({ roles: [ROLE] })
  await openSettings(clerk)
  expect(await screen.findByText(`You may read ${DT}, but not change how it is built.`, {}, W)).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Who Can Use It' })).not.toBeInTheDocument()
  expect(screen.queryByTestId('add-role')).not.toBeInTheDocument()
})

test('granting a role deleted meanwhile is refused, with the reason', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin, { granted: true })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Pm Temp Role' } })
  await openSettings(admin)
  await user.click(await screen.findByTestId('add-role', {}, W))
  const add = within(screen.getByRole('complementary', { name: 'Add Role' }))
  await within(add.getByTestId('add-role-role')).findByRole('option', { name: 'Pm Temp Role' }, W)
  await user.selectOptions(add.getByTestId('add-role-role'), 'Pm Temp Role')
  await admin.delete(`/api/table/Role/${encodeURIComponent('Pm Temp Role')}`)
  await user.click(add.getByTestId('add-role-go'))
  expect(await add.findByRole('alert', {}, W)).toHaveTextContent('Invalid links for Permission')
  const perms = (await admin.get(`/api/permissions/${ENC}`)) as { perms: { role: string }[] }
  expect(perms.perms.map((p) => p.role)).not.toContain('Pm Temp Role')
})

/** Requests to the Table's permissions are lost, as offline. */
function dropPermissions(method?: string) {
  const bridge = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).startsWith(`/api/permissions/${ENC}`) &&
    (!method || init?.method === method)
      ? Promise.reject(new TypeError('Failed to fetch'))
      : bridge(input, init))
}

test('Who Can Use It says it cannot be loaded when the network drops', async ({ admin }) => {
  await seed(admin, { granted: true })
  dropPermissions()
  await renderApp(`${tableHref(DT)}/settings`, admin)
  expect(await screen.findByText('Cannot load who can use it', {}, W)).toBeInTheDocument()
})

test('a tick the network drops says it could not save, and goes back', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin, { granted: true })
  await openSettings(admin)
  const change = await accessTick(`Change: ${ROLE}`)
  dropPermissions('POST')
  await user.click(change)
  expect(await screen.findByTestId('settings-list-error', {}, W)).toHaveTextContent('Could not save the rights')
  await waitFor(() => expect(access().getByRole('checkbox', { name: `Change: ${ROLE}` })).not.toBeChecked())
  expect(await stored(admin)).toEqual([expect.objectContaining({ can_read: true, can_write: false })])
})

test("a role opens in its own pane, where a right is ticked too", async ({ admin }) => {
  await seed(admin, { granted: true })
  await openSettings(admin)
  await userEvent.click(await screen.findByTestId(`role-open-${ROLE}`, {}, W))
  const pane = within(await screen.findByRole('complementary', { name: ROLE }))
  await userEvent.click(pane.getByRole('checkbox', { name: 'Change' }))
  await waitFor(async () => expect(await stored(admin)).toEqual([expect.objectContaining({ can_read: true, can_write: true })]), W)
})

test("This Table links to the Table's views", async ({ admin }) => {
  await seed(admin)
  await admin.post('/api/table_def', { name: 'Pm North Depots', kind: 'view', view_of: DT, view_filters: [['depot', '=', 'North']] })
  await openSettings(admin)
  expect(await screen.findByRole('link', { name: 'Pm North Depots' }, W)).toHaveAttribute('href', tableHref('Pm North Depots'))
})
