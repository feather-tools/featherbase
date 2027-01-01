// #859, #1966: a row put away without losing it. On a person's own Table the form's Delete keeps the row, asks
// nothing and offers Undo, and a deleted row offers Restore. One of the platform's own records (a letterhead here) is
// not kept when deleted, so its form still has Retire and Reactivate, and its refused delete offers Retire instead.
// The list leaves such rows out until asked.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tableSlug } from 'shared'
import { vi } from 'vitest'
import { test, expect, renderApp } from './pg-test'

const TABLE = 'Retire Bin'
const path = `/featherbase/admin/table/${encodeURIComponent(tableSlug(TABLE))}`
const api = `/api/table/${encodeURIComponent(TABLE)}`
const WAIT = { timeout: 15_000 }
const SAMPLE = `${api}/${encodeURIComponent('Sample plant')}`

type Admin = Parameters<typeof renderApp>[1]
const pathOf = (router: unknown) => (router as { state: { location: { pathname: string } } }).state.location.pathname

async function seed(admin: Admin) {
  await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', columns: [
    { column_name: 'city', column_type: 'Data', in_list_view: true },
  ] })
  await admin.post(api, { row_id: 'Riverside', city: 'Kochi' })
  await admin.post(api, { row_id: 'Sample plant', city: 'Nowhere' })
}

/** One of the platform's own records, which its Table does not keep once deleted. */
const HEAD = 'Letter Head'
const headApi = `/api/table/${encodeURIComponent(HEAD)}/${encodeURIComponent('Retire Head')}`
const headPath = `/featherbase/admin/table/${encodeURIComponent(tableSlug(HEAD))}/row/${encodeURIComponent('Retire Head')}`
const seedHead = (admin: Admin) => admin.post('/api/save_row', { table: HEAD, row: { row_id: 'Retire Head', header_html: '<p>Head</p>' } })

test('#1966 Delete from the form asks nothing, says so on the list with Undo, and Undo brings the row back', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  const { router } = await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  const del = await screen.findByTestId('form-delete', {}, WAIT)
  // Delete is the one way to put the row away: no Retire beside it.
  expect(screen.queryByTestId('form-retire')).not.toBeInTheDocument()
  await user.click(del)
  expect(screen.queryByTestId('delete-row-dialog')).not.toBeInTheDocument()

  await waitFor(() => expect(pathOf(router)).toBe(path), WAIT)
  // The row's title as the platform names it (here its city), not its ID.
  expect(await screen.findByTestId('deleted-notice', {}, WAIT)).toHaveTextContent(/^“Nowhere” deleted$/)
  await waitFor(() => expect(screen.getByTestId('list-rows').textContent).toContain('Riverside'), WAIT)
  expect(screen.getByTestId('list-rows').textContent).not.toContain('Sample plant')
  // Kept: out of the list, still there by its ID.
  const kept = await admin.get<{ retired_at: unknown; retired_reason: unknown }>(SAMPLE)
  expect(kept.retired_at).not.toBeNull()
  expect(kept.retired_reason).toBeNull()

  const undo = screen.getByTestId('toast-action')
  expect(undo).toHaveTextContent(/^Undo$/)
  await user.click(undo)
  await waitFor(() => expect(screen.getByTestId('list-rows').textContent).toContain('Sample plant'), WAIT)
  expect((await admin.get<{ retired_at: unknown }>(SAMPLE)).retired_at).toBeNull()
}, 40_000)

test("#1966 a deleted row's form says Deleted, by whom and when, offers no Delete, and Restore puts it back", async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.delete(SAMPLE)
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  expect(await screen.findByTestId('retired-badge', {}, WAIT)).toHaveTextContent(/^Deleted$/)
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent(/^Deleted .+ by \S.*$/), WAIT)
  expect(screen.queryByTestId('retired-reason')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Record actions' }))
  const restore = await screen.findByTestId('form-reactivate', {}, WAIT)
  expect(restore).toHaveTextContent(/^Restore$/)
  expect(screen.queryByTestId('form-delete')).not.toBeInTheDocument()
  expect(screen.queryByTestId('form-retire')).not.toBeInTheDocument()
  await user.click(restore)
  await waitFor(() => expect(screen.queryByTestId('retired-notice')).toBeNull(), WAIT)
  expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument()
  expect((await admin.get<{ retired_at: unknown }>(SAMPLE)).retired_at).toBeNull()
}, 40_000)

