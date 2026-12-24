// #209 (issue #197), #738, #881, #911, #1021, #1024: changing a Table's columns after the rows are in it, on Table
// Settings' Columns list and the pane a column opens in (#1623, which replaced the old Edit Columns page).
//
// "After importing I want to add a certain column but today it is not possible", and "in one of the things floor
// was spelled with a G, Glor".
//
// The server is the real in-process one against the sandboxed database, so a rename here performs the real DDL and
// the assertion that the rows came with it is a real one. Made-up names throughout.
import { tableHref } from 'shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, vi } from 'vitest'
import type { Sql } from 'postgres'
import { invalidateMeta } from 'server/src/meta'
import { test, expect, renderApp } from './pg-test'
import { ANY_TABLE_LINK } from '../src/components/ColumnParts'
import { columnsModeOf } from '../src/components/TableSettingsColumns'
import type { TableMeta } from '../src/lib/meta'
import { openListMenu } from './list-menus'

const DT = 'Ce Zones'
const W = { timeout: 10_000 }
const enc = encodeURIComponent

type Admin = Parameters<typeof renderApp>[1]
interface Meta {
  title_column?: string | null
  description?: string
  columns: { column_name: string; label: string; column_type: string; in_list_view?: boolean; reference_table?: string | null; row_table?: string | null; table_column?: string | null; choices?: string | null }[]
}

afterEach(() => { vi.restoreAllMocks() })

async function seed(admin: Admin, extra: Record<string, unknown> = {}) {
  await admin.post('/api/table_def', {
    name: DT,
    columns: [
      { column_name: 'glor', label: 'Glor', column_type: 'Data', in_list_view: true },
      { column_name: 'pop', label: 'Pop', column_type: 'Int', in_list_view: true },
    ],
    ...extra,
  })
  for (const [glor, pop] of [['Ground', 12], ['Mezzanine', 7]] as [string, number][])
    await admin.post('/api/save_row', { table: DT, row: { glor, pop } })
}

async function openSettings(admin: Admin, table = DT) {
  const app = await renderApp(`${tableHref(table)}/settings`, admin)
  await screen.findByTestId('table-settings', {}, W)
  return app
}

const meta = (table = DT) => (admin: Admin) => admin.get<Meta>(`/api/table/${enc(table)}:meta`)
const zoneMeta = meta()
const columnOf = async (admin: Admin, name: string, table = DT) => (await meta(table)(admin)).columns.find((c) => c.column_name === name)

async function zoneRows(admin: Admin, fields: string[]) {
  const list = await admin.get<{ data: Record<string, unknown>[] }>(`/api/table/${enc(DT)}?fields=${enc(JSON.stringify(fields))}&limit_page_length=50`)
  return list.data
}

const columns = () => within(screen.getByRole('region', { name: 'Columns' }))
const pane = (name: string) => within(screen.getByRole('complementary', { name }))
/** Opens a column's pane from the Columns list, by its column name; the pane is named by the column's label. */
async function openColumn(column: string, label: string) {
  await userEvent.click(await screen.findByTestId(`column-open-${column}`, {}, W))
  await screen.findByRole('complementary', { name: label }, W)
  return pane(label)
}

test('the Columns list names each column, and its pane shows its label and column name', async ({ admin }) => {
  await seed(admin)
  await openSettings(admin)
  expect(await screen.findByTestId('column-open-glor', {}, W)).toHaveTextContent('Glor')
  expect(screen.getByTestId('column-open-pop')).toHaveTextContent('Pop')
  // The label is editable; the column name is stated beside it, not guessed at.
  const glor = await openColumn('glor', 'Glor')
  expect(glor.getByLabelText('Label')).toHaveValue('Glor')
  expect(glor.getByTestId('column-pane-name')).toHaveTextContent('glor')
})

