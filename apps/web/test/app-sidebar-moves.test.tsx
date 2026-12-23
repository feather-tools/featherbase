// #1768: an app's sidebar is drawn once. a made-up app whose addresses use `?` is mounted the way its served
// document mounts it: the bar, then its own page, which shows what the address names whenever the browser goes back.
import { act, fireEvent, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { readSidebarRows, setSidebarRows, type SidebarRows } from '@featherbase/ui-kit/sidebar'
import { SIDEBAR_ROWS_GLOBAL } from 'shared'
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
