// #1623 (11a): the rules other packages add to a Table, on its Table Settings. What the scenarios in
// scenarios/list-view.test.tsx leave out: its columns, where a package's name leads, and a list that could not be read.
// The made-up packages are the server's (package-rules-world). Made-up names throughout.
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { appHref, tableHref } from 'shared'
import { test, expect, renderApp } from './pg-test'
import { discoverPackages } from 'server/src/runtime-packages'
import { ALPHA, ALPHA_RULES, ZETA, ZETA_RULES, bothInstalled, removeRulePackages, rulePackage, shopStore } from 'server/test/package-rules-world'

type Admin = Parameters<typeof renderApp>[1]
const W = { timeout: 10_000 }
const SHOP_STORE = 'Shop Store'

afterEach(async () => { vi.restoreAllMocks(); await removeRulePackages() })

async function openSettings(admin: Admin) {
  await renderApp(`${tableHref(SHOP_STORE)}/settings`, admin)
  return screen.findByTestId('table-settings', {}, W)
}

/** A rule package with pages of its own: a client folder holding its index.html. */
async function withPages(name: string, server: string, rules: Record<string, unknown>) {
  const dir = await rulePackage(name, server, { ...rules, client: 'web' })
  await mkdir(resolve(dir, 'web'))
  await writeFile(resolve(dir, 'web/index.html'), '<!doctype html><title>Pages</title>')
  return dir
}

test('the rules list its place, package, save check, refusal and pause, in that order', async ({ admin }) => {
  await bothInstalled(admin, ['alpha', 'zeta'])
  await openSettings(admin)
  const list = await screen.findByRole('region', { name: 'Rules From Other Packages' }, W)
  expect([...list.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual(['Order', 'Package', 'Checks On Each Save', 'Refuses', 'Paused'])
})

test("a rule's package is a link that opens it only where the viewer can open its pages", async ({ admin }) => {
  // alpha has pages and is on; mu has pages and is switched off; zeta has no pages.
  await shopStore(admin)
  const dirs = [
    await withPages('alpha', ALPHA, ALPHA_RULES),
    await withPages('mu', "export const validators = { 'Shop Store'(ctx) {} }", { rules: { 'Shop Store': { validate: 'Looks at every store' } } }),
    await rulePackage('zeta', ZETA, ZETA_RULES),
  ]
  expect(await discoverPackages(dirs)).toEqual([])
  for (const name of ['alpha', 'mu', 'zeta']) await admin.post('/api/install_app', { name })
  await admin.post('/api/set_app_enabled', { name: 'mu', enabled: false })
  await openSettings(admin)
  const rules = within(await screen.findByRole('region', { name: 'Rules From Other Packages' }, W))
  expect(await rules.findByRole('link', { name: 'Alpha rules' }, W)).toHaveAttribute('href', appHref('alpha'))
  expect(rules.getByText('Mu rules').closest('a')).toBeNull()
  expect(rules.getByText('Zeta rules').closest('a')).toBeNull()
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
