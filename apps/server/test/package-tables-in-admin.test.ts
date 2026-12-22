// ADR 0030 (owner, 21-Dec-2026) took down #659: an installed package's Tables
// count towards "can use Admin" like any other Table. A person's roles decide
// what they may read or change, whichever package's Table it is, so a grant
// on a package's Table opens the Admin. #659's landing stays until modules
// replace it (owner, 22-Dec-2026): someone whose own roles reach only that
// package still goes straight to it on sign-in.
// What stays: a switched-off package's Tables refuse, so a grant on one opens
// nothing, and grants to All earn no Admin by themselves.
import { resolve } from 'node:path'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { afterEach, beforeEach, describe, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { config } from '../src/config'
import { parseInstanceAddresses } from '../src/instance-addresses'
import { discoverPackages } from '../src/runtime-packages'
import { landingAfterSignIn } from '../src/landing'
import { sql } from '../src/db'
import { createTable } from '../src/table-engine'
import { expectRefused, grantRole } from './fixtures'

type Caps = { manage: boolean; admin: boolean; own_grant: boolean; tables: string[] }

const DASH_STAND_IN = resolve('../..', 'test-apps/fixtures/dash-stand-in')
const APP_TABLE = 'dash.note'
const ROLE = 'Dash Reader'

const capsOf = async (client: TestClient) => (await client.get<{ capabilities: Caps }>('/api/whoami')).capabilities
const landingOf = (person: string | null, host: string) => landingAfterSignIn({ token: 'unused', user: { row_id: person! } as never }, host)

/** The Dash stand-in installed (it has pages of its own), and a role granted read on its entry Table. */
async function installAppWithReaderRole(admin: TestClient) {
  expect(await discoverPackages([DASH_STAND_IN])).toEqual([])
  await admin.post('/api/install_app', { name: 'dash' })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: ROLE } })
  await grantRole(admin, { table: APP_TABLE, role: ROLE, can_read: true })
}

beforeEach(() => {
  config.instanceAddresses = null
})

// The installed app stays loaded in this process after its rows roll back.
const copies: string[] = []
afterEach(async () => {
  for (const copy of copies.splice(0)) await rm(copy, { recursive: true, force: true })
  await discoverPackages([])
})

describe("a person whose only grant is on an installed package's Table", () => {
  async function appReader(admin: TestClient, createUser: CreateUserFn, email: string) {
    await installAppWithReaderRole(admin)
    return createUser({ email, roles: [ROLE] })
  }

  test('whoami says they can use Admin, with the Table listed', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.only.whoami@example.com')
    expect(await capsOf(reader)).toMatchObject({ admin: true, own_grant: true, tables: expect.arrayContaining([APP_TABLE]) })
  })

  test('opening the Admin is allowed', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.only.open@example.com')
    expect(await reader.post('/api/open_admin', {})).toMatchObject({ landing: '/featherbase/admin' })
  })

  test('signing in lands them in the package, whose reader they only are', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.only.landing@example.com')
    expect(await landingOf(reader.user, 'localhost')).toEqual({ landing: '/dash/' })
  })

  // Review of #1632, round 1: a grant the package itself ships on an instance Table is the package's.
  test('a grant the package itself made on an instance Table still lands them in the package', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.shipped.grant@example.com')
    await admin.post('/api/table_def', { name: 'Shipped Shelf', columns: [{ column_name: 'title', column_type: 'Data' }] })
    await grantRole(admin, { table: 'Shipped Shelf', role: ROLE, can_read: true })
    // As provisionGrants stamps a grant the manifest ships.
    await sql`update permission set owner_app = 'dash' where ref_table = 'Shipped Shelf'`
    expect(await landingOf(reader.user, 'localhost')).toEqual({ landing: '/dash/' })
    expect(await capsOf(reader)).toMatchObject({ admin: true })
  })

  test("a grant on the package's own read-only copy still lands them in the package", async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.copy.grant@example.com')
    // A copy is created owned by its package, as syncAppCopies does, and is never in the ledger's tables.
    await createTable({ name: 'dash.copy_sales', label: 'Sales', id_pattern: 'prompt', columns: [{ column_name: 'value', column_type: 'Data' }] }, 'dash')
    await grantRole(admin, { table: 'dash.copy_sales', role: ROLE, can_read: true })
    expect(await landingOf(reader.user, 'localhost')).toEqual({ landing: '/dash/' })
  })

  test('once their own roles reach an instance Table too, signing in leaves them in the Admin', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.and.instance.landing@example.com')
    await admin.post('/api/table_def', { name: 'Back Room', columns: [{ column_name: 'title', column_type: 'Data' }] })
    await grantRole(admin, { table: 'Back Room', role: ROLE, can_read: true })
    expect(await landingOf(reader.user, 'localhost')).toEqual({})
  })

  test('the package still opens for them', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.only.opens@example.com')
    expect((await reader.get<{ apps: { name: string }[] }>('/api/whoami')).apps.map((a) => a.name)).toEqual(['dash'])
  })

  test('a row of the package shared with them opens the Admin too', async ({ admin, createUser }) => {
    await installAppWithReaderRole(admin)
    await admin.post('/api/save_row', { table: APP_TABLE, row: { row_id: 'n-2', body: 'shared' } })
    const guest = await createUser({ email: 'app.share@example.com' })
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: APP_TABLE, share_name: 'n-2', person: guest.user, read: true } })
    expect(await capsOf(guest)).toMatchObject({ admin: true, own_grant: false })
  })

  // What the person may do there is still their grants': a read grant reads, and nothing more.
  test('in the Admin their grant decides: the Table reads, and a write is refused', async ({ admin, createUser }) => {
    const reader = await appReader(admin, createUser, 'app.only.reads@example.com')
    await admin.post('/api/save_row', { table: APP_TABLE, row: { row_id: 'n-1', body: 'hello' } })
    const list = await reader.get<{ data: { row_id: string }[] }>(`/api/table/${encodeURIComponent(APP_TABLE)}`)
    expect(list.data.map((r) => r.row_id)).toEqual(['n-1'])
    await expectRefused(reader.post('/api/save_row', { table: APP_TABLE, row: { row_id: 'n-9', body: 'not mine to add' } }), 403)
  })
})