// The form no longer asks for a reason; one given another way (the API's retire) is still said.
test('#859 a reason given when the row was put away is said on its form and in its history', async ({ admin }) => {
  await seed(admin)
  await admin.post(`${SAMPLE}:retire`, { reason: 'Not a real location' })
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  expect((await screen.findByTestId('retired-reason', {}, WAIT)).textContent).toBe('Not a real location')
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
  await waitFor(() => expect(screen.getAllByTestId('activity-retired-reason')[0].textContent).toBe('Reason: Not a real location'), WAIT)
}, 40_000)

test("#859 Retire on one of the platform's own records asks nothing, then Reactivate puts it back", async ({ admin }) => {
  const user = userEvent.setup()
  await seedHead(admin)
  await renderApp(headPath, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  const retire = await screen.findByTestId('form-retire', {}, WAIT)
  expect(retire).toHaveTextContent(/^Retire$/)
  await user.click(retire)
  expect(screen.queryByTestId('retire-row-dialog')).not.toBeInTheDocument()
  expect(await screen.findByTestId('retired-notice', {}, WAIT)).toBeInTheDocument()
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
  expect(screen.queryByTestId('retired-reason')).not.toBeInTheDocument()
  expect((await admin.get<{ retired_at: unknown }>(headApi)).retired_at).not.toBeNull()

  await user.click(screen.getByRole('button', { name: 'Record actions' }))
  const reactivate = await screen.findByTestId('form-reactivate', {}, WAIT)
  expect(reactivate).toHaveTextContent(/^Reactivate$/)
  await user.click(reactivate)
  await waitFor(() => expect(screen.queryByTestId('retired-notice')).toBeNull(), WAIT)
  expect((await admin.get<{ retired_at: unknown }>(headApi)).retired_at).toBeNull()
}, 40_000)

test("#859 a delete of one of the platform's own records refused by its history offers Retire instead, which retires it", async ({ admin }) => {
  const user = userEvent.setup()
  await seedHead(admin)
  await admin.post('/api/table/Comment', { ref_table: HEAD, ref_name: 'Retire Head', content: 'keep this' })
  await renderApp(headPath, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId('form-delete', {}, WAIT))
  await user.click(within(screen.getByTestId('delete-row-dialog')).getByTestId('delete-row-confirm'))
  const refusal = await screen.findByTestId('delete-row-error', {}, WAIT)
  // #1348 (UI owner): a refusal is advice, not a data problem: body text in ink, not red, and the warning that
  // a delete cannot be undone goes, since nothing was deleted.
  expect(refusal.className.split(' ')).toEqual(expect.arrayContaining(['text-sm', 'text-ink']))
  expect(refusal.className).not.toContain('text-negative')
  expect(refusal).toHaveTextContent(/Retire it instead to take it out of use and keep its history\.$/)
  expect(screen.getByTestId('delete-row-dialog')).not.toHaveTextContent('This cannot be undone.')
  const retire = await screen.findByTestId('delete-row-retire-instead')
  expect(retire).toHaveAccessibleName('Retire Instead')
  await user.click(retire)
  // #1966: no reason is asked: it is retired at once.
  expect(screen.queryByTestId('delete-row-dialog')).not.toBeInTheDocument()
  expect(screen.queryByTestId('retire-row-dialog')).not.toBeInTheDocument()
  expect(await screen.findByTestId('retired-notice', {}, WAIT)).toBeInTheDocument()
  expect((await admin.get<{ retired_at: unknown }>(headApi)).retired_at).not.toBeNull()
}, 40_000)

test('#859 the list leaves retired rows out until asked, and marks them', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.post(`${api}/${encodeURIComponent('Sample plant')}:retire`, { reason: 'Not a real location' })
  await renderApp(path, admin)
  await waitFor(() => expect(screen.getByTestId('list-rows').textContent).toContain('Riverside'), WAIT)
  expect(screen.getByTestId('list-rows').textContent).not.toContain('Sample plant')
  expect(screen.getByTestId('list-total').textContent).toContain('1 total')

  await waitFor(() => expect(screen.getByTestId('list-view')).toHaveAttribute('data-settings', 'loaded'), WAIT)
  await user.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All' }))
  await waitFor(() => expect(screen.getByTestId('list-rows').textContent).toContain('Sample plant'), WAIT)
  expect(screen.getByTestId('list-total').textContent).toContain('2 total')
  expect(within(screen.getByTestId('list-rows')).getAllByTestId('retired-badge')).toHaveLength(1)
}, 40_000)

