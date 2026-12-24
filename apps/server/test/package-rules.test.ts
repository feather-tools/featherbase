// ADR 0030 §1: a package may add rules (a validator, a destructive guard) to a Table that is not its own,
// visibly: declared in its featherbase.json `rules`, listed for the Table's settings page in the order they
// run, every refusal naming its package, and paused while the package is switched off.
import { afterEach, describe, expect } from 'vitest'
import { test } from './pg-test'
import { discoverPackages } from '../src/runtime-packages'
import { grantRole } from './fixtures'
import { sql } from '../src/db'
import { ALPHA, ALPHA_RULES, bothInstalled, removeRulePackages, rulePackage, shopStore, ZETA, ZETA_RULES } from './package-rules-world'

afterEach(removeRulePackages)

const problem = async (dir: string) => (await discoverPackages([dir]))[0]?.error

describe('what loading a package checks of its rules', () => {
  test('a validator on a Table that is not its own must be declared in rules', async () => {
    expect(await problem(await rulePackage('alpha', ALPHA, {})))
      .toBe("The app's validator on Shop Store is a rule on a Table that is not its own: declare it in rules, saying what it checks")
  })

  test('a destructive guard on a Table that is not its own must be declared too', async () => {
    expect(await problem(await rulePackage('zeta', ZETA, { rules: { 'Shop Store': { validate: 'Marks the trail' } } })))
      .toBe("The app's destructive guard on Shop Store is a rule on a Table that is not its own: declare it in rules, saying what it refuses")
  })

  test('a declared rule needs its function in the server module', async () => {
    expect(await problem(await rulePackage('alpha', 'export const validators = {}', ALPHA_RULES)))
      .toBe("The app's rules say it validates Shop Store, but its server module exports no validator for it")
  })

  test("rules are only for others' Tables", async () => {
    expect(await problem(await rulePackage('alpha', '', { rules: { 'alpha.note': { validate: 'Checks its own note' } } })))
      .toBe("The app's rules name alpha.note, one of its own Tables, whose validators and guards need no rule")
  })

  // Review of #1632, round 1: "*" would run on every Table, and no Table's list would show it.
  test('a rule names one Table, never every Table', async () => {
    expect(await problem(await rulePackage('alpha', "export const validators = { '*'(ctx) {} }", { rules: { '*': { validate: 'Checks every row' } } })))
      .toBe("The app's rules name *, every Table: a rule names the one Table it checks")
  })

  test('a rule says what it does', async () => {
    expect(await problem(await rulePackage('alpha', ALPHA, { rules: { 'Shop Store': {} } }))).toMatch(/a rule says what its validator checks/)
  })
})

