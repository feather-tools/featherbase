// reports-and-charts (#1666): a saved summary or script report on an app's page. The page is the kit's part mounted
// alone, with nothing declared, as a page of test-apps/pantry mounts it, against the in-process server.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import * as XLSX from 'xlsx'
import { afterEach, vi } from 'vitest'
import { UNSEEN_ROW, rowHref } from 'shared'
import { PlatformProvider, SavedReport, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { getList } from 'server/src/query'
import { discoverPackages } from 'server/src/runtime-packages'
import { registerScriptReport } from 'server/src/script-report'
import { scenarioFor } from 'server/test/scenario'
import { grantRole, makeTable } from 'server/test/fixtures'
import type { TestClient } from 'feather-testing-postgres'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'reports-and-charts')
const LONG = { timeout: 15_000 }
const ERRAND = 'Report Errand'

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** An app's page showing the saved report `name`, signed in as the page's own client is. Its downloads are caught. */
function onThePage(as: TestClient, name: string) {
  cleanup()
  vi.restoreAllMocks()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  const files: Blob[] = []
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { files.push(blob as Blob); return 'blob:report' })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><SavedReport name={name} /></PlatformProvider>)
  return files
}
async function exported(files: Blob[]) {
  const before = files.length
  await userEvent.click(screen.getByTestId('export-csv'))
  await waitFor(() => expect(files).toHaveLength(before + 1), LONG)
  return (await files.at(-1)!.text()).split('\n')
}
/** Each group as "name (count) sum", then the grand total, once the server's totals are in. */
async function totals(sumOf: string) {
  await waitFor(() => expect(screen.getByTestId('report-grand-total')).toHaveTextContent(/Total \(\d+\)/), LONG)
  const said = (row: HTMLElement, sum: string) => `${row.querySelector('td')!.textContent!.replace(/^[▾▸]/, '').trim()} ${within(row).getByTestId(sum).textContent}`
  return [...screen.queryAllByTestId('group-header').map((g) => said(g, `group-sum-${sumOf}`)), said(screen.getByTestId('report-grand-total'), `grand-sum-${sumOf}`)]
}

const report = (admin: TestClient, row_id: string, ref_table: string, config: object) =>
  admin.post('/api/save_row', { table: 'Report', row: { row_id, ref_table, report_type: 'Report Builder', config } })

async function pantry(admin: TestClient) {
  expect(await discoverPackages([join(resolve('../..'), 'test-apps/pantry')])).toEqual([])
  await admin.post('/api/install_app', { name: 'pantry' })
  const [farm, dairy] = await Promise.all(['Lakeside Farm', 'Hill Dairy'].map(async (supplier_name) =>
    (await admin.post<{ row_id: string }>('/api/save_row', { table: 'pantry.supplier', row: { supplier_name } })).row_id))
  for (const [item_name, shelf, quantity, supplier] of [['Rice', 'Top', 3, farm], ['Flour', 'Top', 9, farm], ['Milk', 'Bottom', 2, dairy]] as const)
    await admin.post('/api/save_row', { table: 'pantry.item', row: { item_name, shelf, quantity, supplier } })
  return { farm, dairy }
}
const byShelf = (admin: TestClient) => report(admin, 'Stock by shelf', 'pantry.item', { columns: ['item_name', 'quantity'], group_by: 'shelf', filters: [] })

scenario("A saved summary on an app's page", async ({ admin }, step) => {
  let page: string[] = []
  await step(/^the saved summary "Stock by shelf"/, async () => { await pantry(admin); await byShelf(admin) })
  await step(/^the user opens the app's page/, async () => {
    onThePage(admin, 'Stock by shelf')
    page = await totals('quantity')
  })
  await step(/same groups, counts and totals as the Admin/, async () => {
    expect(page).toEqual(['Bottom (1) 2', 'Top (2) 12', 'Total (3) 14'])
  })
  await step(/no way to change, save or pin/, async () => {
    expect(screen.getByRole('heading', { name: 'Stock by shelf' })).toBeInTheDocument()
    for (const tool of ['report-columns', 'report-groupby', 'saved-report-picker', 'report-save', 'pin-chart', 'report-to-list'])
      expect(screen.queryByTestId(tool), tool).not.toBeInTheDocument()
    cleanup()
    await renderApp(`/featherbase/admin/table/pantry.item/view/report?report=${encodeURIComponent('Stock by shelf')}`, admin)
    await waitFor(() => expect(screen.getAllByTestId('group-header')).toHaveLength(2), LONG)
    expect(await totals('quantity')).toEqual(page)
  })
}, 90_000)

