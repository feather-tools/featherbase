// #1667: the kit's import on an app's page: TableImport mounted alone at the made-up pantry app's address, naming only
// the Table, against the in-process server. The Admin's wizard is made of the same parts (apps/web/test/import-*.test.tsx).
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { PlatformProvider, TableImport, TableList, pageCalls, signPageCallsAs, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { grantRole, makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { LONG, TABLE, leavePantry, pantry } from '../pantry-app'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'spreadsheet-import')
afterEach(async () => { await leavePantry(); thisPageIsTheAdmin() })

const csv = (lines: string[], name = 'stock.csv') => new File([lines.join('\n')], name, { type: 'text/csv' })

/** The app's page, signed in as its own client is. */
function openImport(as: TestClient, table = TABLE, withList = false) {
  document.body.innerHTML = ''
  history.replaceState(null, '', '/pantry/import')
  localStorage.setItem('fc_token', as.token!)
  thisPageIsTheAdmin(false)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}>{withList && <TableList table={table} />}<TableImport table={table} /></PlatformProvider>)
}
const pick = async (file: File) => userEvent.upload(await screen.findByTestId('iw-file-input', {}, LONG), file)
/** What each file column offers and has chosen: its header, and the Table's column it feeds. */
const matching = async () => {
  const grid = await screen.findByTestId('iw-mapping-0', {}, LONG)
  return Object.fromEntries(within(grid).getAllByRole('combobox').map((box) => [box.getAttribute('aria-label')!.replace('Column for ', ''), (box as HTMLSelectElement).value]))
}
const counts = async (admin: TestClient) => Object.fromEntries((await admin.get<{ data: { item_name: string; quantity: number }[] }>(
  `/api/table/${encodeURIComponent(TABLE)}?fields=${encodeURIComponent('["item_name","quantity"]')}`)).data.map((row) => [row.item_name, Number(row.quantity)]))

scenario("Import a stock list on the app's own page", async ({ admin, createUser }, step) => {
  let asha!: TestClient
  await step('a pantry app whose page offers importing into its items', () => {})
  await step('the pantry holds 60 of "Rice" and 20 of "Salt"', async () => {
    await pantry(admin, createUser, [['Rice', 'Top', 60], ['Salt', 'Top', 20]])
  })
  await step('Asha, who cannot use the Admin, may add and change the items', async () => {
    // Everyone signed in may, through All: a role of her own would let her into the Admin.
    await grantRole(admin, { role: 'All', table: TABLE, can_write: true, can_create: true })
    asha = await createUser({ email: 'asha@example.test', roles: [] })
    expect(await asha.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step('Asha picks a file with 65 of "Rice", 20 of "Salt" and 90 of "Dal" on that page and matches on the name', async () => {
    openImport(asha, TABLE, true)
    await pick(csv(['Item name,Quantity', 'Rice,65', 'Salt,20', 'Dal,90']))
    expect(await matching()).toEqual({ 'Item name': 'item_name', Quantity: 'quantity' })
    await userEvent.selectOptions(screen.getByTestId('iw-key-0'), 'item_name')
  })
  await step('the page says 1 row changes, 1 is unchanged and 1 is added', async () => {
    expect(await screen.findByTestId('iw-preview-0', {}, LONG)).toHaveTextContent('1 row changes · 1 unchanged · 1 added · 0 skipped · 0 refused')
  })
  await step('nothing in the pantry has changed yet', async () => { expect(await counts(admin)).toEqual({ Rice: 60, Salt: 20 }) })
  await step('she imports the file', async () => { await userEvent.click(screen.getByTestId('iw-import')) })
  await step('the pantry holds 65 of "Rice", 20 of "Salt" and 90 of "Dal"', async () => {
    expect(await screen.findByTestId('iw-result-0', {}, LONG)).toHaveTextContent('Recorded 2 processed matches and added 1 row in Item')
    expect(await counts(admin)).toEqual({ Rice: 65, Salt: 20, Dal: 90 })
    // The list beside it on the page shows them, unasked.
    await within(screen.getByTestId('table-list')).findByText('Dal', {}, LONG)
    const runs = await admin.get<{ data: Record<string, unknown>[] }>(`/api/table/Import%20Log?fields=${encodeURIComponent('["ref_table","file_name","updated","inserted"]')}`)
    expect(runs.data).toEqual([expect.objectContaining({ ref_table: TABLE, file_name: 'stock.csv', updated: 2, inserted: 1 })])
  })
  await step("she is still on the app's page", () => { expect(location.pathname).toBe('/pantry/import') })
}, 60_000)

scenario("A workbook's sheet is picked first", async ({ admin, createUser }, step) => {
  await step('a pantry app whose page offers importing into its items', async () => {
    const asha = await pantry(admin, createUser, [])
    await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_create: true })
    openImport(asha)
  })
  await step('a person picks a workbook with the sheets "Prices" and "Notes"', async () => {
    const XLSX = await import('xlsx')
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Item name', 'Quantity'], ['Rice', 5]]), 'Prices')
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Remark'], ['Ask again in May']]), 'Notes')
    await pick(new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], 'stock.xlsx'))
  })
  await step('the page asks which sheet to import, and nothing is matched yet', async () => {
    const sheets = await screen.findByRole('group', { name: 'Which sheet?' }, LONG)
    expect(within(sheets).getAllByRole('radio').map((r) => (r as HTMLInputElement).checked)).toEqual([false, false])
    expect(screen.queryByTestId('iw-mapping-0')).toBeNull()
    expect(screen.queryByTestId('iw-import')).toBeNull()
  })
  await step('the person picks "Prices"', () => userEvent.click(screen.getByRole('radio', { name: /Prices/ })))
  await step('only the columns of "Prices" are offered for matching', async () => {
    expect(await matching()).toEqual({ 'Item name': 'item_name', Quantity: 'quantity' })
  })
}, 60_000)

