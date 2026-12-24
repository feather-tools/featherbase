// #1385 (slice 5, the owner's choice A): switching apps loads a new page, and the frame must not look rebuilt.
// The tab remembers what the frame showed last (whoami, the app catalog, each app's sidebar rows), so the next
// page's frame draws them on its first frame, before any answer comes back; signing out forgets them.
import { act, within } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { api, clearSession, setSession } from '../src/lib/api'
import { mountBar } from '../src/bar/mount'
import { rememberRows, rememberedRows, warmFrame } from '../src/lib/frame-memory'
import { QueryClient } from '@tanstack/react-query'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { setSidebarRows } from '@featherbase/ui-kit/sidebar'
import { SIDEBAR_ROWS_GLOBAL } from 'shared'
import { test, expect } from './pg-test'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)

let mounted: { unmount: () => void } | undefined
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  delete (window as unknown as Record<string, unknown>)[SIDEBAR_ROWS_GLOBAL]
})
afterEach(() => {
  act(() => mounted?.unmount())
  mounted = undefined
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

/** An app's page, as its served document mounts the bar and the sidebar. */
function openAppPage(as: TestClient) {
  setSession(as.token!, { row_id: as.user!, email: null, full_name: null })
  const host = document.createElement('featherbase-bar')
  host.dataset.app = 'tickets'
  host.dataset.title = 'Tickets'
  document.body.prepend(host)
  const sidebar = document.createElement('featherbase-sidebar')
  act(() => {
    document.body.append(sidebar)
    mounted = mountBar(host)
  })
  return within(sidebar.shadowRoot as unknown as HTMLElement)
}

/** The page is left as a full page load leaves it: nothing drawn, nothing given. */
function leavePage() {
  act(() => mounted?.unmount())
  mounted = undefined
  document.body.replaceChildren()
  delete (window as unknown as Record<string, unknown>)[SIDEBAR_ROWS_GLOBAL]
}

const ROWS = { sections: [{ id: 'views', items: [{ label: 'All Tickets', address: '#all', icon: 'inbox' as const, count: 4 }] }] }

test("the next page's frame draws the rows and the account from the tab's memory on its first frame", async ({ admin }) => {
  setSidebarRows(ROWS)
  const first = openAppPage(admin)
  await first.findByRole('link', { name: /All Tickets/ })
  await first.findByTestId('session-user')
  leavePage()

  // The server never answers now, and the app gives no rows yet: what the frame draws is the tab's memory.
  vi.spyOn(api, 'get').mockImplementation(() => new Promise(() => {}))
  const next = openAppPage(admin)
  expect(await next.findByTestId('session-user')).toBeInTheDocument()
  expect(await next.findByRole('link', { name: /All Tickets/ })).toHaveAttribute('href', '#all')
})

test("the next page's first frame holds the platform's own groups too: Starred, questions, Recently Opened", async ({ admin }) => {
  await admin.put('/api/stars', { table: 'Role', row_id: 'System Manager' })
  localStorage.setItem(`fc-recents:${admin.user}`, JSON.stringify([
    { kind: 'row', key: 'row:Role/System Manager', label: 'System Manager', sub: 'Role', path: '/featherbase/admin/table/Role/System%20Manager', visits: [Date.now()] },
    { kind: 'list', key: 'list:Role', label: 'Role', path: '/featherbase/admin/table/Role', visits: [Date.now() - 1000] },
  ]))
  await admin.post('/api/events', { events: [
    { kind: 'row', key: 'row:Role/System Manager', label: 'System Manager', sub: 'Role', path: '/featherbase/admin/table/Role/System%20Manager' },
  ] })
  const first = openAppPage(admin)
  await first.findByTestId('sidebar-starred')
  const before = (await first.findAllByTestId('sidebar-recent', {}, { timeout: 10_000 })).map((row) => row.textContent)
  expect(before.length).toBeGreaterThan(0)
  leavePage()

  vi.spyOn(api, 'get').mockImplementation(() => new Promise(() => {}))
  vi.spyOn(api, 'post').mockImplementation(() => new Promise(() => {}))
  const next = openAppPage(admin)
  await next.findByTestId('session-user')
  expect(next.getByTestId('sidebar-starred')).toHaveTextContent('Starred')
  expect(next.getAllByTestId('sidebar-recent').map((row) => row.textContent)).toEqual(before)
}, 30_000)

test('a destination the server never confirmed in this tab stays hidden on the next page until the history is read', async ({ admin }) => {
  const role = { kind: 'list', key: 'list:Role', label: 'Role', path: '/featherbase/admin/table/Role' }
  await admin.post('/api/events', { events: [role] })
  const first = openAppPage(admin)
  await first.findByRole('link', { name: /^Role/ }, { timeout: 10_000 })
  leavePage()
  const key = `fc-recents:${admin.user}`
  localStorage.setItem(key, JSON.stringify([...JSON.parse(localStorage.getItem(key)!), { kind: 'list', key: 'list:Old', label: 'Old Destination', path: '/featherbase/admin/table/Old', visits: [Date.now()] }]))

  vi.spyOn(api, 'get').mockImplementation(() => new Promise(() => {}))
  vi.spyOn(api, 'post').mockImplementation(() => new Promise(() => {}))
  const next = openAppPage(admin)
  await next.findByTestId('session-user')
  const recent = next.getAllByTestId('sidebar-recent').map((row) => row.textContent)
  expect(recent).toContainEqual(expect.stringContaining('Role'))
  expect(recent).not.toContainEqual(expect.stringContaining('Old Destination'))
}, 30_000)

test('what the tab remembers is asked again, even what is otherwise asked once', () => {
  const settings = ['user-settings', '__navigation']
  const first = new QueryClient()
  const stop = warmFrame(first, 'person-a')
  first.setQueryData(settings, { settings: { starredOpen: true } })
  stop()
  const next = new QueryClient()
  warmFrame(next, 'person-a')()
  expect(next.getQueryData(settings)).toEqual({ settings: { starredOpen: true } })
  expect(next.getQueryCache().find({ queryKey: settings })!.isStaleByTime(Infinity)).toBe(true)
})

test('signing out forgets what the frame showed', async ({ admin }) => {
  setSidebarRows(ROWS)
  const first = openAppPage(admin)
  await first.findByRole('link', { name: /All Tickets/ })
  leavePage()
  clearSession()
  expect(Object.keys(sessionStorage).filter((key) => key.startsWith('featherbase:frame:'))).toEqual([])
})

test("the rows an app gave are kept per person, and a signed-out page keeps none", () => {
  const rows = { sections: [{ id: 'views', items: [{ id: 'open', label: 'Open', icon: 'inbox' as const, address: '#view=open' }] }] }
  rememberRows('person-a', 'tickets', rows)
  expect(rememberedRows('person-a', 'tickets')).toEqual(rows)
  expect(rememberedRows('person-b', 'tickets')).toBeUndefined()
  rememberRows(undefined, 'tasker', rows)
  expect(rememberedRows(undefined, 'tasker')).toBeUndefined()
})

test('a signed-out page warms nothing, and has nothing to stop', () => {
  const client = new QueryClient()
  const stop = warmFrame(client, undefined)
  stop()
  expect(client.getQueryData(['whoami'])).toBeUndefined()
})

test('what the page has already read is not replaced by what the tab remembers', () => {
  const first = new QueryClient()
  const stop = warmFrame(first, 'person-a')
  first.setQueryData(['unread-count'], 3)
  stop()
  const next = new QueryClient()
  next.setQueryData(['unread-count'], 5)
  warmFrame(next, 'person-a')()
  expect(next.getQueryData(['unread-count'])).toBe(5)
})

test("the newest sixty names are remembered, and older ones go", () => {
  const first = new QueryClient()
  const stop = warmFrame(first, 'person-a')
  for (let n = 1; n <= 62; n++) first.setQueryData(['row-title', 'Store', `S-${n}`], `Store ${n}`)
  stop()
  const next = new QueryClient()
  warmFrame(next, 'person-a')()
  expect([2, 3, 62].map((n) => next.getQueryData(['row-title', 'Store', `S-${n}`]))).toEqual([undefined, 'Store 3', 'Store 62'])
})

test('until the page knows which apps the person has, no destination is offered', async ({ admin }) => {
  localStorage.setItem(`fc-recents:${admin.user}`, JSON.stringify([
    { kind: 'page', key: 'page:/tickets/#all', label: 'All Tickets', path: '/tickets/#all', visits: [Date.now()] },
    { kind: 'list', key: 'list:Role', label: 'Role', path: '/featherbase/admin/table/Role', visits: [Date.now() - 1000] },
  ]))
  await admin.post('/api/events', { events: [
    { kind: 'page', key: 'page:/tickets/#all', label: 'All Tickets', path: '/tickets/#all' },
    { kind: 'list', key: 'list:Role', label: 'Role', path: '/featherbase/admin/table/Role' },
  ] })
  let answer!: () => void
  const held = new Promise<void>((done) => { answer = done })
  const get = api.get
  vi.spyOn(api, 'get').mockImplementation(async (path: string) => { if (path === '/api/app_catalog') await held; return get(path) as never })
  const page = openAppPage(admin)
  // Long enough for the history itself to have come.
  await new Promise((done) => setTimeout(done, 500))
  expect(page.queryAllByTestId('sidebar-recent')).toEqual([])
  answer()
  // The instance has no Tickets, so its page is not one they can open.
  const offered = await page.findAllByTestId('sidebar-recent', {}, { timeout: 10_000 })
  expect(offered.map((row) => row.textContent)).toEqual([expect.stringContaining('Role')])
}, 30_000)
