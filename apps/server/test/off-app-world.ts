// #1764: two made-up apps side by side, "Depot" and "Shop", and the ways Depot stops being available. Shop's orders
// link to Depot's places in every way a record can, and both apps' records hold packing lines.
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { discoverPackages } from '../src/runtime-packages'
import { makeTable } from './fixtures'

const dirs: string[] = []
/** Removes the packages written since the last call and forgets them; run after each test. */
export async function removeDepotAndShop() {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
  await discoverPackages([])
}

const titled = (name: string, label: string) => ({ name, label, id_pattern: 'prompt', title_column: 'title', columns: [{ column_name: 'title', label: 'Title', column_type: 'Data' }] })

async function appPackage(name: string, tables: ReturnType<typeof titled>[]) {
  const dir = await mkdtemp(resolve(import.meta.dirname, `.off-app-${name}-`))
  dirs.push(dir)
  await writeFile(resolve(dir, 'package.json'), JSON.stringify({ name: `@off-app-proof/${name}`, files: ['featherbase.json'] }))
  await writeFile(resolve(dir, 'featherbase.json'), JSON.stringify({ manifestVersion: 1, platformVersion: '2026-10', name, version: '0.1.0', title: name, entryTable: tables[0]!.name, tables, permissions: [] }))
  return dir
}

/** How Depot stops being available. The first two are refused as switched off, the others as unable to run here. */
export const WAYS = ['switched off', 'switched off and its code gone', 'on but its code gone', 'on but this server has another version'] as const
export type Way = (typeof WAYS)[number]

/** Both apps installed. Each has a Table of its own name (depot.place, shop.till) and one it took over (Trip, Order). */
export async function depotAndShop(admin: TestClient) {
  const lines = { column_name: 'lines', column_type: 'Sub-table', row_table: 'Packing Line' }
  await makeTable(admin, { name: 'Packing Line', kind: 'sub_table', columns: ['item'] })
  await makeTable(admin, { ...titled('Order', 'Order'), columns: ['title', lines] })
  await makeTable(admin, { ...titled('Trip', 'Trip'), columns: ['title', lines, { column_name: 'order', column_type: 'Reference', reference_table: 'Order' }] })
  const depot = await appPackage('depot', [titled('depot.place', 'Place'), titled('Trip', 'Trip')])
  const shop = await appPackage('shop', [titled('shop.till', 'Till'), titled('Order', 'Order')])
  await discoverPackages([depot, shop])
  for (const name of ['depot', 'shop']) await admin.post('/api/install_app', { name })
  await admin.post('/api/table_def', { name: 'North Place', kind: 'view', view_of: 'depot.place', view_filters: [['title', 'like', 'North%']] })
  const order = await admin.get<{ columns: unknown[] }>('/api/table/Order:meta')
  await admin.put('/api/table_def/Order', { ...order, columns: [...order.columns,
    { column_name: 'place', column_type: 'Reference', reference_table: 'depot.place' },
    { column_name: 'north', column_type: 'Reference', reference_table: 'North Place' },
    { column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
    { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }] })
  const add = (table: string, row: Record<string, unknown>) => admin.post('/api/save_row', { table, row })
  for (const id of ['P1', 'P2']) await add('depot.place', { row_id: id, title: `North yard ${id}` })
  /** Makes Depot unavailable. */
  const stop = async (way: Way) => {
    if (way.startsWith('switched off')) await admin.post('/api/set_app_enabled', { name: 'depot', enabled: false })
    if (way.endsWith('code gone')) await discoverPackages([shop])
    if (way.endsWith('another version')) {
      await sql`update installed_app set package_version = '0.0.9' where name = 'depot'`
      await discoverPackages([depot, shop])
    }
  }
  return { add, stop }
}
