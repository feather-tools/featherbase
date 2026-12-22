// #1623 (11a): the rules other packages add to a Table, on its Table Settings. What the scenarios in
// scenarios/list-view.test.tsx leave out: where a package's name leads, and a list that could not be read.
// The made-up packages are the server's (package-rules-world). Made-up names throughout.
import { afterEach, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { appHref, tableHref } from 'shared'
import { test, expect, renderApp } from './pg-test'
import { bothInstalled, removeRulePackages } from 'server/test/package-rules-world'

type Admin = Parameters<typeof renderApp>[1]
const W = { timeout: 10_000 }
const SHOP_STORE = 'Shop Store'

afterEach(async () => { vi.restoreAllMocks(); await removeRulePackages() })

async function openSettings(admin: Admin) {
  await renderApp(`${tableHref(SHOP_STORE)}/settings`, admin)
  return screen.findByTestId('table-settings', {}, W)
}

test("a rule's package is a link that opens the package", async ({ admin }) => {
  await bothInstalled(admin, ['alpha', 'zeta'])
  await openSettings(admin)
  const rules = within(await screen.findByRole('region', { name: 'Rules From Other Packages' }, W))
  expect(rules.getByRole('link', { name: 'Alpha rules' })).toHaveAttribute('href', appHref('alpha'))
})

test('rules that could not be read say so, never that there are none', async ({ admin }) => {
  await bothInstalled(admin, ['alpha', 'zeta'])
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) =>
    String(typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url).endsWith('/rules')
      ? Promise.resolve(new Response(JSON.stringify({ error: { type: 'Error', message: 'The rules could not be read' } }), { status: 500, headers: { 'content-type': 'application/json' } }))
      : real(input, init))
  await openSettings(admin)
  const list = (await screen.findByRole('heading', { name: 'Rules From Other Packages' }, W)).closest('section') as HTMLElement
  expect(await within(list).findByText('Cannot load rules from other packages', {}, W)).toBeInTheDocument()
})
