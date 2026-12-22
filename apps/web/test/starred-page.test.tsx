// #1650: the Starred page and what a star does when the server says no. The scenarios are in
// scenarios/starred-records.test.tsx.
import { configure, createEvent, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, vi } from 'vitest'
import { STARRED_PATH, rowHref, tableHref } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { grantRole, makeTable } from 'server/test/fixtures'
import { moved, type Star } from '../src/lib/stars'
import { test, renderApp } from './pg-test'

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
const saved = async (as: TestClient) => (await as.get<{ stars: Star[] }>('/api/stars')).stars.map((s) => s.title)

beforeEach(() => { vi.stubGlobal('scrollTo', () => {}) })
afterEach(() => { vi.unstubAllGlobals() })

describe('the Starred page', () => {
  test('someone without the Admin sees their records, each a link with its Table and status', async ({ admin, createUser }) => {
    await renderApp(STARRED_PATH, await errands(admin, createUser))
    expect(await order()).toEqual(['Call the electrician', 'Order the paint', 'Book the van'])
    const row = (await screen.findByRole('link', { name: 'Call the electrician' })).closest('li')!
    expect(within(row).getByTestId('star-table')).toHaveTextContent(TASK)
    expect(within(row).getByTestId('star-status')).toHaveTextContent('Open')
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

  test('dragging shows the new order, and a drop saves it; a drag let go elsewhere changes nothing', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    const start = async (title: string) => {
      const handle = await screen.findByRole('button', { name: `Move ${title}` })
      const event = createEvent.dragStart(handle)
      Object.defineProperty(event, 'dataTransfer', { value: { setData() {}, setDragImage() {} } })
      fireEvent(handle, event)
      return handle
    }
    const rowOf = (title: string) => screen.getByRole('button', { name: `Move ${title}` }).closest('li')!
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

  test('Finished is folded below the list, and Clear Stars takes those stars off', async ({ admin, createUser }) => {
    const user = await errands(admin, createUser)
    await renderApp(STARRED_PATH, user)
    const fold = await screen.findByRole('button', { name: 'Finished 1' })
    expect(screen.queryByRole('link', { name: 'Pay the florist' })).toBeNull()
    fireEvent.click(fold)
    await screen.findByRole('link', { name: 'Pay the florist' })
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
  await admin.delete(`/api/table/${encodeURIComponent(TASK)}/E-1`)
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
