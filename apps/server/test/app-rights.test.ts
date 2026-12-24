// #1772: rights inside an app. A person is given an app at a level; the level says what they may do with the app's
// records and which of its actions they may use. Every route enforces it, not only the screens.
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import { makeClient, type TestClient, type CreateUserFn } from 'feather-testing-postgres'
import { test as pgTest } from './pg-test'
import { discoverPackages, parseManifest, checkDeclaration } from '../src/runtime-packages'
import { loadInstalledApps } from '../src/apps'
import { resolveRights } from '../src/app-rights'
import { sql } from '../src/db'
import { readFileSync } from 'node:fs'
import { searchHits } from './fixtures'
import { connectAgent, issueToken } from './agent-driver'

const folders = [resolve('../..', 'test-apps/claims'), resolve('../..', 'test-apps/lending')]
const pinned = (client: TestClient) => makeClient({ request: (path, init) => client.fetch(String(path), {
  ...init, headers: { ...init?.headers, 'X-Featherbase-App-Version': 'claims@1.0.0,lending@1.0.0' },
}) }, client.token, client.user)
const test = pgTest.extend<{ admin: TestClient; createUser: CreateUserFn }>({
  admin: async ({ admin }, use) => use(pinned(admin)),
  createUser: async ({ createUser }, use) => use(async (options) => pinned(await createUser(options))),
})

async function installBoth(admin: TestClient) {
  expect(await discoverPackages(folders)).toEqual([])
  await admin.post('/api/install_app', { name: 'claims' })
  await admin.post('/api/install_app', { name: 'lending' })
  await loadInstalledApps()
}
const give = (admin: TestClient, person: TestClient, app: string, level?: string, more: Record<string, unknown> = {}) =>
  admin.post('/api/app_rights/give', { person: person.user, app, ...(level && { level }), ...more })
const status = async (client: TestClient, path: string, init?: RequestInit) => (await client.fetch(path, init)).status
const post = (client: TestClient, path: string, body: unknown) =>
  status(client, path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const run = (client: TestClient, action: string, row: string) =>
  post(client, `/api/app_actions/claims/${action}`, { idempotencyKey: randomUUID(), payload: { row } })
const claim = (client: TestClient, title: string, extra: Record<string, unknown> = {}) =>
  client.post<{ row_id: string; status: string; updated_at: string }>('/api/save_row', { table: 'claims.claim', row: { title, amount: 1200, ...extra } })
const rows = async (client: TestClient, table: string) =>
  (await client.get<{ data: { row_id: string }[] }>(`/api/table/${table}`)).data.map((r) => r.row_id).sort()
const statusOf = async (row: string) => (await sql`select status from claims.claim where row_id = ${row}`)[0]?.status

describe('an app that declares nothing', () => {
  test('is closed to someone who was not given it, and wholly open to someone who was', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    expect(await status(asha, '/api/table/lending.item')).toBe(403)

    await give(admin, asha, 'lending')

    const item = await asha.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: 'lending.item', row: { item_name: 'Projector' } })
    expect(await rows(asha, 'lending.item')).toEqual([item.row_id])
    expect(await status(asha, `/api/table/lending.item/${item.row_id}?updated_at=${encodeURIComponent(item.updated_at)}`, { method: 'DELETE' })).toBe(200)
    expect(await status(bram, '/api/table/lending.item')).toBe(403)
    expect(await post(bram, '/api/save_row', { table: 'lending.item', row: { item_name: 'Camera' } })).toBe(403)
  })

  test('leaves no role and no grant behind until someone is given it, and none once it is taken back', async ({ admin, createUser }) => {
    await installBoth(admin)
    const compiled = () => sql`select role, ref_table, operation from permission where starts_with(role, 'lending:') order by ref_table, operation`
    expect(await compiled()).toEqual([])
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await give(admin, asha, 'lending')
    expect((await compiled()).length).toBe(8)
    await admin.post('/api/app_rights/take', { person: asha.user, app: 'lending' })
    expect(await compiled()).toEqual([])
    expect(await sql`select row_id from role where starts_with(row_id, 'lending:')`).toEqual([])
    expect(await status(asha, '/api/table/lending.item')).toBe(403)
  })

  test('stops on its last day', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await give(admin, asha, 'lending', undefined, { ends_on: '2099-01-01' })
    expect(await status(asha, '/api/table/lending.item')).toBe(200)
    await sql`update featherbase.app_access set ends_on = current_date - 1 where person = ${asha.user}`
    expect(await status(asha, '/api/table/lending.item')).toBe(403)
  })
})