test('#859 a System Manager deletes a row permanently, seeing what points at it first', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.post('/api/table_def', { name: 'Retire Bin Order', columns: [
    { column_name: 'plant', column_type: 'Reference', reference_table: TABLE },
  ] })
  await admin.post('/api/table/Retire%20Bin%20Order', { plant: 'Sample plant' })
  await admin.post('/api/table/Comment', { ref_table: TABLE, ref_name: 'Sample plant', content: 'made by mistake' })
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId('form-purge', {}, WAIT))
  const dialog = await screen.findByTestId('purge-dialog')
  const group = await within(dialog).findByTestId('purge-group', {}, WAIT)
  expect(group.textContent).toContain('Retire Bin Order')
  expect(group.getAttribute('data-action')).toBe('delete')
  expect(within(dialog).getByTestId('purge-summary').textContent).toContain('1 comment')
  const confirm = within(dialog).getByTestId('purge-confirm')
  await user.type(within(dialog).getByTestId('purge-reason'), 'Created by mistake')
  expect(confirm).toBeDisabled()
  await user.click(within(dialog).getByTestId('purge-links-clear'))
  await waitFor(() => expect(within(dialog).getByTestId('purge-group').getAttribute('data-action')).toBe('clear'), WAIT)
  await user.type(within(dialog).getByTestId('purge-confirm-word'), 'DELETE')
  expect(confirm).toBeEnabled()
  await user.click(confirm)
  await screen.findByTestId('list-view', {}, WAIT)
  const gone = await admin.fetch(`${api}/${encodeURIComponent('Sample plant')}`)
  expect(gone.status).toBe(404)
  const orders = await admin.get<{ data: { plant: string | null }[] }>(`/api/table/Retire%20Bin%20Order?fields=${encodeURIComponent('["plant"]')}`)
  expect(orders.data).toEqual([{ plant: null }])
}, 40_000)

test('#859 Escape closes the Delete With History dialog wherever it was opened, changing nothing', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId('form-purge', {}, WAIT))
  await screen.findByTestId('purge-dialog')
  await user.keyboard('{Escape}')
  await waitFor(() => expect(screen.queryByTestId('purge-dialog')).toBeNull(), WAIT)
  expect((await admin.fetch(`${api}/${encodeURIComponent('Sample plant')}`)).status).toBe(200)
}, 40_000)

/** Opens Sample plant's form and one of its record actions. */
async function recordAction(admin: Admin, action: string) {
  const user = userEvent.setup()
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId(action, {}, WAIT))
  return user
}

// A delete was refused for a row's history, and offered Delete With History instead. Nothing holds a delete now.
test('#1966 a row with history is deleted all the same, and its history is kept with it', async ({ admin }) => {
  await seed(admin)
  await admin.post('/api/table/Comment', { ref_table: TABLE, ref_name: 'Sample plant', content: 'keep this' })
  await recordAction(admin, 'form-delete')
  expect(screen.queryByTestId('delete-row-dialog')).not.toBeInTheDocument()
  expect(await screen.findByTestId('deleted-notice', {}, WAIT)).toHaveTextContent(/^“Nowhere” deleted$/)
  expect(screen.queryByTestId('delete-row-error')).not.toBeInTheDocument()
  expect((await admin.get<{ retired_at: unknown }>(SAMPLE)).retired_at).not.toBeNull()
  const comments = await admin.get<{ data: { content: string }[] }>(
    `/api/table/Comment?fields=${encodeURIComponent('["content"]')}&filters=${encodeURIComponent(JSON.stringify([['ref_table', '=', TABLE], ['ref_name', '=', 'Sample plant']]))}`)
  expect(comments.data.map((c) => c.content.replace(/<[^>]+>/g, ''))).toEqual(['keep this'])
}, 40_000)

test('#859 Restore on a row removed for good meanwhile says why it failed', async ({ admin }) => {
  await seed(admin)
  await admin.post(`${SAMPLE}:retire`, { reason: 'Not a real location' })
  const user = userEvent.setup()
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await screen.findByTestId('retired-badge', {}, WAIT)
  // Its history holds it against a plain delete; a System Manager removes it for good.
  await admin.post(`${api}:purge`, { ids: ['Sample plant'], links: 'clear', reason: 'Created by mistake', confirm: true })
  await user.click(screen.getByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId('form-reactivate', {}, WAIT))
  expect(await screen.findByText(/not found/i, {}, WAIT)).toBeInTheDocument()
}, 40_000)

test('#1966 Delete on a row removed meanwhile says why, and stays on its form', async ({ admin }) => {
  await seed(admin)
  const user = userEvent.setup()
  const { router } = await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  const del = await screen.findByTestId('form-delete', {}, WAIT)
  await admin.delete(`${SAMPLE}?as_if_never=1`)
  await user.click(del)
  expect(await screen.findByTestId('form-banner', {}, WAIT)).toHaveTextContent(/not found/i)
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
  expect(decodeURIComponent(pathOf(router))).toBe(`${path}/row/Sample plant`)
}, 40_000)

