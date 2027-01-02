// #1772: rights inside an app. A person, or a role, is given an app at a level. A level is a set of jobs; a job
// holds its pages, records and actions together. Every route enforces it, not only the screens.
// In code a job is a `duty`: jobs.ts is the background jobs.
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import { makeClient, type TestClient, type CreateUserFn } from 'feather-testing-postgres'
import { test as pgTest } from './pg-test'
import { discoverPackages, parseManifest, checkDeclaration } from '../src/runtime-packages'
import { loadInstalledApps } from '../src/apps'
import { levelActions, resolveRights } from '../src/app-rights'
import { sql } from '../src/db'
import { readFileSync } from 'node:fs'
import type { MergeInto, MergePreview, MergeUndone } from 'shared'
import { expectRefused, grantRole, searchHits } from './fixtures'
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
type Holder = TestClient | { role: string }
const holder = (to: Holder) => ('role' in to ? { role: to.role } : { person: to.user })
const give = (admin: TestClient, to: Holder, app: string, level?: string, more: Record<string, unknown> = {}) =>
  admin.post('/api/app_rights/give', { ...holder(to), app, ...(level && { level }), ...more })
const allow = (admin: TestClient, to: Holder, app: string, duty: string, more: Record<string, unknown> = {}) =>
  admin.post('/api/app_rights/allow', { ...holder(to), app, duty, ...more })
const role = (admin: TestClient, name: string) => admin.post('/api/save_row', { table: 'Role', row: { row_id: name } })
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
    await sql`update featherbase.app_grant set ends_on = current_date - 1 where holder = ${asha.user}`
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
    await allow(admin, asha, 'claims', 'view:claims.claim', { reason: 'Audit week' })
    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'claimant', duty: 'pay_claims', held: true })
    await admin.post('/api/set_app_enabled', { name: 'claims', enabled: false })

    const seen = await admin.post<{ planId: string; goes: { what: string; count: number }[]; roles: unknown[] }>('/api/preview_app_removal', { name: 'claims' })
    expect(seen.goes).toEqual(expect.arrayContaining([
      { what: 'Given the app', count: 2 }, { what: 'One more job', count: 1 }, { what: 'Changes to a level', count: 1 }]))
    expect(seen.roles).toEqual([])
    await admin.post('/api/remove_app', { name: 'claims', planId: seen.planId, confirm: 'claims' })

    for (const relation of ['app_grant', 'app_level_change', 'app_level_duty'])
      expect(await sql`select app from ${sql(`featherbase.${relation}`)} where app = 'claims'`).toEqual([])
    expect(await sql`select row_id from role where starts_with(row_id, 'claims:')`).toEqual([])
    const [entry] = await sql`select snapshot from access_log where operation = 'remove_app' and reference_name = 'claims'`
    const { given } = entry.snapshot as { given: unknown[] }
    expect(given).toHaveLength(2)
    expect(given).toEqual(expect.arrayContaining([{ holder_kind: 'person', holder: asha.user, level: 'claimant' }, { holder_kind: 'person', holder: chitra.user, level: 'approver' }]))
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

  test('an action is used only by someone whose job has it, and changes a claim its user could not edit by hand', async ({ admin, createUser }) => {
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

describe('a level is a set of jobs', () => {
  test("a level's holder has what its jobs allow, added together", async ({ admin, createUser }) => {
    await installBoth(admin)
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await give(admin, chitra, 'claims', 'approver')
    await give(admin, bram, 'claims', 'claimant')
    const grid = await admin.get<{ levels: { key: string; duties: string[] }[]; duties: { key: string; name: string; auto: string | null; records: Record<string, Record<string, string>>; actions: string[] }[] }>('/api/app_rights/app/claims')
    expect(grid.levels.map((l) => [l.key, l.duties])).toEqual([
      ['claimant', ['file_claims']], ['approver', ['file_claims', 'decide_claims']],
      ['manager', ['file_claims', 'decide_claims', 'pay_claims', 'change:claims.claim', 'change:claims.category']]])
    // A job opened: its records as a grid, and its actions.
    expect(grid.duties.find((d) => d.key === 'file_claims')).toMatchObject({ name: 'File Claims', auto: null, actions: ['submit'],
      records: { 'claims.claim': { view: 'own', add: 'all', edit: 'own', delete: 'no' }, 'claims.category': { view: 'all', add: 'no', edit: 'no', delete: 'no' } } })
    // File Claims and Decide Claims in one level: file her own, approve his.
    const hers = await claim(chitra, 'Conference fee')
    const his = await claim(bram, 'Team lunch')
    await run(bram, 'submit', his.row_id)
    expect(await run(chitra, 'approve', his.row_id)).toBe(200)
    expect(await rows(chitra, 'claims.claim')).toEqual([hers.row_id, his.row_id].sort())
  })

  test('every Table has a View job and a Change job that nobody wrote', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, bram, 'claims', 'claimant')
    const his = await claim(bram, 'Team lunch')
    const { duties } = await admin.get<{ duties: { key: string; name: string; auto: string | null }[] }>('/api/app_rights/app/claims')
    expect(duties.filter((d) => d.auto).map((d) => [d.key, d.name])).toEqual([
      ['view:claims.claim', 'View Claim Records'], ['change:claims.claim', 'Change Claim Records'], ['view:claims.category', 'View Category Records'], ['change:claims.category', 'Change Category Records']])

    await allow(admin, asha, 'claims', 'view:claims.claim', { reason: 'Audits this quarter' })
    expect(await status(asha, `/api/table/claims.claim/${his.row_id}`)).toBe(200)
    expect(await post(asha, '/api/save_row', { table: 'claims.claim', row: { row_id: his.row_id, updated_at: his.updated_at, title: 'Mine now' } })).toBe(403)
    await allow(admin, asha, 'claims', 'change:claims.claim', { reason: 'Corrects titles this quarter' })
    expect(await post(asha, '/api/save_row', { table: 'claims.claim', row: { row_id: his.row_id, updated_at: his.updated_at, title: 'Corrected' } })).toBe(201)
    // Change is by hand: a column only an action sets stays closed.
    const now = (await sql`select updated_at from claims.claim where row_id = ${his.row_id}`)[0].updated_at as Date
    expect(await post(asha, '/api/save_row', { table: 'claims.claim', row: { row_id: his.row_id, updated_at: now.toISOString(), status: 'Paid' } })).toBe(403)
  })
})

