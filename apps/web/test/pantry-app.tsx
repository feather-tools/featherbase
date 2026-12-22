// The made-up pantry app (test-apps/pantry) for tests of the kit's list on a package's page: the page is the kit's
// TableList mounted alone, with nothing declared, at an address of its own; the Admin is the real Admin's list. Both
// against the in-process server.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { tableHref } from 'shared'
import { PlatformProvider, TableList, forgetOpens, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { grantRole } from 'server/test/fixtures'
import { expect, renderApp } from './pg-test'

export const PANTRY = join(resolve('../..'), 'test-apps/pantry')
export const TABLE = 'pantry.item'
export const LONG = { timeout: 15_000 }

/** After each test: no page, no sign-in and no app left for the next. */
export async function leavePantry() {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  forgetOpens()
  history.replaceState(null, '', '/')
  await discoverAppLibrary([])
  await loadInstalledApps()
}

/** The names the list shows, in order: each row's first cell's record link (a retired row's badge stands beside it). */
export const names = (list: HTMLElement) =>
  within(within(list).getByTestId('list-rows')).queryAllByRole('row').map((row) => {
    const cell = row.querySelector('td[class*="sticky"]')
    return (cell?.querySelector('[data-row]') ?? cell)?.textContent?.trim()
  })

/** The pantry app installed, its items saved, and a user who reads them through a role of their own. */
export async function pantry(admin: TestClient, createUser: CreateUserFn, items: readonly (readonly [string, string, number])[]) {
  expect(await discoverPackages([PANTRY])).toEqual([])
  await admin.post('/api/install_app', { name: 'pantry' })
  for (const [item_name, shelf, quantity] of items) await admin.post('/api/save_row', { table: TABLE, row: { item_name, shelf, quantity } })
  await grantRole(admin, { role: 'Pantry Reader', table: TABLE, can_read: true })
  return createUser({ email: 'the.user@example.com', roles: ['Pantry Reader'] })
}

/** The app's page, at its own address, signed in as its own client is (here, the tab's stored sign-in). pageCalls is
 *  named: this test process also loads the Admin's client module, which makes the Admin's the default. */
export async function openPage(user: TestClient): Promise<HTMLElement> {
  history.replaceState(null, '', '/pantry/stock')
  localStorage.setItem('fc_token', user.token!)
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><TableList table={TABLE} /></PlatformProvider>)
  return screen.findByTestId('table-list', {}, LONG)
}

/** The Admin's list of Items, as the user opens it. */
export async function openAdmin(user: TestClient): Promise<HTMLElement> {
  cleanup()
  localStorage.removeItem('fc_token')
  await renderApp(tableHref(TABLE), user)
  return screen.findByTestId('list-view', {}, LONG)
}
