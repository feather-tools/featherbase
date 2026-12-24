// starred-records (#1650): what the person sees on screen, against the real in-process server. What the server
// alone promises (privacy, order, finished, renames) is in apps/server/test/scenarios/starred-records.test.ts.
//
// Signing in again is a fresh page with nothing kept in the browser: only what the server remembers comes back.
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, vi } from 'vitest'
import { rowHref, tableHref } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { grantRole, makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, renderApp } from '../pg-test'

configure({ asyncUtilTimeout: 10_000 })
const scenario = scenarioFor(test, 'starred-records')
const TASK = 'Star Task'
const CALL = 'T-1'
const PAINT = 'T-2'
const VAN = 'T-3'
const TITLES: Record<string, string> = { [CALL]: 'Call the electrician', [PAINT]: 'Order the paint', [VAN]: 'Book the van' }
type CreateUser = (spec: { email?: string; roles?: string[] }) => Promise<TestClient>

/** The to-do list every scenario uses, listed by number, and a person who may use the Admin and read it. */
async function tasks(admin: TestClient, createUser: CreateUser, statuses: Record<string, string> = {}): Promise<TestClient> {
  await makeTable(admin, { name: TASK, id_pattern: 'prompt', title_column: 'title', sort_column: 'row_id', sort_order: 'asc', columns: ['title', 'status'] })
  for (const [id, title] of Object.entries(TITLES))
    await admin.post('/api/save_row', { table: TASK, row: { row_id: id, title, status: statuses[id] ?? 'Open' } })
  await grantRole(admin, { table: TASK, role: 'Star Reader', can_read: true })
  return createUser({ email: 'star.user@example.test', roles: ['Star Reader'] })
}
const starred = (as: TestClient, row_id: string) => as.put('/api/stars', { table: TASK, row_id })
const starOf = (title: string) => screen.findByRole('button', { name: `Star: ${title}` })
/** The titles the list shows, top to bottom, once it shows `count` rows. */
async function titles(count: number): Promise<string[]> {
  await waitFor(() => expect(screen.getByTestId('list-rows').querySelectorAll('tr[data-row-id]')).toHaveLength(count))
  return [...screen.getByTestId('list-rows').querySelectorAll('tr[data-row-id]')].map((r) => TITLES[r.getAttribute('data-row-id')!]!)
}
const sidebar = async () => within(await screen.findByTestId('admin-sidebar'))
/** The sidebar once its own reads are answered: Data is drawn from the start, the Modules after a read. */
async function settledSidebar() {
  const side = await sidebar()
  await waitFor(() => expect(side.queryByText('Loading…')).toBeNull())
  return side
}
function signInAgain(as: TestClient, path: string) {
  cleanup()
  localStorage.clear()
  sessionStorage.clear()
  return renderApp(path, as)
}

beforeEach(() => { vi.stubGlobal('scrollTo', () => {}) })
afterEach(() => { vi.unstubAllGlobals() })

