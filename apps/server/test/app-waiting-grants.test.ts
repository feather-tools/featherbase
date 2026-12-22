// #1589: an app's grant on a Table the instance doesn't have yet (another
// app's) waits instead of refusing the install, and is applied after the
// first install or upgrade that brings the Table.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { scenarioFor } from './scenario'
import { discoverPackages } from '../src/runtime-packages'
import { loadInstalledApps } from '../src/apps'
import { sql } from '../src/db'

const scenario = scenarioFor(test, 'trusted-runtime-packages')
const dirs: string[] = []
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }) })

async function appPackage(name: string, version: string, manifest: Record<string, unknown>) {
  const directory = await mkdtemp(resolve('test/.waiting-grant-'))
  dirs.push(directory)
  const tables = manifest.tables as { name: string }[]
  await writeFile(resolve(directory, 'package.json'), JSON.stringify({ name: `@waiting-grant-proof/${name}`, files: ['featherbase.json'] }))
  await writeFile(resolve(directory, 'featherbase.json'), JSON.stringify({
    manifestVersion: 1, platformVersion: '2026-10', name, version, title: name, entryTable: tables[0].name, permissions: [], ...manifest,
  }))
  return directory
}

const readStores = { table: 'stores.store', role: 'Review Reader', operations: { read: '*' } }
const reviewApp = (version = '0.1.0', extra: Record<string, unknown> = {}) => appPackage('review', version, {
  roles: ['Review Reader'], permissions: [readStores],
  tables: [{ name: 'review.note', label: 'Note', columns: [{ column_name: 'body', label: 'Body', column_type: 'Data' }] }], ...extra,
})
const storesApp = () => appPackage('stores', '0.1.0', {
  tables: [{ name: 'stores.store', label: 'Store', id_pattern: 'prompt', columns: [{ column_name: 'store_name', label: 'Name', column_type: 'Data' }] }],
})

let packages: string[] = []
async function install(admin: TestClient, name: string, directory: string) {
  packages = [...packages, directory]
  await discoverPackages(packages)
  const result = await admin.post('/api/install_app', { name })
  // As a server does at boot: every installed app loaded, its grants live.
  await loadInstalledApps()
  return result
}

const waits = async () => (await sql`select operation from activity_log where operation like 'app_grant_waits%' order by created_at`).map((r) => r.operation)

async function readsStores(reader: TestClient) {
  return (await reader.fetch('/api/table/stores.store', { headers: { 'X-Featherbase-App-Version': 'stores@0.1.0' } })).status
}

describe("a grant on a table that isn't there yet waits for it", () => {
  scenario('An app installs before the tables its role reads', async ({ admin }, step) => {
    packages = []
    let directory = ''
    await step("an app whose reviewer role may read another app's stores", async () => { directory = await reviewApp() })
    await step('the user installs it without the stores app', async () => { await install(admin, 'review', directory) })
    await step('the install succeeds', async () => {
      expect(await sql`select name from installed_app where name = 'review'`).toEqual([{ name: 'review' }])
    })
    await step("the activity log says the reviewers' access to stores waits for that table", async () => {
      expect(await waits()).toEqual(['app_grant_waits review@0.1.0: Review Reader read on stores.store, until that Table is here'])
      expect(await sql`select waiting_grants from installed_app where name = 'review'`).toEqual([{ waiting_grants: [readStores] }])
    })
  })

  scenario('A waiting grant applies when its table arrives', async ({ admin, createUser }, step) => {
    packages = []
    await step('the reviewing app installed without the stores app', async () => { await install(admin, 'review', await reviewApp()) })
    await step('the user installs the stores app', async () => { await install(admin, 'stores', await storesApp()) })
    await step('a reviewer can read stores', async () => {
      const reviewer = await createUser({ email: 'reviewer@example.test', roles: ['Review Reader'] })
      expect(await readsStores(reviewer)).toBe(200)
      const [app] = await sql`select waiting_grants, perms from installed_app where name = 'review'`
      expect(app.waiting_grants).toEqual([])
      // The app's own grant: it lasts only while the app is on, and goes with it.
      expect(await sql`select row_id from permission where role = 'Review Reader' and ref_table = 'stores.store' and owner_app = 'review'`)
        .toEqual((app.perms as string[]).map((row_id) => ({ row_id })))
      expect((await sql`select operation from activity_log where operation like 'app_grant_added review%'`).map((r) => r.operation))
        .toEqual(['app_grant_added review: Review Reader read on stores.store'])
    })
  })

  test('a grant an upgrade adds waits too, and the stores app arriving later applies it', async ({ admin, createUser }) => {
    packages = []
    const first = await reviewApp('0.1.0', { permissions: [] })
    await install(admin, 'review', first)
    const second = await reviewApp('0.2.0', { migrations: [{ id: 'read_stores', fromVersion: '0.1.0', toVersion: '0.2.0', operations: [] }] })
    await discoverPackages([...packages, second])
    await loadInstalledApps()
    const plan = await admin.post<{ planId: string }>('/api/preview_app_upgrade', { name: 'review', version: '0.2.0' })
    await admin.post('/api/upgrade_app', { name: 'review', version: '0.2.0', planId: plan.planId })
    packages = [...packages, second]
    await discoverPackages(packages)
    await loadInstalledApps()
    await admin.post('/api/activate_app_upgrade', { name: 'review', version: '0.2.0' })
    expect(await waits()).toEqual(['app_grant_waits review@0.2.0: Review Reader read on stores.store, until that Table is here'])

    await install(admin, 'stores', await storesApp())
    const reviewer = await createUser({ email: 'upgraded-reviewer@example.test', roles: ['Review Reader'] })
    expect(await readsStores(reviewer)).toBe(200)
  })
})