scenario("Filter and export on an app's page", async ({ admin }, step) => {
  let files: Blob[] = []
  let lines: string[] = []
  await step(/shows "Stock by shelf"/, async () => {
    await pantry(admin); await byShelf(admin)
    files = onThePage(admin, 'Stock by shelf')
    await totals('quantity')
  })
  await step(/filters it to the shelf "Top"/, async () => {
    await userEvent.selectOptions(screen.getByTestId('filter-field'), 'shelf')
    await userEvent.selectOptions(screen.getByTestId('filter-value'), 'Top')
    await userEvent.click(screen.getByTestId('filter-add'))
    await waitFor(() => expect(screen.getAllByTestId('group-header')).toHaveLength(1), LONG)
    lines = await exported(files)
  })
  await step(/totals cover only the items/, async () => { expect(await totals('quantity')).toEqual(['Top (2) 12', 'Total (2) 12']) })
  await step(/the file has only those items/, async () => {
    expect(lines[0]).toBe('Name,Item name,Quantity')
    expect(lines[1]).toBe('Top (2),,12')
    expect(lines.slice(2, 4).map((l) => l.split(',').slice(1).join())).toEqual(['Rice,3', 'Flour,9'])
    expect(lines.slice(4)).toEqual(['Total (2),,12'])
  })
}, 90_000)

let runs = 0
registerScriptReport({
  name: 'issue1666-low-stock',
  filters: [{ column_name: 'below', label: 'Below', column_type: 'Int', default: 100 }],
  async execute(filters, user) {
    runs++
    const { data } = await getList('pantry.item', { fields: ['item_name', 'quantity'], filters: [['quantity', '<', Number(filters.below ?? 0)]], order_by: 'item_name asc' }, user)
    return { columns: ['item_name', 'quantity'], rows: data as Record<string, unknown>[] }
  },
})
const lowStock = (admin: TestClient) => admin.post('/api/save_row', { table: 'Report',
  row: { row_id: 'Low stock', ref_table: 'pantry.item', report_type: 'Script Report', report_script: 'issue1666-low-stock' } })
const answered = async (names: string[]) => waitFor(() => expect([...screen.getByTestId('script-report-rows').querySelectorAll('tr')].map((r) => r.firstChild!.textContent)).toEqual(names), LONG)

scenario("A script report on an app's page", async ({ admin }, step) => {
  let files: Blob[] = []
  let lines: string[] = []
  await step(/shows the script report "Low stock"/, async () => {
    await pantry(admin); await lowStock(admin)
    files = onThePage(admin, 'Low stock')
    await screen.findByTestId('script-report-rows', {}, LONG)
  })
  await step(/sets "Below" to 5/, async () => {
    const below = screen.getByLabelText('Below')
    await userEvent.clear(below)
    await userEvent.type(below, '5')
    await userEvent.click(screen.getByTestId('script-report-run'))
    await answered(['Milk', 'Rice'])
    lines = await exported(files)
  })
  await step(/the same rows/, async () => {
    expect(lines).toEqual(['item_name,quantity', 'Milk,2', 'Rice,3'])
    await userEvent.click(screen.getByTestId('export-xlsx'))
    await waitFor(() => expect(files).toHaveLength(2), LONG)
    const book = XLSX.read(new Uint8Array(await files[1].arrayBuffer()), { type: 'array' })
    expect(XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { header: 1 })).toEqual([['item_name', 'quantity'], ['Milk', 2], ['Rice', 3]])
    await waitFor(async () => expect((await admin.get<{ data: object[] }>(`/api/table/Access%20Log?filters=${encodeURIComponent(JSON.stringify([['reference_name', '=', 'Low stock']]))}&fields=["method"]`)).data
      .map((r) => (r as { method: string }).method).sort()).toEqual(['csv', 'xlsx']))
  })
}, 90_000)

