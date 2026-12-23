// #1667: past imports and their undo under the kit's import on an app's page, at the made-up pantry app's address and
// against the in-process server. Who may see and undo what is server/test/import/past-imports.test.ts's.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { PlatformProvider, TableImport, pageCalls, signPageCallsAs, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { LONG, TABLE, leavePantry, pantry } from '../pantry-app'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'import-history-and-undo')
afterEach(async () => { await leavePantry(); thisPageIsTheAdmin() })

const PATH = `/api/table/${encodeURIComponent(TABLE)}`
const csv = (lines: string[], name = 'stock.csv') => new File([lines.join('\n')], name, { type: 'text/csv' })
function openImport(as: TestClient) {
  document.body.innerHTML = ''
  history.replaceState(null, '', '/pantry/import')
  localStorage.setItem('fc_token', as.token!)
  thisPageIsTheAdmin(false)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><TableImport table={TABLE} /></PlatformProvider>)
}
const counts = async (admin: TestClient) => Object.fromEntries((await admin.get<{ data: { item_name: string; quantity: number }[] }>(
  `${PATH}?fields=${encodeURIComponent('["item_name","quantity"]')}`)).data.map((row) => [row.item_name, Number(row.quantity)]))
const bring = (as: TestClient, run_id: string, rows: Record<string, unknown>[], more = {}) =>
  as.post(`${PATH}:import`, { rows, context: { run_id, file_name: `${run_id}.csv` }, ...more })

