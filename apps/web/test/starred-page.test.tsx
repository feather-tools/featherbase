// #1650: the Starred page and what a star does when the server says no. The scenarios are in
// scenarios/starred-records.test.tsx.
import { configure, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, vi } from 'vitest'
import { STARRED_PATH, rowHref, tableHref } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from 'server/src/db'
import { publishTableEvent } from 'server/src/realtime'
import { tableRelation } from 'server/src/table-engine'
import { grantRole, makeTable } from 'server/test/fixtures'
import { moved, type Star } from '../src/lib/stars'
import { test, renderApp } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'

configure({ asyncUtilTimeout: 10_000 })
const TASK = 'Starred Errand'
const ROWS: [string, string, string][] = [['E-1', 'Call the electrician', 'Open'], ['E-2', 'Order the paint', 'Open'], ['E-3', 'Book the van', 'Open'], ['E-4', 'Pay the florist', 'Done']]

/** Four errands, the last one finished, all starred so that E-1 is on top. The person has no Admin. */
async function errands(admin: TestClient, createUser: (o: { email: string; roles: string[] }) => Promise<TestClient>, roles: string[] = []) {
  await makeTable(admin, { name: TASK, id_pattern: 'prompt', title_column: 'title', sort_column: 'row_id', sort_order: 'asc', columns: ['title', 'status'] })
  for (const [row_id, title, status] of ROWS) await admin.post('/api/save_row', { table: TASK, row: { row_id, title, status } })
  await grantRole(admin, { table: TASK, role: 'All', can_read: true })
  for (const role of roles) await grantRole(admin, { table: TASK, role, can_read: true })
  const user = await createUser({ email: 'errands@example.test', roles })
  for (const [row_id] of [...ROWS].reverse()) await user.put('/api/stars', { table: TASK, row_id })
  return user
}
const list = () => screen.findByRole('list', { name: 'Starred records' })
const order = async () => [...(await list()).querySelectorAll('[data-record-link]')].map((a) => a.textContent)
const rowOf = (title: string) => screen.getByRole('button', { name: `Move ${title}` }).closest('li')!
/** Pick a row up by its handle. */
async function start(title: string) {
  const handle = await screen.findByRole('button', { name: `Move ${title}` })
  const event = createEvent.dragStart(handle)
  Object.defineProperty(event, 'dataTransfer', { value: { setData() {}, setDragImage() {} } })
  fireEvent(handle, event)
  return handle
}
const saved = async (as: TestClient) => (await as.get<{ stars: Star[] }>('/api/stars')).stars.map((s) => s.title)

const live = () => JSON.parse(document.documentElement.dataset.realtimeChannels ?? '[]') as string[]
/** Someone else marks an errand Done. */
async function finish(admin: TestClient, row_id: string) {
  const row = await admin.get<Record<string, unknown>>(`/api/table/${encodeURIComponent(TASK)}/${row_id}`)
  await admin.post('/api/save_row', { table: TASK, row: { ...row, status: 'Done' } })
}

let bridge: ReturnType<typeof bridgeRealtime>
beforeEach(() => { vi.stubGlobal('scrollTo', () => {}); bridge = bridgeRealtime() })
afterEach(() => {
  vi.restoreAllMocks()
  // Signed out first: a socket closed while a token is stored schedules a reconnect (#1135).
  localStorage.clear()
  bridge()
  vi.unstubAllGlobals()
})