describe('an app that is removed (#1765)', () => {
  test('takes who had it, what they were also allowed and the changed levels with it, and gives nobody access when it is installed again', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    await give(admin, asha, 'lending')
    await admin.post('/api/app_rights/allow', { person: asha.user, app: 'claims', kind: 'record', thing: 'claims.claim', verb: 'view', reason: 'Audit week' })
    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'claimant', kind: 'record', thing: 'claims.claim', verb: 'delete', value: 'own' })
    await admin.post('/api/set_app_enabled', { name: 'claims', enabled: false })

    const seen = await admin.post<{ planId: string; goes: { what: string; count: number }[]; roles: unknown[] }>('/api/preview_app_removal', { name: 'claims' })
    expect(seen.goes).toEqual(expect.arrayContaining([
      { what: 'People given the app', count: 2 }, { what: 'Extra rights given to one person', count: 1 }, { what: 'Changes to a level', count: 1 }]))
    expect(seen.roles).toEqual([])
    await admin.post('/api/remove_app', { name: 'claims', planId: seen.planId, confirm: 'claims' })

    for (const relation of ['app_access', 'app_access_extra', 'app_level_change'])
      expect(await sql`select app from ${sql(`featherbase.${relation}`)} where app = 'claims'`).toEqual([])
    expect(await sql`select row_id from role where starts_with(row_id, 'claims:')`).toEqual([])
    const [entry] = await sql`select snapshot from access_log where operation = 'remove_app' and reference_name = 'claims'`
    const { given } = entry.snapshot as { given: unknown[] }
    expect(given).toHaveLength(2)
    expect(given).toEqual(expect.arrayContaining([{ person: asha.user, level: 'claimant' }, { person: chitra.user, level: 'approver' }]))
    // Another app's people keep it.
    expect(await status(asha, '/api/table/lending.item')).toBe(200)

    await admin.post('/api/install_app', { name: 'claims' })
    await loadInstalledApps()
    expect(await status(asha, '/api/table/claims.claim')).toBe(403)
    expect(await status(chitra, '/api/table/claims.claim')).toBe(403)
  })
})

