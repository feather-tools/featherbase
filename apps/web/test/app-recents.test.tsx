// #1549: what a person opens inside an app is a recent place, with nothing
// declared by the app. The platform's bar records the page its open sidebar row
// names, and a clicked record link that opens on the app's own page. Mounted
// the way an app's served document mounts the bar and its sidebar
// (app-sidebar-defaults.test.tsx).
import { resolve } from 'node:path'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { rowHref, withOpenRecord } from 'shared'
import { discoverPackages } from 'server/src/runtime-packages'
import type { TestClient } from 'feather-testing-postgres'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { setSession } from '../src/lib/api'
import { mountBar } from '../src/bar/mount'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { test, expect, renderApp } from './pg-test'
import { clearSession } from '../src/lib/api'
import { pageLoad } from '../src/lib/page-load'
import { useNavigationSettings } from '../src/lib/nav-settings'
import { appPageAction, openedRecordAction, useAppVisits } from '../src/lib/app-visits'
import { clearVisitJournal, flushPendingEvents } from '../src/lib/recents'
import { setSidebarRows } from '@featherbase/ui-kit/sidebar'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)

const scenario = scenarioFor(test, 'app-navigation')
const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')
const WAIT = { timeout: 10_000 }

let mounted: { unmount: () => void } | undefined
beforeEach(() => localStorage.clear())
afterEach(() => {
  act(() => mounted?.unmount())
  mounted = undefined
  localStorage.clear()
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

async function installBarProof(admin: TestClient) {
  expect(await discoverPackages([BAR_PROOF])).toEqual([])
  await admin.post('/api/install_app', { name: 'barproof' })
}

/** ADR 0037: someone who opens bar-proof but cannot use the Admin reads it through a grant to All, the one
 *  grant that never opens the Admin; a grant to a role of their own, Bar Reader's included, would open it. */
async function appOnlyReader(admin: TestClient, createUser: (opts: { roles: string[] }) => Promise<TestClient>) {
  await grantRole(admin, { table: 'barproof.note', role: 'All', can_read: true })
  return createUser({ roles: [] })
}

/** bar-proof's page at `at`, signed in as `as`, its sidebar holding one row, Notes, at `row`. */
function openAppPage(as: TestClient, { at = '/barproof/', row = '/barproof/', leave = () => {} }: { at?: string; row?: string; leave?: (href: string) => void } = {}) {
  window.history.replaceState(null, '', at)
  setSession(as.token!, { row_id: as.user!, email: null, full_name: null })
  const host = document.createElement('featherbase-bar')
  host.dataset.app = 'barproof'
  host.dataset.title = 'Bar proof'
  document.body.prepend(host)
  mounted = mountBar(host, { leave })
  const sidebar = document.createElement('featherbase-sidebar')
  setSidebarRows({ sections: [{ id: 'notes', items: [{ label: 'Notes', address: row, icon: 'list' }] }] })
  document.body.append(sidebar)
  return { sidebar, inside: within(sidebar.shadowRoot as unknown as HTMLElement), bar: within(host.shadowRoot as unknown as HTMLElement) }
}

/** A record link as RecordLink draws one on an app's page, going to `href`. */
function recordLinkOnPage(table: string, rowId: string, href: string): HTMLAnchorElement {
  const link = document.createElement('a')
  link.href = href
  link.dataset.recordLink = 'link'
  link.dataset.table = table
  link.dataset.row = rowId
  link.textContent = rowId
  // The page under test stays put: jsdom does not navigate.
  link.addEventListener('click', (event) => event.preventDefault())
  document.body.append(link)
  return link
}

const openedAt = (key: string, kind: string, label: string, path: string, at: number, sub?: string) => ({ kind, key, label, path, at, ...(sub && { sub }) })

test("An app's page is recorded", async ({ admin }) => {
  await installBarProof(admin)
  const leave = vi.fn()
  const { inside } = openAppPage(admin, { leave })
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  const entry = await within(recents).findByRole('link', { name: /Notes/ }, WAIT)
  expect(entry).toHaveAttribute('href', '/barproof/')
  // The tooltip says which app the page is in.
  expect(entry).toHaveAttribute('title', expect.stringContaining('Bar proof'))
  fireEvent.click(entry)
  expect(leave).toHaveBeenCalledWith('/barproof/')
})

test('A page no sidebar row names', async ({ admin }) => {
  await installBarProof(admin)
  const { inside } = openAppPage(admin, { at: '/barproof/?view=other', row: '/barproof/' })
  await inside.findByRole('link', { name: 'Notes' }, WAIT)
  await new Promise((done) => setTimeout(done, 300))
  expect(inside.queryByTestId('sidebar-recents')).not.toBeInTheDocument()
})

test('A record opened inside an app', async ({ admin }) => {
  await installBarProof(admin)
  const leave = vi.fn()
  const { inside } = openAppPage(admin, { leave })
  await inside.findByTestId('sidebar-recents', {}, WAIT)
  const recents = inside.getByTestId('sidebar-recents')
  fireEvent.click(recordLinkOnPage('Person', 'Administrator', '/barproof/?person=Administrator'))
  // The places already listed stay while the record's title arrives.
  expect(within(recents).getByRole('link', { name: /Notes/ })).toBeInTheDocument()
  const entry = await within(recents).findByRole('link', { name: /Administrator/ }, WAIT)
  expect(entry).toHaveAttribute('href', '/barproof/?person=Administrator')
  fireEvent.click(entry)
  expect(leave).toHaveBeenCalledWith('/barproof/?person=Administrator')
})

scenario('A record opened by its row in a list', async ({ admin }, step) => {
  let inside!: ReturnType<typeof openAppPage>['inside'], recents!: HTMLElement
  const opened = (here = false) => act(() => { window.dispatchEvent(new CustomEvent('featherbase:record-opened', { detail: { table: 'Person', row: 'Administrator', name: 'Administrator', here } })) })
  await step('someone is on an app page with a list', async () => {
    await installBarProof(admin)
    ;({ inside } = openAppPage(admin))
    recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  })
  await step('they click a row and its record opens beside the list', () => {
    window.history.replaceState(null, '', '/barproof/person/1')
    opened(true)
  })
  await step("Recently Opened lists the record by its title, and choosing it opens the app's page for it", async () => {
    expect(await within(recents).findByRole('link', { name: /Administrator/ }, WAIT)).toHaveAttribute('href', '/barproof/person/1')
  })
  // A page whose address says nothing of the record: it opens where any record without a page does.
  window.history.replaceState(null, '', '/barproof/')
  await new Promise((done) => setTimeout(done, 1100))
  opened()
  await waitFor(() => expect(within(recents).getByRole('link', { name: /Administrator/ })).toHaveAttribute('href', withOpenRecord('/barproof/', { table: 'Person', row: 'Administrator' })), WAIT)
}, 30_000)

// The second check of #1944: the list said no, and the row's id only happens to stand in the page's address.
test('a page that says its address does not lead to the record is believed, whatever its address holds', () => {
  window.history.replaceState(null, '', '/barproof/?page=bed&bed=2')
  const open = withOpenRecord('/barproof/', { table: 'Plant', row: '2' })
  expect(openedRecordAction({ name: 'barproof' }, { table: 'Plant', row: '2', name: 'Plant 2', here: false })?.path).toBe(open)
  // One that says nothing is still read from its address, and one that says yes is taken at its word.
  expect(openedRecordAction({ name: 'barproof' }, { table: 'Plant', row: '2', name: 'Plant 2' })?.path).toBe('/barproof/?page=bed&bed=2')
  expect(openedRecordAction({ name: 'barproof' }, { table: 'Plant', row: '9', name: 'Plant 9', here: true })?.path).toBe('/barproof/?page=bed&bed=2')
})

test('One entry per record', async ({ admin }) => {
  await installBarProof(admin)
  await admin.post('/api/events', { events: [openedAt('row:Person/Administrator', 'row', 'Administrator', rowHref('Person', 'Administrator'), Date.now() - 60_000, 'Person')] })
  const { inside } = openAppPage(admin)
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  expect(await within(recents).findByRole('link', { name: /Administrator/ }, WAIT)).toHaveAttribute('href', withOpenRecord('/barproof/', { table: 'Person', row: 'Administrator' }))
  fireEvent.click(recordLinkOnPage('Person', 'Administrator', '/barproof/?person=Administrator'))
  await waitFor(() => expect(within(recents).getAllByRole('link', { name: /Administrator/ }).map((a) => a.getAttribute('href'))).toEqual(['/barproof/?person=Administrator']), WAIT)
})

test('A record opened beside the page is remembered, for someone without the Admin too', async ({ admin, createUser }) => {
  await installBarProof(admin)
  await grantRole(admin, { table: 'Person', role: 'All', can_read: true })
  for (const reader of [await appOnlyReader(admin, createUser), admin]) {
    const address = withOpenRecord('/barproof/', { table: 'Person', row: 'Administrator' })
    const { inside } = openAppPage(reader)
    const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
    fireEvent.click(recordLinkOnPage('Person', 'Administrator', address))
    expect(await within(recents).findByRole('link', { name: /Administrator/ }, WAIT)).toHaveAttribute('href', address)
    act(() => mounted?.unmount())
    mounted = undefined
    document.body.replaceChildren()
    window.history.replaceState(null, '', '/')
  }
})

test('a record link that opens the Admin, or another site, is left to where it goes', async ({ admin }) => {
  await installBarProof(admin)
  const { inside } = openAppPage(admin)
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  fireEvent.click(recordLinkOnPage('Person', 'Administrator', rowHref('Person', 'Administrator')))
  fireEvent.click(recordLinkOnPage('Person', 'Administrator', 'https://elsewhere.example/barproof/?person=Administrator'))
  await new Promise((done) => setTimeout(done, 300))
  expect(within(recents).queryByRole('link', { name: /Administrator/ })).not.toBeInTheDocument()
})

test("Frequent counts an app's page", async ({ admin }) => {
  await installBarProof(admin)
  const now = Date.now()
  const tables = ['Person', 'Role', 'Permission', 'Table', 'Saved View']
  await admin.post('/api/events', {
    events: [
      // The app's page, opened twice a while ago, then five other places since.
      openedAt('page:/barproof/?view=old', 'page', 'Old Notes', '/barproof/?view=old', now - 600_000, 'Bar proof'),
      openedAt('page:/barproof/?view=old', 'page', 'Old Notes', '/barproof/?view=old', now - 500_000, 'Bar proof'),
      ...tables.map((table, i) => openedAt(`list:${table}?`, 'list', table, `/featherbase/admin/table/${encodeURIComponent(table.toLowerCase().replace(/ /g, '-'))}`, now - 60_000 + i * 1000)),
    ],
  })
  // The page open now is not the frequent one: its own row is elsewhere.
  const { inside } = openAppPage(admin, { at: '/barproof/?view=unnamed', row: '/barproof/' })
  const frequent = await inside.findByTestId('sidebar-frequent', {}, WAIT)
  expect(frequent).toHaveTextContent('Old Notes')
  expect(frequent).toHaveAttribute('href', '/barproof/?view=old')
})

scenario('Recently Opened without the Admin', async ({ admin, createUser }, step) => {
  let reader!: TestClient, inside!: ReturnType<typeof openAppPage>['inside']
  await step('someone who can open only an app', async () => { await installBarProof(admin); reader = await appOnlyReader(admin, createUser) })
  await step('they open one of its pages that a sidebar row names', () => { ({ inside } = openAppPage(reader)) })
  await step("the app's sidebar lists that page under Recently Opened", async () => {
    const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
    expect(await within(recents).findByRole('link', { name: /Notes/ }, WAIT)).toHaveAttribute('href', '/barproof/')
  })
})

test("an app's page opens from the Admin's sidebar with a full page load", async ({ admin }) => {
  await installBarProof(admin)
  await admin.post('/api/events', { events: [openedAt('page:/barproof/', 'page', 'Notes', '/barproof/', Date.now() - 60_000, 'Bar proof')] })
  const assign = vi.spyOn(pageLoad, 'assign').mockImplementation(() => {})
  await renderApp('/featherbase/admin', admin)
  const recents = await screen.findByTestId('sidebar-recents', {}, WAIT)
  fireEvent.click(await within(recents).findByRole('link', { name: /Notes/ }, WAIT))
  expect(assign).toHaveBeenCalledWith('/barproof/')
})

test('Only places the person may open', async ({ admin, createUser }) => {
  await installBarProof(admin)
  const reader = await appOnlyReader(admin, createUser)
  const now = Date.now()
  await reader.post('/api/events', {
    events: [
      // An Admin address, kept from a time they could use the Admin, and a page of an app they cannot open.
      openedAt('list:barproof.note?', 'list', 'barproof.note', '/featherbase/admin/table/barproof.note', now - 30_000),
      openedAt('page:/goneapp/#jobs', 'page', 'Gone Jobs', '/goneapp/#jobs', now - 20_000, 'Gone app'),
    ],
  })
  const { inside, bar } = openAppPage(reader)
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  await within(recents).findByRole('link', { name: /Notes/ }, WAIT)
  expect(within(recents).getAllByTestId('sidebar-recent').map((entry) => entry.getAttribute('href'))).toEqual(['/barproof/'])
  // The command bar offers the same.
  fireEvent.click(inside.getByTestId('command-field'))
  await waitFor(() => expect(bar.getAllByTestId('awesomebar-recent').map((entry) => entry.textContent)).toEqual([expect.stringContaining('Notes')]), WAIT)
})

test("an app's place is not offered once the person cannot open the app", async ({ admin }) => {
  await installBarProof(admin)
  await admin.post('/api/events', { events: [openedAt('page:/goneapp/#jobs', 'page', 'Gone Jobs', '/goneapp/#jobs', Date.now() - 20_000, 'Gone app')] })
  const { inside } = openAppPage(admin)
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  await within(recents).findByRole('link', { name: /Notes/ }, WAIT)
  expect(within(recents).queryByRole('link', { name: /Gone Jobs/ })).not.toBeInTheDocument()
})

test('a page several open rows name is one place, under their words together', async ({ admin }) => {
  await installBarProof(admin)
  window.history.replaceState(null, '', '/barproof/#view=all&type=backfill')
  const leave = vi.fn()
  const { inside } = openAppPage(admin, { at: '/barproof/#view=all&type=backfill', leave })
  // As Tickets does: the view's row is at the page's own address; the chosen type's row would clear the type.
  act(() => setSidebarRows({
    current: ['#view=all&type=backfill', '#view=all'],
    sections: [
      { id: 'views', items: [{ label: 'All tickets', address: '#view=all&type=backfill', icon: 'list' }] },
      { id: 'types', items: [{ label: 'Backfill', address: '#view=all', icon: 'tag' }, { label: 'Access request', address: '#view=all&type=access', icon: 'tag' }] },
    ],
  }))
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  const entry = await within(recents).findByRole('link', { name: /All Tickets · Backfill/ }, WAIT)
  expect(entry).toHaveAttribute('href', '/barproof/#view=all&type=backfill')
})

test("a page keeps one entry when the app rewrites its row's address", async ({ admin }) => {
  await installBarProof(admin)
  const { inside } = openAppPage(admin, { at: '/barproof/?report=sales', row: '/barproof/?report=sales' })
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  await within(recents).findByRole('link', { name: /Notes/ }, WAIT)
  // As Dash does when a picker moves: the same row, at a new address.
  window.history.replaceState(null, '', '/barproof/?store=9&report=sales')
  act(() => setSidebarRows({ current: '/barproof/?store=9&report=sales', sections: [{ id: 'notes', items: [{ label: 'Notes', address: '/barproof/?store=9&report=sales', icon: 'list' }] }] }))
  await new Promise((done) => setTimeout(done, 300))
  expect(within(recents).getAllByRole('link', { name: /Notes/ })).toHaveLength(1)
})

scenario('A renamed page', async ({ admin }, step) => {
  const at = '/barproof/?project=PRJ-005', now = Date.now()
  /** The page open, under the name its sidebar row has now. */
  const openProject = (label: string) => {
    const opened = openAppPage(admin, { at, row: at })
    act(() => setSidebarRows({ sections: [{ id: 'projects', items: [{ label, address: at, icon: 'folder' }] }] }))
    return opened
  }
  const names = (entries: HTMLElement[]) => entries.map((entry) => entry.textContent)
  let shown!: ReturnType<typeof openAppPage>
  await step(/^Asha often opens the project "Shop Move"/, async () => {
    await installBarProof(admin)
    await admin.post('/api/events', { events: [3, 2, 1].map((ago) => openedAt('page:/barproof/|Shop Move', 'page', 'Shop Move', at, now - ago * 60_000, 'Bar proof')) })
  })
  await step(/renamed "Shop Move 2027" and she opens it again/, () => { shown = openProject('Shop Move 2027') })
  await step(/list it once, as "Shop Move 2027", with all her visits$/, async () => {
    const recents = await shown.inside.findByTestId('sidebar-recents', {}, WAIT)
    await within(recents).findAllByRole('link', { name: /Shop Move/ }, WAIT)
    expect(names(within(recents).getAllByRole('link'))).toEqual([expect.stringContaining('Shop Move 2027')])
    fireEvent.click(shown.inside.getByTestId('command-field'))
    await waitFor(() => expect(names(shown.bar.getAllByTestId('awesomebar-recent'))).toEqual([expect.stringContaining('Shop Move 2027')]), WAIT)
    // In a browser that remembers nothing, once five other places are the latest: what the server kept.
    flushPendingEvents()
    await waitFor(async () => expect((await admin.get<{ entries: { label: string }[] }>('/api/events/summary')).entries.map((e) => e.label)).toContain('Shop Move 2027'), WAIT)
    await admin.post('/api/events', { events: ['Person', 'Role', 'Permission', 'Table', 'Saved View'].map((table) => openedAt(`list:${table}?`, 'list', table, `/featherbase/admin/table/${table.toLowerCase().replace(/ /g, '-')}`, Date.now())) })
    leavePage()
    clearVisitJournal()
    localStorage.clear()
    const { inside } = openAppPage(admin, { at: '/barproof/?view=unnamed' })
    const frequent = await inside.findAllByTestId('sidebar-frequent', {}, WAIT)
    expect(names(frequent)).toEqual([expect.stringMatching(/Shop Move 2027.*4×/)])
    expect(inside.queryAllByRole('link', { name: /Shop Move/ })).toHaveLength(1)
  })
})

test("a record the server titles for no one is listed under the name its link showed", async ({ admin, createUser }) => {
  await installBarProof(admin)
  const reader = await createUser({ roles: ['Bar Reader'] })
  const { inside } = openAppPage(reader)
  const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
  // RecordLink's shape: the name in its first element. The reader cannot read Person rows.
  const link = recordLinkOnPage('Person', 'Administrator', '/barproof/?person=Administrator')
  link.innerHTML = '<span>Asha Leader</span> <span>· E1001</span>'
  fireEvent.click(link)
  const entry = await within(recents).findByRole('link', { name: /Asha Leader/ }, WAIT)
  expect(entry).toHaveAttribute('href', '/barproof/?person=Administrator')
  expect(entry.querySelector('[data-record-link]')).toHaveAttribute('data-row', 'Administrator')
})

// The page an app's open rows name, where no row is at the page's own address: the last row's address.
test("a page whose open rows are at other addresses is recorded at the last row's", () => {
  window.history.replaceState(null, '', '/barproof/?month=2026-12')
  const open = [{ label: 'Reports', address: '/barproof/#reports' }, { label: 'Sales', address: '/barproof/#sales' }]
  expect(appPageAction({ name: 'barproof', title: 'Bar proof' }, open)).toMatchObject({ label: 'Reports \u00b7 Sales', path: '/barproof/#sales' })
})

test('an open row that goes to another site is not a place on this one', () => {
  expect(appPageAction({ name: 'barproof', title: 'Bar proof' }, [{ label: 'Docs', address: 'https://elsewhere.example.test/docs' }])).toBeNull()
})

test('nothing is recorded on a page nobody is signed in to', () => {
  clearSession()
  window.history.replaceState(null, '', '/barproof/')
  const { unmount } = renderHook(() => useAppVisits({ name: 'barproof', title: 'Bar proof' }, [{ label: 'Notes', address: '/barproof/' }]),
    { wrapper: ({ children }) => <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider> })
  fireEvent.click(recordLinkOnPage('Person', 'Administrator', '/barproof/?person=Administrator'))
  expect(Object.keys(localStorage).filter((key) => key.startsWith('fc-recents'))).toEqual([])
  unmount()
})

// ---- #1906: the top of the sidebar is the person's, from every app or only the one they are in ----

const PANTRY = resolve('../..', 'test-apps/pantry')
async function twoApps(admin: TestClient) {
  expect(await discoverPackages([BAR_PROOF, PANTRY])).toEqual([])
  for (const name of ['barproof', 'pantry']) await admin.post('/api/install_app', { name })
}
const page = (app: string, label: string, title: string, at: number) => openedAt(`page:/${app}/|${label}`, 'page', label, `/${app}/#${label.toLowerCase()}`, at, title)
/** The server has this choice of the person's. */
const kept = (as: TestClient, key: string, value: unknown) => waitFor(async () =>
  expect((await as.get<{ settings: Record<string, unknown> | null }>('/api/user_settings/__navigation')).settings?.[key]).toBe(value), WAIT)
function leavePage() {
  act(() => mounted!.unmount())
  mounted = undefined
  document.body.replaceChildren()
}
const shownIn = (recents: HTMLElement) => within(recents).queryAllByTestId('sidebar-recent').map((entry) => entry.getAttribute('href'))

scenario('A page of another app', async ({ admin }, step) => {
  let inside!: ReturnType<typeof openAppPage>['inside']
  await step(/has opened the page "Shelves" of the app Pantry$/, async () => {
    await twoApps(admin)
    await admin.post('/api/events', { events: [page('pantry', 'Shelves', 'Pantry', Date.now() - 60_000)] })
  })
  await step('she opens a page of another app', () => { ({ inside } = openAppPage(admin)) })
  await step(/lists "Shelves" under Recently Opened, with the name Pantry$/, async () => {
    const recents = await inside.findByTestId('sidebar-recents', {}, WAIT)
    const entry = await within(recents).findByRole('link', { name: /Shelves/ }, WAIT)
    expect(within(entry).getByTestId('recent-app')).toHaveTextContent('Pantry')
    // Its own page needs no such word.
    expect(within(within(recents).getByRole('link', { name: /Notes/ })).queryByTestId('recent-app')).toBeNull()
  })
})

scenario('Only this app', async ({ admin }, step) => {
  let top!: ReturnType<typeof within>
  await step(/has starred a record in each of two places/, async () => {
    await twoApps(admin)
    const now = Date.now()
    // A busy day in the other app, and one page of this one before it.
    await admin.post('/api/events', { events: [page('barproof', 'Archive', 'Bar proof', now - 90_000_000), ...Array.from({ length: 24 }, (_, i) => page('pantry', `Shelf ${i}`, 'Pantry', now - 60_000 * (i + 1)))] })
    for (const more of [1, 2]) await admin.post('/api/events', { events: Array.from({ length: 40 }, (_, i) => page('pantry', `Shelf ${more * 100 + i}`, 'Pantry', now - 60_000 * (more * 100 + i))) })
    // Its record opened in the Admin is this app's all the same.
    await admin.post('/api/events', { events: [openedAt('row:barproof.note/n-1', 'row', 'Call', '/featherbase/admin/table/barproof.note/row/n-1', now - 89_000_000, 'barproof.note')] })
    await admin.post('/api/save_row', { table: 'barproof.note', row: { row_id: 'n-1', body: 'Call' } })
    for (const star of [{ table: 'barproof.note', row_id: 'n-1' }, { table: 'Person', row_id: 'Administrator' }]) await admin.put('/api/stars', star)
    top = within(await openAppPage(admin).inside.findByTestId('sidebar-personal', {}, WAIT))
    await waitFor(() => expect(shownIn(top.getByTestId('sidebar-recents'))).toHaveLength(5), WAIT)
    expect(shownIn(top.getByTestId('sidebar-recents'))).not.toContain('/barproof/#archive')
    await waitFor(() => expect(top.getByTestId('sidebar-starred')).toHaveTextContent('2'), WAIT)
  })
  await step('she chooses "This App"', () => { fireEvent.click(top.getByRole('button', { name: 'This App' })) })
  await step(/^Recently Opened lists this app's pages/, async () => {
    await waitFor(() => expect(shownIn(top.getByTestId('sidebar-recents'))).toEqual(['/barproof/', expect.stringContaining('n-1'), '/barproof/#archive']), WAIT)
    expect(top.getByTestId('sidebar-starred')).toHaveTextContent('1')
  })
  await step(/^the next page she opens, in the Admin/, async () => {
    await kept(admin, 'recallIn', 'app')
    leavePage()
    await renderApp('/featherbase/admin/people', admin)
    const inAdmin = within(await screen.findByTestId('sidebar-personal', {}, WAIT))
    await waitFor(() => expect(inAdmin.getByRole('button', { name: 'This App' })).toHaveAttribute('aria-pressed', 'true'), WAIT)
    await waitFor(() => expect(inAdmin.getByTestId('sidebar-starred')).toHaveTextContent('1'), WAIT)
    expect(inAdmin.queryByRole('link', { name: /Shelf/ })).toBeNull()
    expect(inAdmin.queryByRole('link', { name: /Archive|Call/ })).toBeNull()
  })
})

test('an app nothing was opened in says so, and the way back to every app stays', async ({ admin }) => {
  await twoApps(admin)
  await admin.post('/api/events', { events: [page('pantry', 'Shelves', 'Pantry', Date.now() - 60_000)] })
  await admin.put('/api/user_settings/__navigation', { recallIn: 'app' })
  const { inside } = openAppPage(admin, { at: '/barproof/?view=other', row: '/barproof/' })
  expect((await inside.findByTestId('sidebar-recents-none', {}, WAIT)).textContent).toBe('Nothing opened in this app yet')
  fireEvent.click(await inside.findByRole('button', { name: 'All Apps' }, WAIT))
  expect((await inside.findByRole('link', { name: /Shelves/ }, WAIT)).getAttribute('href')).toBe('/pantry/#shelves')
})

scenario('Fold what was opened lately', async ({ admin }, step) => {
  const recents = async (of: ReturnType<typeof openAppPage>) => within(await of.inside.findByTestId('sidebar-recents', {}, WAIT))
  let list!: ReturnType<typeof within>
  await step('Recently Opened lists a page', async () => {
    await installBarProof(admin)
    list = await recents(openAppPage(admin))
    await list.findByTestId('sidebar-recent', {}, WAIT)
  })
  await step('Asha folds it', () => { fireEvent.click(list.getByRole('button', { name: 'Recently Opened' })) })
  await step('it is one line, and still is on the next page', async () => {
    await waitFor(() => expect(list.queryByTestId('sidebar-recent')).toBeNull())
    await kept(admin, 'recentsFolded', true)
    leavePage()
    list = await recents(openAppPage(admin))
    await waitFor(() => expect(list.getByRole('button', { name: 'Recently Opened' })).toHaveAttribute('aria-expanded', 'false'), WAIT)
    expect(list.queryByTestId('sidebar-recent')).toBeNull()
  })
})

test("until the server has answered, the recent places have their room kept, so the app's own rows stay where they are", async ({ admin }) => {
  await installBarProof(admin)
  localStorage.setItem(`fc-recents:${admin.user}`, JSON.stringify(['One', 'Two'].map((label) => ({ ...page('barproof', label, 'Bar proof', 0), visits: [Date.now() - 60_000] }))))
  const real = globalThis.fetch
  let answer!: () => void
  const held = new Promise<void>((done) => { answer = done })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => { if (String(input).includes('/api/events/summary')) await held; return real(input, init) })
  const { inside } = openAppPage(admin)
  const room = await inside.findByTestId('sidebar-recents-coming', {}, WAIT)
  expect(parseFloat(room.style.height)).toBeGreaterThan(5)
  answer()
  await inside.findByTestId('sidebar-recents', {}, WAIT)
  expect(inside.queryByTestId('sidebar-recents-coming')).toBeNull()
})

