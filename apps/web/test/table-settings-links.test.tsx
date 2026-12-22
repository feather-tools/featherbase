// #911, #881, #1021: a column's links, in its pane on Table Settings (#1623, which replaced the old Edit Columns
// page). A text column whose values are codes of another Table's rows turns into a link to it, and a link turns back
// into text; backing out of that, pointing a link at a view of its Table, a link to any Table whose Table column
// would collide, and the page when the Table's details stop coming back. Made-up names throughout.
import { tableHref } from 'shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { test, expect, renderApp } from './pg-test'
import { ANY_TABLE_LINK } from '../src/components/ColumnParts'

type Admin = Parameters<typeof renderApp>[1]
const FLOOR = 'Ctl Floor'
const ZONE = 'Ctl Zone'
const W = { timeout: 10_000 }

afterEach(() => { vi.restoreAllMocks() })

async function seed(admin: Admin, codes: string[] = [], floor: { column_type: string; reference_table?: string } = { column_type: 'Data' }) {
  await admin.post('/api/table_def', { name: FLOOR, id_pattern: 'prompt', columns: [
    { column_name: 'floor_name', label: 'Floor name', column_type: 'Data' },
    { column_name: 'upper', label: 'Upper', column_type: 'Check' },
  ] })
  for (const id of ['G', 'M']) await admin.post('/api/save_row', { table: FLOOR, row: { row_id: id, floor_name: id === 'G' ? 'Ground' : 'Mezzanine' } })
  await admin.post('/api/table_def', { name: ZONE, columns: [
    { column_name: 'zone_name', label: 'Zone name', column_type: 'Data' },
    { column_name: 'floor', label: 'Floor', ...floor },
    { column_name: 'pop', label: 'Pop', column_type: 'Int' },
  ] })
  for (const [i, code] of codes.entries()) await admin.post('/api/save_row', { table: ZONE, row: { zone_name: `Zone ${i}`, floor: code } })
}

const zoneColumn = async (admin: Admin, name: string) =>
  (await admin.get<{ columns: { column_name: string; column_type: string; reference_table?: string | null }[] }>(
    `/api/table/${encodeURIComponent(ZONE)}:meta`)).columns.find((c) => c.column_name === name)

async function openSettings(admin: Admin) {
  await renderApp(`${tableHref(ZONE)}/settings`, admin)
  await screen.findByTestId('table-settings', {}, W)
}
const pane = (name: string) => within(screen.getByRole('complementary', { name }))
async function openColumn(column: string, label: string) {
  await userEvent.click(await screen.findByTestId(`column-open-${column}`, {}, W))
  await screen.findByRole('complementary', { name: label }, W)
  return pane(label)
}

async function linkFloorTo(table: string) {
  const floor = await openColumn('floor', 'Floor')
  await userEvent.click(floor.getByRole('button', { name: 'Turn floor into a link' }))
  const picker = await floor.findByRole('combobox', { name: 'Table floor links to' })
  await within(picker).findByRole('option', { name: table })
  await userEvent.selectOptions(picker, table)
  await userEvent.click(floor.getByTestId('ce-link-go-floor'))
  return floor
}

test('a text column of codes turns into a link to the Table they name', async ({ admin }) => {
  await seed(admin, ['G', 'M', 'G'])
  await openSettings(admin)
  const floor = await linkFloorTo(FLOOR)
  await waitFor(() => expect(floor.getByTestId('column-pane-type')).toHaveTextContent('Link'), W)
  expect(await floor.findByTestId('column-pane-saved')).toHaveTextContent('floor now links to Ctl Floor')
  expect(await zoneColumn(admin, 'floor')).toMatchObject({ column_type: 'Reference', reference_table: FLOOR })
})

test('a code with no row is named, and the column stays text', async ({ admin }) => {
  await seed(admin, ['G', 'X9'])
  await openSettings(admin)
  const floor = await linkFloorTo(FLOOR)
  expect(await floor.findByTestId('ce-link-error-floor', {}, W)).toHaveTextContent('X9 names no Ctl Floor row')
  expect(floor.getByTestId('column-pane-type')).toHaveTextContent('Text')
  expect(await zoneColumn(admin, 'floor')).toMatchObject({ column_type: 'Data' })
})

