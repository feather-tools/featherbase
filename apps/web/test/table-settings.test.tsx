// #1623: Table Settings is one page of lists (Columns, Who Can Use It, This Table), and a column or a role opens in a
// pane beside them. What the scenarios in scenarios/list-view.test.tsx leave out: the pane's other parts, adding and
// removing, the rights a submitted Table has, the This Table lines and a refused tick. Made-up names throughout.
import { afterEach, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tableHref } from 'shared'
import { test, expect, renderApp } from './pg-test'
import { grantRole } from 'server/test/fixtures'

type Admin = Parameters<typeof renderApp>[1]
const SHELF = 'Tst Shelf'
const W = { timeout: 10_000 }
const enc = encodeURIComponent

afterEach(() => { vi.restoreAllMocks() })

async function seed(admin: Admin, extra: Record<string, unknown> = {}) {
  await admin.post('/api/table_def', {
    name: SHELF, module: 'Store', title_column: 'code', ...extra,
    columns: [
      { column_name: 'code', label: 'Code', column_type: 'Data', in_list_view: true },
      { column_name: 'aisle', label: 'Aisle', column_type: 'Data', in_list_view: true },
      { column_name: 'bay', label: 'Bay', column_type: 'Int' },
    ],
  })
  await admin.post('/api/save_row', { table: SHELF, row: { code: 'S-01', aisle: 'North', bay: 4 } })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Shelf Clerk' } })
  await grantRole(admin, { table: SHELF, role: 'Shelf Clerk', can_read: true })
}
const columnOf = async (admin: Admin, name: string) =>
  (await admin.get<{ columns: { column_name: string; reqd?: boolean; label?: string }[] }>(`/api/table/${enc(SHELF)}:meta`)).columns.find((c) => c.column_name === name)
async function openSettings(admin: Admin) {
  await renderApp(`${tableHref(SHELF)}/settings`, admin)
  return screen.findByTestId('table-settings', {}, W)
}
const list = (name: string) => within(screen.getByRole('region', { name }))
const pane = (name: string) => within(screen.getByRole('complementary', { name }))

test('Add Column adds it, and the new column opens in its pane', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  await userEvent.click(await screen.findByTestId('add-column', {}, W))
  const add = pane('Add Column')
  await userEvent.type(add.getByTestId('add-column-label'), 'Shelf Depth')
  expect(add.getByTestId('add-column-name')).toHaveValue('shelf_depth')
  await userEvent.click(add.getByTestId('add-column-go'))
  expect(await screen.findByRole('complementary', { name: 'Shelf Depth' }, W)).toBeInTheDocument()
  expect(pane('Shelf Depth').getByTestId('column-pane-name')).toHaveTextContent('shelf_depth')
  expect(list('Columns').getByRole('button', { name: 'Shelf Depth' })).toBeInTheDocument()
})

test('the open column is marked in the list, and Escape closes its pane', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  await userEvent.click(await screen.findByTestId('column-open-aisle', {}, W))
  expect(screen.getByTestId('column-open-aisle').closest('tr')).toHaveAttribute('aria-current', 'true')
  expect(pane('Aisle').getByRole('button', { name: 'Rename aisle' })).toBeInTheDocument()
  expect(pane('Aisle').getByRole('button', { name: 'Turn aisle into a link' })).toBeInTheDocument()
  fireEvent.keyDown(screen.getByRole('complementary', { name: 'Aisle' }), { key: 'Escape' })
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Aisle' })).toBeNull())
  expect(screen.getByTestId('column-open-aisle').closest('tr')).not.toHaveAttribute('aria-current')
})

test('Required is ticked in the list and saved at once', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  const tick = await list('Columns').findByRole('checkbox', { name: 'Required: Aisle' })
  expect(tick).not.toBeChecked()
  await userEvent.click(tick)
  await waitFor(async () => expect((await columnOf(admin, 'aisle'))?.reqd).toBe(true))
  await waitFor(() => expect(list('Columns').getByRole('checkbox', { name: 'Required: Aisle' })).toBeChecked())
})

test('Names Each Row in the pane makes the column the title', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  await userEvent.click(await screen.findByTestId('column-open-aisle', {}, W))
  const title = pane('Aisle').getByRole('checkbox', { name: 'Names Each Row' })
  expect(title).not.toBeChecked()
  await userEvent.click(title)
  await waitFor(async () => expect((await admin.get<{ title_column: string }>(`/api/table/${enc(SHELF)}:meta`)).title_column).toBe('aisle'))
})

test('Remove Column takes it out of the Table and keeps its values for a column of the same name', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  await userEvent.click(await screen.findByTestId('column-open-aisle', {}, W))
  await userEvent.click(pane('Aisle').getByTestId('remove-column'))
  const dialog = screen.getByTestId('remove-column-dialog')
  expect(dialog).toHaveTextContent('Its values are kept')
  await userEvent.click(within(dialog).getByTestId('remove-column-confirm'))
  await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Aisle' })).toBeNull())
  await waitFor(() => expect(list('Columns').queryByRole('button', { name: 'Aisle' })).toBeNull())
  expect(await columnOf(admin, 'aisle')).toBeUndefined()
  // Putting it back brings its values back.
  const meta = await admin.get<{ columns: unknown[] }>(`/api/table/${enc(SHELF)}:meta`)
  await admin.put(`/api/table_def/${enc(SHELF)}`, { ...meta, columns: [...meta.columns, { column_name: 'aisle', label: 'Aisle', column_type: 'Data' }] })
  const rows = await admin.get<{ data: { aisle: string }[] }>(`/api/table/${enc(SHELF)}?fields=${enc('["aisle"]')}`)
  expect(rows.data.map((r) => r.aisle)).toEqual(['North'])
})