test('This App chosen before the settings have come keeps the walks remembered in them', async ({ admin }) => {
  await admin.put('/api/user_settings/__navigation', { recentPaths: ['kept-walk'], recentPathTimes: { 'kept-walk': 1 } })
  localStorage.setItem(`fc-recents:${admin.user}`, JSON.stringify([{ ...page('barproof', 'One', 'Bar proof', 0), visits: [Date.now()] }]))
  const real = globalThis.fetch
  let answer!: () => void
  const held = new Promise<void>((done) => { answer = done })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => { if (String(input).includes('user_settings/__navigation') && (init?.method ?? 'GET') === 'GET') { const answered = await real(input, init); await held; return answered } return real(input, init) })
  setSession(admin.token!, { row_id: admin.user!, email: null, full_name: null })
  const client = new QueryClient()
  const { result } = renderHook(() => useNavigationSettings(), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> })
  act(() => result.current.setRecallIn('app'))
  await waitFor(() => expect(result.current.recallIn).toBe('app'))
  // Nothing that adds to what is remembered may go by this yet.
  expect(result.current.ready).toBe(false)
  answer()
  await waitFor(() => expect(result.current.ready).toBe(true), WAIT)
  expect(result.current.recallIn).toBe('app')
  await waitFor(async () => expect((await admin.get<{ settings: object }>('/api/user_settings/__navigation')).settings).toMatchObject({ recallIn: 'app', recentPaths: ['kept-walk'] }), WAIT)
})
