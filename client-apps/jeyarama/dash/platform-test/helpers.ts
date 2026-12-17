// Shared by the platform tests: an app call names the app version it was
// built against (X-Featherbase-App-Version), as the app's own client does.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { makeClient, sql, type TestClient } from '@featherbase/app-test-kit'
import { expect } from 'vitest'
import { discoverPackages } from '@featherbase/app-test-kit'
import { ACCESS_ROWS, BASE_TABLES, LINKED_TABLES, REPORT_ROWS } from './base-tables.mjs'
// @ts-expect-error a plain .mjs module

export const APP_DIR = process.env.DASH_DIR!
/** The version under test: the app folder's own package.json. */
export const VERSION: string = JSON.parse(readFileSync(resolve(APP_DIR, 'package.json'), 'utf8')).version

export const pinned = (client: TestClient) => makeClient({ request: (path, init) => client.fetch(String(path), {
  ...init, headers: { 'X-Featherbase-App-Version': `dash@${VERSION}`, ...init?.headers },
}) }, client.token, client.user)

/** Dash at this version, installed. */
export async function installApp(admin: TestClient) {
  expect(await discoverPackages([APP_DIR])).toEqual([])
  await admin.post('/api/install_app', { name: 'dash' })
}

/** Saves a row of one of the app's Tables. */
export const saveRow = (client: TestClient, table: string, row: Record<string, unknown>) =>
  client.post<Record<string, unknown>>('/api/save_row', { table: table.includes('.') || !/^[a-z_]+$/.test(table) ? table : `dash.${table}`, row })

/** A request as the instance setup step makes one: the parsed body, or a throw on an error status. */
const asAdmin = (admin: TestClient) => (path: string, init?: RequestInit) =>
  init?.method === 'PUT' ? admin.fetch(path, init).then(r => r.json()) : admin.get(path)

/** The core Tables created and listed in `dash.linked_tables`. */
export async function createCoreTables(admin: TestClient, { without = [] as string[], withoutSiteKind = false } = {}) {
  for (const table of BASE_TABLES.filter(t => !without.includes(t.name))) {
    // #1280: an instance whose Site has no site_kind or status yet.
    const columns = withoutSiteKind && table.name === 'Site' ? table.columns.filter((c: { column_name: string }) => !['site_kind', 'status'].includes(c.column_name)) : table.columns
    await admin.post('/api/table_def', { ...table, columns })
  }
  await admin.post('/api/save_row', { table: 'App Setting', row: { row_id: 'dash.linked_tables', value: JSON.stringify(LINKED_TABLES) } })
}

export { ACCESS_ROWS, REPORT_ROWS }

/**
 * One step of a test that shares its world with the steps beside it: it runs inside a savepoint and is
 * rolled back after, so no step sees another's writes (a test runs on one connection, in one transaction).
 * A failing step is named in the failure.
 */
export async function step(name: string, run: () => Promise<unknown>) {
  await sql`savepoint dash_step`
  try {
    await run()
  } catch (error) {
    if (error instanceof Error) error.message = `[${name}] ${error.message}`
    throw error
  } finally {
    await sql`rollback to savepoint dash_step`
    await sql`release savepoint dash_step`
  }
}
