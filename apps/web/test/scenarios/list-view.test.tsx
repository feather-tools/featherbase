// list-view's scenarios, as a person reads them on screen (#1070). Each test
// is one fenced scenario of the effective spec
// (openspec/specs/list-view/spec.md and the issue-910-relational-navigation
// change's delta), step by step, rendered in jsdom against the real
// in-process server.
//
// "The user" and "a colleague" are people who may read the table and are not
// System Managers, unless a scenario makes the user a System Manager. Signing
// in again is a fresh page with nothing kept in the browser: only what the
// server remembers comes back.
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import { tableHref } from 'shared'
import { grantRole, patchDoc } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp, onScreen, byTestId } from '../pg-test'
import { SITE, listColumns, readerRoles, seedOrganisation } from '../organisation-fixture'
import { openColumns } from '../list-menus'
import { bothInstalled, removeRulePackages, shopStore } from 'server/test/package-rules-world'

configure({ asyncUtilTimeout: 10_000 })

type Client = Parameters<typeof renderApp>[1]
type View = Awaited<ReturnType<typeof renderApp>>
type CreateUser = (o: { email?: string; roles?: string[] }) => Promise<Client>
const scenario = scenarioFor(test, 'list-view')
const enc = encodeURIComponent

// ---- Section Mapping (#738): ten columns, two rows; values are made up ----

const SECTION_MAPPING = ['Section', 'MCH', 'Floor', 'Zone', 'Rack', 'Owner', 'Category', 'Remarks', 'Updated By', 'Notes']
const COLUMN_NAMES: Record<string, string> = {
  Section: 'section', MCH: 'mch', Floor: 'floor', Zone: 'zone', Rack: 'rack', Owner: 'owner',
  Category: 'category', Remarks: 'remarks', 'Updated By': 'updated_by_1', Notes: 'notes',
}
const SM_ROWS = [
  ['Sarees', 'MCH-101', 'Ground', 'A', 'R1', 'Team North', 'Apparel', 'Check stock weekly', 'Admin', 'Seasonal'],
  ['Kids Wear', 'MCH-202', 'First', 'B', 'R2', 'Team South', 'Apparel', 'Near the lift', 'Admin', 'Year round'],
]
const SM_IDS = ['SM-1', 'SM-2']
/** The list columns a new Section Mapping starts with: its first seven. */
const DEFAULT_LIST = SECTION_MAPPING.slice(0, 7)

type Given = { table: string; listColumns: string[]; tableColumns: string[]; rowIds: string[]; user: Client; colleague: Client }

/** Creates the table, lets a reader role read it, and makes "the user" and "a colleague" its readers. */
async function givenTable(admin: Client, createUser: CreateUser, def: { name: string; columns: { label: string; in_list_view: boolean; [k: string]: unknown }[] },
  rows: Record<string, unknown>[]): Promise<Given> {
  await admin.post('/api/table_def', { id_pattern: 'prompt', ...def })
  for (const row of rows) await admin.post(`/api/table/${enc(def.name)}`, row)
  const role = `${def.name} Reader`
  await grantRole(admin, { role, table: def.name, can_read: true })
  return {
    table: def.name,
    tableColumns: def.columns.map((c) => c.label),
    listColumns: def.columns.filter((c) => c.in_list_view).map((c) => c.label),
    rowIds: rows.map((r) => String(r.row_id)),
    user: await createUser({ email: 'the.user@example.com', roles: [role] }),
    colleague: await createUser({ email: 'a.colleague@example.com', roles: [role] }),
  }
}

function sectionMapping(admin: Client, createUser: CreateUser, list: string[], name = 'Section Mapping') {
  return givenTable(admin, createUser, {
    name,
    columns: SECTION_MAPPING.map((label) => ({ column_name: COLUMN_NAMES[label]!, label, column_type: 'Data', in_list_view: list.includes(label) })),
  }, SM_ROWS.map((r, n) => ({ row_id: SM_IDS[n], ...Object.fromEntries(SECTION_MAPPING.map((label, i) => [COLUMN_NAMES[label], r[i]])) })))
}

function shelfCheck(admin: Client, createUser: CreateUser) {
  return givenTable(admin, createUser, {
    name: 'Shelf Check',
    columns: ['Shelf', 'Aisle', 'Checked On', 'Note'].map((label) => ({
      column_name: label.toLowerCase().replace(/ /g, '_'), label, column_type: 'Data', in_list_view: false,
    })),
  }, [
    { row_id: 'SC-1', shelf: 'S1', aisle: 'A', checked_on: 'Monday', note: 'Tidy' },
    { row_id: 'SC-2', shelf: 'S2', aisle: 'B', checked_on: 'Tuesday', note: 'Restock' },
  ])
}

// ---- the list on screen ----

const listRows = () => [...screen.getByTestId('list-rows').querySelectorAll('tr')]
const rowTexts = () => listRows().map((r) => r.textContent ?? '')
const headerCells = () => [...screen.getByTestId('list-view').querySelectorAll('thead [data-testid^="col-"]')]
  .map((el) => ({ id: el.getAttribute('data-testid')!, text: el.textContent ?? '' }))
/** Every column header the list shows, Row ID included, in order. */
const allColumnLabels = () => headerCells().map((c) => c.text.replace(/[↑↓]/g, '').trim())
/** The labels of the columns the list shows after Row ID. */
const columnLabels = () => headerCells().filter((c) => c.id !== 'col-row_id').map((c) => c.text.replace(/[↑↓]/g, '').trim())
const columnValues = (name: string) => listRows().map((r) => (r.querySelector(`[data-testid="cell-${name}"]`)?.textContent ?? '').trim())
/** The names leading each row: its first linked cell. */
const leadingLinks = () => listRows().flatMap((r) => [...r.querySelectorAll('td a')].map((a) => (a.textContent ?? '').trim()))

// A list ignores a change to its arrangement made before the person's saved
// arrangement has arrived (list-settings.test.tsx), so a step waits for that
// read before changing anything, as a person would wait for the list.
const settingsReads = new Map<string, number>()
beforeEach(() => {
  settingsReads.clear()
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const res = await real(input, init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : (input as Request).url
    const at = url.indexOf('/api/user_settings/')
    if (at >= 0 && (!init?.method || init.method === 'GET')) {
      const key = decodeURIComponent(url.slice(at + '/api/user_settings/'.length).split('?')[0]!)
      settingsReads.set(key, (settingsReads.get(key) ?? 0) + 1)
    }
    return res
  })
})
afterEach(() => vi.restoreAllMocks())

/** The list of `table` as `as` sees it now, opened afresh, once its saved arrangement has arrived. */
async function openList(as: Client, table: string, search = '') {
  cleanup()
  const reads = settingsReads.get(table) ?? 0
  const view = await renderApp(`${tableHref(table)}${search}`, as)
  await screen.findByTestId('list-view')
  await waitFor(() => expect(headerCells().length).toBeGreaterThan(0))
  await waitFor(() => expect(settingsReads.get(table) ?? 0).toBeGreaterThan(reads))
  // #1282 A4: a change before the person's saved settings arrive is not kept, so wait for them.
  await waitFor(() => expect(screen.getByTestId('list-view')).toHaveAttribute('data-settings', 'loaded'))
  await new Promise((resolve) => setTimeout(resolve, 0))
  return view
}

/** Signs in again: a fresh page, nothing kept in the browser, only what the server remembers. */
function signInAfresh() {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
}

const settingsOf = async (as: Client, table: string) =>
  (await as.get<{ settings: { hiddenCols?: string[]; shownCols?: string[]; sort?: { field: string; dir: string } | null; compact?: boolean } | null }>(
    `/api/user_settings/${enc(table)}`)).settings ?? {}

async function openMenu() {
  await openColumns()
  return screen.getByTestId('list-columns-popup')
}
/** The "Show columns" menu, opened, for the Session DSL. */
const inMenu = async (fn: Parameters<ReturnType<typeof onScreen>['within']>[1]) => {
  await openMenu()
  return onScreen().within(byTestId('list-columns-popup'), fn)
}

/**
 * Ticks or unticks a column in "Show columns" and waits until the person's
 * view is saved with it. A click before the saved view has arrived is
 * ignored (list-settings.test.tsx), so it is clicked again until it holds.
 */