test('a misspelled column is renamed and its rows come with it', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await openColumn('glor', 'Glor')
  await user.click(screen.getByTestId('ce-rename-glor'))
  const field = screen.getByTestId('ce-rename-input-glor')
  await user.clear(field)
  await user.type(field, 'floor')
  await user.click(screen.getByTestId('ce-rename-go-glor'))

  await waitFor(() => expect(screen.getByTestId('column-open-floor')).toBeInTheDocument(), W)
  expect(screen.queryByTestId('column-open-glor')).not.toBeInTheDocument()
  // The point of a rename rather than a new column: the data was already right.
  const rows = await zoneRows(admin, ['floor', 'pop'])
  expect(rows.map((r) => r.floor).sort()).toEqual(['Ground', 'Mezzanine'])
})

test('a rename that collides is refused in place, with the reason', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await openColumn('glor', 'Glor')
  await user.click(screen.getByTestId('ce-rename-glor'))
  const field = screen.getByTestId('ce-rename-input-glor')
  await user.clear(field)
  await user.type(field, 'pop')
  await user.click(screen.getByTestId('ce-rename-go-glor'))

  await waitFor(() => expect(screen.getByTestId('ce-rename-error-glor')).toHaveTextContent(/already has/))
  // And nothing moved.
  expect(screen.getByTestId('column-open-glor')).toBeInTheDocument()
  expect(screen.getByTestId('column-open-pop')).toBeInTheDocument()
})

test('a column is added, empty on the rows that already exist', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await user.click(await screen.findByTestId('add-column', {}, W))
  // The column name follows the label until the person claims it.
  await user.type(screen.getByTestId('add-column-label'), 'Aisle Code')
  expect(screen.getByTestId('add-column-name')).toHaveValue('aisle_code')
  await user.click(screen.getByTestId('add-column-go'))

  expect(await screen.findByRole('complementary', { name: 'Aisle Code' }, W)).toBeInTheDocument()
  expect(screen.getByTestId('column-open-aisle_code')).toBeInTheDocument()
  const rows = await zoneRows(admin, ['glor', 'aisle_code'])
  expect(rows).toHaveLength(2)
  expect(rows.every((r) => r.aisle_code === null || r.aisle_code === undefined)).toBe(true)
  expect(rows.map((r) => r.glor).sort()).toEqual(['Ground', 'Mezzanine'])
})

test('a name the server would reject is caught before the round trip', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await user.click(await screen.findByTestId('add-column', {}, W))
  const name = screen.getByTestId('add-column-name')
  await user.type(screen.getByTestId('add-column-label'), 'Glor')
  await waitFor(() => expect(screen.getByTestId('add-column-problem')).toHaveTextContent('already has glor'))
  expect(screen.getByTestId('add-column-go')).toBeDisabled()

  await user.clear(name)
  await user.type(name, 'created_at')
  await waitFor(() => expect(screen.getByTestId('add-column-problem')).toHaveTextContent('standard column'))

  await user.clear(name)
  await user.type(name, 'Not Snake')
  await waitFor(() => expect(screen.getByTestId('add-column-problem')).toHaveTextContent('snake_case'))

  await user.clear(name)
  await user.type(name, 'aisle')
  await waitFor(() => expect(screen.getByTestId('add-column-go')).toBeEnabled())
  // Nothing was sent while it was refused.
  expect((await zoneMeta(admin)).columns.map((c) => c.column_name)).toEqual(['glor', 'pop'])
})

test('a Choice column must carry its choices before it can be added', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await user.click(await screen.findByTestId('add-column', {}, W))
  await user.type(screen.getByTestId('add-column-label'), 'Stage')
  await user.selectOptions(screen.getByTestId('add-column-type'), 'Choice')
  await waitFor(() => expect(screen.getByTestId('add-column-problem')).toHaveTextContent('needs its choices'))
  await user.type(screen.getByTestId('add-column-target'), 'New\nDone')
  await user.click(screen.getByTestId('add-column-go'))
  await waitFor(() => expect(screen.getByTestId('column-open-stage')).toBeInTheDocument(), W)
})