describe('the Starred page', () => {
  test('each record is a link with its Table and status; without the Admin, and with no page of its app, it is plain text', async ({ admin, createUser }) => {
    const plain = await renderApp(STARRED_PATH, await errands(admin, createUser))
    expect(await order()).toEqual(['Call the electrician', 'Order the paint', 'Book the van'])
    const row = rowOf('Call the electrician')
    expect(within(row).getByTestId('star-table')).toHaveTextContent(TASK)
    expect(within(row).getByTestId('star-status')).toHaveTextContent('Open')
    // #1683: a link would lead them to the Admin, which refuses them.
    expect(within(row).queryByRole('link')).toBeNull()
    plain.unmount()
    await admin.put('/api/stars', { table: TASK, row_id: 'E-1' })
    await renderApp(STARRED_PATH, admin)
    expect(await screen.findByRole('link', { name: 'Call the electrician' })).toHaveAttribute('href', rowHref(TASK, 'E-1'))
  })

  test('the arrow keys move a record, which keeps the focus, and the order is saved', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    const handle = await screen.findByRole('button', { name: 'Move Call the electrician' })
    handle.focus()
    fireEvent.keyDown(handle, { key: 'ArrowDown' })
    await waitFor(async () => expect(await order()).toEqual(['Order the paint', 'Call the electrician', 'Book the van']))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Call the electrician' }))
    await waitFor(async () => expect((await saved(user)).slice(0, 2)).toEqual(['Order the paint', 'Call the electrician']))
  })

  test('at the end of the list an arrow key moves nothing, and any other key is not the handle\'s', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    const handle = await screen.findByRole('button', { name: 'Move Call the electrician' })
    fireEvent.keyDown(handle, { key: 'ArrowUp' })
    expect(fireEvent.keyDown(handle, { key: 'Tab' })).toBe(true)
    // Carried over itself, a row stays where it is.
    await start('Call the electrician')
    fireEvent.dragEnter(rowOf('Call the electrician'))
    fireEvent.drop(window)
    expect(await order()).toEqual(['Call the electrician', 'Order the paint', 'Book the van'])
    expect(await saved(user)).toEqual(ROWS.map(([, title]) => title))
  })

  test('stars that cannot be read are asked for again', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    const real = globalThis.fetch
    let down = true
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
      down && String(input).startsWith('/api/stars') ? Response.json({ error: { type: 'InternalError', message: 'down' } }, { status: 500 }) : real(input, init))
    await renderApp(STARRED_PATH, user)
    await screen.findByText('Your starred records couldn’t be loaded')
    down = false
    fireEvent.click(screen.getByRole('button', { name: 'Try Again' }))
    expect(await order()).toEqual(['Call the electrician', 'Order the paint', 'Book the van'])
  })

  test('while an outside source is slow the other stars show, and its own come when it answers (#1682)', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    const real = globalThis.fetch
    let answer!: () => void
    const slow = new Promise<void>((resolve) => { answer = resolve })
    const all = (await user.get<{ stars: { title: string; table: string }[] }>('/api/stars')).stars
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input) === '/api/stars?wait=all') { await slow; return Response.json({ stars: all }) }
      return String(input) === '/api/stars' && !init?.body ? Response.json({ stars: all.slice(0, 2), waiting_for: ['Anywhere'] }) : real(input, init)
    })
    await renderApp(STARRED_PATH, user)
    expect(await order()).toEqual(['Call the electrician', 'Order the paint'])
    expect(screen.getByText('More starred records are still loading…')).toBeInTheDocument()
    answer()
    await waitFor(async () => expect(await order()).toEqual(['Call the electrician', 'Order the paint', 'Book the van']))
    expect(screen.queryByText('More starred records are still loading…')).not.toBeInTheDocument()
  })

  test('dragging shows the new order, and a drop saves it; a drag let go elsewhere changes nothing', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    const handle = await start('Book the van')
    fireEvent.dragEnter(rowOf('Call the electrician'))
    expect(await order()).toEqual(['Book the van', 'Call the electrician', 'Order the paint'])
    fireEvent.dragEnd(handle)
    expect(await order()).toEqual(['Call the electrician', 'Order the paint', 'Book the van'])
    await start('Book the van')
    fireEvent.dragEnter(rowOf('Call the electrician'))
    fireEvent.drop(await list())
    await waitFor(async () => expect((await saved(user))[0]).toBe('Book the van'))
    expect(await order()).toEqual(['Book the van', 'Call the electrician', 'Order the paint'])
  })

  test('a drag let go past the end of the list lands where it was shown', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    await start('Call the electrician')
    fireEvent.dragEnter(rowOf('Book the van'))
    // The browser drops only where the drag over it was accepted.
    const past = screen.getByRole('heading', { name: 'Starred' })
    expect(fireEvent.dragOver(past)).toBe(false)
    fireEvent.drop(past)
    // The finished errand keeps its own place in the saved list; the page shows it apart.
    await waitFor(async () => expect((await saved(user)).filter((t) => t !== 'Pay the florist')).toEqual(['Order the paint', 'Book the van', 'Call the electrician']))
    expect(await order()).toEqual(['Order the paint', 'Book the van', 'Call the electrician'])
  })

  test('a record finished elsewhere leaves the list by itself, even while a row is being dragged', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    expect(await order()).toHaveLength(3)
    await waitFor(() => expect(live()).toContain(`list:${TASK}`))
    await start('Call the electrician')
    fireEvent.dragEnter(rowOf('Book the van'))
    await finish(admin, 'E-2')
    await screen.findByRole('button', { name: 'Finished 2' })
    fireEvent.drop(await list())
    await waitFor(async () => expect(await order()).toEqual(['Book the van', 'Call the electrician']))
  })

  test('a record finished by an app\'s action leaves the list too, though the message names only the Table', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    expect(await order()).toHaveLength(3)
    await waitFor(() => expect(live()).toContain(`list:${TASK}`))
    await sql`update ${sql(await tableRelation(TASK))} set status = 'Done' where row_id = 'E-2'`
    publishTableEvent(TASK)
    await screen.findByRole('button', { name: 'Finished 2' })
    expect(await order()).toEqual(['Call the electrician', 'Book the van'])
  })

  test('only a change to a starred record asks for the stars again', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await user.delete(`/api/stars/${encodeURIComponent(TASK)}/E-2`)
    await renderApp(STARRED_PATH, user)
    expect(await order()).toHaveLength(2)
    await waitFor(() => expect(live()).toContain(`list:${TASK}`))
    const real = globalThis.fetch
    let reads = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => { if (String(input).endsWith('/api/stars')) reads++; return real(input, init) })
    await finish(admin, 'E-2')
    // The starred one changes after it, so once that shows, the first has had its chance.
    await finish(admin, 'E-1')
    await screen.findByRole('button', { name: 'Finished 2' })
    expect(reads).toBe(1)
  })

  test('Finished is folded below the list, and Clear Stars takes those stars off', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    const fold = await screen.findByRole('button', { name: 'Finished 1' })
    expect(screen.queryByText('Pay the florist')).toBeNull()
    fireEvent.click(fold)
    await screen.findByText('Pay the florist')
    fireEvent.click(screen.getByRole('button', { name: 'Clear Stars' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Finished/ })).toBeNull())
    await waitFor(async () => expect(await saved(user)).toEqual(['Call the electrician', 'Order the paint', 'Book the van']))
  })

  test('with nothing starred the page says how to begin', async ({ createUser }) => {
    await renderApp(STARRED_PATH, await createUser({ email: 'no.stars@example.test', roles: [] }))
    await screen.findByText('Nothing Starred')
  })
})