async function switchColumn(as: Client, table: string, label: string, on: boolean) {
  const name = COLUMN_NAMES[label] ?? label.toLowerCase().replace(/ /g, '_')
  await inMenu((menu) => on ? menu.check(label) : menu.uncheck(label))
  await waitFor(async () => {
    const saved = await settingsOf(as, table)
    if (on) expect(columnLabels()).toContain(label)
    else expect(columnLabels()).not.toContain(label)
    expect(on ? saved.shownCols ?? [] : saved.hiddenCols ?? []).toContain(name)
  })
}

/** Unticks every column the menu lets the person untick, each saved. */
async function switchOffEverything(as: Client, table: string) {
  // Every box the menu offers, read whole: the DSL reads text, not lists.
  const menu = await openMenu()
  const labels = within(menu).getAllByRole('checkbox')
    .filter((box) => (box as HTMLInputElement).checked && !(box as HTMLInputElement).disabled)
    .map((box) => (box.closest('label')?.textContent ?? '').trim())
  for (const [n, label] of labels.entries()) {
    await inMenu((m) => m.uncheck(label))
    await waitFor(async () => {
      expect(columnLabels()).not.toContain(label)
      expect((await settingsOf(as, table)).hiddenCols ?? []).toHaveLength(n + 1)
    })
  }
}

/**
 * "Make this the default for everyone", waiting until the Table's list
 * columns are saved and the System Manager's own view, now the default, is
 * saved empty: that last save is the page's, and must land before anyone
 * else signs in on it.
 */
/** #1282 A4: the System Manager makes their whole view the Table's default from the View menu and confirms it; the
 *  default then shows each wanted column (Table's list columns, switched on and off by the default) or not. */
async function makeDefaultForEveryone(admin: Client, table: string, want: Record<string, boolean>) {
  const view = screen.getByRole('button', { name: /^Views$/ })
  if (view.getAttribute('aria-expanded') !== 'true') fireEvent.click(view)
  fireEvent.click(await screen.findByTestId('make-table-default'))
  fireEvent.click(await screen.findByTestId('table-default-confirm'))
  await waitFor(async () => {
    const meta = await admin.get<{ columns: { column_name: string; label?: string; in_list_view?: boolean }[] }>(`/api/table/${enc(table)}:meta`)
    const { default: saved } = await admin.get<{ default: { settings: { shownCols?: string[]; hiddenCols?: string[] } } | null }>(`/api/table_view_default/${enc(table)}`)
    for (const [label, listed] of Object.entries(want)) {
      const col = meta.columns.find((c) => c.label === label)!
      const shown = !saved?.settings.hiddenCols?.includes(col.column_name) && (Boolean(col.in_list_view) || Boolean(saved?.settings.shownCols?.includes(col.column_name)))
      expect(shown, label).toBe(listed)
    }
  })
}

// ---- Customers and their orders (#792/#793): customers titled by their name ----

const CUSTOMERS = 'Pick Customer'
const ORDERS = 'Pick Order'
const ORDERS_OF: Record<string, string[]> = { 'Globex Ltd': ['Widgets', 'Sprockets'], Initech: ['Gears'] }
const CUSTOMER_IDS: Record<string, string> = { 'Globex Ltd': 'cust-1', Initech: 'cust-2' }

async function ordersFromCustomers(admin: Client) {
  await admin.post('/api/table_def', {
    name: CUSTOMERS, id_pattern: 'prompt', title_column: 'customer_name',
    columns: [{ column_name: 'customer_name', label: 'Customer Name', column_type: 'Data', in_list_view: true }],
  })
  for (const [row_id, customer_name] of [['cust-1', 'Globex Ltd'], ['cust-2', 'Initech']])
    await admin.post(`/api/table/${enc(CUSTOMERS)}`, { row_id, customer_name })
  await admin.post('/api/table_def', {
    name: ORDERS, id_pattern: 'PKO-.###',
    columns: [
      { column_name: 'item', label: 'Item', column_type: 'Data', in_list_view: true },
      { column_name: 'customer', label: 'Customer', column_type: 'Reference', reference_table: CUSTOMERS, in_list_view: true },
    ],
  })
  for (const [item, customer] of [['Widgets', 'cust-1'], ['Sprockets', 'cust-1'], ['Gears', 'cust-2']])
    await admin.post(`/api/table/${enc(ORDERS)}`, { item, customer })
}

const customerFilter = (customer: string) => `?filters=${enc(JSON.stringify([['customer', '=', CUSTOMER_IDS[customer] ?? customer]]))}`

async function ordersShown(items: string[]) {
  await waitFor(() => expect(columnValues('item').sort()).toEqual([...items].sort()))
}

/** The orders list's line whose Item is `item`. */
const orderRow = (item: string) => listRows().find((r) => r.querySelector('[data-testid="cell-item"]')?.textContent?.includes(item))!

async function typeIntoQuickFilter(admin: Client, text: string) {
  await openList(admin, ORDERS)
  await ordersShown(['Widgets', 'Sprockets', 'Gears'])
  const filter = screen.getByTestId('std-filter-customer')
  fireEvent.focus(filter)
  fireEvent.change(filter, { target: { value: text } })
  const options = await screen.findByTestId('link-options-customer')
  // The search runs a moment after typing; wait for its answer.
  await waitFor(() => expect(within(options).queryAllByTestId('link-option').length).toBeGreaterThan(0))
  return options
}
const offered = (options: HTMLElement) => within(options).queryAllByTestId('link-option').map((o) => (o.textContent ?? '').trim())

async function ledByNames(first: string, second: string) {
  await waitFor(() => {
    expect(headerCells()[0]?.id).toBeTruthy()
    expect(headerCells()[0]!.id).not.toBe('col-row_id')
    expect(leadingLinks()).toEqual(expect.arrayContaining([first, second]))
  })
  for (const id of ['cust-1', 'cust-2']) expect(rowTexts().some((t) => t.includes(id)), `a row still shows the row ID ${id}`).toBe(false)
}

async function namelessCustomer(admin: Client, rowId: string, item: string) {
  await admin.post(`/api/table/${enc(CUSTOMERS)}`, { row_id: rowId, customer_name: '' })
  await admin.post(`/api/table/${enc(ORDERS)}`, { item, customer: rowId })
}

// ---- the sites (#910): compact and tree layouts ----

/** A list layout: "Table" and "Compact" in its group, and the list header's "Tree of all" (#910 checklist 19).
 *  Found by role and name, so its aria-pressed is read raw: the DSL's attribute verbs need a selector. */
const layout = (name: 'Compact' | 'Tree') => {
  // #1623: both sit in the Views menu.
  if (!screen.queryByRole('group', { name: 'Views' })) fireEvent.click(screen.getByRole('button', { name: 'Views' }))
  return name === 'Tree'
    ? screen.getByRole('button', { name: 'Tree Of All' })
    // #1259: density is one Compact Rows button; "Table" names a list's view.
    : screen.getByRole('button', { name: 'Compact Rows' })
}
const columnHeaders = () => within(screen.getByRole('main')).getAllByRole('columnheader').map((h) => (h.textContent ?? '').replace(/[↑↓]/g, '').trim())