test('a label is changed without touching the column or its data', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  const glor = await openColumn('glor', 'Glor')
  const label = glor.getByLabelText('Label')
  await user.clear(label)
  await user.type(label, '   ')
  await user.click(glor.getByRole('button', { name: 'Save' }))
  expect((await columnOf(admin, 'glor'))?.label).toBe('Glor')
  await user.clear(label)
  await user.type(label, 'Floor')
  await user.click(glor.getByRole('button', { name: 'Save' }))

  await screen.findByRole('complementary', { name: 'Floor' }, W)
  expect(await pane('Floor').findByTestId('column-pane-saved', {}, W)).toHaveTextContent('Saved')
  expect((await columnOf(admin, 'glor'))?.label).toBe('Floor')
  // The column name — and therefore every row — is untouched.
  expect((await zoneRows(admin, ['glor'])).map((r) => r.glor).sort()).toEqual(['Ground', 'Mezzanine'])
})

// #738 (list-columns-from-the-table, point 9): each column's In List tick is the Table's list for everyone, saved
// the moment it is ticked.
const inListTick = (label: string) => columns().getByRole('checkbox', { name: `In List: ${label}` })

test('each column has an In List tick showing whether it is in the list', async ({ admin }) => {
  await seed(admin)
  const def = await zoneMeta(admin)
  await admin.put(`/api/table_def/${enc(DT)}`, { ...def, columns: def.columns.map((c) => ({ ...c, in_list_view: c.column_name === 'glor' })) })
  await openSettings(admin)
  await screen.findByTestId('column-open-glor', {}, W)
  expect(inListTick('Glor')).toBeChecked()
  expect(inListTick('Pop')).not.toBeChecked()
})

test('unticking In List takes the column out of the list at once', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await screen.findByTestId('column-open-pop', {}, W)
  await user.click(inListTick('Pop'))
  await waitFor(async () => expect((await columnOf(admin, 'pop'))?.in_list_view).toBe(false), W)
  await waitFor(() => expect(inListTick('Pop')).not.toBeChecked())
})

test('an In List tick moves the moment it is clicked, before the save returns', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await openSettings(admin)
  await screen.findByTestId('column-open-pop', {}, W)
  await user.click(inListTick('Pop'))
  expect(inListTick('Pop')).not.toBeChecked()
  await waitFor(async () => expect((await columnOf(admin, 'pop'))?.in_list_view).toBe(false), W)
})

test("a column's pane has its choices, In List and Required, each saved as it is changed", async ({ admin }) => {
  await seed(admin, { columns: [{ column_name: 'glor', column_type: 'Data' }, { column_name: 'pop', column_type: 'Int' }, { column_name: 'stage', label: 'Stage', column_type: 'Choice', choices: 'New\nDone', in_list_view: true }] })
  const user = userEvent.setup()
  await openSettings(admin)
  const stage = await openColumn('stage', 'Stage')
  await user.type(stage.getByLabelText('Choices'), '\nLate')
  await user.click(stage.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await columnOf(admin, 'stage'))?.choices).toBe('New\nDone\nLate'), W)
  const tick = async (name: string) => {
    await waitFor(() => expect(stage.getByRole('checkbox', { name })).not.toHaveAttribute('aria-busy'), W)
    await user.click(stage.getByRole('checkbox', { name }))
  }
  await tick('In List')
  await waitFor(async () => expect(await columnOf(admin, 'stage')).toMatchObject({ in_list_view: false }), W)
  await tick('Required')
  await waitFor(async () => expect(await columnOf(admin, 'stage')).toMatchObject({ in_list_view: false, reqd: true }), W)
})

test('Remove Column is left with Escape, Cancel or a click outside it, and the column stays', async ({ admin }) => {
  await seed(admin)
  const user = userEvent.setup()
  await openSettings(admin)
  const glor = await openColumn('glor', 'Glor')
  const ask = async () => { await user.click(glor.getByTestId('remove-column')); return screen.getByTestId('remove-column-dialog') }
  const gone = () => expect(screen.queryByTestId('remove-column-dialog')).toBeNull()
  await ask()
  await user.keyboard('a{Escape}')
  gone()
  const dialog = await ask()
  await user.click(dialog)
  expect(dialog).toBeInTheDocument()
  await user.click(within(dialog).getByRole('button', { name: 'Cancel' }))
  gone()
  await user.click((await ask()).parentElement!)
  gone()
  // Escape closed the question, not the pane under it.
  expect(screen.getByRole('complementary', { name: 'Glor' })).toBeInTheDocument()
  expect(await columnOf(admin, 'glor')).toBeDefined()
})