describe('what still earns no Admin', () => {
  test("a switched-off package's Tables refuse, so a grant on one opens nothing", async ({ admin, createUser }) => {
    await installAppWithReaderRole(admin)
    await admin.post('/api/set_app_enabled', { name: 'dash', enabled: false })
    const reader = await createUser({ email: 'disabled.app.reader@example.com', roles: [ROLE] })
    expect((await capsOf(reader)).admin).toBe(false)
    await expectRefused(reader.post('/api/open_admin', {}), 403)
  })

  test('a person who can open no package and has no grant is left to the no-access page', async ({ admin, createUser }) => {
    await installAppWithReaderRole(admin)
    const nobody = await createUser({ email: 'opens.nothing@example.com' })
    expect(await capsOf(nobody)).toMatchObject({ admin: false })
    expect(await landingOf(nobody.user, 'localhost')).toEqual({})
  })

  test("an address that opens a package still lands its readers there", async ({ admin, createUser }) => {
    expect(await discoverPackages([resolve('../..', 'test-apps/other')])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    config.instanceAddresses = parseInstanceAddresses(
      JSON.stringify([{ address: 'https://other.example.com', opens: 'other', emails: true }, { address: 'https://admin.example.com', opens: 'admin' }]),
      'test',
    )
    const newcomer = await createUser({ email: 'newcomer.on.app.address@example.com' })
    expect(await landingOf(newcomer.user, 'other.example.com')).toEqual({ landing: '/other/' })
  })
})

/** The `other` test app, which has its own pages, copied with a member role that it grants on the core Comment Table. */
async function installAppGrantingComment(admin: TestClient) {
  const directory = await mkdtemp(resolve('test/.core-grant-app-'))
  copies.push(directory)
  await cp(resolve('../..', 'test-apps/other'), directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...manifest, roles: ['Other Member'], permissions: [...manifest.permissions,
    { table: 'Comment', role: 'Other Member', can_read: true, can_write: true, can_create: true }] }))
  expect(await discoverPackages([directory])).toEqual([])
  await admin.post('/api/install_app', { name: 'other' })
}

test('a core grant a package ships to its own role opens the Admin like any grant', async ({ admin, createUser }) => {
  await installAppGrantingComment(admin)
  const member = await createUser({ email: 'other.core.grant@example.com', roles: ['Other Member'] })
  expect(await capsOf(member)).toMatchObject({ admin: true, own_grant: true })
})