describe('list-view', () => {
  scenario('Return after hiding a column', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('the user has hidden a column and sorted the list of a table', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(given.user, given.table)
      await switchColumn(given.user, given.table, 'Floor', false)
      // Clicking a header sorts ascending first, then descending.
      await waitFor(async () => {
        const header = screen.getByTestId('col-section')
        if (!header.textContent?.includes('↓')) fireEvent.click(header)
        expect((await settingsOf(given.user, given.table)).sort).toEqual({ field: 'section', dir: 'desc' })
      })
    })
    await step("the user later reopens the same table's list", async () => {
      cleanup()
      await renderApp('/featherbase/admin', given.user)
      await openList(given.user, given.table)
    })
    await step('the column is still hidden', () => waitFor(() => {
      expect(columnLabels()).toContain('Section')
      expect(columnLabels()).not.toContain('Floor')
    }))
    await step('the list is still sorted the way they left it', async () => {
      await onScreen().within(byTestId('col-section'), (el) => el.assertText('↓'))
      const values = await waitFor(() => {
        const v = columnValues('section')
        expect(v).toHaveLength(2)
        return v
      })
      expect(new Set(values).size).toBeGreaterThan(1)
      expect(values).toEqual([...values].sort((a, b) => b.localeCompare(a)))
    })
  })

  scenario('Remarks is still there next time', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('the user has switched on Remarks in the list of "Section Mapping"', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(given.user, given.table)
      await switchColumn(given.user, given.table, 'Remarks', true)
    })
    await step('the user signs out, signs back in and reopens that list', async () => {
      signInAfresh()
      await openList(given.user, given.table)
    })
    await step('Remarks still shows', () => waitFor(() => expect(columnLabels()).toContain('Remarks')))
  })

  scenario('The customers list leads with their names', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the user opens the customers list', () => openList(admin, CUSTOMERS))
    await step('the user sees the list led by "Globex Ltd" and "Initech", without their row IDs', () => ledByNames('Globex Ltd', 'Initech'))
  })

  scenario('Section Mapping shows its seven list columns', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('the table "Section Mapping" whose list columns are Section, MCH, Floor, Zone, Rack, Owner and Category', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, ['Section', 'MCH', 'Floor', 'Zone', 'Rack', 'Owner', 'Category'])
    })
    await step('the user opens its list', () => openList(given.user, given.table))
    await step('the user sees the row ID and those seven columns', async () => {
      expect(given.listColumns).toHaveLength(7)
      await waitFor(() => expect(allColumnLabels()).toEqual(['Row ID', ...given.listColumns]))
    })
    await step("Remarks shows only on a row's form", async () => {
      expect(columnLabels()).not.toContain('Remarks')
      fireEvent.click(await waitFor(() => {
        const link = listRows()[0]?.querySelector('a')
        if (!link) throw new Error('the first row has no link yet')
        return link
      }))
      const form = await screen.findByTestId('form-view')
      expect(await within(form).findByLabelText('Remarks', { exact: true })).toBeInTheDocument()
    })
  })

  scenario('A table with no list columns shows its first two', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('a table with no list columns', async () => {
      given = await shelfCheck(admin, createUser as CreateUser)
    })
    await step('the user opens its list', () => openList(given.user, given.table))
    await step("the user sees the row ID and the table's first two columns", () =>
      waitFor(() => expect(allColumnLabels()).toEqual(['Row ID', ...given.tableColumns.slice(0, 2)])))
  })

  scenario('Remarks shows only for me', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('the table "Section Mapping" with Remarks not in its list', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST.filter((c) => c !== 'Remarks'))
      expect(given.listColumns).not.toContain('Remarks')
    })
    await step('the user switches on Remarks', async () => {
      await openList(given.user, given.table)
      await switchColumn(given.user, given.table, 'Remarks', true)
    })
    await step("the user's list shows Remarks", () => expect(columnLabels()).toContain('Remarks'))
    await step('a colleague\'s list of "Section Mapping" does not show Remarks', async () => {
      await openList(given.colleague, 'Section Mapping')
      await waitFor(() => expect(columnLabels()).toContain('Section'))
      expect(columnLabels()).not.toContain('Remarks')
    })
  })

  scenario('Every column off leaves the row ID', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('the list of "Section Mapping"', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST, 'Section Mapping')
      await openList(given.user, given.table)
    })
    await step('the user switches off every column', () => switchOffEverything(given.user, given.table))
    await step("the user's list still shows each row's ID", () =>
      waitFor(() => { for (const id of given.rowIds) expect(rowTexts().some((t) => t.includes(id)), `a row shows ${id}`).toBe(true) }))
  })

  scenario("Every column off leaves each customer's name", async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the user switches off every column of the customers list', async () => {
      await openList(admin, CUSTOMERS)
      await switchOffEverything(admin, CUSTOMERS)
    })
    await step('the user sees the list led by "Globex Ltd" and "Initech", without their row IDs', () => ledByNames('Globex Ltd', 'Initech'))
  })

  scenario('My view becomes the default', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('a System Manager has switched on Remarks in the list of "Section Mapping"', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(admin, given.table)
      await switchColumn(admin, given.table, 'Remarks', true)
    })
    await step('a colleague has never changed their own view of it', async () =>
      expect(await settingsOf(given.colleague, given.table)).toEqual({}))
    await step('the System Manager makes their view the default for everyone', () =>
      makeDefaultForEveryone(admin, given.table, { Remarks: true }))
    await step("the colleague's list shows Remarks", async () => {
      await openList(given.colleague, given.table)
      await waitFor(() => expect(columnLabels()).toContain('Remarks'))
    })
  })

  scenario("A colleague's own choices hold", async ({ admin, createUser }, step) => {
    let given!: Given
    await step('a colleague has switched off Floor and switched on Notes in the list of "Section Mapping"', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(given.colleague, given.table)
      await switchColumn(given.colleague, given.table, 'Floor', false)
      await switchColumn(given.colleague, given.table, 'Notes', true)
    })
    await step('a System Manager makes a default that includes Floor and leaves out Notes', async () => {
      await openList(admin, given.table)
      await waitFor(() => expect(columnLabels()).toContain('Floor'))
      expect(columnLabels()).not.toContain('Notes')
      await makeDefaultForEveryone(admin, given.table, { Floor: true, Notes: false })
    })
    await step("the colleague's list still shows Notes", async () => {
      await openList(given.colleague, given.table)
      await waitFor(() => expect(columnLabels()).toContain('Notes'))
    })
    await step("the colleague's list still does not show Floor", () => expect(columnLabels()).not.toContain('Floor'))
  })

  // #1282 A4: the Table's default is the System Manager's whole view.
  const sections = () => columnValues('section')
  const compactOn = () => layout('Compact').getAttribute('aria-pressed') === 'true'
  const putSettings = (as: Client, table: string, settings: unknown) =>
    as.fetch(`/api/user_settings/${enc(table)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings) })
  const tableDefault = async (as: Client, table: string) =>
    (await as.get<{ default: { settings: Record<string, unknown> } | null }>(`/api/table_view_default/${enc(table)}`)).default

  scenario('The default carries the layout, sort and compact rows', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('a System Manager has sorted the list of "Section Mapping" by Floor and switched on Compact Rows', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(admin, given.table)
      // The rows show once the person's saved settings are here; a click before then is not kept.
      await waitFor(() => expect(sections().length).toBe(2))
      fireEvent.click(screen.getByTestId('col-floor'))
      await waitFor(() => expect(sections()).toEqual(['Kids Wear', 'Sarees']))
      fireEvent.click(layout('Compact'))
      await waitFor(async () => expect(await settingsOf(admin, given.table)).toMatchObject({ sort: { field: 'floor', dir: 'asc' }, compact: true }))
    })
    await step('a colleague has never changed their own view of it', async () =>
      expect(await settingsOf(given.colleague, given.table)).toEqual({}))
    await step('the System Manager makes their view the default for everyone', () => makeDefaultForEveryone(admin, given.table, {}))
    await step("the colleague's list is sorted by Floor with compact rows", async () => {
      await openList(given.colleague, given.table)
      await waitFor(() => expect(sections()).toEqual(['Kids Wear', 'Sarees']))
      expect(compactOn()).toBe(true)
    })
  })

  scenario('Undo puts the previous default back', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('a System Manager has made their view the default for "Section Mapping"', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(admin, given.table)
      await waitFor(() => expect(sections().length).toBe(2))
      fireEvent.click(layout('Compact'))
      await makeDefaultForEveryone(admin, given.table, {})
      expect((await tableDefault(admin, given.table))?.settings).toMatchObject({ compact: true })
    })
    await step("they undo it while it is still the Table's default", async () => {
      fireEvent.click(await screen.findByTestId('table-default-undo'))
      await waitFor(async () => expect(await tableDefault(admin, given.table)).toBeNull())
    })
    await step('a colleague who never changed their view sees the previous default again', async () => {
      await openList(given.colleague, given.table)
      await waitFor(() => expect(sections().length).toBe(2))
      expect(compactOn()).toBe(false)
    })
  })

  scenario('Only a System Manager sets a default', async ({ admin, createUser }, step) => {
    let given!: Given
    await step("someone who is not a System Manager tries to make their view a Table's default", async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await openList(given.user, given.table)
      fireEvent.click(screen.getByRole('button', { name: /^Views$/ }))
      expect(screen.queryByTestId('make-table-default')).toBeNull()
      const tried = await given.user.fetch(`/api/table_view_default/${enc(given.table)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settings: { compact: true } }) })
      expect(tried.status).toBe(403)
    })
    await step("it is refused and the Table's default is as it was", async () => expect(await tableDefault(admin, given.table)).toBeNull())
  })

  scenario("Reset to the Table's default", async ({ admin, createUser }, step) => {
    let given!: Given
    await step('a Table has a default sorted by Floor and a colleague sorted it by Name', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await admin.fetch(`/api/table_view_default/${enc(given.table)}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settings: { sort: { field: 'floor', dir: 'asc' } } }) })
      for (const who of [given.colleague, given.user]) await putSettings(who, given.table, { sort: { field: 'section', dir: 'desc' } })
      await openList(given.colleague, given.table)
      await waitFor(() => expect(sections()).toEqual(['Sarees', 'Kids Wear']))
    })
    await step("the colleague resets to the Table's default", () => {
      fireEvent.click(screen.getByRole('button', { name: /^Views$/ }))
      fireEvent.click(screen.getByTestId('reset-table-default'))
    })
    await step('their list is sorted by Floor', () => waitFor(() => expect(sections()).toEqual(['Kids Wear', 'Sarees'])))
    await step("another colleague's own sort is unchanged", async () =>
      expect((await settingsOf(given.user, given.table)).sort).toEqual({ field: 'section', dir: 'desc' }))
  })

  scenario('Retired rows still show next time', async ({ admin, createUser }, step) => {
    let given!: Given
    await step('the user chose All under Status in the list of "Section Mapping"', async () => {
      given = await sectionMapping(admin, createUser as CreateUser, DEFAULT_LIST)
      await admin.post(`/api/table/${enc(given.table)}/SM-2:retire`, { reason: 'Moved upstairs' })
      await openList(given.user, given.table)
      await waitFor(() => expect(sections()).toEqual(['Sarees']))
      fireEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All' }))
      await waitFor(async () => expect((await given.user.get<{ settings: { status?: string } }>(`/api/user_settings/${enc(given.table)}`)).settings.status).toBe('all'))
    })
    await step('the user reopens that list', () => openList(given.user, given.table))
    await step('retired rows show and Status reads All', async () => {
      await waitFor(() => expect(sections()).toEqual(expect.arrayContaining(['Sarees', 'Kids Wear'])))
      expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    })
  })

  scenario("Only Globex Ltd's orders show", async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step(`the user types "Glo" into the orders list's quick customer filter and picks "Globex Ltd"`, async () => {
      const options = await typeIntoQuickFilter(admin, 'Glo')
      fireEvent.mouseDown(within(options).getAllByTestId('link-option').find((o) => o.textContent?.includes('Globex Ltd'))!)
    })
    await step('the user sees only the orders from "Globex Ltd"', () => ordersShown(ORDERS_OF['Globex Ltd']!))
  })

  scenario('The customer filter offers no new customer', async ({ admin }, step) => {
    let options!: HTMLElement
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step(`the user types "Glo" into the orders list's quick customer filter`, async () => {
      options = await typeIntoQuickFilter(admin, 'Glo')
    })
    await step('the user is offered "Globex Ltd" and no way to create a customer', () => {
      expect(offered(options)).toEqual(['Globex Ltd'])
      expect(within(options).queryByTestId('link-create-new')).not.toBeInTheDocument()
    })
  })

  scenario('The customer filter reads "Globex Ltd"', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the user opens a link to the orders list filtered to the customer "Globex Ltd"', () =>
      openList(admin, ORDERS, customerFilter('Globex Ltd')))
    await step('the user sees the quick customer filter reading "Globex Ltd"', () =>
      onScreen().assertValue('Customer', 'Globex Ltd'))
    // #1289: the box shows its filter, so no chip shows it a second time.
    await step('no filter chip repeats it', () => expect(screen.queryAllByTestId('filter-chip')).toHaveLength(0))
  })

  scenario('The filter in use names Globex Ltd', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    // #1289: an equal-to filter shows in the Customer box; one with no box of its own is a chip.
    await step('the user opens a link to the orders list that leaves out the customer "Globex Ltd"', () =>
      openList(admin, ORDERS, `?filters=${enc(JSON.stringify([['customer', '!=', CUSTOMER_IDS['Globex Ltd']]]))}`))
    await step('the user sees the filter in use reading "Customer != Globex Ltd"', () =>
      waitFor(() => expect((screen.getAllByTestId('filter-chip')[0]!.textContent ?? '').replace('✕', '').trim()).toBe('Customer != Globex Ltd')))
  })

  scenario('The recent filter names Globex Ltd', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the orders list filtered to the customer "Globex Ltd"', async () => {
      await openList(admin, ORDERS, customerFilter('Globex Ltd'))
      await ordersShown(ORDERS_OF['Globex Ltd']!)
    })
    await step('the user comes back to the whole orders list', async () => {
      await openList(admin, ORDERS)
      await ordersShown(['Widgets', 'Sprockets', 'Gears'])
    })
    await step('the user sees a recent filter reading "Customer: Globex Ltd"', () =>
      waitFor(() => expect(screen.getAllByTestId('recent-strip-view').map((v) => (v.textContent ?? '').trim())).toContain('Customer: Globex Ltd')))
  })

  scenario("Both customers' orders show again", async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the orders list filtered to the customer "Globex Ltd"', async () => {
      await openList(admin, ORDERS, customerFilter('Globex Ltd'))
      await ordersShown(ORDERS_OF['Globex Ltd']!)
    })
    await step('the user clears the quick customer filter', async () =>
      fireEvent.click(await screen.findByRole('button', { name: /clear the customer filter/i })))
    await step('the user sees the orders from both "Globex Ltd" and "Initech"', () =>
      ordersShown([...ORDERS_OF['Globex Ltd']!, ...ORDERS_OF.Initech!]))
  })

  scenario('The filter in use names the Item column', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the user opens a link to the orders list filtered to the item "Widgets"', () =>
      openList(admin, ORDERS, `?filters=${enc(JSON.stringify([['item', '=', 'Widgets']]))}`))
    await step('the user sees the filter in use reading "Item: Widgets"', () =>
      waitFor(() => expect((screen.getAllByTestId('filter-chip')[0]!.textContent ?? '').replace('✕', '').trim()).toBe('Item: Widgets')))
  })

  scenario('The Widgets order\'s customer reads "Globex Ltd"', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the user opens the orders list', () => openList(admin, ORDERS))
    await step('the user sees the customer of the order "Widgets" as "Globex Ltd · cust-1"', () =>
      waitFor(() => expect((orderRow('Widgets').querySelector('[data-testid="cell-customer"]')?.textContent ?? '').trim()).toBe('Globex Ltd · cust-1')))
  })

  scenario('Globex Ltd opens from an order', async ({ admin }, step) => {
    let view!: View
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('the user opens the orders list and clicks the customer of the order "Widgets"', async () => {
      view = await openList(admin, ORDERS)
      const link = await waitFor(() => {
        const a = orderRow('Widgets')?.querySelector<HTMLElement>('[data-testid="cell-customer"] a')
        if (!a) throw new Error("the Widgets order's customer is no link yet")
        return a
      })
      fireEvent.click(link)
    })
    await step('the user sees the customer "Globex Ltd" in the drill pane beside the orders list', async () => {
      await screen.findByRole('complementary', { name: /^Globex Ltd( · .+)?$/ })
      expect((view.router.state as { location: { pathname: string } }).location.pathname).toBe(tableHref(ORDERS))
    })
  })

  scenario('A nameless customer is listed by its id', async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('a customer "cust-3" with no name, with the order "Bolts"', () => namelessCustomer(admin, 'cust-3', 'Bolts'))
    await step('the user opens the customers list', () => openList(admin, CUSTOMERS))
    await step('the user sees the customer "cust-3" listed by its id', async () => {
      expect(headerCells()[0]?.id).not.toBe('col-row_id')
      await waitFor(() => expect(leadingLinks().some((t) => t.includes('cust-3'))).toBe(true))
      expect(leadingLinks()).not.toContain('')
    })
  })

  scenario("A nameless customer's order reads its id", async ({ admin }, step) => {
    await step('the user is a System Manager', () => {})
    await step('orders from the customers "Globex Ltd" and "Initech"', () => ordersFromCustomers(admin))
    await step('a customer "cust-3" with no name, with the order "Bolts"', () => namelessCustomer(admin, 'cust-3', 'Bolts'))
    await step('the user opens the orders list', () => openList(admin, ORDERS))
    await step('the user sees the customer of the order "Bolts" read by its id "cust-3"', () =>
      waitFor(() => expect(orderRow('Bolts').querySelector('[data-testid="cell-customer"]')?.textContent ?? '').toContain('cust-3')))
  })

  scenario('The sites list stays compact', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the user switched the list of sites to its compact layout', async () => {
      await seedOrganisation(admin)
      user = await (createUser as CreateUser)({ email: 'compact@example.com', roles: await readerRoles(admin) })
      await openList(user, SITE)
      fireEvent.click(layout('Compact'))
      await waitFor(async () => expect((await settingsOf(user, SITE)).compact).toBe(true))
    })
    await step('the user signs in again and opens the list of sites', async () => {
      signInAfresh()
      await openList(user, SITE)
    })
    // #1348: Compact Rows is a row height and keeps every column (list-view, "A list's rows are Comfortable or Compact").
    await step('Enchakkal shows in Compact Rows with every column', async () => {
      await waitFor(() => expect(layout('Compact')).toHaveAttribute('aria-pressed', 'true'))
      await waitFor(() => expect(within(screen.getByRole('main')).getAllByText('Enchakkal', { exact: true })[0]).toBeVisible())
      await waitFor(() => { for (const label of listColumns(SITE)) expect(columnHeaders()).toContain(label) })
    })
    await step('the list of plants still shows all its columns', async () => {
      await openList(user, 'Plant')
      expect(layout('Compact')).not.toHaveAttribute('aria-pressed', 'true')
      await waitFor(() => { for (const label of listColumns('Plant')) expect(columnHeaders()).toContain(label) })
    })
  })

  scenario('Every site, folded', async ({ admin }, step) => {
    const named = (name: string) => new RegExp(`^\\W*${name}( · .+)?$`)
    await step('there are four sites, among them Enchakkal', () => seedOrganisation(admin))
    await step('the user opens the list of sites as a tree', async () => {
      await openList(admin, SITE)
      fireEvent.click(layout('Tree'))
      await screen.findByRole('tree')
    })
    await step('the four sites show folded, one line each', async () => {
      const top = () => within(screen.getByRole('tree')).getAllByRole('treeitem').filter((i) => i.getAttribute('aria-level') === '1')
      await waitFor(() => expect(top()).toHaveLength(4))
      for (const name of ['Enchakkal', 'Attakulangara', 'Pazhavangadi', 'Tenkasi']) {
        const line = within(screen.getByRole('tree')).getAllByRole('treeitem', { name: named(name) }).at(-1)!
        expect(line, name).toHaveAttribute('aria-expanded', 'false')
      }
    })
    await step('unfolding Enchakkal shows its region and its group of plants', async () => {
      const enchakkal = within(screen.getByRole('tree')).getAllByRole('treeitem', { name: named('Enchakkal') }).at(-1)!
      fireEvent.keyDown(enchakkal, { key: 'ArrowRight' })
      await waitFor(() => expect(enchakkal).toHaveAttribute('aria-expanded', 'true'))
      await waitFor(() => expect(within(enchakkal).getAllByText(/\bKerala\b/)[0]).toBeVisible())
      const plants = await within(enchakkal).findByRole('treeitem', { name: /^Plants?\s*\d+$/ })
      expect(Number((plants.textContent ?? '').replace(/\D+/g, ''))).toBe(3)
    })
  })
})