test('a Table the system writes offers no Columns list', () => {
  expect(columnsModeOf({ name: 'Audit Copy', kind: 'table', system_written: true, columns: [] } as unknown as TableMeta)).toBeNull()
})

// #1024: the name people see for a Table's rows, chosen in a column's pane with Names Each Row.
const titleTick = (label: string) => pane(label).queryByRole('checkbox', { name: 'Names Each Row' })

test('Names Each Row is offered on each column that can be a title, ticked on the current one', async ({ admin }) => {
  await seed(admin, {
    title_column: 'glor',
    columns: [
      { column_name: 'glor', label: 'Glor', column_type: 'Data' },
      { column_name: 'pop', label: 'Pop', column_type: 'Int' },
      { column_name: 'open', label: 'Open', column_type: 'Check' },
      { column_name: 'opened_on', label: 'Opened on', column_type: 'Date' },
      { column_name: 'secret', label: 'Secret', column_type: 'Data', hidden: true },
      { column_name: 'zone', label: 'Zone', column_type: 'Reference', reference_table: 'Person' },
    ],
  })
  await openSettings(admin)
  await openColumn('glor', 'Glor')
  expect(titleTick('Glor')).toBeChecked()
  await openColumn('pop', 'Pop')
  expect(titleTick('Pop')).not.toBeChecked()
  for (const [column, label] of [['open', 'Open'], ['opened_on', 'Opened on'], ['secret', 'Secret'], ['zone', 'Zone']]) {
    await openColumn(column, label)
    expect(titleTick(label)).toBeNull()
  }
})

test('a title already stored is ticked, even on a column that could not be chosen now', async ({ admin }) => {
  await seed(admin, {
    title_column: 'secret',
    columns: [
      { column_name: 'glor', label: 'Glor', column_type: 'Data' },
      { column_name: 'pop', label: 'Pop', column_type: 'Int' },
      { column_name: 'secret', label: 'Secret', column_type: 'Data', hidden: true },
    ],
  })
  await openSettings(admin)
  await openColumn('secret', 'Secret')
  expect(titleTick('Secret')).toBeChecked()
})

test('choosing a title saves at once, naming only the title, and unticking it leaves the Table with none', async ({ admin }) => {
  await admin.post('/api/table_def', { name: DT, description: 'Kept', columns: [
    { column_name: 'glor', label: 'Glor', column_type: 'Data', in_list_view: true },
    { column_name: 'zone_name', label: 'Zone name', column_type: 'Data', in_list_view: true },
  ] })
  const user = userEvent.setup()
  await openSettings(admin)
  await openColumn('zone_name', 'Zone name')
  expect(titleTick('Zone name')).not.toBeChecked()

  await user.click(titleTick('Zone name')!)
  await waitFor(() => expect(titleTick('Zone name')).toBeChecked())
  await waitFor(async () => expect(await zoneMeta(admin)).toMatchObject({ title_column: 'zone_name', description: 'Kept' }), W)
  // A tick takes no click while its save is on its way.
  await waitFor(() => expect(titleTick('Zone name')).not.toHaveAttribute('aria-busy'), W)

  await user.click(titleTick('Zone name')!)
  await waitFor(() => expect(titleTick('Zone name')).not.toBeChecked())
  await waitFor(async () => expect((await zoneMeta(admin)).title_column).toBeNull(), W)
})

test('a refused title shows why, and the stored choice stays', async ({ admin }) => {
  await seed(admin, { title_column: 'glor' })
  const user = userEvent.setup()
  await openSettings(admin)
  await openColumn('pop', 'Pop')
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    init?.method === 'PUT' && String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).includes('table_def')
      ? Promise.resolve(Response.json({ error: { type: 'ValidationError', message: 'Not today' } }, { status: 417 }))
      : real(input, init))
  await user.click(titleTick('Pop')!)
  expect(await pane('Pop').findByTestId('column-pane-error')).toHaveTextContent('Not today')
  await waitFor(() => expect(titleTick('Pop')).not.toBeChecked())
  expect(pane('Pop').queryByTestId('column-pane-saved')).not.toBeInTheDocument()
  await openColumn('glor', 'Glor')
  expect(titleTick('Glor')).toBeChecked()
})

