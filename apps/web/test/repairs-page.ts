// Repairs' own page (test-apps/repairs/src/main.tsx) rendered in jsdom for one person, against the in-process server.
// The page mounts itself on #root when its module runs, so each open loads a fresh copy of the module: what one page
// learned never leaks into the next.
import { resolve } from 'node:path'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { forgetOpens, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import type { TestClient } from 'feather-testing-postgres'
import { settleSandboxRequests } from 'server/test/pg-test-shared'
import { unmountPages } from './page-roots'
import { AppSidebarRows } from './app-sidebar-rows'

// The web suite runs from apps/web.
const MAIN = resolve('../..', 'test-apps/repairs/src/main.tsx')
let copy = 0

// The kit asks which Tables the person may open with the browser's cookie, which the in-process server isn't sent: here
// the question goes out as the person the page is open for. A test that puts fetch back takes this with it.
let viewer: TestClient
let bridge: typeof fetch | undefined
function askAsThem(as: TestClient) {
  forgetOpens()
  viewer = as
  if (globalThis.fetch === bridge) return
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => (input === '/api/navigable_tables' ? viewer.fetch(input) : real(input, init)))
  bridge = globalThis.fetch
}

/** Opens Repairs at /repairs/<query> as that person, and waits until it has their session. */
export async function openRepairs(as: TestClient, query = '') {
  await settleSandboxRequests()
  // #1703: an app's page, not the Admin.
  thisPageIsTheAdmin(false)
  localStorage.setItem('fc_token', as.token!)
  localStorage.setItem('fc_user', JSON.stringify({ row_id: as.user }))
  window.history.replaceState(null, '', `/repairs/${query}`)
  act(() => unmountPages())
  askAsThem(as)
  document.body.innerHTML = '<div id="root"></div><div data-testid="app-sidebar-rows"></div>'
  await import(/* @vite-ignore */ `${MAIN}?page=${++copy}`)
  // The rows Repairs gives the shared sidebar, drawn beside the page as links.
  act(() => createRoot(screen.getByTestId('app-sidebar-rows')).render(createElement(AppSidebarRows, { label: 'Repair views' })))
  // Enabled, not only present: the button stays disabled until the page has the person's session.
  await waitFor(() => expect(screen.getByRole('button', { name: 'Report A Repair' })).toBeEnabled(), { timeout: 10_000 })
}

/** The rows Repairs gives the shared sidebar, drawn as links (app-sidebar-rows.tsx). */
export const sidebar = () => screen.getByRole('navigation', { name: 'Repair views' })
/** One repair's row in the list. */
export const listed = (rowId: string) => within(document.querySelector<HTMLElement>(`[data-repair="${rowId}"]`)!)
/** The repair that is open, or nothing; also while a record beside it has the whole page. */
export const openRepair = () => document.querySelector<HTMLElement>('article[aria-label="Repair"]')
export const chooseRepair = (rowId: string) => fireEvent.click(document.querySelector(`[data-repair="${rowId}"] button[aria-pressed="false"]:not([aria-label])`)!)
/** Waits until that repair is the one open. */
export const repairOpens = (rowId: string) => waitFor(() => expect(openRepair()).toHaveTextContent(rowId), { timeout: 10_000 })