// ---- tick-in-list: a yes/no column ticked straight from the list ----

const TASK = 'Task'
const TASK_GIVEN = 'the table "Task" with a yes/no column "Done"'

/** The Task table, whose people may change every task. */
async function taskTable(admin: Client, createUser: CreateUser) {
  await admin.post('/api/table_def', {
    name: TASK, id_pattern: 'TASK-.###', title_column: 'title',
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true },
      { column_name: 'done', label: 'Done', column_type: 'Check', in_list_view: true },
    ],
  })
  await grantRole(admin, { role: 'Task Editor', table: TASK, can_read: true, can_write: true, can_create: true })
  return createUser({ email: 'the.user@example.com', roles: ['Task Editor'] })
}
const addTask = (as: Client, title: string, done?: boolean) =>
  as.post<{ row_id: string }>(`/api/table/${TASK}`, { title, ...(done === undefined ? {} : { done }) })
const tickOf = (title: string) => screen.findByRole('checkbox', { name: `Done: ${title}` })
const isDone = async (as: Client, title: string) =>
  (await as.get<{ data: { done: boolean | null }[] }>(`/api/table/${TASK}?fields=${enc('["done"]')}&filters=${enc(JSON.stringify([['title', '=', title]]))}`)).data[0]!.done === true

describe('A yes/no column ticked in the list', () => {
  scenario('Complete a task and reopen it', async ({ admin, createUser }, step) => {
    let user!: Client
    await step(TASK_GIVEN, async () => { user = await taskTable(admin, createUser as CreateUser) })
    await step('the unfinished task "Buy milk" and the finished task "Send the invoice"', async () => {
      await addTask(admin, 'Buy milk', false)
      await addTask(admin, 'Send the invoice', true)
    })
    await step('the user ticks "Buy milk"', async () => {
      await openList(user, TASK)
      fireEvent.click(await tickOf('Buy milk'))
    })
    await step('"Buy milk" is done, and still done when the list is opened again', async () => {
      await waitFor(async () => expect(await isDone(admin, 'Buy milk')).toBe(true))
      await openList(user, TASK)
      expect(await tickOf('Buy milk')).toBeChecked()
    })
    await step('the user unticks "Buy milk"', async () => { fireEvent.click(await tickOf('Buy milk')) })
    await step('"Buy milk" is no longer done', async () => {
      await waitFor(async () => expect(await isDone(admin, 'Buy milk')).toBe(false))
      expect(await tickOf('Buy milk')).not.toBeChecked()
    })
  })

  scenario('Every task shows its tick', async ({ admin, createUser }, step) => {
    let user!: Client
    await step(TASK_GIVEN, async () => { user = await taskTable(admin, createUser as CreateUser) })
    await step('the finished task "Send the invoice", the unfinished task "Buy milk" and the task "Book the van" where "Done" was never set', async () => {
      await addTask(admin, 'Send the invoice', true)
      await addTask(admin, 'Buy milk', false)
      await addTask(admin, 'Book the van')
    })
    await step('the user opens the list', () => openList(user, TASK))
    await step('every task shows a tick, and only "Send the invoice" is ticked', async () => {
      expect(await tickOf('Send the invoice')).toBeChecked()
      expect(await tickOf('Buy milk')).not.toBeChecked()
      expect(await tickOf('Book the van')).not.toBeChecked()
      expect(screen.getAllByTestId('tick-done')).toHaveLength(3)
    })
  })

  scenario('Ticking leaves the row closed and unselected', async ({ admin, createUser }, step) => {
    let user!: Client
    let view!: View
    await step(TASK_GIVEN, async () => { user = await taskTable(admin, createUser as CreateUser) })
    await step('the unfinished task "Buy milk"', () => addTask(admin, 'Buy milk', false))
    await step('the user ticks "Buy milk"', async () => {
      view = await openList(user, TASK)
      fireEvent.click(await tickOf('Buy milk'))
      await waitFor(async () => expect(await isDone(admin, 'Buy milk')).toBe(true))
    })
    await step('the user is still on the list, with no task open and none selected', () => {
      const at = (view.router.state as { location: { pathname: string; search: { pane?: unknown } } }).location
      expect(at.pathname).toBe(tableHref(TASK))
      expect(at.search.pane).toBeUndefined()
      expect(screen.queryByTestId('record-panel-over')).toBeNull()
      expect(screen.getByRole('checkbox', { name: 'Select Buy milk' })).not.toBeChecked()
      expect(screen.queryByTestId('bulk-bar')).toBeNull()
    })
  })

  scenario("Only the user's own tasks can be ticked", async ({ admin, createUser }, step) => {
    let user!: Client
    await step(TASK_GIVEN, () => taskTable(admin, createUser as CreateUser))
    await step('the user may read every task but change only the ones they added', async () => {
      await grantRole(admin, { role: 'Task Reader', table: TASK, can_read: true, can_create: true })
      await grantRole(admin, { role: 'Task Owner', table: TASK, own_rows_only: true, can_write: true })
      user = await (createUser as CreateUser)({ email: 'own.tasks@example.com', roles: ['Task Reader', 'Task Owner'] })
    })
    await step('the user\'s own task "Buy milk" and a colleague\'s task "Call the plumber"', async () => {
      await addTask(user, 'Buy milk', false)
      await addTask(admin, 'Call the plumber', false)
    })
    await step('the user opens the list', () => openList(user, TASK))
    await step('the user can tick "Buy milk"', async () => {
      fireEvent.click(await tickOf('Buy milk'))
      await waitFor(async () => expect(await isDone(admin, 'Buy milk')).toBe(true))
    })
    await step('the tick of "Call the plumber" is greyed', async () => {
      expect(await tickOf('Call the plumber')).toBeDisabled()
    })
  })

  scenario('A colleague changed the task first', async ({ admin, createUser }, step) => {
    let user!: Client
    let task!: { row_id: string }
    await step(TASK_GIVEN, async () => { user = await taskTable(admin, createUser as CreateUser) })
    await step('the user has the list open with the unfinished task "Call the plumber"', async () => {
      task = await addTask(admin, 'Call the plumber', false)
      await openList(user, TASK)
      await tickOf('Call the plumber')
    })
    await step('a colleague renames it to "Call the plumber before noon" and the user then ticks it', async () => {
      const row = await admin.get<{ updated_at: string }>(`/api/table/${TASK}/${task.row_id}`)
      await patchDoc(admin, `/api/table/${TASK}/${task.row_id}`, { title: 'Call the plumber before noon', updated_at: row.updated_at })
      fireEvent.click(await tickOf('Call the plumber'))
    })
    await step('the task is still unfinished, and the list says someone else changed it first', async () => {
      expect(await screen.findByTestId('tick-refused')).toHaveTextContent('“Done” was not saved on Call the plumber: someone else changed it first.')
      expect(await isDone(admin, 'Call the plumber before noon')).toBe(false)
    })
    await step('the list shows "Call the plumber before noon"', async () => {
      expect(await tickOf('Call the plumber before noon')).not.toBeChecked()
    })
  })
})