scenario('Two people, two sets of columns', async ({ admin, createUser }, step) => {
  const PRICES = 'Aisle Price List'
  const people: Record<string, TestClient> = {}
  const seen: Record<string, { offered: string[]; matched: Record<string, string> }> = {}
  await step('a price list whose cost column only buyers may read and change', async () => {
    await makeTable(admin, { name: PRICES, id_pattern: 'APL-.###', columns: ['item', 'price:Int', { column_name: 'cost', column_type: 'Int', tier: 'restricted' }] })
    const all = { table: PRICES, can_read: true, can_write: true, can_create: true }
    await grantRole(admin, { role: 'Shop Assistant', ...all })
    await grantRole(admin, { role: 'Buyer', ...all })
    await grantRole(admin, { role: 'Buyer', ...all, tier: 'restricted' })
    people.buyer = await createUser({ roles: ['Buyer'] })
    people.shop = await createUser({ roles: ['Shop Assistant'] })
  })
  await step('a buyer and a shop assistant each open the import with a file of names, prices and costs', async () => {
    for (const [who, person] of Object.entries(people)) {
      openImport(person, PRICES)
      await pick(csv(['Item,Price,Cost', 'Rice,60,41']))
      const matched = await matching()
      seen[who] = { matched, offered: within(screen.getByRole('combobox', { name: 'Column for Cost' })).getAllByRole('option').map((o) => (o as HTMLOptionElement).value).filter(Boolean) }
    }
  })
  await step('the buyer is offered the cost column', () => {
    expect(seen.buyer).toEqual({ matched: { Item: 'item', Price: 'price', Cost: 'cost' }, offered: ['row_id', 'item', 'price', 'cost'] })
  })
  await step("the shop assistant is not, and the file's cost column stays unmatched", () => {
    expect(seen.shop).toEqual({ matched: { Item: 'item', Price: 'price', Cost: '' }, offered: ['row_id', 'item', 'price'] })
  })
}, 60_000)

