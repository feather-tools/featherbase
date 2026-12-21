// ADR 0030 §1: a package may add rules (a validator, a destructive guard) to a Table that is not its own,
// visibly: declared in its featherbase.json `rules`, listed for the Table's settings page in the order they
// run, every refusal naming its package, and paused while the package is switched off.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { discoverPackages } from '../src/runtime-packages'
import { grantRole, makeTable } from './fixtures'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  await discoverPackages([])
})

/** A package `name` with a Table of its own, whose server module is `server` and whose manifest adds `extra`. */
async function rulePackage(name: string, server: string, extra: Record<string, unknown>) {
  const dir = await mkdtemp(resolve(`test/.rules-${name}-`))
  dirs.push(dir)
  await writeFile(resolve(dir, 'package.json'), JSON.stringify({ name: `@rules-proof/${name}`, version: '1.0.0', type: 'module' }))
  await writeFile(resolve(dir, 'featherbase.json'), JSON.stringify({
    manifestVersion: 1, platformVersion: '2026-10', name, title: `${name[0]!.toUpperCase()}${name.slice(1)} rules`, server: 'server.mjs',
    entryTable: `${name}.note`, tables: [{ name: `${name}.note`, label: 'Note', id_pattern: 'prompt', columns: [{ column_name: 'body', column_type: 'Data' }] }],
    permissions: [], ...extra,
  }))
  await writeFile(resolve(dir, 'server.mjs'), `export const platformVersion = '2026-10'\n${server}`)
  return dir
}

// alpha needs a code and marks the trail; zeta marks the trail and refuses deleting a store that has one.
const ALPHA = `export const validators = { 'Shop Store'(ctx) {
  if (!ctx.row.code) ctx.reject('A store needs a code', { code: 'Required' })
  ctx.row.trail = (ctx.row.trail ?? '') + 'a'
} }`
const ZETA = `export const validators = { 'Shop Store'(ctx) { ctx.row.trail = (ctx.row.trail ?? '') + 'z' } }
export const destructiveGuards = { 'Shop Store'(ctx) { if (ctx.row.code) ctx.reject('A store with a code is kept') } }`
const ALPHA_RULES = { rules: { 'Shop Store': { validate: 'Every store needs a code' } } }
const ZETA_RULES = { rules: { 'Shop Store': { validate: 'Marks the trail', guard: 'Keeps a store that has a code' } } }

async function shopStore(admin: TestClient) {
  await makeTable(admin, { name: 'Shop Store', columns: ['code', 'trail'] })
}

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

  test('a rule says what it does', async () => {
    expect(await problem(await rulePackage('alpha', ALPHA, { rules: { 'Shop Store': {} } }))).toMatch(/a rule says what its validator checks/)
  })
})

describe("a package's rules on another's Table", () => {
  async function bothInstalled(admin: TestClient, order: ['alpha', 'zeta'] | ['zeta', 'alpha']) {
    await shopStore(admin)
    const dirs = { alpha: await rulePackage('alpha', ALPHA, ALPHA_RULES), zeta: await rulePackage('zeta', ZETA, ZETA_RULES) }
    expect(await discoverPackages([dirs[order[0]], dirs[order[1]]])).toEqual([])
    for (const name of order) await admin.post('/api/install_app', { name })
  }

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

  test('a Table no package adds rules to lists none', async ({ admin }) => {
    await shopStore(admin)
    expect(await admin.get(`/api/table_def/${encodeURIComponent('Shop Store')}/rules`)).toEqual({ table: 'Shop Store', rules: [] })
  })
})
