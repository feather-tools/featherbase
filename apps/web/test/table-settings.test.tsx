// #1623: Table Settings is one page of lists (Columns, Who Can Use It, This Table), and a column or a role opens in a
// pane beside them. What the scenarios in scenarios/list-view.test.tsx leave out: the pane's other parts, adding and
// removing, the rights a submitted Table has, the This Table lines and a refused tick. Made-up names throughout.
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import postgres from 'postgres'
import { invalidateSources } from 'server/src/sources/registry'
import { EXTERNAL_DATABASE_URL } from 'server/test/external-database'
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

// #1623: the old Columns page went on platform Tables and on Tables read from an outside database; Table Settings
// keeps what each allows.
test("a platform Table's columns are listed read-only, saying they are the platform's", async ({ admin }) => {
  await renderApp(`${tableHref('Import Log')}/settings`, admin)
  expect(await screen.findByTestId('columns-platform', {}, W)).toHaveTextContent('Import Log is a platform Table: its columns belong to the platform and cannot be changed here.')
  expect(screen.queryByTestId('add-column')).not.toBeInTheDocument()
  const columns = list('Columns')
  expect(columns.queryAllByRole('button')).toEqual([])
  const ticks = columns.getAllByRole('checkbox', { name: /^In List: / })
  expect(ticks.length).toBeGreaterThan(0)
  for (const tick of ticks) expect(tick).toBeDisabled()
  expect(columns.queryByRole('checkbox', { name: /^Required: / })).not.toBeInTheDocument()
})

const OUTSIDE_ENV = 'WEB_TST_SETTINGS_URL'
process.env[OUTSIDE_ENV] = EXTERNAL_DATABASE_URL
let outside: postgres.Sql
beforeAll(async () => {
  outside = postgres(EXTERNAL_DATABASE_URL, { max: 1, onnotice: () => {} })
  await outside.unsafe('drop schema if exists web_tst_settings cascade')
  await outside.unsafe(`create schema web_tst_settings;
    create table web_tst_settings.bin (id bigint primary key, code text, zone text);
    insert into web_tst_settings.bin values (1, 'B-1', 'East')`)
})
afterAll(async () => {
  await outside.unsafe('drop schema if exists web_tst_settings cascade')
  await outside.end({ timeout: 5 })
})

test('a Table read from an outside database keeps its label, In List and the title on Table Settings, and nothing else', async ({ admin }) => {
  invalidateSources()
  await admin.post('/api/table/Data%20Source', { row_id: 'web-tst-settings', engine: 'postgres', url_env: OUTSIDE_ENV, default_schema: 'web_tst_settings', access: 'read_only' })
  await admin.post('/api/table/Data%20Source/web-tst-settings:reflect', { tables: ['web_tst_settings.bin'], names: { 'web_tst_settings.bin': 'Tst Bin' } })
  const bin = async () => admin.get<{ title_column?: string; columns: { column_name: string; label?: string; in_list_view?: boolean }[] }>(`/api/table/${enc('Tst Bin')}:meta`)
  const zoneBefore = (await bin()).columns.find((c) => c.column_name === 'zone')!
  await renderApp(`${tableHref('Tst Bin')}/settings`, admin)
  expect(await screen.findByTestId('columns-bound', {}, W)).toBeInTheDocument()
  expect(screen.queryByTestId('add-column')).not.toBeInTheDocument()
  expect(list('Columns').queryByRole('checkbox', { name: /^Required: / })).not.toBeInTheDocument()

  // In List, in the list.
  await userEvent.click(list('Columns').getByRole('checkbox', { name: `In List: ${zoneBefore.label ?? 'zone'}` }))
  await waitFor(async () => expect((await bin()).columns.find((c) => c.column_name === 'zone')?.in_list_view).toBe(!zoneBefore.in_list_view), W)

  // The label and the title, in the pane, which offers nothing else the outside database owns.
  await userEvent.click(screen.getByTestId('column-open-zone'))
  const zone = pane(zoneBefore.label ?? 'zone')
  for (const id of ['remove-column', 'column-pane-reqd']) expect(zone.queryByTestId(id)).not.toBeInTheDocument()
  expect(zone.queryByRole('button', { name: /^Rename / })).not.toBeInTheDocument()
  expect(zone.queryByRole('button', { name: /into a link$/ })).not.toBeInTheDocument()
  const label = zone.getByLabelText('Label')
  await userEvent.clear(label)
  await userEvent.type(label, 'Bin Zone')
  await userEvent.click(zone.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await bin()).columns.find((c) => c.column_name === 'zone')?.label).toBe('Bin Zone'), W)
  await screen.findByRole('complementary', { name: 'Bin Zone' }, W)
  await userEvent.click(pane('Bin Zone').getByRole('checkbox', { name: 'Names Each Row' }))
  await waitFor(async () => expect((await bin()).title_column).toBe('zone'), W)
})

test('a right that does not apply still shows where a role holds it, so it can be taken away', async ({ admin }) => {
  await seed(admin)
  await grantRole(admin, { table: SHELF, role: 'Shelf Clerk', can_read: true, can_submit: true })
  await openSettings(admin)
  const header = async () => [...(await screen.findByRole('region', { name: 'Who Can Use It' }, W)).querySelectorAll('th[scope=col]')].map((th) => th.textContent)
  await waitFor(async () => expect(await header()).toEqual(['Role', 'Read', 'Change', 'Add', 'Delete', 'Submit']), W)
  expect(screen.getByTestId('access-stale')).toHaveTextContent(`Submit does not apply: ${SHELF}'s rows are not submitted.`)
  await userEvent.click(list('Who Can Use It').getByRole('checkbox', { name: 'Submit: Shelf Clerk' }))
  await waitFor(async () => expect(await header()).toEqual(['Role', 'Read', 'Change', 'Add', 'Delete']), W)
  expect(screen.queryByTestId('access-stale')).not.toBeInTheDocument()
  const perms = await admin.get<{ perms: { role: string; can_read?: boolean; can_submit?: boolean }[] }>(`/api/permissions/${enc(SHELF)}`)
  expect(perms.perms.find((g) => g.role === 'Shelf Clerk')).toMatchObject({ can_read: true, can_submit: false })
})

test("a Sub-table column's Table is a link to it", async ({ admin }) => {
  await renderApp(`${tableHref('Person')}/settings`, admin)
  await screen.findByTestId('columns-platform', {}, W)
  expect(list('Columns').getByRole('link', { name: 'Has Role' })).toHaveAttribute('href', expect.stringContaining(tableHref('Has Role')))
})