test('a star the server refuses goes back off, and says why', async ({ admin, createUser }) => {
  const user = await errands(admin, createUser, ['Errand Reader'])
  await user.delete(`/api/stars/${encodeURIComponent(TASK)}/E-1`)
  await renderApp(tableHref(TASK), user)
  const star = await screen.findByRole('button', { name: 'Star: Call the electrician' })
  await waitFor(() => expect(star).toBeEnabled())
  // Deleted by someone else since the list was drawn.
  await admin.delete(`/api/table/${encodeURIComponent(TASK)}/E-1?as_if_never=1`)
  fireEvent.click(star)
  await screen.findByText(/Your stars were not changed/)
  expect(await saved(user)).not.toContain('Call the electrician')
})

test('a record opened from a starred list steps only through the starred rows', async ({ admin, createUser }) => {
  const user = await errands(admin, createUser, ['Errand Reader'])
  await user.delete(`/api/stars/${encodeURIComponent(TASK)}/E-2`)
  const path = { steps: [{ screen: 'list', table: TASK, starred: true }, { screen: 'row', table: TASK, row: 'E-1' }], at: 1 }
  await renderApp(`${rowHref(TASK, 'E-1')}?path=${encodeURIComponent(JSON.stringify(path))}`, user)
  await screen.findByText(/1 of 3/)
})

