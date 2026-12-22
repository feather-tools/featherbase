// ADR 0030 §1: packages that add rules to a Table that is not their own, for the server's and the web's tests.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { TestClient } from 'feather-testing-postgres'
import { discoverPackages } from '../src/runtime-packages'
import { makeTable } from './fixtures'

const dirs: string[] = []
/** Removes the packages written since the last call and forgets them; run after each test. */
export async function removeRulePackages() {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  await discoverPackages([])
}

/** A package `name` with a Table of its own, whose server module is `server` and whose manifest adds `extra`. */
export async function rulePackage(name: string, server: string, extra: Record<string, unknown>) {
  const dir = await mkdtemp(resolve(import.meta.dirname, `.rules-${name}-`))
  dirs.push(dir)
  await writeFile(resolve(dir, 'package.json'), JSON.stringify({ name: `@rules-proof/${name}`, type: 'module' }))
  await writeFile(resolve(dir, 'featherbase.json'), JSON.stringify({
    manifestVersion: 1, platformVersion: '2026-10', version: '1.0.0', name, title: `${name[0]!.toUpperCase()}${name.slice(1)} rules`, server: 'server.mjs',
    entryTable: `${name}.note`, tables: [{ name: `${name}.note`, label: 'Note', id_pattern: 'prompt', columns: [{ column_name: 'body', column_type: 'Data' }] }],
    permissions: [], ...extra,
  }))
  await writeFile(resolve(dir, 'server.mjs'), `export const platformVersion = '2026-10'\n${server}`)
  return dir
}

// alpha needs a code and marks the trail; zeta marks the trail and refuses deleting a store that has one.
export const ALPHA = `export const validators = { 'Shop Store'(ctx) {
  if (!ctx.row.code) ctx.reject('A store needs a code', { code: 'Required' })
  ctx.row.trail = (ctx.row.trail ?? '') + 'a'
} }`
export const ZETA = `export const validators = { 'Shop Store'(ctx) { ctx.row.trail = (ctx.row.trail ?? '') + 'z' } }
export const destructiveGuards = { 'Shop Store'(ctx) { if (ctx.row.code) ctx.reject('A store with a code is kept') } }`
export const ALPHA_RULES = { rules: { 'Shop Store': { validate: 'Every store needs a code' } } }
export const ZETA_RULES = { rules: { 'Shop Store': { validate: 'Marks the trail', guard: 'Keeps a store that has a code' } } }

export async function shopStore(admin: TestClient) {
  await makeTable(admin, { name: 'Shop Store', columns: ['code', 'trail'] })
}

/** Shop Store, with alpha and zeta installed in `order`, both adding rules to it. */
export async function bothInstalled(admin: TestClient, order: ['alpha', 'zeta'] | ['zeta', 'alpha']) {
  await shopStore(admin)
  const dirs = { alpha: await rulePackage('alpha', ALPHA, ALPHA_RULES), zeta: await rulePackage('zeta', ZETA, ZETA_RULES) }
  const problems = await discoverPackages([dirs[order[0]], dirs[order[1]]])
  if (problems.length) throw new Error(`Rule packages refused: ${JSON.stringify(problems)}`)
  for (const name of order) await admin.post('/api/install_app', { name })
}