scenario('Someone who may not open the report', async ({ admin, createUser }, step) => {
  let stranger!: TestClient
  const before = runs
  await step(/shows the script report "Low stock"/, async () => { await pantry(admin); await lowStock(admin) })
  await step('the user has no access to reports', async () => { stranger = await createUser({}) })
  await step('the user opens the page', async () => { onThePage(stranger, 'Low stock') })
  await step(/can't open the report/, async () => { expect(await screen.findByText('You can’t open this report', {}, LONG)).toBeInTheDocument() })
  await step('the script does not run', async () => { expect(runs).toBe(before) })
}, 90_000)

scenario('Two readers, two totals', async ({ admin, createUser }, step) => {
  let asha!: TestClient, ravi!: TestClient
  const seen: Record<string, { page: string[]; bars: string | null; file: string }> = {}
  await step(/each read only their own errands/, async () => {
    await makeTable(admin, { name: ERRAND, id_pattern: 'prompt', columns: ['title', 'state', 'minutes:Int'] })
    await grantRole(admin, { role: 'Errand Runner', table: ERRAND, own_rows_only: true, can_read: true, can_write: true, can_create: true })
    await grantRole(admin, { role: 'Errand Runner', table: 'Report', can_read: true })
    await report(admin, 'Errands by state', ERRAND, { columns: ['title', 'minutes'], group_by: 'state', filters: [] })
    asha = await createUser({ roles: ['Errand Runner'] })
    ravi = await createUser({ roles: ['Errand Runner'] })
  })
  await step(/^Asha has errands of 10 and 20/, async () => {
    for (const [as, title, minutes] of [[asha, 'Milk', 10], [asha, 'Paint', 20], [ravi, 'Van', 40]] as const)
      await as.post('/api/save_row', { table: ERRAND, row: { row_id: title, title, state: 'Open', minutes } })
  })
  await step(/^each opens the saved summary/, async () => {
    for (const [name, as] of [['asha', asha], ['ravi', ravi]] as const) {
      const files = onThePage(as, 'Errands by state')
      const page = await totals('minutes')
      seen[name] = { page, bars: screen.getByTestId('chart-bar-value-Open').textContent, file: (await exported(files)).join('\n') }
    }
  })
  await step(/Asha's page and file total 30/, async () => {
    expect(seen.asha).toEqual({ page: ['Open (2) 30', 'Total (2) 30'], bars: '2', file: 'Name,Title,Minutes\nOpen (2),,30\nMilk,Milk,10\nPaint,Paint,20\nTotal (2),,30' })
  })
  await step(/Ravi's page and file total 40/, async () => {
    expect(seen.ravi).toEqual({ page: ['Open (1) 40', 'Total (1) 40'], bars: '1', file: 'Name,Title,Minutes\nOpen (1),,40\nVan,Van,40\nTotal (1),,40' })
  })
}, 90_000)

/** Errands with a cost only a restricted grant reads, and Asha, who may read the rest. */
async function costed(admin: TestClient, createUser: (o: { roles?: string[] }) => Promise<TestClient>) {
  await makeTable(admin, { name: ERRAND, id_pattern: 'prompt', columns: ['title', { column_name: 'cost', label: 'Cost', column_type: 'Int', tier: 'restricted', in_list_view: true }] })
  for (const [title, cost] of [['Milk', 4001], ['Van', 9002]] as const) await admin.post('/api/save_row', { table: ERRAND, row: { row_id: title, title, cost } })
  await grantRole(admin, { role: 'Errand Reader', table: [ERRAND, 'Report'], tier: 'basic', can_read: true })
  return createUser({ roles: ['Errand Reader'] })
}

scenario('A total of a column the reader may not read', async ({ admin, createUser }, step) => {
  let asha!: TestClient
  let file = ''
  await step(/^the saved summary "Errand costs"/, async () => {})
  await step(/may read errands but not their cost/, async () => {
    asha = await costed(admin, createUser)
    await report(admin, 'Errand costs', ERRAND, { columns: ['title', 'cost'], filters: [] })
  })
  await step(/^Asha opens "Errand costs"/, async () => {
    const files = onThePage(asha, 'Errand costs')
    await waitFor(() => expect(screen.getAllByTestId('report-row')).toHaveLength(2), LONG)
    file = (await exported(files)).join('\n')
  })
  await step(/neither the page nor the file has the cost/, async () => {
    for (const text of [file, screen.getByTestId('report-view').textContent!]) expect(text).not.toMatch(/4,?001|9,?002|13,?003|Cost/)
    expect(file.split('\n')[0]).toBe('Name,Title')
  })
  await step(/a column is left out/, async () => {
    expect(screen.getByTestId('report-left-out')).toHaveTextContent('left out')
    // The Admin's screen of the same report, for the same reader, leaves it out too.
    cleanup()
    await renderApp(`/featherbase/admin/table/report-errand/view/report?report=${encodeURIComponent('Errand costs')}`, asha)
    await waitFor(() => expect(screen.getAllByTestId('report-row')).toHaveLength(2), LONG)
    expect(screen.queryByTestId('report-head-cost')).not.toBeInTheDocument()
    expect(within(screen.getByTestId('report-view')).queryByRole('option', { name: 'Cost' })).not.toBeInTheDocument()
  })
}, 90_000)