describe("a package's rules on another's Table", () => {
  test.for([['alpha', 'zeta'], ['zeta', 'alpha']] as const)('run in package-name order, whichever was installed first (%s first)', async (order, { admin }) => {
    await bothInstalled(admin, [...order] as ['alpha', 'zeta'])
    const saved = await admin.post<{ trail: string }>('/api/save_row', { table: 'Shop Store', row: { code: 'LKS' } })
    expect(saved.trail).toBe('az')
  })

  test('each refusal names its package', async ({ admin }) => {
    await bothInstalled(admin, ['alpha', 'zeta'])
    await expect(admin.post('/api/save_row', { table: 'Shop Store', row: { trail: '' } }))
      .rejects.toMatchObject({ status: 417, message: '417 ValidationError: Rule from Alpha rules: A store needs a code', fields: { code: 'Required' } })
    const kept = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Shop Store', row: { code: 'RVR' } })
    const deleted = await admin.fetch(`/api/table/${encodeURIComponent('Shop Store')}/${kept.row_id}`, { method: 'DELETE' })
    expect([deleted.status, (await deleted.json() as { error?: { message?: string } }).error?.message])
      .toEqual([417, 'Rule from Zeta rules: A store with a code is kept'])
  })

  test("pause while the package is switched off, and are listed as paused", async ({ admin }) => {
    await bothInstalled(admin, ['alpha', 'zeta'])
    await admin.post('/api/set_app_enabled', { name: 'alpha', enabled: false })
    expect((await admin.post<{ trail: string }>('/api/save_row', { table: 'Shop Store', row: { trail: '' } })).trail).toBe('z')
    expect((await admin.get<{ rules: { app: string; paused: boolean }[] }>(`/api/table_def/${encodeURIComponent('Shop Store')}/rules`)).rules
      .map(({ app, paused }) => ({ app, paused }))).toEqual([{ app: 'alpha', paused: true }, { app: 'zeta', paused: false }])
    await admin.post('/api/set_app_enabled', { name: 'alpha', enabled: true })
    await expect(admin.post('/api/save_row', { table: 'Shop Store', row: { trail: '' } })).rejects.toMatchObject({ status: 417 })
  })

  test("are listed for the Table's settings page in the order they run, to whoever may read the Table", async ({ admin, createUser }) => {
    await bothInstalled(admin, ['zeta', 'alpha'])
    const path = `/api/table_def/${encodeURIComponent('Shop Store')}/rules`
    expect(await admin.get(path)).toEqual({ table: 'Shop Store', rules: [
      { app: 'alpha', title: 'Alpha rules', validate: 'Every store needs a code', order: 1, paused: false },
      { app: 'zeta', title: 'Zeta rules', validate: 'Marks the trail', guard: 'Keeps a store that has a code', order: 2, paused: false },
    ] })
    const stranger = await createUser({ email: 'rules.stranger@example.test', roles: [] })
    expect((await stranger.fetch(path)).status).toBe(403)
    await grantRole(admin, { role: 'Store Reader', table: 'Shop Store', can_read: true })
    const reader = await createUser({ email: 'rules.reader@example.test', roles: ['Store Reader'] })
    expect((await reader.get<{ rules: unknown[] }>(path)).rules).toHaveLength(2)
  })

  // Review of #1632, round 1: another process (the CLI, a second server) switches a package on or off.
  test('a rule switched off by another process stops here at the next save', async ({ admin }) => {
    await bothInstalled(admin, ['alpha', 'zeta'])
    await sql`update installed_app set enabled = false where name = 'alpha'`
    expect((await admin.post<{ trail: string }>('/api/save_row', { table: 'Shop Store', row: { trail: '' } })).trail).toBe('z')
  })

  test('a rule switched on by another process runs here at the next save and delete', async ({ admin }) => {
    await bothInstalled(admin, ['alpha', 'zeta'])
    const kept = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Shop Store', row: { code: 'RVR' } })
    await admin.post('/api/set_app_enabled', { name: 'zeta', enabled: false })
    await admin.post('/api/set_app_enabled', { name: 'alpha', enabled: false })
    await sql`update installed_app set enabled = true where name in ('alpha', 'zeta')`
    await expect(admin.post('/api/save_row', { table: 'Shop Store', row: { trail: '' } }))
      .rejects.toMatchObject({ status: 417, message: '417 ValidationError: Rule from Alpha rules: A store needs a code' })
    const deleted = await admin.fetch(`/api/table/${encodeURIComponent('Shop Store')}/${kept.row_id}`, { method: 'DELETE' })
    expect(deleted.status).toBe(417)
  })

  // Review of #1632, round 1: shown, not refused.
  test("renaming the Table answers with the rules that stop running, and they stop", async ({ admin }) => {
    await bothInstalled(admin, ['alpha', 'zeta'])
    const renamed = await admin.post<{ name: string; stopped_rules: unknown[] }>(`/api/table_def/${encodeURIComponent('Shop Store')}/rename`, { to: 'Shop Outlet' })
    expect([renamed.name, renamed.stopped_rules]).toEqual(['Shop Outlet', [
      expect.objectContaining({ app: 'alpha', title: 'Alpha rules', validate: 'Every store needs a code' }),
      expect.objectContaining({ app: 'zeta', title: 'Zeta rules', validate: 'Marks the trail', guard: 'Keeps a store that has a code' }),
    ]])
    // Neither rule runs: alpha would refuse a store with no code, and zeta would mark the trail.
    expect((await admin.post<{ trail: string | null }>('/api/save_row', { table: 'Shop Outlet', row: { trail: '' } })).trail).toBeNull()
    expect((await admin.get<{ rules: unknown[] }>(`/api/table_def/${encodeURIComponent('Shop Outlet')}/rules`)).rules).toEqual([])
  })

  test("renaming a Table no package adds rules to answers with none", async ({ admin }) => {
    await shopStore(admin)
    expect((await admin.post<{ stopped_rules: unknown[] }>(`/api/table_def/${encodeURIComponent('Shop Store')}/rename`, { to: 'Shop Outlet' })).stopped_rules).toEqual([])
  })

  test('a Table no package adds rules to lists none', async ({ admin }) => {
    await shopStore(admin)
    expect(await admin.get(`/api/table_def/${encodeURIComponent('Shop Store')}/rules`)).toEqual({ table: 'Shop Store', rules: [] })
  })
})

describe('whether a rule runs follows its package', () => {
  test('a package that is here but not installed adds no rule', async ({ admin }) => {
    await shopStore(admin)
    expect(await discoverPackages([await rulePackage('alpha', ALPHA, ALPHA_RULES), await rulePackage('zeta', ZETA, ZETA_RULES)])).toEqual([])
    await admin.post('/api/install_app', { name: 'alpha' })
    expect((await admin.post<{ trail: string }>('/api/save_row', { table: 'Shop Store', row: { code: 'LKS' } })).trail).toBe('a')
  })

  test('a package that is on but cannot run here refuses the save instead of skipping its rule', async ({ admin }) => {
    await bothInstalled(admin, ['alpha', 'zeta'])
    await admin.post('/api/set_app_enabled', { name: 'alpha', enabled: false })
    // Another server put a version on this one does not have.
    await sql`update installed_app set enabled = true, package_version = '9.0.0' where name = 'alpha'`
    const res = await admin.fetch('/api/save_row', { method: 'POST', body: JSON.stringify({ table: 'Shop Store', row: { code: 'LKS' } }) })
    expect([res.ok, await res.text()]).toEqual([false, expect.stringContaining('alpha')])
    expect(await sql`select 1 from featherbase.shop_store`).toHaveLength(0)
  })

  test('its rule on a platform Table already runs on the rows its own installation writes', async ({ admin }) => {
    const server = `export const validators = { 'Role'(ctx) { if (ctx.row.row_id === 'Alpha Reader') ctx.row.disabled = true } }`
    expect(await discoverPackages([await rulePackage('alpha', server, { roles: ['Alpha Reader'], rules: { Role: { validate: 'Marks its own role' } } })])).toEqual([])
    await admin.post('/api/install_app', { name: 'alpha' })
    expect(await sql`select row_id from role where row_id = 'Alpha Reader'`).toHaveLength(1)
  })
})