// ---- choice-in-list: a status picked straight from the list ----

const STATUS_GIVEN = 'the table "Task" with a choice column "Status" of Open, WIP, Waiting and Done'

/** The Task table with a Status, whose people may change every task. */
async function statusTable(admin: Client, createUser: CreateUser, status: object = {}) {
  await admin.post('/api/table_def', {
    name: TASK, id_pattern: 'TASK-.###', title_column: 'title',
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true },
      { column_name: 'status', label: 'Status', column_type: 'Choice', choices: 'Open\nWIP\nWaiting\nDone', in_list_view: true, ...status },
    ],
  })
  await grantRole(admin, { role: 'Task Editor', table: TASK, can_read: true, can_write: true, can_create: true })
  return createUser({ email: 'the.user@example.com', roles: ['Task Editor'] })
}
const addStatus = (as: Client, title: string, status: string) =>
  as.post<{ row_id: string }>(`/api/table/${TASK}`, { title, status })
const statusOf = (title: string) => screen.findByRole('button', { name: `Status of ${title}` })
/** Opens the task's status menu and picks the choice with this label. */
const pickStatus = async (title: string, label: string) => {
  fireEvent.click(await statusOf(title))
  fireEvent.click(await screen.findByRole('menuitem', { name: label }))
}
const storedStatus = async (as: Client, title: string) =>
  (await as.get<{ data: { status: string | null }[] }>(`/api/table/${TASK}?fields=${enc('["status"]')}&filters=${enc(JSON.stringify([['title', '=', title]]))}`)).data[0]!.status ?? null
