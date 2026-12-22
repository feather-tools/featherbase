// #1587: an app declares how its Table's list is ordered and whether it keeps
// history. Install applies them, a new version changes them through a step the
// preview lists, and a take-over applies them while still listing the difference.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { scenarioFor } from './scenario'
import { discoverPackages } from '../src/runtime-packages'
import { loadInstalledApps } from '../src/apps'
import { createTable } from '../src/table-engine'
import { sql } from '../src/db'
import { describeAdoption } from '../src/table-adoption'

const scenario = scenarioFor(test, 'trusted-runtime-packages')
const dirs: string[] = []
afterAll(async () => { for (const d of dirs) await rm(d, { recursive: true, force: true }) })

/** A packaged app with no code. */
export async function appPackage(name: string, version: string, tables: Record<string, unknown>[], extra: Record<string, unknown> = {}) {
  const directory = await mkdtemp(resolve('test/.settings-'))
  dirs.push(directory)
  await writeFile(resolve(directory, 'package.json'), JSON.stringify({ name: `@settings-proof/${name}`, files: ['featherbase.json'] }))
  await writeFile(resolve(directory, 'featherbase.json'), JSON.stringify({
    manifestVersion: 1, platformVersion: '2026-10', name, version, title: name, entryTable: tables[0].name, tables, permissions: [], ...extra,
  }))
  return directory
}

const visit = (settings: Record<string, unknown>) => ({
  name: 'field.visit', label: 'Visit', id_pattern: 'prompt', ...settings,
  columns: [{ column_name: 'visit_date', label: 'Visit date', column_type: 'Date' }, { column_name: 'note', label: 'Note', column_type: 'Data' }],
})

async function install(admin: TestClient, directories: string[], name: string) {
  await discoverPackages(directories)
  return admin.post<{ tables: string[]; adopted?: { differences: unknown[] }[] }>('/api/install_app', { name })
}

const as = (version: string) => ({ 'X-Featherbase-App-Version': `field@${version}`, 'Content-Type': 'application/json' })

async function saveVisit(admin: TestClient, version: string, row: Record<string, unknown>) {
  const res = await admin.fetch('/api/save_row', { method: 'POST', headers: as(version), body: JSON.stringify({ table: 'field.visit', row }) })
  expect([res.status, res.status === 201 ? "" : await res.text()]).toEqual([201, ""])
}

/** Visits saved in an order that is neither oldest nor newest first. */
async function threeVisits(admin: TestClient, version: string) {
  for (const [row_id, visit_date] of [['v2', '2026-02-01'], ['v1', '2026-01-01'], ['v3', '2026-03-01']])
    await saveVisit(admin, version, { row_id, visit_date })
}

async function listed(admin: TestClient, version: string) {
  const res = await admin.fetch('/api/table/field.visit', { headers: as(version) })
  expect(res.status).toBe(200)
  return ((await res.json()) as { data: { row_id: string }[] }).data.map((r) => r.row_id)
}