describe('an app with levels', () => {
  test('a Claimant sees and changes only their own claims; an Approver sees them all', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, bram, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    const hers = await claim(asha, 'Train to Pune')
    const his = await claim(bram, 'Team lunch')

    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id])
    expect(await status(asha, `/api/table/claims.claim/${his.row_id}`)).toBe(403)
    expect(await post(asha, '/api/save_row', { table: 'claims.claim', row: { row_id: his.row_id, updated_at: his.updated_at, title: 'Mine now' } })).toBe(403)
    expect(await rows(chitra, 'claims.claim')).toEqual([hers.row_id, his.row_id].sort())
    // An Approver views every claim but edits only their own.
    expect(await post(chitra, '/api/save_row', { table: 'claims.claim', row: { row_id: his.row_id, updated_at: his.updated_at, title: 'Edited by the approver' } })).toBe(403)
    expect(await status(chitra, `/api/table/claims.claim/${his.row_id}`, { method: 'DELETE' })).toBe(403)
  })

  test('a column only an action sets is refused by hand, on a new claim and on a saved one', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await give(admin, asha, 'claims', 'manager')
    expect(await post(asha, '/api/save_row', { table: 'claims.claim', row: { title: 'Born approved', amount: 5, status: 'Approved' } })).toBe(403)
    const hers = await claim(asha, 'Taxi')
    expect(hers.status).toBe('Draft')
    expect(await post(asha, '/api/save_row', { table: 'claims.claim', row: { row_id: hers.row_id, updated_at: hers.updated_at, status: 'Paid' } })).toBe(403)
    expect(await statusOf(hers.row_id)).toBe('Draft')
  })

  test('an action is used only by a level that has it, and changes a claim its user could not edit by hand', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    const outsider = await createUser({ email: 'dev@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    const hers = await claim(asha, 'Train to Pune')

    expect(await run(asha, 'approve', hers.row_id)).toBe(403)
    expect(await run(outsider, 'submit', hers.row_id)).toBe(403)
    expect(await run(asha, 'submit', hers.row_id)).toBe(200)
    expect(await statusOf(hers.row_id)).toBe('Submitted')
    expect(await run(chitra, 'approve', hers.row_id)).toBe(200)
    expect(await statusOf(hers.row_id)).toBe('Approved')
    // Paying is the Manager's.
    expect(await run(chitra, 'pay', hers.row_id)).toBe(403)
    expect(await statusOf(hers.row_id)).toBe('Approved')
  })

  test("an action does not reach a record its user can't view, and the app's own rule still holds", async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, bram, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    const his = await claim(bram, 'Team lunch')
    // Asha may submit, but only a claim she can view.
    expect(await run(asha, 'submit', his.row_id)).not.toBe(200)
    expect(await statusOf(his.row_id)).toBe('Draft')
    // Chitra may approve, but the app says nobody decides their own.
    const own = await claim(chitra, 'Conference fee')
    expect(await run(chitra, 'submit', own.row_id)).toBe(200)
    expect(await run(chitra, 'approve', own.row_id)).not.toBe(200)
    expect(await statusOf(own.row_id)).toBe('Submitted')
  })

  test('the buttons a record offers are the actions this person may use at its step', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    const hers = await claim(asha, 'Train to Pune')
    const offered = async (client: TestClient) =>
      (await client.get<{ actions: { action: string }[] }>(`/api/app_rights/record_actions/claims.claim/${hers.row_id}`)).actions.map((a) => a.action)
    expect(await offered(asha)).toEqual(['submit'])
    await run(asha, 'submit', hers.row_id)
    expect(await offered(asha)).toEqual([])
    expect(await offered(chitra)).toEqual(['approve', 'send_back'])
  })
})