test('a link turns back into text', async ({ admin }) => {
  await seed(admin, ['G'], { column_type: 'Reference', reference_table: FLOOR })
  await openSettings(admin)
  const floor = await openColumn('floor', 'Floor')
  await userEvent.click(floor.getByRole('button', { name: 'Turn floor into text' }))
  await waitFor(() => expect(floor.getByTestId('column-pane-type')).toHaveTextContent('Text'), W)
  expect(await zoneColumn(admin, 'floor')).toMatchObject({ column_type: 'Data', reference_table: null })
})

test('only a text or link column offers the change', async ({ admin }) => {
  await seed(admin, ['G'])
  await openSettings(admin)
  const pop = await openColumn('pop', 'Pop')
  expect(pop.queryByRole('button', { name: /into a link/ })).not.toBeInTheDocument()
  const zoneName = await openColumn('zone_name', 'Zone name')
  expect(zoneName.getByRole('button', { name: 'Turn zone_name into a link' })).toBeInTheDocument()
})

test('Cancel on turning a column into a link leaves it text', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  const floor = await openColumn('floor', 'Floor')
  await userEvent.click(floor.getByRole('button', { name: 'Turn floor into a link' }))
  await userEvent.click(floor.getByRole('button', { name: 'Cancel' }))
  expect(floor.queryByRole('combobox', { name: 'Table floor links to' })).not.toBeInTheDocument()
  expect(await zoneColumn(admin, 'floor')).toMatchObject({ column_type: 'Data' })
})

test('a link to a Table that has a view can be pointed at the view instead', async ({ admin }) => {
  await seed(admin, [], { column_type: 'Reference', reference_table: FLOOR })
  await admin.post('/api/table_def', { name: 'Ctl Upper Floor', kind: 'view', view_of: FLOOR, view_filters: [['upper', '=', 1]] })
  await openSettings(admin)
  const floor = await openColumn('floor', 'Floor')
  const target = await floor.findByTestId('ce-link-target-floor', {}, W)
  await within(target).findByRole('option', { name: /Ctl Upper Floor/ }, W)
  await userEvent.selectOptions(target, 'Ctl Upper Floor')
  await waitFor(async () => expect(await zoneColumn(admin, 'floor')).toMatchObject({ reference_table: 'Ctl Upper Floor' }), W)
})

test('a link to any Table is refused a name whose Table column already exists', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.put(`/api/table_def/${encodeURIComponent(ZONE)}`, { columns: [
    { column_name: 'zone_name', label: 'Zone name', column_type: 'Data' },
    { column_name: 'floor', label: 'Floor', column_type: 'Data' },
    { column_name: 'pop', label: 'Pop', column_type: 'Int' },
    { column_name: 'shapes_table', label: 'Shapes Table', column_type: 'Data' },
  ] })
  await openSettings(admin)
  await user.click(await screen.findByTestId('add-column', {}, W))
  await user.type(screen.getByTestId('add-column-label'), 'Shapes')
  await user.selectOptions(screen.getByTestId('add-column-type'), ANY_TABLE_LINK)
  const allowed = screen.getByLabelText(/^Allowed Tables/)
  await user.type(allowed, FLOOR)
  expect(allowed).toHaveValue(FLOOR)
  await waitFor(() => expect(screen.getByTestId('add-column-problem')).toHaveTextContent(`${ZONE} already has shapes_table`))
  expect(screen.getByTestId('add-column-go')).toBeDisabled()
})

test("Table Settings says so when the Table's details stop coming back after a change", async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  const inList = await screen.findByTestId('column-in-list-floor', {}, W)
  // The network drops just as the page asks for the Table's details again.
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (path.includes(':meta')) throw new TypeError('Failed to fetch')
    return real(input, init)
  })
  await userEvent.click(inList)
  expect(await screen.findByTestId('table-settings-error', {}, W)).toHaveTextContent(`Cannot load ${ZONE}`)
})