/** The cell's plain value, where nothing can be picked. */
const plainStatus = async (title: string) => {
  const row = (await screen.findByRole('checkbox', { name: `Select ${title}` })).closest('tr')!
  await waitFor(() => expect(within(row).getByTestId('cell-status')).toBeInTheDocument())
  return within(row)
}

describe('A choice column picked in the list', () => {
  scenario('Move a task along', async ({ admin, createUser }, step) => {
    let user!: Client
    let view!: Awaited<ReturnType<typeof openList>>
    await step(STATUS_GIVEN, async () => { user = await statusTable(admin, createUser as CreateUser) })
    await step('the task "Buy milk" that is Open', () => addStatus(admin, 'Buy milk', 'Open'))
    await step('the user picks WIP for "Buy milk" in the list', async () => {
      view = await openList(user, TASK)
      fireEvent.click(await statusOf('Buy milk'))
      // Its own choices, in their order, after None: the column is not required, so None clears it.
      expect((await screen.findAllByRole('menuitem')).map((o) => o.textContent)).toEqual(['None', 'Open', 'WIP', 'Waiting', 'Done'])
      fireEvent.click(screen.getByRole('menuitem', { name: 'WIP' }))
    })
    await step('"Buy milk" is WIP, and still WIP when the list is opened again', async () => {
      await waitFor(async () => expect(await storedStatus(admin, 'Buy milk')).toBe('WIP'))
      await openList(user, TASK)
      expect(await statusOf('Buy milk')).toHaveTextContent('WIP')
    })
    await step('the user is still on the list, with no task open and none selected', () => {
      const at = (view.router.state as { location: { pathname: string; search: { pane?: unknown } } }).location
      expect(at.pathname).toBe(tableHref(TASK))
      expect(at.search.pane).toBeUndefined()
      expect(screen.getByRole('checkbox', { name: 'Select Buy milk' })).not.toBeChecked()
      expect(screen.queryByTestId('bulk-bar')).toBeNull()
    })
  })

  scenario('Clear a status that is not required', async ({ admin, createUser }, step) => {
    let user!: Client
    await step(STATUS_GIVEN, async () => { user = await statusTable(admin, createUser as CreateUser) })
    await step('the task "Buy milk" that is Waiting', () => addStatus(admin, 'Buy milk', 'Waiting'))
    await step('the user clears the status of "Buy milk" in the list', async () => {
      await openList(user, TASK)
      await pickStatus('Buy milk', 'None')
    })
    await step('"Buy milk" has no status', async () => {
      await waitFor(async () => expect(await storedStatus(admin, 'Buy milk')).toBeNull())
    })
  })

  scenario('Only the user\'s own tasks can be moved', async ({ admin, createUser }, step) => {
    let user!: Client
    await step(STATUS_GIVEN, () => statusTable(admin, createUser as CreateUser))
    await step('the user may read every task but change only the ones they added', async () => {
      await grantRole(admin, { role: 'Task Reader', table: TASK, can_read: true, can_create: true })
      await grantRole(admin, { role: 'Task Owner', table: TASK, own_rows_only: true, can_write: true })
      user = await (createUser as CreateUser)({ email: 'own.tasks@example.com', roles: ['Task Reader', 'Task Owner'] })
    })
    await step('the user\'s own task "Buy milk" and a colleague\'s task "Call the plumber"', async () => {
      await addStatus(user, 'Buy milk', 'Open')
      await addStatus(admin, 'Call the plumber', 'Open')
    })
    await step('the user opens the list', () => openList(user, TASK))
    await step('the user can pick the status of "Buy milk"', async () => {
      await pickStatus('Buy milk', 'Done')
      await waitFor(async () => expect(await storedStatus(admin, 'Buy milk')).toBe('Done'))
    })
    await step('the status of "Call the plumber" is plain text', async () => {
      const row = await plainStatus('Call the plumber')
      expect(row.getByTestId('cell-status')).toHaveTextContent('Open')
      expect(row.queryByRole('button', { name: /^Status of/ })).toBeNull()
    })
  })

  scenario('A Workflow moves the status', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the table "Task" with a choice column "Status" moved by an active Workflow', async () => {
      user = await statusTable(admin, createUser as CreateUser)
      await admin.post('/api/save_row', {
        table: 'Workflow',
        row: {
          row_id: 'Task Flow', ref_table: TASK, state_field: 'status', is_active: true,
          states: [{ state: 'Open', target_status: 'draft' }, { state: 'Done', target_status: 'draft' }],
          transitions: [{ state: 'Open', action: 'Finish', next_state: 'Done', allowed: 'Task Editor' }],
        },
      })
    })
    await step('the task "Buy milk" that is Open', () => addStatus(admin, 'Buy milk', 'Open'))
    await step('the user opens the list', () => openList(user, TASK))
    await step('the status of "Buy milk" is plain text', async () => {
      const row = await plainStatus('Buy milk')
      expect(row.getByTestId('cell-status')).toHaveTextContent('Open')
      expect(row.queryByRole('button', { name: /^Status of/ })).toBeNull()
    })
  })

  scenario('A colleague changed the task before the user moved it', async ({ admin, createUser }, step) => {
    let user!: Client
    let task!: { row_id: string }
    await step(STATUS_GIVEN, async () => { user = await statusTable(admin, createUser as CreateUser) })
    await step('the user has the list open with the Open task "Call the plumber"', async () => {
      task = await addStatus(admin, 'Call the plumber', 'Open')
      await openList(user, TASK)
      await statusOf('Call the plumber')
    })
    await step('a colleague renames it to "Call the plumber before noon" and the user then picks Done for it', async () => {
      const row = await admin.get<{ updated_at: string }>(`/api/table/${TASK}/${task.row_id}`)
      await patchDoc(admin, `/api/table/${TASK}/${task.row_id}`, { title: 'Call the plumber before noon', updated_at: row.updated_at })
      await pickStatus('Call the plumber', 'Done')
    })
    await step('the task is still Open, and the list says someone else changed it first', async () => {
      const said = await screen.findByTestId('tick-refused')
      expect(said).toHaveTextContent('“Status” was not saved on Call the plumber: someone else changed it first.')
      expect(within(said).getByRole('link', { name: 'Call the plumber' })).toHaveAttribute('href', expect.stringContaining(`/row/${task.row_id}`))
      expect(await storedStatus(admin, 'Call the plumber before noon')).toBe('Open')
    })
    await step('the list shows "Call the plumber before noon"', async () => {
      expect(await statusOf('Call the plumber before noon')).toHaveTextContent('Open')
    })
  })
})