describe('starred-records on screen', () => {
  scenario('Star a task from its row', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/in the list of tasks/, async () => {
      user = await tasks(admin, createUser)
      await renderApp(tableHref(TASK), user)
      await titles(3)
    })
    await step('the user stars it from its row', async () => { fireEvent.click(await starOf(TITLES[CALL]!)) })
    await step(/both show it as starred/, async () => {
      await waitFor(async () => expect(await starOf(TITLES[CALL]!)).toHaveAttribute('aria-pressed', 'true'))
      expect(await starOf(TITLES[PAINT]!)).toHaveAttribute('aria-pressed', 'false')
      // Its own page, opened afresh: the star came from the server.
      await waitFor(async () => expect((await user.get<{ stars: unknown[] }>('/api/stars')).stars).toHaveLength(1))
      await signInAgain(user, rowHref(TASK, CALL))
      await waitFor(async () => expect(await starOf(TITLES[CALL]!)).toHaveAttribute('aria-pressed', 'true'))
    })
  })

  scenario('A starred row stays where it was', async ({ admin, createUser }, step) => {
    const user = await tasks(admin, createUser)
    let before: string[] = []
    await step(/with "Call the electrician" second/, async () => {
      // Sorted by title, the van comes first and the electrician second.
      await user.put(`/api/user_settings/${encodeURIComponent(TASK)}`, { sort: { field: 'title', dir: 'asc' } })
      await renderApp(tableHref(TASK), user)
      before = await titles(3)
      expect(before[1]).toBe('Call the electrician')
    })
    await step('the user stars "Call the electrician"', async () => {
      fireEvent.click(await starOf(TITLES[CALL]!))
      await waitFor(async () => expect((await user.get<{ stars: unknown[] }>('/api/stars')).stars).toHaveLength(1))
    })
    await step('it is still second in the list', async () => {
      expect(await titles(3)).toEqual(before)
      await signInAgain(user, tableHref(TASK))
      expect(await titles(3)).toEqual(before)
      await waitFor(async () => expect(await starOf(TITLES[CALL]!)).toHaveAttribute('aria-pressed', 'true'))
    })
  })

  scenario('Show only the starred tasks', async ({ admin, createUser }, step) => {
    await step(/has starred only "Call the electrician"/, async () => {
      const user = await tasks(admin, createUser)
      await starred(user, CALL)
      await renderApp(tableHref(TASK), user)
      await titles(3)
    })
    await step('the user narrows the list to starred rows', async () => { fireEvent.click(await screen.findByRole('button', { name: 'Starred 1' })) })
    await step('the list shows only "Call the electrician"', async () => expect(await titles(1)).toEqual(['Call the electrician']))
    await step('the list says that 1 row is starred', async () =>
      expect(await screen.findByRole('button', { name: 'Starred 1' })).toHaveAttribute('aria-pressed', 'true'))
  })

  scenario('Only what is still to do is counted', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/which is Done, and "Order the paint", which is Open/, async () => {
      user = await tasks(admin, createUser, { [CALL]: 'Done' })
      await starred(user, PAINT)
      await starred(user, CALL)
    })
    await step('the user looks at the sidebar', () => renderApp('/featherbase/admin/all-tables', user))
    await step('it says 1 record is starred', async () => { await (await sidebar()).findByRole('link', { name: 'Starred 1' }) })
  })

  scenario('Nothing starred', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step('the user has starred nothing', async () => { user = await tasks(admin, createUser) })
    await step('the user looks at the sidebar', async () => { await renderApp(tableHref(TASK), user); await titles(3) })
    await step('it does not mention stars', async () => {
      const side = await settledSidebar()
      expect(side.queryByText(/Starred/)).toBeNull()
      // The same sidebar does once there is a star, so its absence says something.
      fireEvent.click(await starOf(TITLES[CALL]!))
      await side.findByRole('link', { name: 'Starred 1' })
    })
  })

  scenario('Unfolded stays unfolded', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/has starred the task "Call the electrician"/, async () => { user = await tasks(admin, createUser); await starred(user, CALL) })
    await step(/has unfolded the starred records in the sidebar/, async () => {
      await renderApp('/featherbase/admin/all-tables', user)
      const side = await sidebar()
      const fold = await side.findByRole('button', { name: 'Show starred records' })
      expect(side.queryByRole('link', { name: 'Call the electrician' })).toBeNull()
      fireEvent.click(fold)
      await side.findByRole('link', { name: 'Call the electrician' })
      await waitFor(async () => expect(await user.get('/api/user_settings/__navigation')).toMatchObject({ settings: { starredOpen: true } }))
    })
    await step('the user signs out and signs in again', () => signInAgain(user, '/featherbase/admin/all-tables'))
    await step('"Call the electrician" is listed in the sidebar', async () => { await (await sidebar()).findByRole('link', { name: 'Call the electrician' }) })
  })
})