test('moving above, below, to the bottom, and above itself', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((row_id) => ({ table: 'T', row_id, title: row_id, status: null, finished: false })) as [Star, Star, Star]
  const ids = (l: Star[]) => l.map((s) => s.row_id).join('')
  expect(ids(moved([a, b, c], c, a))).toBe('cab')
  expect(ids(moved([a, b, c], a, c))).toBe('bac')
  expect(ids(moved([a, b, c], a, null))).toBe('bca')
  expect(ids(moved([a, b, c], a, a))).toBe('abc')
})

test("a star made through a view is the base Table's, and the button counts what each list can show", async ({ admin, createUser }) => {
  const user = await errands(admin, createUser, ['Errand Reader'])
  await user.delete(`/api/stars/${encodeURIComponent(TASK)}/E-2`)
  await admin.post('/api/table_def', { name: 'Open Errand', kind: 'view', view_of: TASK, view_filters: [['status', '=', 'Open']] })
  const view = await renderApp(tableHref('Open Errand'), user)
  // E-4 is starred too, and Done: this list cannot show it.
  await screen.findByRole('button', { name: 'Starred 2' })
  const star = await screen.findByRole('button', { name: 'Star: Order the paint' })
  await waitFor(() => expect(star).toBeEnabled())
  fireEvent.click(star)
  await screen.findByRole('button', { name: 'Starred 3' })
  await waitFor(async () => expect(await saved(user)).toContain('Order the paint'))
  view.unmount()
  await renderApp(tableHref(TASK), user)
  await waitFor(async () => expect(await screen.findByRole('button', { name: 'Star: Order the paint' })).toHaveAttribute('aria-pressed', 'true'))
  await screen.findByRole('button', { name: 'Starred 4' })
})

test('taking a star off on the second page of a starred list stays on that page', async ({ admin, createUser }) => {
  const user = await errands(admin, createUser, ['Errand Reader'])
  for (let n = 10; n < 32; n++) {
    await admin.post('/api/save_row', { table: TASK, row: { row_id: `F-${n}`, title: `Errand ${n}`, status: 'Open' } })
    await user.put('/api/stars', { table: TASK, row_id: `F-${n}` })
  }
  await renderApp(tableHref(TASK), user)
  fireEvent.click(await screen.findByRole('button', { name: 'Starred 26' }))
  await screen.findByText(/^1–20 of 26$/)
  fireEvent.click(screen.getByRole('button', { name: /Next/ }))
  await screen.findByText(/^21–26 of 26$/)
  fireEvent.click(await screen.findByRole('button', { name: 'Star: Errand 30' }))
  await screen.findByText(/^21–25 of 25$/)
})

test('a list of starred rows with none left offers every row again', async ({ admin, createUser }) => {
  const user = await errands(admin, createUser, ['Desk User'])
  await grantRole(admin, { table: TASK, role: 'Desk User', can_read: true, can_write: true })
  for (const [row_id] of ROWS.slice(1)) await user.fetch(`/api/stars/${encodeURIComponent(TASK)}/${row_id}`, { method: 'DELETE' })
  await renderApp(tableHref(TASK), user)
  fireEvent.click(await screen.findByTestId('starred-filter'))
  await screen.findByText(/of 1$|1 total/)
  fireEvent.click(await screen.findByRole('button', { name: 'Star: Call the electrician' }))
  await screen.findByText('No Starred Rows')
  fireEvent.click(screen.getByRole('button', { name: 'Show All Rows' }))
  await screen.findByRole('link', { name: 'Order the paint' })
})