// Moved from e2e/column-editor.spec.ts (#1080): a column is edited from the Table's own list, by way of Table Settings.
test("the Table's list opens a column's pane on Table Settings", async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  const { router } = await renderApp(tableHref(DT), admin)
  await openListMenu('Table Settings', screen, W)
  await user.click(await screen.findByTestId('column-open-glor', {}, W))
  const glor = pane('Glor')
  expect(glor.getByTestId('column-pane-name')).toHaveTextContent('glor')
  expect(glor.getByRole('button', { name: 'Rename glor' })).toBeInTheDocument()
  expect((router.state as { location: { pathname: string } }).location.pathname).toBe(`${tableHref(DT)}/settings`)
})

// Moved from e2e/column-editor.spec.ts (#1080): a list of another Table, read once with the raw ids, shows the new
// title after moving within the app.
test("a title chosen here replaces the id in another Table's list already read", async ({ admin }) => {
  await admin.post('/api/table_def', { name: 'Ce Title Zone', id_pattern: 'field:zone_code', columns: [
    { column_name: 'zone_code', label: 'Zone code', column_type: 'Data', in_list_view: true },
    { column_name: 'zone_name', label: 'Zone name', column_type: 'Data', in_list_view: true },
  ] })
  await admin.post('/api/save_row', { table: 'Ce Title Zone', row: { zone_code: 'VLM', zone_name: 'Vellayambalam' } })
  await admin.post('/api/table_def', { name: 'Ce Title Store', columns: [
    { column_name: 'store_name', column_type: 'Data', in_list_view: true },
    { column_name: 'zone', column_type: 'Reference', reference_table: 'Ce Title Zone', in_list_view: true },
  ] })
  await admin.post('/api/save_row', { table: 'Ce Title Store', row: { store_name: 'East', zone: 'VLM' } })
  const user = userEvent.setup()
  const { router } = await renderApp(tableHref('Ce Title Store'), admin)
  await waitFor(() => expect(screen.getByTestId('cell-zone')).toHaveTextContent('VLM'), W)

  await router.navigate({ to: `${tableHref('Ce Title Zone')}/settings` })
  await openColumn('zone_name', 'Zone name')
  await user.click(titleTick('Zone name')!)
  await waitFor(async () => expect((await meta('Ce Title Zone')(admin)).title_column).toBe('zone_name'), W)
  await waitFor(() => expect(titleTick('Zone name')).toBeChecked())

  await router.navigate({ to: tableHref('Ce Title Store') })
  await waitFor(() => expect(screen.getByTestId('cell-zone')).toHaveTextContent('Vellayambalam'), W)
})

test('columns stored with no label are named by their column names, and a label typed for one can be saved', async ({ admin, db }) => {
  await seed(admin)
  await (db as Sql)`update column_def set label = null where parent = ${DT}`
  invalidateMeta()
  const user = userEvent.setup()
  await openSettings(admin)
  expect(await columns().findByRole('checkbox', { name: 'In List: glor' }, W)).toBeInTheDocument()
  const glor = await openColumn('glor', 'glor')
  const label = glor.getByLabelText('Label')
  expect(label).toHaveValue('glor')
  await user.clear(label)
  await user.type(label, 'Floor')
  expect(glor.getByRole('button', { name: 'Save' })).toBeEnabled()
})

