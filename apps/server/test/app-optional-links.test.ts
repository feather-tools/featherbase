// #1587: an app's link to another app's Table may be optional. The app installs
// without that Table and the column holds plain values; once the Table exists,
// after any install or upgrade, the column becomes a link.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { scenarioFor } from './scenario'
import { discoverPackages } from '../src/runtime-packages'
import { sql } from '../src/db'

const scenario = scenarioFor(test, 'trusted-runtime-packages')
const dirs: string[] = []
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }) })

async function appPackage(name: string, version: string, tables: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  const directory = await mkdtemp(resolve('test/.optional-link-'))
  dirs.push(directory)
  await writeFile(resolve(directory, 'package.json'), JSON.stringify({ name: `@optional-link-proof/${name}`, files: ['featherbase.json'] }))
  await writeFile(resolve(directory, 'featherbase.json'), JSON.stringify({
    manifestVersion: 1, platformVersion: '2026-10', name, version, title: name, entryTable: tables[0].name, tables, permissions: [], ...extra,
  }))
  return directory
}

const storeLink = { column_name: 'store', label: 'Store', column_type: 'Reference', reference_table: 'stores.store', optional_link: true }
const visit = { name: 'field.visit', label: 'Visit', id_pattern: 'prompt', columns: [{ column_name: 'note', label: 'Note', column_type: 'Data' }, storeLink] }
const store = { name: 'stores.store', label: 'Store', id_pattern: 'prompt', columns: [{ column_name: 'store_name', label: 'Name', column_type: 'Data' }] }

let packages: string[] = []
async function install(admin: TestClient, name: string, directory: string) {
  packages = [...packages, directory]
  await discoverPackages(packages)
  return admin.post('/api/install_app', { name })
}

const storeColumn = () => sql`select column_type, reference_table from column_def where parent = 'field.visit' and column_name = 'store'`

async function saveVisit(admin: TestClient, row: Record<string, unknown>) {
  const headers = { 'X-Featherbase-App-Version': 'field@0.1.0', 'Content-Type': 'application/json' }
  const res = await admin.fetch('/api/save_row', { method: 'POST', headers, body: JSON.stringify({ table: 'field.visit', row }) })
  expect([res.status, res.status === 201 ? '' : await res.text()]).toEqual([201, ''])
}

describe("an app's optional link to another app's table", () => {
  scenario('An app installs without the app it links to', async ({ admin }, step) => {
    packages = []
    let directory = ''
    await step("an app whose visits name a store, linked optionally to another app's stores", async () => {
      directory = await appPackage('field', '0.1.0', [visit])
    })
    await step('the user installs it without the stores app', async () => {
      await install(admin, 'field', directory)
    })
    await step('the install succeeds', async () => {
      expect(await sql`select name from installed_app where name = 'field'`).toEqual([{ name: 'field' }])
    })
    await step("a visit's store is saved as plain text", async () => {
      expect(await storeColumn()).toEqual([{ column_type: 'Data', reference_table: null }])
      await saveVisit(admin, { row_id: 'v1', store: 'S1' })
      expect(await sql`select store from field.visit`).toEqual([{ store: 'S1' }])
    })
  })

  scenario('The link appears with the other app', async ({ admin }, step) => {
    packages = []
    await step('the visits app installed without the stores app', async () => {
      await install(admin, 'field', await appPackage('field', '0.1.0', [visit]))
    })
    await step('the user installs the stores app', async () => {
      await install(admin, 'stores', await appPackage('stores', '0.1.0', [store]))
    })
    await step("a visit's store is a link to one of its stores", async () => {
      expect(await storeColumn()).toEqual([{ column_type: 'Reference', reference_table: 'stores.store' }])
    })
  })

  test('values that name no store keep the column plain, say so, and the next install links it', async ({ admin }) => {
    packages = []
    await install(admin, 'field', await appPackage('field', '0.1.0', [visit]))
    await saveVisit(admin, { row_id: 'v1', store: 'S9' })
    await saveVisit(admin, { row_id: 'v2', store: 'S8' })
    await install(admin, 'stores', await appPackage('stores', '0.1.0', [store]))
    expect(await storeColumn()).toEqual([{ column_type: 'Data', reference_table: null }])
    expect((await sql`select operation from activity_log where operation like 'app_optional_link_waits%'`).map((r) => r.operation))
      .toEqual(['app_optional_link_waits field.visit.store: 2 values name no row of stores.store'])

    await sql`insert into stores.store (row_id, store_name) values ('S9', 'Ninth')`
    await install(admin, 'notes', await appPackage('notes', '0.1.0', [{ name: 'notes.note', label: 'Note', columns: [{ column_name: 'body', column_type: 'Data' }] }]))
    expect(await storeColumn()).toEqual([{ column_type: 'Data', reference_table: null }])
    expect((await sql`select operation from activity_log where operation like 'app_optional_link_waits%' order by created_at`).map((r) => r.operation).at(-1))
      .toBe('app_optional_link_waits field.visit.store: 1 value names no row of stores.store')

    await sql`insert into stores.store (row_id, store_name) values ('S8', 'Eighth')`
    await install(admin, 'notes2', await appPackage('notes2', '0.1.0', [{ name: 'notes2.note', label: 'Note', columns: [{ column_name: 'body', column_type: 'Data' }] }]))
    expect(await storeColumn()).toEqual([{ column_type: 'Reference', reference_table: 'stores.store' }])
    expect(await sql`select operation from activity_log where operation like 'app_optional_link_made%'`)
      .toEqual([{ operation: 'app_optional_link_made field.visit.store: now a link to stores.store' }])
  })

  test('a link to a store table already installed is a link from the start', async ({ admin }) => {
    packages = []
    await install(admin, 'stores', await appPackage('stores', '0.1.0', [store]))
    await install(admin, 'field', await appPackage('field', '0.1.0', [visit]))
    expect(await storeColumn()).toEqual([{ column_type: 'Reference', reference_table: 'stores.store' }])
  })
})
