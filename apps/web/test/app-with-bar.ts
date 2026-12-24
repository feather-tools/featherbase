// An app's page as the server serves it (#1744): the platform's bar mounted over it first, and then the app's own page.
// What the bar draws beside the page, an open record, lives in an element of its own; these find it and what is in it.
import { act, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { mountBar } from '../src/bar/mount'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { setSession } from '../src/lib/api'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)

let mounted: { unmount: () => void } | undefined
/** Where the bar would have loaded another page in full, in order. */
export const left: string[] = []

/** The bar over the page that is open now, and the shared sidebar beside the page. */
export function barOver(app: { name: string; title: string }, as: TestClient) {
  closeBar()
  setSession(as.token!, { row_id: as.user!, email: null, full_name: null })
  const host = document.createElement('featherbase-bar')
  host.dataset.app = app.name
  host.dataset.title = app.title
  document.body.prepend(host)
  act(() => { mounted = mountBar(host, { leave: (href) => { left.push(href) } }) })
  const sidebar = document.createElement('featherbase-sidebar')
  act(() => { host.after(sidebar) })
  return {
    bar: within(host.shadowRoot!.querySelector<HTMLElement>('[data-testid=bar-theme-root]')!),
    sidebar: within(sidebar.shadowRoot!.querySelector<HTMLElement>('[data-testid=app-sidebar]')!),
  }
}
export function closeBar() {
  act(() => mounted?.unmount())
  mounted = undefined
  left.length = 0
  document.querySelectorAll('featherbase-bar, featherbase-sidebar, featherbase-record').forEach((el) => el.remove())
}

const root = () => document.querySelector('featherbase-record')?.shadowRoot?.querySelector<HTMLElement>('.record-root')
/** The record open beside the page, once `name` heads it. */
export async function recordOpen(name: string | RegExp) {
  return waitFor(() => {
    expect(root(), 'a record is open').toBeTruthy()
    const pane = within(root()!).getByRole('complementary', { name })
    return within(pane)
  }, { timeout: 15_000 })
}
export const noRecordOpen = () => waitFor(() => expect(document.querySelector('featherbase-record')).toBeNull())
export const paneRoot = () => within(root()!)
/** The record has the app's whole page. */
export const onTheWholePage = () => document.documentElement.getAttribute('data-featherbase-record') === 'full'
