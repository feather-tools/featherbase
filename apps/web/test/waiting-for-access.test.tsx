// #429, #835, #955: System Managers see who is waiting for access, per app,
// from a nav item with a count (#1623: the count on the sidebar's Settings entry, the link on Settings), as the standard Access Request list. Someone
// who opens Featherbase without access is told an admin has been told.
import { afterEach, describe, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TestClient } from 'feather-testing-postgres'
import { rowHref } from 'shared'
import { sql } from 'server/src/db'
import { requestAccess } from 'server/src/waiting-for-access'
import { test, expect, renderApp, renderSession, byTestId } from './pg-test'
import { grantRole } from 'server/test/fixtures'
import { holdResponses } from './held-requests'
import { chooseTreeOfAll, openSettings } from './list-menus'

afterEach(() => vi.restoreAllMocks())

async function waitingPerson(name: string, email: string, app = 'featherbase') {
  const { saveDoc } = await import('server/src/document')
  const id = String((await saveDoc('Person', { full_name: name, email, enabled: true }, 'Administrator', 'insert')).row_id)
  await requestAccess(id, app)
  return id
}

test('a System Manager sees the count and the list, with the App, and opens a request', async ({ admin }) => {
  await waitingPerson('Waiting Person', 'waiting.person@staff.example.com')
  await waitingPerson('Second Person', 'second.person@staff.example.com')
  await renderApp('/featherbase/admin/waiting-for-access', admin)

  const link = await screen.findByTestId('settings-link')
  await waitFor(() => expect(within(link).getByTestId('settings-waiting-count')).toHaveTextContent('2'))

  const page = await screen.findByTestId('waiting-for-access')
  // The standard list, under the page's own name, with the full address and the App.
  expect(await within(page).findByTestId('list-view')).toBeInTheDocument()
  expect(within(page).getByRole('heading', { level: 1 })).toHaveTextContent('Waiting for access')
  await waitFor(() => expect(within(page).getByTestId('list-total')).toHaveTextContent('2 total'))
  expect(page).toHaveTextContent('waiting.person@staff.example.com')
  await waitFor(() => expect(page).toHaveTextContent('Waiting Person'))
  expect(page).toHaveTextContent('Featherbase')
  expect(page.textContent).not.toMatch(/psn_[a-z2-7]{20}/)
  // A list's own tools: filters and column choice.
  expect(within(page).getByRole('button', { name: 'Views' })).toBeInTheDocument()
  // #1173: the name opens the request in a drawer beside the list.
  await userEvent.click(await within(page).findByRole('link', { name: 'Waiting Person' }))
  const drawer = await screen.findByTestId('access-request-drawer', {}, { timeout: 5000 })
  await waitFor(() => expect(drawer).toHaveTextContent('Asked for Featherbase'))
  expect(screen.getByTestId('waiting-for-access')).toBeInTheDocument()
})

test('Tree Of All on Waiting for access lists each request as a line', async ({ admin }) => {
  await waitingPerson('Waiting Person', 'waiting.person@staff.example.com')
  await waitingPerson('Second Person', 'second.person@staff.example.com')
  await renderApp('/featherbase/admin/waiting-for-access', admin)
  const page = await screen.findByTestId('waiting-for-access')
  await waitFor(() => expect(within(page).getByTestId('list-total')).toHaveTextContent('2 total'))
  await chooseTreeOfAll(within(page))
  const tree = await within(page).findByRole('tree')
  await waitFor(() => expect(within(tree).getAllByRole('treeitem').filter((i) => i.getAttribute('aria-level') === '1')).toHaveLength(2))
})

test('a filter on Waiting for access is kept in the address', async ({ admin }) => {
  await waitingPerson('Waiting Person', 'waiting.person@staff.example.com')
  await waitingPerson('Second Person', 'second.person@staff.example.com')
  const app = await renderApp('/featherbase/admin/waiting-for-access', admin)
  const page = await screen.findByTestId('waiting-for-access')
  await waitFor(() => expect(within(page).getByTestId('list-total')).toHaveTextContent('2 total'))
  await userEvent.click(within(page).getByTestId('filter-toggle'))
  await userEvent.selectOptions(within(page).getByTestId('filter-field'), 'app')
  await userEvent.type(within(page).getByTestId('filter-value'), 'featherbase')
  await userEvent.click(within(page).getByTestId('filter-add'))
  await waitFor(() => expect(within(page).getByTestId('filter-chip')).toHaveTextContent('featherbase'))
  const search = (app.router.state as { location: { search: { filters?: string } } }).location.search
  expect(JSON.parse(search.filters!)).toEqual([['app', expect.any(String), expect.stringContaining('featherbase')]])
})

test('nobody waiting: an empty state and no badge', async ({ admin }) => {
  await renderApp('/featherbase/admin/waiting-for-access', admin)
  expect(await screen.findByTestId('waiting-empty')).toHaveTextContent('Nobody is waiting.')
  expect(screen.getByTestId('settings-link')).toBeInTheDocument()
  expect(screen.queryByTestId('settings-waiting-count')).not.toBeInTheDocument()
})