scenario('Rows the person may not change are left out', async ({ admin, createUser }, step) => {
  let asha!: TestClient
  await step('a pantry where Asha may read every item but change only the ones she added', async () => {
    asha = await pantry(admin, createUser, [])
    await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_write: true, can_create: true, own_rows_only: true })
  })
  await step('Asha added "Rice" and Ben added "Salt"', async () => {
    await asha.post('/api/save_row', { table: TABLE, row: { item_name: 'Rice', quantity: 1 } })
    const ben = await createUser({ roles: ['Pantry Reader'] })
    await ben.post('/api/save_row', { table: TABLE, row: { item_name: 'Salt', quantity: 1 } })
  })
  await step('Asha imports a file with new counts for both, matched on the name', async () => {
    openImport(asha)
    await pick(csv(['Item name,Quantity', 'Rice,5', 'Salt,6']))
    await userEvent.selectOptions(await screen.findByTestId('iw-key-0', {}, LONG), 'item_name')
    await userEvent.click(screen.getByTestId('iw-import'))
  })
  await step('the page names the row of "Salt" as the one she may not change, and nothing has changed yet', async () => {
    expect(await screen.findByTestId('iw-check-0', {}, LONG)).toHaveTextContent('1 row ready, 1 with problems: row 3:')
    expect(await counts(admin)).toEqual({ Rice: 1, Salt: 1 })
  })
  await step('she imports the rest', async () => { await userEvent.click(await screen.findByRole('button', { name: 'Import anyway (skip 1 row)' })) })
  await step('the count of "Rice" is new and the count of "Salt" is as it was', async () => {
    expect(await screen.findByTestId('iw-result-0', {}, LONG)).toHaveTextContent('1 row not imported (first: row 3:')
    expect(await counts(admin)).toEqual({ Rice: 5, Salt: 1 })
  })
}, 60_000)

scenario('Someone who may only look', async ({ admin, createUser }, step) => {
  let reader!: TestClient
  await step('a person who may read the price list but not add or change its rows', async () => { reader = await pantry(admin, createUser, []) })
  await step('they open the page that offers importing into it', () => openImport(reader))
  await step('the page says they may not import, and offers no file picker', async () => {
    expect(await screen.findByTestId('table-import-closed', {}, LONG)).toHaveTextContent('You may look at these rows, but not add or change them.')
    expect(screen.queryByTestId('iw-file-input')).toBeNull()
  })
}, 60_000)

test('someone who may only change rows has to match them', async ({ admin, createUser }) => {
  const asha = await pantry(admin, createUser, [['Rice', 'Top', 1]])
  await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_write: true })
  openImport(asha)
  await pick(csv(['Item name,Quantity', 'Rice,5', 'Dal,6']))
  expect(await screen.findByTestId('iw-key-0', {}, LONG)).not.toHaveTextContent('append every row')
  expect(screen.getByTestId('iw-import')).toBeDisabled()
  await userEvent.selectOptions(screen.getByTestId('iw-key-0'), 'item_name')
  await userEvent.click(screen.getByTestId('iw-import'))
  expect(await screen.findByTestId('iw-check-0', {}, LONG)).toHaveTextContent('1 row ready, 1 with problems: row 3:')
  await userEvent.click(screen.getByTestId('iw-import'))
  await screen.findByTestId('iw-result-0', {}, LONG)
  expect(await counts(admin)).toEqual({ Rice: 5 })
}, 60_000)

test('adding rows that are already there, and changing many, each ask first', async ({ admin, createUser }) => {
  const items = Array.from({ length: 21 }, (_, n) => [`Item ${n + 1}`, 'Top', 1] as const)
  const asha = await pantry(admin, createUser, items)
  await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_write: true, can_create: true })
  openImport(asha)
  await pick(csv(['Item name,Quantity', ...items.map(([name]) => `${name},2`)]))
  await userEvent.click(await screen.findByTestId('iw-import', {}, LONG))
  expect(await screen.findByTestId('iw-append-warning', {}, LONG)).toHaveTextContent('Appending adds 21 more rows to Item')
  expect(Object.values(await counts(admin)).every((n) => n === 1)).toBe(true)

  await userEvent.selectOptions(screen.getByTestId('iw-key-0'), 'item_name')
  await userEvent.click(await screen.findByTestId('iw-import', {}, LONG))
  fireEvent.change(await screen.findByTestId('iw-confirm-input', {}, LONG), { target: { value: '20' } })
  expect(screen.getByTestId('iw-confirm-go')).toBeDisabled()
  fireEvent.change(screen.getByTestId('iw-confirm-input'), { target: { value: '21' } })
  await userEvent.click(screen.getByTestId('iw-confirm-go'))
  await screen.findByTestId('iw-result-0', {}, LONG)
  await waitFor(async () => expect(Object.values(await counts(admin)).every((n) => n === 2)).toBe(true))
}, 60_000)