test("#859 Retire on one of the platform's own records deleted meanwhile says why", async ({ admin }) => {
  await seedHead(admin)
  const user = userEvent.setup()
  await renderApp(headPath, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  const retire = await screen.findByTestId('form-retire', {}, WAIT)
  await admin.delete(headApi)
  await user.click(retire)
  expect(await screen.findByTestId('form-banner', {}, WAIT)).toHaveTextContent(/not found/i)
  expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument()
}, 40_000)

test('#859 Delete With History of a row deleted meanwhile says why, keeping the dialog open', async ({ admin }) => {
  await seed(admin)
  const user = await recordAction(admin, 'form-purge')
  const dialog = await screen.findByTestId('purge-dialog')
  await within(dialog).findByTestId('purge-summary', {}, WAIT)
  await user.type(within(dialog).getByTestId('purge-reason'), 'Created by mistake')
  await user.type(within(dialog).getByTestId('purge-confirm-word'), 'DELETE')
  await admin.delete(`${SAMPLE}?as_if_never=1`)
  await user.click(within(dialog).getByTestId('purge-confirm'))
  expect(await within(dialog).findByText(/not found/i, {}, WAIT)).toBeInTheDocument()
  expect(screen.getByTestId('purge-dialog')).toBeInTheDocument()
}, 40_000)

test('#859 a click outside Delete With History closes it, deleting nothing', async ({ admin }) => {
  await seed(admin)
  const user = await recordAction(admin, 'form-purge')
  await user.click((await screen.findByTestId('purge-dialog')).parentElement!)
  expect(screen.queryByTestId('purge-dialog')).not.toBeInTheDocument()
  expect((await admin.fetch(SAMPLE)).status).toBe(200)
}, 40_000)

test('#859 Delete With History can go back from clearing the links to deleting what points at the row', async ({ admin }) => {
  await seed(admin)
  await admin.post('/api/table_def', { name: 'Retire Bin Order', columns: [
    { column_name: 'plant', column_type: 'Reference', reference_table: TABLE },
  ] })
  await admin.post('/api/table/Retire%20Bin%20Order', { plant: 'Sample plant' })
  const user = await recordAction(admin, 'form-purge')
  const dialog = await screen.findByTestId('purge-dialog')
  await within(dialog).findByTestId('purge-group', {}, WAIT)
  await user.click(within(dialog).getByTestId('purge-links-clear'))
  await waitFor(() => expect(within(dialog).getByTestId('purge-group').getAttribute('data-action')).toBe('clear'), WAIT)
  await user.click(within(dialog).getByTestId('purge-links-cascade'))
  await waitFor(() => expect(within(dialog).getByTestId('purge-group').getAttribute('data-action')).toBe('delete'), WAIT)
}, 40_000)

/** Requests whose address ends with `suffix` are lost, as offline. */
function dropNetwork(suffix: string) {
  const bridge = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).endsWith(suffix)
      ? Promise.reject(new TypeError('Failed to fetch'))
      : bridge(input, init))
}

test("#859 a retire of one of the platform's own records that the network drops says it failed and leaves it active", async ({ admin }) => {
  const user = userEvent.setup()
  await seedHead(admin)
  await renderApp(headPath, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  const retire = await screen.findByTestId('form-retire', {}, WAIT)
  dropNetwork(':retire')
  await user.click(retire)
  expect(await screen.findByTestId('form-banner')).toHaveTextContent('Retire failed')
  expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument()
  vi.restoreAllMocks()
  expect((await admin.get<{ retired_at: unknown }>(headApi)).retired_at).toBeNull()
})

test('#1966 a restore the network drops says it failed and leaves the row deleted', async ({ admin }) => {
  const user = userEvent.setup()
  await seed(admin)
  await admin.delete(SAMPLE)
  await renderApp(`${path}/row/${encodeURIComponent('Sample plant')}`, admin)
  await screen.findByTestId('retired-badge', {}, WAIT)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  dropNetwork(':reactivate')
  await user.click(await screen.findByTestId('form-reactivate', {}, WAIT))
  expect(await screen.findByTestId('form-banner')).toHaveTextContent('Restore failed')
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
  vi.restoreAllMocks()
  expect((await admin.get<{ retired_at: unknown }>(SAMPLE)).retired_at).not.toBeNull()
})