scenario('Grouped or filtered by a column the reader may not read', async ({ admin, createUser }, step) => {
  let asha!: TestClient
  const shown: (string | null)[] = []
  await step(/^one saved summary groups errands by cost/, async () => {})
  await step(/may read errands but not their cost/, async () => {
    asha = await costed(admin, createUser)
    await report(admin, 'By cost', ERRAND, { columns: ['title'], group_by: 'cost', filters: [] })
    await report(admin, 'Costly', ERRAND, { columns: ['title'], filters: [['cost', '>', 100]] })
  })
  await step(/^Asha opens each/, async () => {
    for (const name of ['By cost', 'Costly']) {
      onThePage(asha, name)
      await screen.findByTestId('report-closed', {}, LONG)
      shown.push(document.body.textContent)
    }
  })
  await step(/^each says it can't be shown/, async () => { for (const text of shown) expect(text).toMatch(/can’t be shown to you.*column you may not read/) })
  await step(/neither shows a row/, async () => { for (const text of shown) expect(text).not.toMatch(/Milk|Van|Total|rows|4,?001/) })
}, 90_000)

scenario('Items by supplier', async ({ admin, createUser }, step) => {
  let ids!: { farm: string; dairy: string }
  let files: Blob[] = []
  let lines: string[] = []
  const groups = () => screen.getAllByTestId('group-header')
  await step(/^pantry items from the suppliers/, async () => { ids = await pantry(admin) })
  await step(/^the user opens a saved summary of items by supplier/, async () => {
    await report(admin, 'By supplier', 'pantry.item', { columns: ['item_name', 'supplier', 'quantity'], group_by: 'supplier', filters: [] })
    files = onThePage(admin, 'By supplier')
    await waitFor(() => expect(groups()[0]).toHaveTextContent('Lakeside Farm (2)'), LONG)
    lines = await exported(files)
  })
  await step(/^the groups are named/, async () => {
    expect(groups()[1]).toHaveTextContent('Hill Dairy (1)')
    expect(await within(groups()[0]).findByRole('link', { name: 'Lakeside Farm' })).toHaveAttribute('href', rowHref('pantry.supplier', ids.farm))
    // The name opens the record and leaves the group open; the rest of the row folds it.
    const rowsShown = () => screen.getAllByTestId('report-row').length
    const [shown, link] = [rowsShown(), within(groups()[0]).getByRole('link', { name: 'Lakeside Farm' })]
    link.addEventListener('click', (e) => e.preventDefault(), { once: true })
    await userEvent.click(link)
    expect(rowsShown()).toBe(shown)
    await userEvent.click(within(groups()[0]).getByTestId('group-count'))
    expect(rowsShown()).toBe(shown - 2)
    await userEvent.click(within(groups()[0]).getByTestId('group-count'))
    // in its column and its bar too
    expect(within(screen.getAllByTestId('report-row')[2]).getByRole('link', { name: 'Hill Dairy' })).toHaveAttribute('href', rowHref('pantry.supplier', ids.dairy))
    expect(screen.getByTestId(`chart-bar-${ids.dairy}`)).toHaveTextContent('Hill Dairy')
  })
  await step(/^the file names the same groups/, async () => {
    expect(lines.filter((l) => /\(\d\)/.test(l))).toEqual(['Lakeside Farm (2),,,12', 'Hill Dairy (1),,,2', 'Total (3),,,14'])
    expect(lines.at(-2)).toMatch(/Milk,Hill Dairy,2$/)
    expect(lines.join()).not.toContain(ids.farm)
    // Someone who may read items but not suppliers sees plain words, on screen and in the file.
    await admin.delete(`/api/table/Permission/${encodeURIComponent((await admin.get<{ data: { row_id: string }[] }>(`/api/table/Permission?filters=${encodeURIComponent(JSON.stringify([['ref_table', '=', 'pantry.supplier'], ['operation', '=', 'read']]))}`)).data[0].row_id)}`)
    await grantRole(admin, { role: 'Report Opener', table: 'Report', can_read: true })
    const reader = await createUser({ roles: ['Report Opener'] })
    files = onThePage(reader, 'By supplier')
    await waitFor(() => expect(groups()[0]).toHaveTextContent(UNSEEN_ROW), LONG)
    expect(within(groups()[0]).queryByRole('link')).not.toBeInTheDocument()
    const file = (await exported(files)).join('\n')
    expect(file).toContain(`${UNSEEN_ROW} (2)`)
    expect(file).not.toMatch(new RegExp(`Lakeside|${ids.farm}`))
  })
}, 90_000)

scenario('Filters changed but not run', async ({ admin }, step) => {
  let files: Blob[] = []
  let lines: string[] = []
  let ran = 0
  await step(/^the user has run the script report/, async () => {
    await pantry(admin); await lowStock(admin)
    files = onThePage(admin, 'Low stock')
    await answered(['Flour', 'Milk', 'Rice'])
    ran = runs
  })
  await step(/^the user changes its filter/, async () => {
    await userEvent.clear(screen.getByLabelText('Below'))
    await userEvent.type(screen.getByLabelText('Below'), '3')
    lines = await exported(files)
  })
  await step(/the rows on screen/, async () => { expect(lines).toEqual(['item_name,quantity', 'Flour,9', 'Milk,2', 'Rice,3']) })
  await step(/not run again/, async () => { expect(runs).toBe(ran) })
}, 90_000)