describe('adding a column, at its edges', () => {
  async function openAdd(admin: Admin) {
    await openSettings(admin)
    await userEvent.click(await screen.findByTestId('add-column', {}, W))
  }

  test('a column named with no label is labelled by its name', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await openAdd(admin)
    await user.type(screen.getByTestId('add-column-name'), 'bay')
    await user.click(screen.getByTestId('add-column-go'))
    await waitFor(async () => expect((await columnOf(admin, 'bay'))?.label).toBe('bay'), W)
  })

  test('a name typed first stays when the label is typed after it', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await openAdd(admin)
    await user.type(screen.getByTestId('add-column-name'), 'bay_no')
    await user.type(screen.getByTestId('add-column-label'), 'Bay number')
    expect(screen.getByTestId('add-column-name')).toHaveValue('bay_no')
  })

  test('a link column asks for its target Table, then links to it', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await admin.post('/api/table_def', { name: 'Ce Aisle', columns: [{ column_name: 'code', column_type: 'Data' }] })
    await openAdd(admin)
    await user.type(screen.getByTestId('add-column-label'), 'Aisle')
    await user.selectOptions(screen.getByTestId('add-column-type'), 'Reference')
    expect(screen.getByText('Target Table')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByTestId('add-column-problem')).toHaveTextContent('A Reference column needs its target Table'))
    await user.type(screen.getByTestId('add-column-target'), 'Ce Aisle')
    await user.click(screen.getByTestId('add-column-go'))
    await waitFor(async () => expect((await columnOf(admin, 'aisle'))?.reference_table).toBe('Ce Aisle'), W)
  })

  test('a Sub-table column holds the rows of its target Table', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await admin.post('/api/table_def', { name: 'Ce Zone Line', kind: 'sub_table', columns: [{ column_name: 'item', column_type: 'Data' }] })
    await openAdd(admin)
    await user.type(screen.getByTestId('add-column-label'), 'Lines')
    await user.selectOptions(screen.getByTestId('add-column-type'), 'Sub-table')
    await user.type(screen.getByTestId('add-column-target'), 'Ce Zone Line')
    await user.click(screen.getByTestId('add-column-go'))
    await waitFor(async () => expect((await columnOf(admin, 'lines'))?.row_table).toBe('Ce Zone Line'), W)
  })

  test('a link to a row of any Table with no Tables named allows any Table', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await openAdd(admin)
    await user.type(screen.getByTestId('add-column-label'), 'Subject')
    await user.selectOptions(screen.getByTestId('add-column-type'), ANY_TABLE_LINK)
    await user.click(screen.getByTestId('add-column-go'))
    await waitFor(async () => expect(await columnOf(admin, 'subject')).toMatchObject({ table_column: 'subject_table', choices: null }), W)
  })
})

/** The network drops every request this says it should. */
function dropNetwork(lost: (url: string, init?: RequestInit) => boolean) {
  const bridge = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    return lost(url, init) ? Promise.reject(new TypeError('Failed to fetch')) : bridge(input, init)
  })
}
const isPut = (url: string, init?: RequestInit) => init?.method === 'PUT' && url.includes('/api/table_def/')

describe('when the network drops', () => {
  test('a rename says it could not rename', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await openSettings(admin)
    await openColumn('glor', 'Glor')
    await user.click(screen.getByTestId('ce-rename-glor'))
    await user.clear(screen.getByTestId('ce-rename-input-glor'))
    await user.type(screen.getByTestId('ce-rename-input-glor'), 'floor')
    dropNetwork((url) => url.includes('rename'))
    await user.click(screen.getByTestId('ce-rename-go-glor'))
    expect(await screen.findByTestId('ce-rename-error-glor')).toHaveTextContent('Could not rename')
  })

  test('a label change says it could not save', async ({ admin }) => {
    const user = userEvent.setup()
    await seed(admin)
    await openSettings(admin)
    const glor = await openColumn('glor', 'Glor')
    await user.clear(glor.getByLabelText('Label'))
    await user.type(glor.getByLabelText('Label'), 'Floor')
    dropNetwork(isPut)
    await user.click(glor.getByRole('button', { name: 'Save' }))
    expect(await glor.findByTestId('column-pane-error')).toHaveTextContent('Could not save')
  })

  test('a title choice says it could not save the title', async ({ admin }) => {
    await seed(admin, { title_column: 'glor' })
    const user = userEvent.setup()
    await openSettings(admin)
    const pop = await openColumn('pop', 'Pop')
    dropNetwork(isPut)
    await user.click(titleTick('Pop')!)
    expect(await pop.findByTestId('column-pane-error')).toHaveTextContent('Could not save the title')
  })
})