describe('access given to a role', () => {
  test('everyone who holds the role has the app at that level, only while they hold the role', async ({ admin, createUser }) => {
    await installBoth(admin)
    await role(admin, 'Store Team')
    const asha = await createUser({ email: 'asha@example.test', roles: ['Store Team'] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await give(admin, { role: 'Store Team' }, 'claims', 'claimant')

    const hers = await claim(asha, 'Train to Pune')
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id])
    expect(await run(asha, 'submit', hers.row_id)).toBe(200)
    expect(await status(bram, '/api/table/claims.claim')).toBe(403)

    await sql`delete from has_role where parent = ${asha.user} and role = 'Store Team'`
    expect(await status(asha, '/api/table/claims.claim')).toBe(403)
    expect(await run(asha, 'submit', hers.row_id)).toBe(403)
  })

  test('what a role was given follows its new name; nothing stays under the old one, and a role is never purged', async ({ admin, createUser }) => {
    await installBoth(admin)
    await role(admin, 'Store Team')
    const asha = await createUser({ email: 'asha@example.test', roles: ['Store Team'] })
    await give(admin, { role: 'Store Team' }, 'claims', 'claimant')
    await allow(admin, { role: 'Store Team' }, 'claims', 'pay_claims', { reason: 'Pays small claims' })
    const holders = () => sql`select holder, kind from featherbase.app_grant where holder_kind = 'role' order by holder, kind`.then((found) => found.map((r) => `${r.holder}: ${r.kind}`))

    await admin.post('/api/table/Role/Store Team:rename', { new_name: 'Shop Team' })

    expect(await holders()).toEqual(['Shop Team: duty', 'Shop Team: level'])
    expect(await status(asha, '/api/table/claims.claim')).toBe(200)
    // A new role of the old name starts with nothing.
    await role(admin, 'Store Team')
    const bram = await createUser({ email: 'bram@example.test', roles: ['Store Team'] })
    expect(await status(bram, '/api/table/claims.claim')).toBe(403)
    expect(await post(admin, '/api/table/Role:purge', { ids: ['Shop Team'], reason: 'No longer used', confirm: true })).toBe(417)
    expect(await holders()).toEqual(['Shop Team: duty', 'Shop Team: level'])
  })

  test("a role's job adds to a person's own level, and both are named in the explanation", async ({ admin, createUser }) => {
    await installBoth(admin)
    await role(admin, 'Finance Desk')
    const chitra = await createUser({ email: 'chitra@example.test', roles: ['Finance Desk'] })
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await give(admin, chitra, 'claims', 'approver')
    await give(admin, asha, 'claims', 'claimant')
    await allow(admin, { role: 'Finance Desk' }, 'claims', 'pay_claims', { reason: 'Finance pays every claim' })
    await allow(admin, chitra, 'claims', 'change:claims.category', { reason: 'Tidies the categories in January', ends_on: '2099-01-31' })
    const hers = await claim(asha, 'Train to Pune')
    await run(asha, 'submit', hers.row_id)
    await run(chitra, 'approve', hers.row_id)
    expect(await run(chitra, 'pay', hers.row_id)).toBe(200)

    const why = await admin.get<{ duties: { key: string; held: boolean; because: string[] }[]; lines: { thing: string; verb: string; value: string; because: string[] }[] }>(`/api/app_rights/why/${chitra.user}/claims`)
    const duty = (key: string) => why.duties.find((d) => d.key === key)!
    expect(duty('decide_claims')).toMatchObject({ held: true, because: ['The level Approver, given to them'] })
    expect(duty('pay_claims').because).toEqual([expect.stringMatching(/^One more job, given to the role Finance Desk by .* on \d{2}-[A-Z][a-z]{2}-\d{4}: Finance pays every claim$/)])
    expect(duty('change:claims.category').because).toEqual([expect.stringMatching(/^One more job, given to them by .* on \d{2}-[A-Z][a-z]{2}-\d{4}, until 31-Jan-2099: Tidies the categories in January$/)])
    expect(duty('change:claims.claim')).toMatchObject({ held: false, because: [] })
    const line = (thing: string, verb: string) => why.lines.find((l) => l.thing === thing && l.verb === verb)!
    expect(line('pay', 'use')).toMatchObject({ value: 'all', because: ['Pay Claims'] })
    expect(line('claims.claim', 'view')).toMatchObject({ value: 'all', because: ['File Claims', 'Decide Claims', 'Pay Claims'] })
    expect(line('claims.claim', 'delete')).toMatchObject({ value: 'no', because: [] })
    // A person reads their own explanation, never someone else's.
    expect(await status(chitra, `/api/app_rights/why/${chitra.user}/claims`)).toBe(200)
    expect(await status(chitra, `/api/app_rights/why/${asha.user}/claims`)).toBe(403)
  })

  test("the platform's own roles, and a role that does not exist, are never given an app or a job", async ({ admin }) => {
    await installBoth(admin)
    for (const name of ['System Manager', 'All', 'Guest', 'Nobody Holds This'])
      expect(await post(admin, '/api/app_rights/give', { role: name, app: 'claims', level: 'claimant' })).toBe(417)
    expect(await post(admin, '/api/app_rights/give', { role: 'All', person: 'x', app: 'claims', level: 'claimant' })).toBe(417)
    expect(await sql`select 1 from featherbase.app_grant`).toEqual([])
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

    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'approver', duty: 'decide_claims', held: false })
    expect(await run(chitra, 'approve', hers.row_id)).toBe(403)
    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'claimant', duty: 'view:claims.claim', held: true })
    const other = await claim(chitra, 'Conference fee')
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id, other.row_id].sort())

    const grid = await admin.get<{ levels: { key: string; changed: { duty: string; held: boolean }[] }[] }>('/api/app_rights/app/claims')
    expect(grid.levels.find((l) => l.key === 'approver')!.changed).toMatchObject([{ duty: 'decide_claims', held: false }])
    await admin.post('/api/app_rights/reset_level', { app: 'claims', level: 'approver' })
    await admin.post('/api/app_rights/reset_level', { app: 'claims', level: 'claimant' })
    expect(await run(chitra, 'approve', hers.row_id)).toBe(200)
    expect(await rows(asha, 'claims.claim')).toEqual([hers.row_id])
  })

  test('one more job is allowed with a reason, to someone who has the app, until its last day', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const chitra = await createUser({ email: 'chitra@example.test', roles: [] })
    const dev = await createUser({ email: 'dev@example.test', roles: [] })
    const outsider = await createUser({ email: 'esha@example.test', roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    await give(admin, dev, 'claims', 'approver')
    const hers = await claim(asha, 'Train to Pune')
    await run(asha, 'submit', hers.row_id)
    await run(chitra, 'approve', hers.row_id)
    expect(await run(chitra, 'pay', hers.row_id)).toBe(403)

    const refused = async (body: Record<string, unknown>) => {
      const answer = await admin.fetch('/api/app_rights/allow', { method: 'POST', body: JSON.stringify({ app: 'claims', duty: 'pay_claims', reason: 'Covers payments', ...body }) })
      return [answer.status, JSON.stringify(await answer.json())] as const
    }
    expect((await refused({ person: chitra.user, reason: ' ' }))[0]).toBe(417)
    expect((await refused({ person: chitra.user, duty: 'refund_claims' }))[1]).toContain('Claims has no job refund_claims')
    expect((await refused({ person: chitra.user, ends_on: '2026-13-45' }))[0]).toBe(417)
    expect((await refused({ person: outsider.user }))[1]).toContain('Give them Claims first')

    await allow(admin, chitra, 'claims', 'pay_claims', { reason: 'Covers payments while the manager is away', ends_on: '2099-01-31' })
    // The job alone, without the app, is nothing: it is one more job beyond a level.
    expect(await status(outsider, '/api/table/claims.claim')).toBe(403)
    expect(await run(dev, 'pay', hers.row_id)).toBe(403)
    expect(await run(chitra, 'pay', hers.row_id)).toBe(200)

    const paid = await claim(asha, 'Client lunch')
    await run(asha, 'submit', paid.row_id)
    await run(dev, 'approve', paid.row_id)
    await sql`update featherbase.app_grant set ends_on = current_date - 1 where holder = ${chitra.user} and kind = 'duty'`
    expect(await run(chitra, 'pay', paid.row_id)).toBe(403)
    await admin.post('/api/app_rights/disallow', { person: chitra.user, app: 'claims', duty: 'pay_claims' })
    expect(await sql`select 1 from featherbase.app_grant where kind = 'duty'`).toEqual([])
    // Taking the app takes the jobs allowed beyond it.
    await allow(admin, chitra, 'claims', 'pay_claims', { reason: 'Again' })
    await admin.post('/api/app_rights/take', { person: chitra.user, app: 'claims' })
    expect(await sql`select 1 from featherbase.app_grant where holder = ${chitra.user}`).toEqual([])
  })

  test('only a System Manager gives, takes or changes', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await give(admin, asha, 'claims', 'manager')
    expect(await post(asha, '/api/app_rights/give', { person: asha.user, app: 'lending' })).toBe(403)
    expect(await post(asha, '/api/app_rights/allow', { person: asha.user, app: 'claims', duty: 'pay_claims', reason: 'For me' })).toBe(403)
    expect(await post(asha, '/api/app_rights/change_level', { app: 'claims', level: 'manager', duty: 'pay_claims', held: false })).toBe(403)
    expect(await status(asha, '/api/app_rights/apps')).toBe(403)
    // The role a job or a level is compiled into, ticked by hand, even by a System Manager, counts for nothing.
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    for (const name of ['claims:decide_claims', 'claims:=manager', 'claims:change:claims.claim'])
      await sql`insert into has_role (row_id, parent, parenttype, parentfield, role) values (${randomUUID()}, ${bram.user}, 'Person', 'roles', ${name})`
    expect(await status(bram, '/api/table/claims.claim')).toBe(403)
    expect(await run(bram, 'approve', 'CLM-0001')).toBe(403)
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

describe("a job's pages and reads inside an app", () => {
  type Catalog = { name: string; sidebar?: { items: { label: string }[] }[]; closedPages?: { address: string; title: string; needs: string[] }[] }[]
  const claimsIn = async (client: TestClient) => (await client.get<Catalog>('/api/app_catalog')).find((app) => app.name === 'claims')
  const page = (client: TestClient, address: string) => client.fetch(address, { headers: { accept: 'text/html' } })
  const read = (client: TestClient, name: string) => client.fetch(`/api/app_reads/claims/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payload: {} }) })

  test("a page outside the person's jobs is not in the sidebar or the command palette, and its address names the job", async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    const claims = await claimsIn(asha)
    expect(claims?.sidebar?.flatMap((section) => section.items.map((item) => item.label))).toEqual(['My Claims', 'Categories'])
    expect(claims?.closedPages).toEqual([
      { address: '/claims/?view=decide', title: 'To Decide', needs: ['Decide Claims'] },
      { address: '/claims/?view=pay', title: 'To Pay', needs: ['Pay Claims'] },
    ])
    const offered = (await asha.get<{ pages: { label: string }[] }>('/api/command_destinations')).pages.map((p) => p.label).filter((label) => label.startsWith('Claims'))
    expect(offered).toEqual(expect.arrayContaining(['Claims — My Claims', 'Claims — Categories']))
    expect(offered).not.toEqual(expect.arrayContaining(['Claims — To Decide']))
    expect(offered).not.toEqual(expect.arrayContaining(['Claims — To Pay']))

    const refused = await page(asha, '/claims/?view=decide')
    expect(refused.status).toBe(403)
    const said = await refused.text()
    expect(said).toContain('You Can&#39;t Open To Decide')
    expect(said).toContain('This needs the job Decide Claims in Claims. A System Manager can give it.')
    // Not the app's own page: its bundle is not sent.
    expect(said).not.toContain('main.js')
    expect((await page(asha, '/claims/?view=decide&x=1')).status).toBe(403)
    // Her own page, the page no job names, and the app's root all open.
    for (const open of ['/claims/?view=mine', '/claims/?view=categories', '/claims/'])
      expect((await page(asha, open)).status, open).toBe(200)
  })

  test('a job opens its page: a level, one more job, and a System Manager', async ({ admin, createUser }) => {
    await installBoth(admin)
    const chitra = await createUser({ roles: [] })
    await give(admin, chitra, 'claims', 'approver')
    expect((await page(chitra, '/claims/?view=decide')).status).toBe(200)
    expect((await page(chitra, '/claims/?view=pay')).status).toBe(403)
    await allow(admin, chitra, 'claims', 'pay_claims', { reason: 'Covers payments' })
    expect((await page(chitra, '/claims/?view=pay')).status).toBe(200)
    expect((await claimsIn(chitra))?.closedPages).toBeUndefined()
    expect((await page(admin, '/claims/?view=pay')).status).toBe(200)
    expect((await claimsIn(admin))?.sidebar?.flatMap((section) => section.items.map((item) => item.label))).toEqual(['My Claims', 'To Decide', 'To Pay', 'Categories'])
  })

  test('a read a job names is answered only for its holders; a read no job names, for everyone who has the app', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ roles: [] })
    const chitra = await createUser({ roles: [] })
    const gita = await createUser({ roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await give(admin, chitra, 'claims', 'approver')
    expect((await read(asha, 'my_claims')).status).toBe(200)
    expect((await read(asha, 'categories')).status).toBe(200)
    const refused = await read(asha, 'to_decide')
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { error: { message: string } }).error.message).toBe('This needs the job Decide Claims in Claims. A System Manager can give it.')
    expect((await read(asha, 'to_pay')).status).toBe(403)
    expect((await read(chitra, 'to_decide')).status).toBe(200)
    expect((await read(chitra, 'to_pay')).status).toBe(403)
    expect((await read(admin, 'to_pay')).status).toBe(200)
    // Someone without the app asks for nothing, not even the read no job names.
    expect((await read(gita, 'categories')).status).toBe(403)
    // The access page says what no job names.
    const described = await admin.get<{ open_reads: string[]; open_pages: { title: string }[]; duties: { key: string; reads: string[] }[] }>('/api/app_rights/app/claims')
    expect(described.open_reads).toEqual(['categories'])
    expect(described.open_pages.map((p) => p.title)).toEqual(['Categories'])
    expect(described.duties.find((d) => d.key === 'decide_claims')?.reads).toEqual(['to_decide'])
  })

  test('a site that takes a job out of a level closes its page and its read to that level', async ({ admin, createUser }) => {
    await installBoth(admin)
    const chitra = await createUser({ roles: [] })
    await give(admin, chitra, 'claims', 'approver')
    await admin.post('/api/app_rights/change_level', { app: 'claims', level: 'approver', duty: 'decide_claims', held: false })
    expect((await page(chitra, '/claims/?view=decide')).status).toBe(403)
    expect((await read(chitra, 'to_decide')).status).toBe(403)
  })
})

describe('found in review', () => {
  test("someone asking about themselves is told only what they hold, and nothing of an app they don't have", async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ roles: [] })
    const gita = await createUser({ roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    expect(await status(gita, `/api/app_rights/why/${gita.user}/claims`)).toBe(403)
    expect(await status(gita, `/api/app_rights/why/${gita.user}/admin`)).toBe(403)
    const own = await asha.get<{ duties: { key: string; held: boolean }[]; lines: { value: string }[]; levels: unknown[] }>(`/api/app_rights/why/${asha.user}/claims`)
    expect(own.duties.map((d) => d.key)).toEqual(['file_claims'])
    expect(own.lines.length).toBeGreaterThan(0)
    expect(own.lines.every((line) => line.value !== 'no')).toBe(true)
    expect(own.levels).toEqual([])
  })

  test('a level the app no longer has opens nothing, and neither does one more job beside it', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ roles: [] })
    await give(admin, asha, 'claims', 'claimant')
    await allow(admin, asha, 'claims', 'pay_claims', { reason: 'Covers payments' })
    expect(await status(asha, '/api/table/claims.claim')).toBe(200)
    // As an upgrade that drops the level leaves it: the level is gone from the app, the grant is still there.
    await sql`delete from featherbase.app_level_duty where app = 'claims' and level = 'claimant'`
    const again = pinned(await makeClient({ request: (path, init) => asha.fetch(String(path), init) }, asha.token, asha.user))
    expect(await status(again, '/api/table/claims.claim')).toBe(403)
    const who = await again.get<{ roles: string[] }>('/api/whoami')
    expect(who.roles.filter((r) => r.startsWith('claims:'))).toEqual([])
  })
})

describe('one individual with two records, merged (#1952)', () => {
  const at = (person: TestClient, name: string) => `/api/table/Person/${person.user}:${name}`
  const merge = (who: TestClient, closed: TestClient, kept: TestClient) => who.post<MergeInto>(at(closed, 'merge_into'), { into: kept.user })
  const undo = (who: TestClient, closed: TestClient) => who.post<MergeUndone>(at(closed, 'undo_merge'), {})
  const preview = (who: TestClient, closed: TestClient, kept: TestClient) => who.get<MergePreview>(`${at(closed, 'merge_preview')}?into=${kept.user}`)
  const givenTo = async (person: TestClient) =>
    (await sql`select app, thing from featherbase.app_grant where holder_kind = 'person' and holder = ${person.user!} order by app, thing`).map((r) => `${r.app}: ${r.thing}`)
  const pair = async (createUser: CreateUserFn) =>
    ({ kept: await createUser({ roles: [], fullName: 'Ravi Kumar R' }), closed: await createUser({ roles: [], fullName: 'Ravi Kumar' }) })

  test('the apps and jobs given to the closed record go to the kept one, and come back with an Undo', async ({ admin, createUser }) => {
    await installBoth(admin)
    const { kept, closed } = await pair(createUser)
    await give(admin, closed, 'claims', 'claimant')
    await allow(admin, closed, 'claims', 'pay_claims', { reason: 'Covers payments' })
    await allow(admin, closed, 'admin', 'watch_health_and_jobs')
    expect(await status(kept, '/api/table/claims.claim')).toBe(403)

    await merge(admin, closed, kept)
    expect(await givenTo(kept)).toEqual(['admin: watch_health_and_jobs', 'claims: claimant', 'claims: pay_claims'])
    expect(await givenTo(closed)).toEqual([])
    expect(await status(kept, '/api/table/claims.claim')).toBe(200)
    expect(await status(kept, '/api/instance-health')).toBe(200)

    expect(await undo(admin, closed)).toMatchObject({ not_restored: [] })
    expect(await givenTo(closed)).toEqual(['admin: watch_health_and_jobs', 'claims: claimant', 'claims: pay_claims'])
    expect(await givenTo(kept)).toEqual([])
    expect(await status(kept, '/api/table/claims.claim')).toBe(403)
  })

  test('where both were given the app, the kept record keeps its own level, and the comparison says so', async ({ admin, createUser }) => {
    await installBoth(admin)
    const { kept, closed } = await pair(createUser)
    await give(admin, kept, 'claims', 'claimant')
    await give(admin, closed, 'claims', 'manager')
    await give(admin, kept, 'lending')
    await give(admin, closed, 'lending')
    expect((await preview(admin, closed, kept)).notes).toContain("Both were given Claims. Ravi Kumar R keeps its own level there; Ravi Kumar's is not carried over.")

    await merge(admin, closed, kept)
    expect((await givenTo(kept)).filter((g) => g.startsWith('claims'))).toEqual(['claims: claimant'])
    expect((await givenTo(closed)).filter((g) => g.startsWith('claims'))).toEqual(['claims: manager'])
    expect(await undo(admin, closed)).toMatchObject({ not_restored: [] })
  })

  test('someone given the right to merge cannot pass on an app or a job they do not have', async ({ admin, createUser }) => {
    await installBoth(admin)
    await grantRole(admin, { role: 'People Merger', table: 'Person', can_read: true })
    await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'People Merger', operation: 'merge', scope_mode: 'all', column_rule: 'basic' } })
    const meena = await createUser({ roles: ['People Merger'], fullName: 'Meena Das' })
    const { kept, closed } = await pair(createUser)
    const refused = 'was given an app or a job you do not have'
    await give(admin, closed, 'claims', 'approver')
    await expectRefused(merge(meena, closed, kept), 403, refused)
    await expectRefused(merge(meena, kept, closed), 403, refused)
    await expectRefused(preview(meena, closed, kept), 403, refused)
    // In the app, but with less: still no.
    await give(admin, meena, 'claims', 'claimant')
    await expectRefused(merge(meena, closed, kept), 403, refused)
    // With more than the record holds: it hands out nothing she lacks.
    await give(admin, meena, 'claims', 'manager')
    await merge(meena, closed, kept)
    // An Undo gives it back, so it asks the same.
    await admin.post('/api/app_rights/take', { person: meena.user, app: 'claims' })
    await expectRefused(undo(meena, closed), 403, refused)
    await undo(admin, closed)
    // One job in the Admin counts like any other.
    await admin.post('/api/app_rights/take', { person: closed.user, app: 'claims' })
    await allow(admin, closed, 'admin', 'watch_health_and_jobs')
    await expectRefused(merge(meena, closed, kept), 403, refused)
    // One that has ended gives nothing, so it is in nobody's way.
    await sql`update featherbase.app_grant set ends_on = '2020-01-01' where holder = ${closed.user!}`
    expect(await merge(meena, closed, kept)).toMatchObject({ kept: kept.user })
  })
})

describe('what uses a column (#2010), where jobs name it', () => {
  const usesOf = async (client: TestClient, table: string, column: string) =>
    (await client.get<{ uses: { kind: string; name: string; how: string }[]; more: boolean }>(`/api/table_def/${encodeURIComponent(table)}/columns/${column}/uses`))
  const lines = (answer: Awaited<ReturnType<typeof usesOf>>) => answer.uses.map((use) => `${use.kind} · ${use.name} · ${use.how}`)

  test('it names the rule or the job that names the column, never the permissions compiled from them', async ({ admin, createUser }) => {
    await installBoth(admin)
    const asha = await createUser({ roles: [] })
    await give(admin, asha, 'claims', 'manager')
    await allow(admin, asha, 'admin', 'link_motherduck_accounts')
    expect(lines(await usesOf(admin, 'claims.claim', 'status'))).toEqual([
      'App · Claims · declares it, so its code may read it', 'App · Claims · lets only its actions set it', 'App · Claims · shows its buttons by it'])
    // A column no rule names: the jobs reach it as they reach the whole Table, which is no use of it.
    expect(lines(await usesOf(admin, 'claims.claim', 'amount'))).toEqual(['App · Claims · declares it, so its code may read it'])
    expect(await usesOf(asha, 'claims.claim', 'amount')).toMatchObject({ more: false })
    expect(lines(await usesOf(admin, 'MotherDuck Account', 'outside_kind'))).toEqual(['Job · Link MotherDuck Accounts · lets its holders change it'])
    // Someone who only holds the job is told there is more, as of any record they may not open.
    expect(await usesOf(asha, 'MotherDuck Account', 'outside_kind')).toMatchObject({ uses: [], more: true })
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
    const model = resolveRights(parseManifest((({ version: _v, ...m }) => m)(manifest())))
    expect(model.levels.map((l) => [l.name, levelActions(model, l)])).toEqual([
      ['Claimant', ['submit']], ['Approver', ['approve', 'send_back', 'submit']], ['Manager', ['approve', 'pay', 'send_back', 'submit']]])
  })
  test('each kind of mistake is named in words', () => {
    expect(refused((m) => { m.rights.levels[1].includes = 'Clerk' })).toBe('rights: the level Approver includes Clerk, which is not a level of the app')
    expect(refused((m) => { m.rights.levels[0].includes = 'Manager' })).toBe('rights: the levels Claimant → Manager → Approver → Claimant include each other')
    expect(refused((m) => { m.rights.levels[0].duties = ['Refund Claims'] })).toBe('rights: the level Claimant names the job Refund Claims, which the app does not declare')
    expect(refused((m) => { m.rights.levels[2].duties.push('change:claims.receipt') })).toBe('rights: the level Manager names the job change:claims.receipt, which the app does not declare')
    expect(refused((m) => { m.rights.duties.push({ ...m.rights.duties[0] }) })).toBe('rights: the job File Claims is declared twice')
    expect(refused((m) => { m.rights.duties[0].records['claims.receipt'] = { view: 'all' } })).toBe("rights: the job File Claims names claims.receipt, which is not one of the app's Tables")
    expect(refused((m) => { m.rights.duties[0].records['Role'] = { view: 'all' } })).toBe("rights: the job File Claims names Role, which is not one of the app's Tables")
    expect(refused((m) => { m.rights.duties[2].actions = ['refund'] })).toBe('rights: the job Pay Claims names the action refund, which the app does not declare')
    expect(refused((m) => { m.rights.duties[2].actions = [] })).toBe("rights: no job may use the action pay: name it in a job's actions, or nobody but a System Manager can use it")
    expect(refused((m) => { m.rights.duties[0].records['claims.category'] = { edit: 'all' } })).toBe('rights: the job File Claims may edit every record of claims.category but not view them')
    expect(refused((m) => { m.rights.duties[0].pages = ['?view=refunds'] })).toBe("rights: the job File Claims names the page ?view=refunds, which is not an address in the app's sidebar")
    expect(refused((m) => { m.rights.duties[0].reads = ['refunds'] })).toBe('rights: the job File Claims names the read refunds, which the app does not declare')
    expect(refused((m) => { m.rights.onlyByActions['claims.claim'] = ['stage'] })).toBe('rights: onlyByActions names the column stage, which claims.claim does not have')
    expect(refused((m) => { m.permissions = [{ table: 'claims.claim', role: 'All', can_read: true }] })).toBe("rights: an app with levels declares no grants on its own Tables: say it in a job's records")
  })
})