test('a request whose person got access since never shows, even from an earlier visit', async ({ admin }) => {
  const id = await waitingPerson('Soon Given', 'soon.given@staff.example.com')
  await renderApp('/featherbase/admin/waiting-for-access', admin)
  const page = await screen.findByTestId('waiting-for-access')
  await waitFor(() => expect(page).toHaveTextContent('Soon Given'))

  await sql`insert into has_role (row_id, parent, parenttype, parentfield, role, created_by, updated_by)
    values ('hr_wfa_web_1', ${id}, 'Person', 'roles', 'System Manager', 'Administrator', 'Administrator')`
  // Away and back within the app: the list it had cached must not come back.
  await userEvent.click(within(page).getByRole('link', { name: 'Home' }))
  await waitFor(() => expect(screen.queryByTestId('waiting-for-access')).not.toBeInTheDocument())
  await openSettings()
  await userEvent.click(screen.getByTestId('waiting-for-access-link'))
  expect(await screen.findByTestId('waiting-empty')).toBeInTheDocument()
  expect(screen.queryByText('Soon Given')).not.toBeInTheDocument()
})

test('someone who is not a System Manager gets no link, no count call and no page', async ({ admin, createUser }) => {
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Shelf Clerk' } })
  await admin.post('/api/table_def', { name: 'Shelf Note', columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' }] })
  await grantRole(admin, { table: 'Shelf Note', role: 'Shelf Clerk', can_read: true })
  const clerk = await createUser({ email: 'clerk.wfa@example.com', roles: ['Shelf Clerk'] })
  const urls: string[] = []
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    urls.push(typeof input === 'string' ? input : input instanceof URL ? input.pathname : (input as Request).url)
    return real(input, init)
  })
  await renderApp('/featherbase/admin/waiting-for-access', clerk)
  await screen.findByTestId('all-tables-link')
  expect(screen.queryByTestId('waiting-for-access')).not.toBeInTheDocument()
  expect(screen.queryByTestId('settings-waiting-count')).not.toBeInTheDocument()
  await openSettings()
  expect(screen.queryByTestId('waiting-for-access-link')).not.toBeInTheDocument()
  expect(urls.filter((u) => u.includes('waiting_for_access') || u.includes('access_request'))).toEqual([])
})

describe('saving or deleting a person does not wait for the count (#1938)', () => {
  const COUNT = '/api/people/waiting_for_access/count'
  const badge = () => within(screen.getByTestId('settings-link')).getByTestId('settings-waiting-count')

  /** Two people waiting, and the first one's page open with the count in the sidebar. */
  async function openFirstOfTwo(admin: TestClient) {
    const first = await waitingPerson('First Waiting', 'first.waiting@staff.example.com')
    const second = await waitingPerson('Second Waiting', 'second.waiting@staff.example.com')
    const { session } = await renderSession(rowHref('Person', first), admin)
    await session.assertText('First Waiting').step('the count is in the sidebar', () => waitFor(() => expect(badge()).toHaveTextContent('2')))
    return { session, second }
  }

  test('a saved person says Saved while the count is still out, and the badge catches up', async ({ admin }) => {
    const { session, second } = await openFirstOfTwo(admin)
    // Someone else gives the second person a role; this form's save asks again.
    await sql`insert into has_role (row_id, parent, parenttype, parentfield, role, created_by, updated_by)
      values ('hr_wfa_web', ${second}, 'Person', 'roles', 'System Manager', 'Administrator', 'Administrator')`
    const count = holdResponses(COUNT)
    await session.fillIn('Full Name', 'First Renamed').clickButton('Save')
      .step('the save says it is done', () => waitFor(() => expect(screen.getByTestId('form-banner')).toHaveTextContent('Saved')))
    await count.asked
    expect(badge()).toHaveTextContent('2')
    count.release()
    await waitFor(() => expect(badge()).toHaveTextContent('1'))
  })

  test('a deleted person leaves for the list while the count is still out', async ({ admin, seed }) => {
    const { row_id } = await seed('Person', { full_name: 'Made By Mistake', enabled: true })
    const { session } = await renderSession(rowHref('Person', row_id), admin)
    await session.assertText('Made By Mistake')
    const count = holdResponses(COUNT)
    await session.clickButton('Record actions').clickButton('Delete')
      .within(byTestId('delete-row-dialog'), (dialog) => dialog.clickButton('Delete'))
      .step('the list is back', () => screen.findByTestId('list-view', {}, { timeout: 8000 }))
    await count.asked
    count.release()
  })

  // why pretend server: the count must fail just after a save that went through
  test('a count that fails leaves the save saved', async ({ admin }) => {
    const { session } = await openFirstOfTwo(admin)
    const real = globalThis.fetch
    let failed = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (!String(input).includes(COUNT)) return real(input, init)
      failed++
      return Response.json({ error: { type: 'InternalError', message: 'The count broke' } }, { status: 500 })
    })
    await session.fillIn('Full Name', 'First Renamed').clickButton('Save')
      .step('the count was asked and failed', () => waitFor(() => expect(failed).toBeGreaterThan(0)))
      .step('the save says it is done', () => waitFor(() => expect(screen.getByTestId('form-banner')).toHaveTextContent('Saved')))
      .refuteText('The count broke')
  })
})

test('opening Featherbase with no access tells them an admin has been told, and lists them', async ({ admin, createUser }) => {
  const priya = await createUser({ email: 'priya.web@example.com', fullName: 'Priya Web', roles: [] })
  await renderApp('/featherbase/admin', priya)
  const page = await screen.findByTestId('no-access')
  await waitFor(() => expect(page).toHaveTextContent("You don't have access to Featherbase yet"))
  expect(page).toHaveTextContent('An admin has been told')
  const [row] = await sql`select app from access_request where person = ${priya.user}`
  expect(row).toEqual({ app: 'Featherbase' })
  expect(((await (await admin.fetch('/api/people/waiting_for_access/count')).json()) as { count: number }).count).toBe(1)
})