describe("an app sets its table's order and history", () => {
  scenario('A declared order and history apply on install', async ({ admin }, step) => {
    let directory = ''
    await step('an app that declares its visits are listed by visit date, oldest first, and keep no history', async () => {
      directory = await appPackage('field', '0.1.0', [visit({ sort_column: 'visit_date', sort_order: 'asc', track_changes: false })])
    })
    await step('the user installs it', async () => {
      await install(admin, [directory], 'field')
      await threeVisits(admin, '0.1.0')
    })
    await step('the visit list shows the oldest visit first', async () => {
      expect(await listed(admin, '0.1.0')).toEqual(['v1', 'v2', 'v3'])
    })
    await step('editing a visit records no history', async () => {
      const [loaded] = await sql`select * from field.visit where row_id = 'v1'`
      await saveVisit(admin, '0.1.0', { ...loaded, note: 'Edited' })
      expect(await sql`select 1 from version where ref_table = 'field.visit'`).toEqual([])
    })
  })

  scenario('A new version changes the order', async ({ admin }, step) => {
    let first = ''
    let second = ''
    await step('an installed app whose visits are listed newest first', async () => {
      first = await appPackage('field', '0.1.0', [visit({ sort_column: 'visit_date', sort_order: 'desc' })])
      await install(admin, [first], 'field')
      await threeVisits(admin, '0.1.0')
      expect(await listed(admin, '0.1.0')).toEqual(['v3', 'v2', 'v1'])
    })
    let plan: { planId: string; migrations: { operations: unknown[] }[] }
    await step('the user previews a version that lists them oldest first', async () => {
      second = await appPackage('field', '0.2.0', [visit({ sort_column: 'visit_date', sort_order: 'asc' })], {
        migrations: [{ id: 'oldest_first', fromVersion: '0.1.0', toVersion: '0.2.0',
          operations: [{ kind: 'alterTable', table: 'field.visit', from: { sort_order: 'desc' }, to: { sort_order: 'asc' } }] }],
      })
      await discoverPackages([first, second])
      await loadInstalledApps()
      plan = await admin.post('/api/preview_app_upgrade', { name: 'field', version: '0.2.0' })
    })
    await step('the preview lists the change of order', () => {
      expect(plan.migrations.flatMap((m) => m.operations)).toEqual([
        { kind: 'alterTable', table: 'field.visit', from: { sort_order: 'desc' }, to: { sort_order: 'asc' } },
      ])
    })
    await step('once the upgrade is applied, the visit list shows the oldest visit first', async () => {
      await admin.post('/api/upgrade_app', { name: 'field', version: '0.2.0', planId: plan.planId })
      await discoverPackages([first, second])
      await loadInstalledApps()
      await admin.post('/api/activate_app_upgrade', { name: 'field', version: '0.2.0' })
      expect(await listed(admin, '0.2.0')).toEqual(['v1', 'v2', 'v3'])
    })
  })

  scenario("A taken-over Site takes the app's order", async ({ admin }, step) => {
    let result: Awaited<ReturnType<typeof install>>
    await step('a hand-made Site listed newest first', async () => {
      await createTable({ name: 'Site', id_pattern: 'prompt', columns: [{ column_name: 'site_name', label: 'Name', column_type: 'Data' }] })
      expect(await sql`select sort_column, sort_order from table_def where name = 'Site'`).toEqual([{ sort_column: 'updated_at', sort_order: 'desc' }])
    })
    await step('the user installs an app that declares Site listed by name, A to Z', async () => {
      const site = { name: 'Site', label: 'Site', id_pattern: 'prompt', sort_column: 'site_name', sort_order: 'asc',
        columns: [{ column_name: 'site_name', label: 'Name', column_type: 'Data' }] }
      result = await install(admin, [await appPackage('places', '0.1.0', [site])], 'places')
    })
    await step('the Site list is sorted by name, A to Z', async () => {
      expect(await sql`select sort_column, sort_order from table_def where name = 'Site'`).toEqual([{ sort_column: 'site_name', sort_order: 'asc' }])
    })
    await step('the install lists the order as different here', () => {
      expect(result.adopted![0].differences).toEqual([
        { property: 'sort_column', instance: 'updated_at', app: 'site_name', applied: true },
        { property: 'sort_order', instance: 'desc', app: 'asc', applied: true },
      ])
    })
  })
})

test("a take-over says in words that it applied the app's order", () => {
  expect(describeAdoption({ table: 'Site', addedColumns: [], instanceColumns: [], differences: [
    { property: 'sort_order', instance: 'desc', app: 'asc', applied: true },
  ] })).toBe('Site: sort_order was desc here, now asc as the app declares.')
})

describe("a take-over moves the Table into the app's module", () => {
  scenario("A taken-over Site moves into the app's module", async ({ admin }, step) => {
    let result: Awaited<ReturnType<typeof install>>
    await step('a hand-made Site in the Organisation module', async () => {
      await createTable({ name: 'Site', module: 'Organisation', id_pattern: 'prompt', columns: [{ column_name: 'site_name', label: 'Name', column_type: 'Data' }] })
    })
    await step('the user installs an app that declares Site in its Places module', async () => {
      const site = { name: 'Site', label: 'Site', module: 'Places', id_pattern: 'prompt', columns: [{ column_name: 'site_name', label: 'Name', column_type: 'Data' }] }
      result = await install(admin, [await appPackage('places', '0.1.0', [site])], 'places')
    })
    await step('Site is in the Places module', async () => {
      expect(await sql`select module from table_def where name = 'Site'`).toEqual([{ module: 'Places' }])
    })
    await step('the install lists the module as different here', () => {
      expect(result.adopted![0].differences).toEqual([{ property: 'module', instance: 'Organisation', app: 'Places', applied: true }])
    })
  })
})
