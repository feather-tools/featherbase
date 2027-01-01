// #1665: picking several rows of the kit's list on an app's page and acting on them all, against the in-process
// server, which checks each row against the person's own permission.
import { waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { forgetOpens } from '@featherbase/ui-kit'
import { scenarioFor } from 'server/test/scenario'
import { grantRole } from 'server/test/fixtures'
import type { TestClient } from 'feather-testing-postgres'
import { LONG, TABLE, leavePantry, names, openAdmin, openPage, pantry } from '../pantry-app'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'list-view')

afterEach(async () => { vi.restoreAllMocks(); await leavePantry() })

const THREE = [['Cumin', 'Bottom', 1], ['Beans', 'Top', 2], ['Apricots', 'Top', 5]] as const
const pick = async (list: HTMLElement, ...items: string[]) => {
  for (const item of items) await userEvent.click(await within(list).findByRole('checkbox', { name: `Select ${item}` }, LONG))
}
const setShelf = async (list: HTMLElement, shelf: string) => {
  await userEvent.selectOptions(await within(list).findByRole('combobox', { name: 'Field to edit' }, LONG), 'Shelf')
  await userEvent.type(within(list).getByRole('textbox', { name: 'New value' }), shelf)
  await userEvent.click(within(list).getByRole('button', { name: 'Apply' }))
}
/** Every item's shelf, as the server has it. */
const shelves = async (admin: TestClient) => Object.fromEntries(
  (await admin.get<{ data: { item_name: string; shelf: string }[] }>(`/api/table/${encodeURIComponent(TABLE)}?fields=${encodeURIComponent('["item_name","shelf"]')}`))
    .data.map((row) => [row.item_name, row.shelf]))

scenario("Several rows changed on an app's page", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots" and "Beans" on the shelf "Top" and "Cumin" on the shelf "Bottom"', async () => {
    user = await pantry(admin, createUser, THREE)
    await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_write: true })
  })
  await step('the user picks "Apricots" and "Beans" on the app\'s page and sets their Shelf to "Bottom"', async () => {
    list = await openPage(user)
    await pick(list, 'Apricots', 'Beans')
    expect(within(list).getByTestId('bulk-count')).toHaveTextContent('2 selected')
    await setShelf(list, 'Bottom')
  })
  const allBottom = (rows: HTMLElement) => waitFor(() => {
    expect(within(rows).getAllByText('Bottom')).toHaveLength(3)
    expect(within(rows).queryByText('Top')).not.toBeInTheDocument()
  }, LONG)
  await step('the app\'s page shows all three items on the shelf "Bottom"', async () => {
    await allBottom(within(list).getByTestId('list-rows'))
    expect(within(list).queryByTestId('bulk-bar')).not.toBeInTheDocument()
  })
  await step("the Admin's list shows the same", async () => {
    await allBottom(await within(await openAdmin(user)).findByTestId('list-rows', {}, LONG))
  })
}, 90_000)

scenario('One picked row the user may not change', async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the user added the item "Apricots", may change only the items they added, and "Beans" was added by someone else', async () => {
    user = await pantry(admin, createUser, [['Beans', 'Top', 2]])
    await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_write: true, can_create: true, own_rows_only: true })
    await user.post('/api/save_row', { table: TABLE, row: { item_name: 'Apricots', shelf: 'Top', quantity: 5 } })
  })
  await step('the user picks both on the app\'s page and sets their Shelf to "Bottom"', async () => {
    list = await openPage(user)
    // Which Tables the person may open is asked by the page's sign-in cookie, which this test server does not carry: the
    // page's own sign-in goes with that one question here.
    forgetOpens()
    const bridged = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => String(input) === '/api/navigable_tables'
      ? bridged(input, { ...init, headers: { Authorization: `Bearer ${user.token}` } })
      : bridged(input, init))
    await pick(list, 'Apricots', 'Beans')
    await setShelf(list, 'Bottom')
  })
  await step('the app\'s page says that no rows were changed and names "Beans" as a link', async () => {
    const refusal = await within(list).findByTestId('bulk-error', {}, LONG)
    expect(refusal).toHaveTextContent('No rows were changed. Beans: ')
    expect(await within(refusal).findByRole('link', { name: 'Beans' }, LONG)).toBeInTheDocument()
  })
  await step('both items stay on the shelf "Top"', async () => {
    expect(await shelves(admin)).toEqual({ Apricots: 'Top', Beans: 'Top' })
    expect(within(list).getByTestId('bulk-count')).toHaveTextContent('2 selected')
  })
}, 90_000)

scenario("Several rows deleted on an app's page", async ({ admin, createUser }, step) => {
  let user = admin
  let list!: HTMLElement
  await step('the items "Apricots", "Beans" and "Cumin", which the user may delete', async () => {
    user = await pantry(admin, createUser, THREE)
    await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_delete: true })
  })
  await step('the user picks "Apricots" and "Beans" on the app\'s page, chooses Delete rows and confirms', async () => {
    list = await openPage(user)
    await pick(list, 'Apricots', 'Beans')
    await userEvent.click(await within(list).findByRole('button', { name: 'Delete rows' }, LONG))
    // Changing the rows is not theirs, so it is not offered.
    expect(within(list).queryByRole('combobox', { name: 'Field to edit' })).not.toBeInTheDocument()
    // #1966: this page has no toasts to offer Undo in, so it asks first, and says where the rows can be restored.
    const asked = await within(list).findByRole('dialog', {}, LONG)
    expect(asked).toHaveTextContent('They leave the list, and stay under Status: Deleted, where each can be restored.')
    await userEvent.click(within(asked).getByTestId('bulk-delete-confirm'))
  })
  await step('the app\'s page lists only "Cumin", with a total of 1', async () => {
    await waitFor(() => expect(names(list)).toEqual(['Cumin']), LONG)
    expect(within(list).getByTestId('list-total')).toHaveTextContent('1 total')
    expect(await shelves(admin)).toEqual({ Cumin: 'Bottom' })
  })
}, 90_000)