// ---- #1623: the redesigned list ----

/** The table "Task" in the module "Tasks": a title, a yes/no and a State choice, readable by "the user". */
async function redesignTask(admin: Client, createUser: CreateUser, tasks: string[] = []) {
  await admin.post('/api/table_def', {
    name: TASK, module: 'Tasks', id_pattern: 'TASK-.###', title_column: 'title',
    columns: [
      { column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true },
      { column_name: 'done', label: 'Done', column_type: 'Check', in_list_view: true },
      { column_name: 'state', label: 'State', column_type: 'Choice', choices: 'Open\nClosed', in_list_view: true },
    ],
  })
  for (const title of tasks) await addTask(admin, title)
  await grantRole(admin, { role: 'Task Reader', table: TASK, can_read: true })
  return createUser({ email: 'the.user@example.com', roles: ['Task Reader'] })
}
const openViews = () => fireEvent.click(screen.getByRole('button', { name: /^Views$/ }))
/** #1623: Table Settings for Task, as `as` sees it. */
async function openTaskSettings(as: Client) {
  cleanup()
  await renderApp(`${tableHref(TASK)}/settings`, as)
  await screen.findByTestId('table-settings')
}
/** The headings of the lists on Table Settings, in order. */
const settingsHeadings = async () => {
  const page = await screen.findByTestId('table-settings')
  await waitFor(() => expect(page.querySelectorAll('[data-testid="settings-list"]').length).toBeGreaterThan(0))
  return [...page.querySelectorAll('[data-testid="settings-list"] h2')].map((h) => h.textContent)
}
const openMore = () => fireEvent.click(within(screen.getByTestId('list-toolbar')).getByRole('button', { name: /^More$/ }))

describe('#1623: the redesigned list', () => {
  scenario('The Task list', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the table "Task" in the module "Tasks"', async () => {
      await admin.post('/api/table_def', { name: TASK, module: 'Tasks', columns: [{ column_name: 'title', label: 'Title', column_type: 'Data', in_list_view: true }] })
      await grantRole(admin, { role: 'Task Writer', table: TASK, can_read: true, can_create: true })
      user = await (createUser as CreateUser)({ email: 'the.user@example.com', roles: ['Task Writer'] })
    })
    await step('the user opens its list', () => openList(user, TASK))
    await step('the title reads "Task" with no "Tasks / Task" above it', () => {
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Task/)
      expect(screen.queryByTestId('list-breadcrumb')).toBeNull()
      expect(screen.queryByText('Tasks / Task')).toBeNull()
    })
    await step('the create button reads "New"', () => expect(screen.getByTestId('list-new')).toHaveTextContent(/^New$/))
  })

  scenario('A flat Table has no tree', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the table "Task" with no links to or from another Table', async () => { user = await redesignTask(admin, createUser as CreateUser, ['Buy milk']) })
    await step('the user opens Views on its list', async () => { await openList(user, TASK); openViews() })
    await step('it offers Table, List And Record and Table With Panel, Comfortable and Compact Rows, and Choose Columns', () => {
      const menu = screen.getByRole('group', { name: 'Views' })
      for (const name of ['Table', 'List And Record', 'Table With Panel', 'Comfortable', 'Compact Rows', 'Choose Columns…'])
        expect(within(menu).getByRole('button', { name })).toBeInTheDocument()
    })
    await step('it does not offer Tree Of All', () => expect(screen.queryByRole('button', { name: 'Tree Of All' })).toBeNull())
  })

  scenario('A linked Table has its tree', async ({ admin }, step) => {
    await step('the table "Store" that the table "Section" links to', async () => {
      await admin.post('/api/table_def', { name: 'Store', columns: [{ column_name: 'store_name', label: 'Store Name', column_type: 'Data', in_list_view: true }] })
      await admin.post('/api/table_def', { name: 'Section', columns: [
        { column_name: 'section_name', label: 'Section Name', column_type: 'Data', in_list_view: true },
        { column_name: 'store', label: 'Store', column_type: 'Reference', reference_table: 'Store', in_list_view: true },
      ] })
      await admin.post('/api/table/Store', { store_name: 'Lakeside' })
    })
    await step('the user opens Views on the list of stores', async () => { await openList(admin, 'Store'); openViews() })
    await step('it offers Tree Of All', async () => expect(await within(screen.getByRole('group', { name: 'Views' })).findByRole('button', { name: 'Tree Of All' })).toBeInTheDocument())
  })

  scenario('Closed until opened', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the table "Task" with a choice column "State"', async () => { user = await redesignTask(admin, createUser as CreateUser, ['Buy milk']) })
    await step('the user opens the list of tasks for the first time', () => openList(user, TASK))
    await step('Quick Filter is closed and its button reads "Quick Filter"', async () => {
      expect(await screen.findByRole('button', { name: 'Quick Filter' })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByTestId('narrow-panel')).toBeNull()
    })
  })

  scenario('Remembered for that person on that Table', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the table "Task" with a choice column "State" and the user opened Quick Filter on its list', async () => {
      user = await redesignTask(admin, createUser as CreateUser, ['Buy milk'])
      await openList(user, TASK)
      await waitFor(() => expect(screen.getByTestId('list-view')).toHaveAttribute('data-settings', 'loaded'))
      fireEvent.click(await screen.findByRole('button', { name: 'Quick Filter' }))
      await screen.findByTestId('narrow-panel')
      await waitFor(async () => expect((await user.get<{ settings: { narrowOpen?: boolean } }>(`/api/user_settings/${encodeURIComponent(TASK)}`)).settings.narrowOpen).toBe(true))
    })
    await step('the user opens the list of tasks again', () => openList(user, TASK))
    await step('Quick Filter is open', async () => {
      expect(await screen.findByTestId('narrow-panel')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Quick Filter' })).toHaveAttribute('aria-expanded', 'true')
    })
    await step('another user opening the list of tasks finds it closed', async () => {
      const other = await (createUser as CreateUser)({ email: 'another.user@example.com', roles: ['Task Reader'] })
      await openList(other, TASK)
      expect(await screen.findByRole('button', { name: 'Quick Filter' })).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByTestId('narrow-panel')).toBeNull()
    })
  })

  scenario('A manager finds the design on Table Settings', async ({ admin, createUser }, step) => {
    await step('a System Manager on the list of "Task"', async () => { await redesignTask(admin, createUser as CreateUser, ['Buy milk']); await openList(admin, TASK) })
    await step('the user opens More', () => openMore())
    await step('it offers Import and Table Settings, and not Edit Columns, Permissions or Delete Table', () => {
      expect(screen.getByTestId('open-import')).toBeInTheDocument()
      expect(screen.getByTestId('open-table-settings')).toBeInTheDocument()
      for (const id of ['open-columns', 'open-permissions', 'delete-table']) expect(screen.queryByTestId(id)).toBeNull()
    })
    await step('the user chooses Table Settings', () => fireEvent.click(screen.getByTestId('open-table-settings')))
    await step('the page "Task Settings" shows the lists Columns, Who Can Use It and This Table', async () => {
      expect(await screen.findByRole('heading', { level: 1, name: 'Task Settings' })).toBeInTheDocument()
      expect(await settingsHeadings()).toEqual(['Columns', 'Who Can Use It', 'This Table'])
    })
  })

  scenario('A column opens beside the lists', async ({ admin, createUser }, step) => {
    await step('a System Manager on the settings of "Task"', async () => { await redesignTask(admin, createUser as CreateUser); await openTaskSettings(admin) })
    await step('the user opens the column "State"', async () => {
      fireEvent.click(within(await screen.findByRole('region', { name: 'Columns' })).getByRole('button', { name: 'State' }))
    })
    await step('its pane shows the label "State", the type "Choice" and the choices "Open" and "Closed"', async () => {
      const pane = within(await screen.findByRole('complementary', { name: 'State' }))
      expect(pane.getByLabelText('Label')).toHaveValue('State')
      expect(pane.getByTestId('column-pane-type')).toHaveTextContent('Choice')
      expect((pane.getByLabelText('Choices') as HTMLTextAreaElement).value.split('\n')).toEqual(['Open', 'Closed'])
    })
    await step('the user changes the label to "Stage" and saves', async () => {
      const pane = within(screen.getByRole('complementary', { name: 'State' }))
      fireEvent.change(pane.getByLabelText('Label'), { target: { value: 'Stage' } })
      fireEvent.click(pane.getByRole('button', { name: 'Save' }))
    })
    await step('the Columns list names it "Stage"', async () => {
      await waitFor(() => expect(within(screen.getByRole('region', { name: 'Columns' })).getByRole('button', { name: 'Stage' })).toBeInTheDocument())
    })
  })

  scenario('In List is ticked in the list', async ({ admin, createUser }, step) => {
    await step('a System Manager on the settings of "Task"', async () => { await redesignTask(admin, createUser as CreateUser, ['Buy milk']); await openTaskSettings(admin) })
    await step('the user unticks In List for "State" in the Columns list', async () => {
      const tick = within(await screen.findByRole('region', { name: 'Columns' })).getByRole('checkbox', { name: 'In List: State' })
      expect(tick).toBeChecked()
      fireEvent.click(tick)
      await waitFor(async () => expect((await admin.get<{ columns: { column_name: string; in_list_view?: boolean }[] }>(`/api/table/${TASK}:meta`)).columns.find((c) => c.column_name === 'state')?.in_list_view).toBe(false))
    })
    await step('the list of tasks has no State column', async () => {
      await openList(admin, TASK)
      expect(allColumnLabels()).not.toContain('State')
    })
  })

  scenario('A right is ticked in the list', async ({ admin, createUser }, step) => {
    let user!: Client
    let task = ''
    await step('the role "Task Reader" may only read "Task" and a System Manager on its settings', async () => {
      user = await redesignTask(admin, createUser as CreateUser)
      task = (await addTask(admin, 'Buy milk')).row_id
      await openTaskSettings(admin)
    })
    await step('the user ticks Change for "Task Reader" in Who Can Use It', async () => {
      const tick = within(await screen.findByRole('region', { name: 'Who Can Use It' })).getByRole('checkbox', { name: 'Change: Task Reader' })
      expect(tick).not.toBeChecked()
      fireEvent.click(tick)
      await waitFor(() => expect(tick).toBeChecked())
      await waitFor(async () => expect((await admin.get<{ perms: { role: string; can_write?: boolean }[] }>(`/api/permissions/${TASK}`)).perms.find((g) => g.role === 'Task Reader')?.can_write).toBe(true))
    })
    await step('a person with the role "Task Reader" may change a task', async () => {
      const row = await user.get<Record<string, unknown>>(`/api/table/${TASK}/${enc(task)}`)
      await user.post('/api/save_row', { table: TASK, row: { ...row, title: 'Buy oat milk' } })
      expect((await user.get<{ title: string }>(`/api/table/${TASK}/${enc(task)}`)).title).toBe('Buy oat milk')
    })
  })

  scenario('A reader has no Table Settings', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the user can only read the table "Task"', async () => { user = await redesignTask(admin, createUser as CreateUser, ['Buy milk']) })
    await step('the user opens More on its list', async () => {
      await openList(user, TASK)
      const more = within(screen.getByTestId('list-toolbar')).queryByRole('button', { name: /^More$/ })
      if (more) fireEvent.click(more)
    })
    await step('it does not offer Table Settings', () => expect(screen.queryByTestId('open-table-settings')).toBeNull())
  })

  scenario('Five tasks', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the table "Task" with five tasks', async () => {
      user = await redesignTask(admin, createUser as CreateUser, ['Book the venue', 'Send the invitations', 'Order the cake', 'Confirm the caterer', 'Print name cards'])
    })
    await step('the user opens its list', () => openList(user, TASK))
    await step('it shows no "1–5 of 5" and no Prev or Next', () => {
      expect(screen.queryByTestId('page-info')).toBeNull()
      expect(screen.queryByText('1–5 of 5')).toBeNull()
      expect(screen.queryByTestId('prev-page')).toBeNull()
      expect(screen.queryByTestId('next-page')).toBeNull()
    })
  })
})