test('Add Role gives a role rights, and it joins the list', async ({ admin }) => {
  await seed(admin)
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Shelf Planner' } })
  await openSettings(admin)
  await userEvent.click(await screen.findByTestId('add-role', {}, W))
  const add = pane('Add Role')
  await userEvent.selectOptions(add.getByTestId('add-role-role'), 'Shelf Planner')
  await userEvent.click(add.getByRole('checkbox', { name: 'Change' }))
  await userEvent.click(add.getByTestId('add-role-go'))
  expect(await screen.findByRole('complementary', { name: 'Shelf Planner' }, W)).toBeInTheDocument()
  const rights = list('Who Can Use It')
  await waitFor(() => expect(rights.getByRole('checkbox', { name: 'Read: Shelf Planner' })).toBeChecked())
  expect(rights.getByRole('checkbox', { name: 'Change: Shelf Planner' })).toBeChecked()
  expect(rights.getByRole('checkbox', { name: 'Delete: Shelf Planner' })).not.toBeChecked()
})

test('Submit, Cancel and Amend show only on a Table whose rows are submitted', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  const header = async () => [...(await screen.findByRole('region', { name: 'Who Can Use It' }, W)).querySelectorAll('th[scope=col]')].map((th) => th.textContent)
  await waitFor(async () => expect(await header()).toEqual(['Role', 'Read', 'Change', 'Add', 'Delete']))
  const meta = await admin.get<Record<string, unknown>>(`/api/table/${enc(SHELF)}:meta`)
  await admin.put(`/api/table_def/${enc(SHELF)}`, { ...meta, is_submittable: true })
  cleanup()
  await openSettings(admin)
  await waitFor(async () => expect(await header()).toEqual(['Role', 'Read', 'Change', 'Add', 'Delete', 'Submit', 'Cancel', 'Amend']))
})

test('a refused right goes back and says why', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  const tick = await within(await screen.findByRole('region', { name: 'Who Can Use It' }, W)).findByRole('checkbox', { name: 'Delete: Shelf Clerk' })
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    String(typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url).includes('/api/permissions/') && init?.method === 'POST'
      ? Promise.resolve(new Response(JSON.stringify({ error: { type: 'ValidationError', message: 'Shelf Clerk’s other rights depend on this one' } }), { status: 422, headers: { 'content-type': 'application/json' } }))
      : real(input, init))
  await userEvent.click(tick)
  expect(await screen.findByTestId('settings-list-error')).toHaveTextContent('Shelf Clerk’s other rights depend on this one')
  await waitFor(() => expect(list('Who Can Use It').getByRole('checkbox', { name: 'Delete: Shelf Clerk' })).not.toBeChecked())
})

test('This Table holds Name, Row IDs, Views, Merge, Archive and Delete for a System Manager', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  const table = await screen.findByRole('region', { name: 'This Table' }, W)
  await waitFor(() => expect([...table.querySelectorAll('tbody th')].map((th) => th.textContent)).toEqual(['Name', 'Row IDs', 'Views', 'Merge', 'Archive', 'Delete']))
  const lines = within(table)
  expect(lines.getByTestId('rename-table')).toBeInTheDocument()
  expect(lines.getByTestId('open-naming')).toHaveAttribute('href', expect.stringContaining('/naming'))
  expect(lines.getByTestId('save-as-view')).toBeInTheDocument()
  expect(lines.getByTestId('open-merge')).toHaveAttribute('href', expect.stringContaining('/merge'))
  expect(lines.getByTestId('archive-table')).toBeInTheDocument()
  await waitFor(() => expect(table).toHaveTextContent(`Removes ${SHELF} and its 1 row for good.`))
})

// needs-column: the column's pane names the column it needs filled first, and saves the choice at once.
test("a column's pane sets and clears the column it needs", async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  await userEvent.click(await list('Columns').findByRole('button', { name: 'Bay' }, W))
  const needs = await pane('Bay').findByRole('combobox', { name: 'Needs' }, W)
  expect(needs).toHaveValue('')
  expect(within(needs).getAllByRole('option').map((o) => o.textContent)).toEqual(['Nothing', 'Code', 'Aisle'])
  await userEvent.selectOptions(needs, 'aisle')
  await waitFor(async () => expect((await columnOf(admin, 'bay') as { needs_column?: string })?.needs_column).toBe('aisle'))
  // The pane shows the saved choice once the save is back.
  await waitFor(() => expect(pane('Bay').getByRole('combobox', { name: 'Needs' })).toBeEnabled())
  expect(pane('Bay').getByRole('combobox', { name: 'Needs' })).toHaveValue('aisle')
  await userEvent.selectOptions(pane('Bay').getByRole('combobox', { name: 'Needs' }), '')
  await waitFor(async () => expect((await columnOf(admin, 'bay') as { needs_column?: string | null })?.needs_column ?? null).toBeNull())
})