describe("the site's own changes", () => {
  test('a level changed on the site applies to everyone who holds it, and can be put back', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    const hers = await claim(asha, 'Train to Pune')
    await run(asha, 'submit', hers.row_id)

    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'approver', kind: 'action', thing: 'approve', verb: 'use', value: 'no' })
    expect(await run(chitra, 'approve', hers.row_id)).toBe(403)
    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'claimant', kind: 'record', thing: 'claims.claim', verb: 'view', value: 'all' })
    const other = await claim(chitra, 'Conference fee')
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id, other.row_id].sort())

    const grid = await admin.get<{ levels: { key: string; changed: { thing: string; value: string; was: string }[] }[] }>('/api/app_rights/app/claims')
    expect(grid.levels.find((l) => l.key === 'approver')!.changed).toMatchObject([{ thing: 'approve', value: 'no', was: 'all' }])
    await admin.post('/api/app_rights/reset_level', { app: 'claims', level: 'approver' })
    await admin.post('/api/app_rights/reset_level', { app: 'claims', level: 'claimant' })
    expect(await run(chitra, 'approve', hers.row_id)).toBe(200)
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id])
  })

  test('one person is also allowed one thing, with a reason, and the explanation says where each right comes from', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    const hers = await claim(asha, 'Train to Pune')
    await run(asha, 'submit', hers.row_id)
    await run(chitra, 'approve', hers.row_id)
    expect(await run(chitra, 'pay', hers.row_id)).toBe(403)
    expect(await post(admin, '/api/app_rights/allow', { person: chitra.user, app: 'claims', kind: 'action', thing: 'pay', verb: 'use', reason: ' ' })).toBe(417)

    await admin.post('/api/app_rights/allow', { person: chitra.user, app: 'claims', kind: 'action', thing: 'pay', verb: 'use', reason: 'Covers payments while the manager is away' })
    await admin.post('/api/app_rights/allow', { person: asha.user, app: 'claims', kind: 'record', thing: 'claims.claim', verb: 'view', reach: 'all', reason: 'Audits this quarter' })
    expect(await run(chitra, 'pay', hers.row_id)).toBe(200)
    const other = await claim(chitra, 'Conference fee')
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id, other.row_id].sort())

    const why = await admin.get<{ lines: { thing: string; verb: string; value: string; because: string[] }[] }>(`/api/app_rights/why/${chitra.user}/claims`)
    const line = (thing: string, verb: string) => why.lines.find((l) => l.thing === thing && l.verb === verb)!
    expect(line('approve', 'use')).toMatchObject({ value: 'all', because: ['The level Approver, as the app says'] })
    expect(line('pay', 'use').value).toBe('all')
    expect(line('pay', 'use').because[0]).toMatch(/^Also allowed by .* on \d{2}-[A-Z][a-z]{2}-\d{4}: Covers payments while the manager is away$/)
    expect(line('claims.claim', 'delete')).toMatchObject({ value: 'no', because: [] })
    // A person reads their own explanation, never someone else's.
    expect(await status(chitra, `/api/app_rights/why/${chitra.user}/claims`)).toBe(200)
    expect(await status(chitra, `/api/app_rights/why/${asha.user}/claims`)).toBe(403)

    await admin.post('/api/app_rights/disallow', { person: asha.user, app: 'claims', kind: 'record', thing: 'claims.claim', verb: 'view' })
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id])
  })

  test('an exception never lets a person change records they cannot see, and a day that does not exist is refused in words', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    const allow = (more: Record<string, unknown>) => admin.fetch('/api/app_rights/allow', { method: 'POST', body: JSON.stringify({ person: asha.user, app: 'claims', kind: 'record', thing: 'claims.claim', reason: 'Tidies up old claims', ...more }) })
    const blind = await allow({ verb: 'edit', reach: 'all' })
    expect(blind.status).toBe(417)
    expect(JSON.stringify(await blind.json())).toContain("nobody changes a record they can't see")
    expect((await allow({ verb: 'view', reach: 'all' })).status).toBe(200)
    expect((await allow({ verb: 'edit', reach: 'all' })).status).toBe(200)
    const noSuchDay = await allow({ verb: 'delete', reach: 'own', ends_on: '2026-13-45' })
    expect(noSuchDay.status).toBe(417)
  })

  test('only a System Manager gives, takes or changes', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await give(admin, asha, 'claims', 'manager')
    expect(await post(asha, '/api/app_rights/give', { person: asha.user, app: 'lending' })).toBe(403)
    expect(await post(asha, '/api/app_rights/change_level', { app: 'claims', level: 'manager', kind: 'record', thing: 'claims.category', verb: 'delete', value: 'no' })).toBe(403)
    expect(await status(asha, '/api/app_rights/apps')).toBe(403)
    // A level's role ticked by hand, even by a System Manager, counts for nothing: only the app's access page gives it.
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await sql`insert into has_role (row_id, parent, parenttype, parentfield, role) values (${randomUUID()}, ${bram.user}, 'Person', 'roles', 'claims:manager')`
    expect(await status(bram, '/api/table/claims.claim')).toBe(403)
  })
})