// ---- #1623 (11a): the rules other apps add, on Table Settings ----

const SHOP_STORE = 'Shop Store'
/** The rules on Shop Store's settings, one array of cell texts per line. */
const ruleLines = async () => {
  const list = await screen.findByRole('region', { name: 'Rules From Other Apps' })
  await waitFor(() => expect(list.querySelectorAll('tbody tr').length).toBeGreaterThan(0))
  return [...list.querySelectorAll('tbody tr')].map((tr) => [...tr.children].map((cell) => cell.textContent))
}
async function openShopStoreSettings(as: Client) {
  cleanup()
  await renderApp(`${tableHref(SHOP_STORE)}/settings`, as)
  await screen.findByTestId('table-settings')
}

describe('#1623: rules from other apps on Table Settings', () => {
  afterEach(removeRulePackages)

  scenario('Two apps\' rules on Shop Store', async ({ admin }, step) => {
    await step('the apps "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"', () => bothInstalled(admin, ['zeta', 'alpha']))
    await step('a System Manager opens its settings', () => openShopStoreSettings(admin))
    await step('the rules read, in order, "Alpha rules" checking "Every store needs a code", then "Zeta rules" checking "Marks the trail" and refusing "Keeps a store that has a code"', async () => {
      expect((await ruleLines()).map(([order, app, validate, guard]) => [order, app, validate, guard])).toEqual([
        ['1', 'Alpha rules', 'Every store needs a code', ''],
        ['2', 'Zeta rules', 'Marks the trail', 'Keeps a store that has a code'],
      ])
    })
    await step('neither is paused', async () => expect((await ruleLines()).map((cells) => cells.includes('Paused'))).toEqual([false, false]))
  })

  scenario('A switched-off app\'s rule is paused', async ({ admin }, step) => {
    await step('the apps "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"', () => bothInstalled(admin, ['alpha', 'zeta']))
    await step('"Alpha rules" is switched off', () => admin.post('/api/set_app_enabled', { name: 'alpha', enabled: false }))
    await step('a System Manager opens its settings', () => openShopStoreSettings(admin))
    await step('the rule from "Alpha rules" is paused and the rule from "Zeta rules" is not', async () => {
      expect((await ruleLines()).map((cells) => [cells[1], cells.includes('Paused')])).toEqual([['Alpha rules', true], ['Zeta rules', false]])
    })
  })

  scenario('A reader sees the rules', async ({ admin, createUser }, step) => {
    let user!: Client
    await step('the apps "Alpha rules" and "Zeta rules" each add a rule to the table "Shop Store"', () => bothInstalled(admin, ['alpha', 'zeta']))
    await step('the user may only read "Shop Store"', async () => {
      await grantRole(admin, { role: 'Store Reader', table: SHOP_STORE, can_read: true })
      user = await (createUser as CreateUser)({ email: 'the.user@example.com', roles: ['Store Reader'] })
    })
    await step('the user opens its settings', () => openShopStoreSettings(user))
    await step('the user sees both rules', async () => {
      expect(await screen.findByText(`You may read ${SHOP_STORE}, but not change how it is built.`)).toBeInTheDocument()
      expect((await ruleLines()).map((cells) => cells[1])).toEqual(['Alpha rules', 'Zeta rules'])
    })
  })

  scenario('No app adds a rule to Shop Store', async ({ admin }, step) => {
    await step('no app adds a rule to the table "Shop Store"', () => shopStore(admin))
    await step('a System Manager opens its settings', () => openShopStoreSettings(admin))
    await step('no rules from other apps are listed', async () => {
      await waitFor(() => expect(screen.getByTestId('table-settings')).toHaveAttribute('data-rules', 'loaded'))
      expect(await settingsHeadings()).toEqual(['Columns', 'Who Can Use It', 'This Table'])
    })
  })
})
