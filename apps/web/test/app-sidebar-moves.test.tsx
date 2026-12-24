// #1768: an app's sidebar is drawn once. a made-up app whose addresses use `?` is mounted the way its served
// document mounts it: the bar, then its own page, which shows what the address names whenever the browser goes back.
import { resolve } from 'node:path'
import { act, fireEvent, render, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { readSidebarRows, setSidebarRows, useSidebarRows, type SidebarRows } from '@featherbase/ui-kit/sidebar'
import { SIDEBAR_ROWS_GLOBAL, withOpenRecord } from 'shared'
import { discoverPackages } from 'server/src/runtime-packages'
import { setSession } from '../src/lib/api'
import { mountBar } from '../src/bar/mount'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { test, expect } from './pg-test'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)

const ROWS: SidebarRows = { sections: [{ id: 'places', title: 'Places', icon: 'layers', items: [
  { label: 'Everything', address: '?page=all', icon: 'list', count: 3 },
  { label: 'On Shelves', address: '?page=shelves', icon: 'layers', count: 2 },
] }] }

let mounted: { unmount: () => void } | undefined
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  delete (window as unknown as Record<string, unknown>)[SIDEBAR_ROWS_GLOBAL]
  window.history.replaceState(null, '', '/stockroom/?page=all')
})
afterEach(() => {
  act(() => mounted?.unmount())
  mounted = undefined
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

/** The app's page, signed in as `as`, with the app's rows given. `leave` hears each address the platform loads in full. */
async function openStockroom(as: TestClient, rows: SidebarRows = ROWS) {
  setSession(as.token!, { row_id: as.user!, email: null, full_name: null })
  const leave = vi.fn()
  const host = document.createElement('featherbase-bar')
  host.dataset.app = 'stockroom'
  host.dataset.title = 'Stockroom'
  document.body.prepend(host)
  const element = document.createElement('featherbase-sidebar')
  act(() => {
    mounted = mountBar(host, { leave })
    document.body.append(element)
    setSidebarRows(rows)
  })
  const sidebar = within(element.shadowRoot as unknown as HTMLElement)
  const app = within(sidebar.getByTestId('sidebar-slot-sections'))
  await app.findByRole('link', { name: /Everything/ })
  return { bar: within(host.shadowRoot as unknown as HTMLElement), element, sidebar, app, leave }
}

test('rows not known yet (null) change nothing; an empty list says there are none', async ({ admin }) => {
  const { app } = await openStockroom(admin)
  act(() => setSidebarRows(null))
  expect(readSidebarRows()).toEqual(ROWS)
  expect(app.getAllByRole('link')).toHaveLength(2)
  act(() => setSidebarRows({ sections: [] }))
  await waitFor(() => expect(app.queryByRole('link')).not.toBeInTheDocument())
})

test('a row whose address and count change stays the same element, and keeps the focus', async ({ admin }) => {
  const { app, element } = await openStockroom(admin)
  const shelves = app.getByRole('link', { name: /On Shelves/ })
  act(() => shelves.focus())
  act(() => setSidebarRows({ sections: [{ ...ROWS.sections[0], items: ROWS.sections[0].items.map((item) => ({ ...item, address: `${item.address}&sort=name`, count: 9 })) }] }))
  await waitFor(() => expect(app.getByRole('link', { name: /On Shelves/ })).toHaveTextContent('9'))
  expect(app.getByRole('link', { name: /On Shelves/ })).toBe(shelves)
  expect(shelves).toHaveAttribute('href', '?page=shelves&sort=name')
  expect(element.shadowRoot!.activeElement).toBe(shelves)
})

test('two rows of one name are both drawn', async ({ admin }) => {
  const { app } = await openStockroom(admin, { sections: [{ id: 'places', items: [
    ...ROWS.sections[0].items, { label: 'On Shelves', address: '?page=upstairs', icon: 'layers' },
  ] }] })
  expect(app.getAllByRole('link').map((row) => row.getAttribute('href'))).toEqual(['?page=all', '?page=shelves', '?page=upstairs'])
})

test('the open row follows an app that moves its address itself', async ({ admin }) => {
  const { app } = await openStockroom(admin)
  expect(app.getByRole('link', { name: /Everything/ })).toHaveAttribute('aria-current', 'page')
  act(() => window.history.pushState(null, '', '?page=shelves'))
  await waitFor(() => expect(app.getByRole('link', { name: /On Shelves/ })).toHaveAttribute('aria-current', 'page'))
  expect(app.getByRole('link', { name: /Everything/ })).not.toHaveAttribute('aria-current')
})

/** The made-up app shows what its address names when the browser goes back or forward; what it showed, in order. */
function followAddress() {
  const shown: string[] = []
  const show = () => { shown.push(window.location.pathname + window.location.search) }
  window.addEventListener('popstate', show)
  stopFollowing = () => window.removeEventListener('popstate', show)
  return shown
}
let stopFollowing = () => {}
afterEach(() => stopFollowing())
const FOLLOWS: SidebarRows = { ...ROWS, followsAddress: true }

test('an app whose page follows its address is moved by its rows, one step of the history for each', async ({ admin }) => {
  const shown = followAddress()
  const { app, leave } = await openStockroom(admin, FOLLOWS)
  const steps = window.history.length
  const shelves = app.getByRole('link', { name: /On Shelves/ })
  // A click the browser is left to follow answers true.
  expect(fireEvent.click(shelves)).toBe(false)
  expect(shown).toEqual(['/stockroom/?page=shelves'])
  expect(window.history.length).toBe(steps + 1)
  await waitFor(() => expect(shelves).toHaveAttribute('aria-current', 'page'))
  // The open row again is no new step.
  expect(fireEvent.click(shelves)).toBe(false)
  expect(window.history.length).toBe(steps + 1)
  expect(leave).not.toHaveBeenCalled()
})

test("the rail's menu moves the app too", async ({ admin }) => {
  const shown = followAddress()
  const { sidebar, leave } = await openStockroom(admin, FOLLOWS)
  await userEvent.click(sidebar.getByTestId('sidebar-collapse'))
  await userEvent.click(sidebar.getByRole('button', { name: 'Places' }))
  await userEvent.click(within(sidebar.getByRole('menu', { name: 'Places' })).getByRole('menuitem', { name: /On Shelves/ }))
  expect(shown).toEqual(['/stockroom/?page=shelves'])
  expect(leave).not.toHaveBeenCalled()
})

test('Recently Opened and the command bar move the app, and load any other address in full', async ({ admin }) => {
  // Installed, so its pages are offered among the recent places.
  expect(await discoverPackages([resolve('../..', 'test-apps/fixtures/stockroom')])).toEqual([])
  await admin.post('/api/install_app', { name: 'stockroom' })
  const shown = followAddress()
  const { app, bar, sidebar, leave } = await openStockroom(admin, FOLLOWS)
  const choose = async (words: string) => {
    await userEvent.click(await sidebar.findByTestId('command-field'))
    fireEvent.change(await bar.findByLabelText('Search or type a command'), { target: { value: words } })
    fireEvent.click((await bar.findAllByTestId('awesomebar-page'))[0])
  }
  await choose('On Shelves')
  expect(shown).toEqual(['/stockroom/?page=shelves'])
  fireEvent.click(app.getByRole('link', { name: /Everything/ }))
  const recent = await waitFor(() => {
    const row = sidebar.getAllByTestId('sidebar-recent').find((at) => at.textContent?.includes('On Shelves'))
    expect(row).toBeDefined()
    return row!
  }, { timeout: 10_000 })
  fireEvent.click(recent)
  expect(shown).toEqual(['/stockroom/?page=shelves', '/stockroom/?page=all', '/stockroom/?page=shelves'])
  expect(leave).not.toHaveBeenCalled()
  await choose('All Tables')
  expect(leave).toHaveBeenCalledWith('/featherbase/admin/all-tables')
}, 30_000)

test("the logo beside the app's name goes to the app's first page without loading it", async ({ admin }) => {
  const shown = followAddress()
  const { sidebar, leave } = await openStockroom(admin, FOLLOWS)
  const home = await sidebar.findByTestId('top-bar-home')
  expect(fireEvent.click(home, { metaKey: true })).toBe(true)
  expect(fireEvent.click(home)).toBe(false)
  expect(shown).toEqual(['/stockroom/'])
  expect(leave).not.toHaveBeenCalled()
})

test('a click with a modifier key, or one the app has handled, is left alone', async ({ admin }) => {
  const shown = followAddress()
  const { app, leave } = await openStockroom(admin, FOLLOWS)
  const shelves = app.getByRole('link', { name: /On Shelves/ })
  expect(fireEvent.click(shelves, { metaKey: true })).toBe(true)
  expect(fireEvent.click(shelves, { ctrlKey: true })).toBe(true)
  expect(fireEvent.click(shelves, { button: 1 })).toBe(true)
  const handled = (event: Event) => event.preventDefault()
  document.addEventListener('click', handled, true)
  fireEvent.click(shelves)
  document.removeEventListener('click', handled, true)
  expect(shown).toEqual([])
  expect(leave).not.toHaveBeenCalled()
})

test("an app that says nothing keeps ordinary links, so its own listener on the page still moves it", async ({ admin }) => {
  const shown = followAddress()
  const { app, leave } = await openStockroom(admin)
  const shelves = app.getByRole('link', { name: /On Shelves/ })
  expect(fireEvent.click(shelves)).toBe(true)
  // The workaround an app may carry: it finds the link through the click's path and moves within the page itself.
  const own = (event: MouseEvent) => {
    const link = event.composedPath().find((at): at is HTMLAnchorElement => at instanceof HTMLAnchorElement)
    if (!link || event.defaultPrevented) return
    event.preventDefault()
    window.history.pushState(null, '', link.href)
  }
  document.addEventListener('click', own)
  const steps = window.history.length
  expect(fireEvent.click(shelves)).toBe(false)
  document.removeEventListener('click', own)
  expect(window.location.search).toBe('?page=shelves')
  expect(window.history.length).toBe(steps + 1)
  await waitFor(() => expect(shelves).toHaveAttribute('aria-current', 'page'))
  expect(shown).toEqual([])
  expect(leave).not.toHaveBeenCalled()
})

test('the row of the page stays marked while a record is open beside it', async ({ admin }) => {
  const { app } = await openStockroom(admin, FOLLOWS)
  act(() => window.history.pushState(null, '', withOpenRecord('/stockroom/?page=shelves', { table: 'Person', row: 'Administrator' })))
  await waitFor(() => expect(app.getByRole('link', { name: /On Shelves/ })).toHaveAttribute('aria-current', 'page'))
})

test("the rail's menu lists links: a modifier click is the browser's, and after a choice the focus is on its icon", async ({ admin }) => {
  const shown = followAddress()
  const { sidebar } = await openStockroom(admin, FOLLOWS)
  await userEvent.click(sidebar.getByTestId('sidebar-collapse'))
  const icon = sidebar.getByRole('button', { name: 'Places' })
  await userEvent.click(icon)
  const row = () => within(sidebar.getByRole('menu', { name: 'Places' })).getByRole('menuitem', { name: /On Shelves/ })
  expect(row()).toHaveAttribute('href', '?page=shelves')
  expect(fireEvent.click(row(), { metaKey: true })).toBe(true)
  expect(shown).toEqual([])
  if (!sidebar.queryByRole('menu', { name: 'Places' })) await userEvent.click(icon)
  expect(fireEvent.click(row())).toBe(false)
  expect(shown).toEqual(['/stockroom/?page=shelves'])
  expect(icon.getRootNode()).toHaveProperty('activeElement', icon)
})

test('rows that are undefined are rows not known yet', async ({ admin }) => {
  const { app } = await openStockroom(admin, FOLLOWS)
  function App() { useSidebarRows(undefined); return null }
  render(<App />)
  expect(app.getByRole('link', { name: /On Shelves/ })).toBeInTheDocument()
})

test("from an address with a # to the same one without, where the browser would load the page, the app is moved; to another # it is the browser's", async ({ admin }) => {
  const shown = followAddress()
  const { sidebar, app, leave } = await openStockroom(admin, { followsAddress: true, sections: [{ id: 'places', items: [
    { label: 'Everything', address: '/stockroom/#all', icon: 'list' },
  ] }] })
  act(() => window.history.replaceState(null, '', '/stockroom/#shelves'))
  fireEvent.click(await sidebar.findByTestId('top-bar-home'))
  expect(leave).not.toHaveBeenCalled()
  expect([shown, window.location.href.endsWith('/stockroom/')]).toEqual([['/stockroom/'], true])
  fireEvent.click(app.getByRole('link', { name: /Everything/ }))
  expect(leave).toHaveBeenCalledWith('/stockroom/#all')
})

test('the page moved to starts at its top', async ({ admin }) => {
  followAddress()
  const { app } = await openStockroom(admin, FOLLOWS)
  // jsdom has no document.scrollingElement.
  Object.defineProperty(document, 'scrollingElement', { value: document.documentElement, configurable: true })
  try {
    document.documentElement.scrollTop = 400
    fireEvent.click(app.getByRole('link', { name: /On Shelves/ }))
    expect(document.documentElement.scrollTop).toBe(0)
  } finally {
    delete (document as { scrollingElement?: unknown }).scrollingElement
  }
})