describe('no way round', () => {
  test("search, export, import and a connected assistant show a Claimant nothing of other people's claims", async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    const outsider = await createUser({ email: 'dev@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, bram, 'claims', 'claimant')
    await claim(asha, 'Zebra crossing paint')
    const his = await claim(bram, 'Zebra enclosure tickets')

    // Search.
    const found = async (client: TestClient, q: string) => (await searchHits(client, q)).map((hit) => hit.title)
    expect(await found(asha, 'Zebra')).toEqual(['Zebra crossing paint'])
    expect(await found(outsider, 'Zebra')).toEqual([])
    // The plain API, its counts, a claim's history and the Table's own description.
    expect(await status(outsider, '/api/table/claims.claim')).toBe(403)
    expect(await status(outsider, '/api/table/claims.claim:meta')).toBe(403)
    expect(await status(outsider, `/api/table/claims.claim/${his.row_id}`)).toBe(403)
    expect(await status(asha, `/api/table/claims.claim/${his.row_id}`)).toBe(403)
    // An export is recorded only for what its reader may read.
    expect(await post(outsider, '/api/access_log', { table: 'claims.claim', method: 'csv' })).toBe(403)
    expect(await post(asha, '/api/access_log', { table: 'claims.claim', row: his.row_id, method: 'csv' })).toBe(403)
    expect(await post(asha, '/api/access_log', { table: 'claims.claim', method: 'csv' })).toBe(200)

    // A connected assistant is its owner: the same rows, the same refusals, the same columns.
    const hers = await connectAgent(await issueToken(asha))
    const page = await hers.ok<{ rows: { title: string }[]; total: number }>('query_rows', { table: 'claims.claim' })
    expect(page.rows.map((r) => r.title)).toEqual(['Zebra crossing paint'])
    expect(page.total).toBe(1)
    expect((await hers.call('get_row', { table: 'claims.claim', row_id: his.row_id })).isError).toBe(true)
    expect((await hers.call('update_row', { table: 'claims.claim', row_id: his.row_id, values: { title: 'Mine now' } })).isError).toBe(true)
    expect((await hers.call('create_row', { table: 'claims.claim', values: { title: 'Born approved', amount: 5, status: 'Approved' } })).isError).toBe(true)
    const theirs = await connectAgent(await issueToken(outsider))
    expect((await theirs.ok<{ tables: { name: string }[] }>('list_tables')).tables.map((t) => t.name)).not.toContain('claims.claim')
    expect((await theirs.call('query_rows', { table: 'claims.claim' })).isError).toBe(true)
    expect((await theirs.call('describe_table', { table: 'claims.claim' })).isError).toBe(true)

    // An import adds only what its runner could add by hand, and nothing for someone without the app.
    const csv = 'What It Was For,Amount,Status\nImported and approved,10,Approved\n'
    expect((await theirs.call('check_import', { table: 'claims.claim', csv })).isError).toBe(true)
    const checked = await hers.call('check_import', { table: 'claims.claim', csv })
    if (!checked.isError) await hers.call('run_import', { table: 'claims.claim', csv, check: (checked.structuredContent as { check: string }).check })
    expect(await sql`select title from claims.claim where status = 'Approved'`).toEqual([])
    expect(await sql`select title, created_by from claims.claim where title = 'Mine now'`).toEqual([])
  })
})

describe('a mistake is caught before the app is installed', () => {
  const manifest = () => JSON.parse(readFileSync(resolve(folders[0], 'featherbase.json'), 'utf8'))
  const refused = (change: (m: any) => void) => {
    const { version: _version, ...m } = manifest()
    change(m)
    try { checkDeclaration(parseManifest(m)) } catch (error) { return (error as Error).message }
    return null
  }
  test('the shipped example is accepted', () => {
    expect(refused(() => {})).toBeNull()
    expect(resolveRights(parseManifest((({ version: _v, ...m }) => m)(manifest()))).levels.map((l) => [l.name, l.actions])).toEqual([
      ['Claimant', ['submit']], ['Approver', ['approve', 'send_back', 'submit']], ['Manager', ['approve', 'pay', 'send_back', 'submit']]])
  })
  test('each kind of mistake is named in words', () => {
    expect(refused((m) => { m.rights.levels[1].includes = 'Clerk' })).toBe('rights: the level Approver includes Clerk, which is not a level of the app')
    expect(refused((m) => { m.rights.levels[0].includes = 'Manager' })).toBe('rights: the levels Claimant → Manager → Approver → Claimant include each other')
    expect(refused((m) => { m.rights.levels[0].records['claims.receipt'] = { view: 'all' } })).toBe("rights: the level Claimant names claims.receipt, which is not one of the app's Tables")
    expect(refused((m) => { m.rights.levels[2].actions = ['refund'] })).toBe('rights: the level Manager names the action refund, which the app does not declare')
    expect(refused((m) => { m.rights.levels[2].actions = [] })).toBe("rights: no level may use the action pay: name it in a level's actions, or nobody but a System Manager can use it")
    expect(refused((m) => { m.rights.levels[0].records['claims.category'] = { edit: 'all' } })).toBe('rights: the level Claimant may edit every record of claims.category but not view them')
    expect(refused((m) => { m.rights.onlyByActions['claims.claim'] = ['stage'] })).toBe('rights: onlyByActions names the column stage, which claims.claim does not have')
    expect(refused((m) => { m.permissions = [{ table: 'claims.claim', role: 'All', can_read: true }] })).toBe("rights: an app with levels declares no grants on its own Tables: say it in a level's records")
  })
})