scenario("Undo a wrong stock list on the app's own page", async ({ admin, createUser }, step) => {
  let asha!: TestClient
  const past = () => within(screen.getByTestId('iw-run-history'))
  await step('a pantry app whose page offers importing into its items', () => {})
  await step('the pantry holds 60 of "Rice"', async () => { await pantry(admin, createUser, [['Rice', 'Top', 60]]) })
  await step('Asha, who cannot use the Admin, may add, change and delete the items', async () => {
    await grantRole(admin, { role: 'All', table: TABLE, can_write: true, can_create: true, can_delete: true })
    asha = await createUser({ email: 'asha@example.test', roles: [] })
    expect(await asha.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step('Asha imports a file with 65 of "Rice" and 90 of "Dal", matched on the name', async () => {
    openImport(asha)
    await userEvent.upload(await screen.findByTestId('iw-file-input', {}, LONG), csv(['Item name,Quantity', 'Rice,65', 'Dal,90']))
    await userEvent.selectOptions(await screen.findByTestId('iw-key-0', {}, LONG), 'item_name')
    await screen.findByTestId('iw-preview-0', {}, LONG)
    await waitFor(() => expect(screen.getByTestId('iw-import')).toBeEnabled(), LONG)
    await userEvent.click(screen.getByTestId('iw-import'))
  })
  await step('the page lists that import with 1 processed match and 1 added', async () => {
    expect(await screen.findByTestId('iw-run-0', {}, LONG)).toHaveTextContent('stock.csv — 1 processed match · 1 added · 0 failed')
  })
  await step('she opens it', async () => { await userEvent.click(screen.getByTestId('iw-run-open-0')) })
  await step('it names "Rice" as changed and "Dal" as added', async () => {
    const rows = await screen.findByTestId('import-run-rows', {}, LONG)
    await waitFor(() => expect(within(rows).getAllByRole('listitem').map((li) => li.textContent).sort()).toEqual(['Dal added', 'Rice changed']), LONG)
    expect(past().getByTestId('import-run-opened')).toHaveTextContent('by you')
  })
  await step('she undoes it', async () => {
    await userEvent.click(screen.getByTestId('iw-revert-open-h0'))
    expect(await screen.findByTestId('iw-revert-preview-h0', {}, LONG)).toHaveTextContent('Will restore 1 updated row and delete 1 added row.')
    // The keyboard's place is at the answer, not back at the top of the page.
    expect(screen.getByTestId('iw-revert-h0')).toHaveFocus()
    expect(await counts(admin)).toEqual({ Rice: 65, Dal: 90 })
    await userEvent.click(screen.getByTestId('iw-revert-confirm-h0'))
  })
  await step('the pantry holds 60 of "Rice" and no "Dal"', async () => {
    await screen.findByTestId('iw-revert-result-h0', {}, LONG)
    expect(await counts(admin)).toEqual({ Rice: 60 })
  })
  await step('the page says the import was reverted', async () => {
    expect(screen.getByTestId('iw-revert-result-h0')).toHaveTextContent('Reverted: 1 restored, 1 deleted')
    // And to whoever opens the page afresh, without offering it again.
    openImport(asha)
    expect(await screen.findByTestId('iw-run-0', {}, LONG)).toHaveTextContent('reverted')
    expect(screen.queryByTestId('iw-revert-open-h0')).not.toBeInTheDocument()
  })
  await step("she is still on the app's page", () => { expect(location.pathname).toBe('/pantry/import') })
}, 60_000)

test('someone who may only add rows sees their import, and why they cannot undo it', async ({ admin, createUser }) => {
  await pantry(admin, createUser, [])
  await grantRole(admin, { role: 'All', table: TABLE, can_create: true })
  const ben = await createUser({ email: 'ben@example.test', roles: [] })
  await bring(ben, 'bens', [{ item_name: 'Rice', shelf: 'Top', quantity: 1 }])
  await bring(admin, 'not-his', [{ item_name: 'Salt', shelf: 'Top', quantity: 1 }])
  openImport(ben)
  const past = await screen.findByTestId('iw-run-history', {}, LONG)
  expect(past).toHaveTextContent('bens.csv — 0 processed matches · 1 added · 0 failed')
  expect(past).not.toHaveTextContent('not-his')
  expect(screen.getByTestId('iw-run-no-undo-0')).toHaveTextContent('you may not delete rows here')
  expect(screen.queryByTestId('iw-revert-open-h0')).not.toBeInTheDocument()
}, 60_000)

test('a row edited since is a link by its name, left alone, and undone only when asked for by name', async ({ admin, createUser }) => {
  await pantry(admin, createUser, [['Rice', 'Top', 60], ['Salt', 'Top', 20]])
  await grantRole(admin, { role: 'Keeper', table: TABLE, can_read: true, can_write: true, can_create: true })
  const chitra = await createUser({ email: 'chitra@example.test', roles: ['Keeper'] })
  await bring(chitra, 'wrong', [{ item_name: 'Rice', quantity: 65 }, { item_name: 'Salt', quantity: 25 }], { key_column: 'item_name' })
  await bring(admin, 'later', [{ item_name: 'Salt', quantity: 26 }], { key_column: 'item_name' })
  openImport(chitra)
  await userEvent.click(await screen.findByTestId('iw-revert-open-h0', {}, LONG))
  const preview = await screen.findByTestId('iw-revert-preview-h0', {}, LONG)
  await waitFor(() => expect(preview).toHaveTextContent('Will restore 1 updated row and delete 0 added rows; skipping Salt (edited after this import).'), LONG)
  await waitFor(() => expect(within(preview).getByRole('link', { name: 'Salt' })).toHaveAttribute('href', expect.stringContaining('item')), LONG)
  await userEvent.click(screen.getByTestId('iw-revert-confirm-h0'))
  await userEvent.click(await screen.findByTestId('iw-revert-override-h0', {}, LONG))
  await waitFor(() => expect(screen.getByTestId('iw-revert-result-h0')).toHaveTextContent('Reverted: 1 restored'), LONG)
  await waitFor(async () => expect(await counts(admin)).toEqual({ Rice: 60, Salt: 20 }), LONG)
}, 60_000)

test('an import whose every row was edited since offers undoing them at once, and says after that it was put back', async ({ admin, createUser }) => {
  await pantry(admin, createUser, [['Salt', 'Top', 20]])
  await bring(admin, 'wrong', [{ item_name: 'Salt', quantity: 25 }], { key_column: 'item_name' })
  await bring(admin, 'later', [{ item_name: 'Salt', quantity: 26 }], { key_column: 'item_name' })
  openImport(admin)
  await userEvent.click(await screen.findByTestId('iw-revert-open-h1', {}, LONG))
  expect(await screen.findByTestId('iw-revert-confirm-h1', {}, LONG)).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Revert the edited row anyway' }))
  expect(await screen.findByTestId('iw-revert-result-h1', {}, LONG)).toHaveTextContent('Reverted: 1 restored, 0 deleted')
  expect(await counts(admin)).toEqual({ Salt: 20 })
  await userEvent.click(screen.getByTestId('iw-run-open-1'))
  await waitFor(() => expect(screen.getByTestId('import-run-rows')).toHaveTextContent('Salt changed, put back since'), LONG)
}, 60_000)

test('a long list of rows left alone is cut short, the rest a press away', async ({ admin, createUser }) => {
  const items = Array.from({ length: 13 }, (_, i) => [`Item ${i + 1}`, 'Top', 1] as const)
  await pantry(admin, createUser, items)
  await bring(admin, 'mostly-same', items.map(([item_name], i) => ({ item_name, quantity: i ? 1 : 2 })), { key_column: 'item_name' })
  openImport(admin)
  await userEvent.click(await screen.findByTestId('iw-revert-open-h0', {}, LONG))
  const preview = await screen.findByTestId('iw-revert-preview-h0', {}, LONG)
  expect(preview.textContent!.split('(no changes to undo)')).toHaveLength(11)
  await userEvent.click(within(preview).getByRole('button', { name: '2 more' }))
  expect(preview.textContent!.split('(no changes to undo)')).toHaveLength(13)
}, 60_000)
