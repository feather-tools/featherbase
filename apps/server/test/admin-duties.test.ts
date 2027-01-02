// #1772: the Admin is an app like the others, with jobs and no levels. Two jobs are built: Link MotherDuck Accounts
// and Watch Health And Jobs. Someone holding only one of them opens the Admin, uses what the job holds, and is
// refused everything else, on every route: the page's own requests, the plain API, search, export, import and a
// connected assistant. In code a job is a `duty`: jobs.ts is the background jobs.
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { sql } from '../src/db'
import { searchHits, makePerson } from './fixtures'
import { connectAgent, issueToken } from './agent-driver'
import { checkAdminDuties, ADMIN_DUTIES } from '../src/admin-duties'
import { invalidateMeta } from '../src/meta'

const LINK = 'link_motherduck_accounts'
const WATCH = 'watch_health_and_jobs'
const status = async (client: TestClient, path: string, init?: RequestInit) => (await client.fetch(path, init)).status
const send = (client: TestClient, method: string, path: string, body?: unknown) =>
  client.fetch(path, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
const post = async (client: TestClient, path: string, body: unknown) => (await send(client, 'POST', path, body)).status
const said = async (response: Response) => JSON.stringify(await response.json())
const allow = (admin: TestClient, to: { person: string | null } | { role: string }, duty: string, more: Record<string, unknown> = {}) =>
  admin.post('/api/app_rights/allow', { ...to, app: 'admin', duty, ...more })
const ACCOUNT = '/api/table/MotherDuck%20Account'

async function account(username: string, more: Record<string, unknown> = {}) {
  const row_id: string = `md-${username}`
  await sql`insert into motherduck_account ${sql({ row_id, username, email: `${username}@elsewhere.example`, full_name: `${username} in MotherDuck`, account_status: 'Active', ...more })}`
  return row_id
}
const stored = async (row: string) => (await sql`select person, username, full_name, account_status, review_ticket, roles from motherduck_account where row_id = ${row}`)[0]
const link = async (client: TestClient, row: string, values: Record<string, unknown>) => {
  const [{ updated_at }] = await sql`select updated_at from motherduck_account where row_id = ${row}`
  return send(client, 'PATCH', `${ACCOUNT}/${row}`, { ...values, updated_at: (updated_at as Date).toISOString() })
}
async function failedJob() {
  const [{ row_id }] = await sql`insert into background_job ${sql({ row_id: `job-${randomUUID()}`, created_by: 'Administrator', updated_by: 'Administrator',
    method: 'ping_job', job_status: 'failed', attempts: 3, max_attempts: 3, payload: '{}', error: 'made-up failure' })} returning row_id`
  return String(row_id)
}

describe('the Admin in the list of apps', () => {
  test('it has jobs and no levels, and a job is given to a person with nothing else to choose', async ({ admin, createUser }) => {
    const { apps } = await admin.get<{ apps: { app: string; title: string; by_level: boolean; levels: unknown[]; duties: { key: string; name: string; auto: string | null }[] }[] }>('/api/app_rights/apps')
    expect(apps[0]).toMatchObject({ app: 'admin', title: 'Admin', by_level: true, levels: [] })
    expect(apps[0].duties.filter((d) => !d.auto).map((d) => [d.key, d.name])).toEqual([[LINK, 'Link MotherDuck Accounts'], [WATCH, 'Watch Health And Jobs']])

    const one = await admin.get<{ duties: { key: string; pages: { slug: string; title: string }[]; records: Record<string, Record<string, string>>; columns: Record<string, string[]> }[] }>('/api/app_rights/app/admin')
    expect(one.duties.find((d) => d.key === LINK)).toMatchObject({
      pages: [{ slug: 'link-motherduck-accounts', title: 'Link MotherDuck Accounts to People' }],
      records: { 'MotherDuck Account': { view: 'all', add: 'no', edit: 'all', delete: 'no' }, 'MotherDuck Account Change': { view: 'all', add: 'no', edit: 'all', delete: 'no' } },
      columns: { 'MotherDuck Account': ['person', 'outside_kind', 'came_back_on'], 'MotherDuck Account Change': ['reason', 'details', 'asked_by', 'our_team', 'ticket'] } })

    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    // The Admin has no levels: it is given job by job.
    expect(await post(admin, '/api/app_rights/give', { person: asha.user, app: 'admin' })).toBe(417)
    await allow(admin, { person: asha.user }, LINK)
    const me = await asha.get<{ capabilities: { manage: boolean; admin: boolean; tables: string[]; duties: Record<string, string[]> } }>('/api/whoami')
    expect(me.capabilities).toMatchObject({ manage: false, admin: true, duties: { admin: [LINK] } })
    expect(me.capabilities.tables).toContain('MotherDuck Account')
    for (const closed of ['Person', 'Background Job', 'Scheduled Job', 'Role', 'Permission']) expect(me.capabilities.tables).not.toContain(closed)
  })
})

describe('someone who holds only Link MotherDuck Accounts', () => {
  test('uses the page, and sets only whose an account is', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const priya = await makePerson({ full_name: 'Priya Raman', email: 'priya.raman@example.test' })
    const row = await account('priya')
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(403)
    expect(await status(asha, ACCOUNT)).toBe(403)
    await allow(admin, { person: asha.user }, LINK)

    const { accounts } = await asha.get<{ accounts: { row_id: string; person: unknown; candidates: { person: string; name: string }[] }[] }>('/api/motherduck_accounts/linking')
    expect(accounts.find((a) => a.row_id === row)!.candidates.map((s) => s.name)).toEqual(['Priya Raman'])
    expect((await link(asha, row, { person: priya })).status).toBe(200)
    expect((await stored(row)).person).toBe(priya)
    expect((await send(asha, 'POST', '/api/motherduck_accounts/sync')).status).toBe(202)

    // What the job is compiled into: reading the accounts, and setting whose each is.
    expect(await sql`select p.operation, p.column_rule, p.scope_mode, coalesce(array_agg(c.column_name) filter (where c.column_name is not null), '{}') as columns
      from permission p left join featherbase.permission_column pc on pc.parent = p.row_id left join column_def c on c.row_id = pc.target_column
      where p.role = ${`admin:${LINK}`} and p.ref_table = 'MotherDuck Account' group by 1, 2, 3 order by 1`).toEqual([
      { operation: 'read', column_rule: 'every', scope_mode: 'all', columns: [] }, { operation: 'update', column_rule: 'listed', scope_mode: 'all', columns: expect.arrayContaining(['person', 'outside_kind']) }])
    // Every other column of the same row stays as it was. The platform writes those columns itself and drops a
    // hand edit of one from anybody; one that could be set by hand is refused, because the job names only whose it is.
    for (const values of [{ account_status: 'Removed' }, { full_name: 'Someone Else' }, { username: 'renamed' }, { review_ticket: 'TKT-0001' }, { roles: 'admin' }])
      expect((await link(asha, row, values)).status, JSON.stringify(values)).toBeLessThan(500)
    expect(await stored(row)).toMatchObject({ person: priya, username: 'priya', full_name: 'priya in MotherDuck', account_status: 'Active', review_ticket: null, roles: null })
    await sql`update column_def set read_only = false where parent = 'MotherDuck Account' and column_name in ('full_name', 'roles')`
    invalidateMeta('MotherDuck Account')
    for (const values of [{ full_name: 'Someone Else' }, { roles: 'admin' }, { person: null, full_name: 'Someone Else' }])
      expect((await link(asha, row, values)).status, JSON.stringify(values)).toBe(403)
    expect(await stored(row)).toMatchObject({ person: priya, full_name: 'priya in MotherDuck', roles: null })
    // No new account, none deleted, none imported.
    expect((await send(asha, 'POST', ACCOUNT, { row_id: 'md-made-up', username: 'made_up', account_status: 'Active', person: asha.user })).status).toBe(403)
    expect([403, 404]).toContain(await post(asha, '/api/save_row', { table: 'MotherDuck Account', row: { row_id: 'md-made-up', person: asha.user } }))
    expect(await status(asha, `${ACCOUNT}/${row}`, { method: 'DELETE' })).toBe(403)
    const hers = await connectAgent(await issueToken(asha))
    const csv = 'Username,Status\nimported_one,Active\n'
    const checked = await hers.call('check_import', { table: 'MotherDuck Account', csv })
    if (!checked.isError) await hers.call('run_import', { table: 'MotherDuck Account', csv, check: (checked.structuredContent as { check: string }).check })
    expect((await hers.call('update_row', { table: 'MotherDuck Account', row_id: row, values: { account_status: 'Removed' } })).isError).toBe(true)
    expect(await sql`select row_id from motherduck_account order by row_id`).toEqual([{ row_id: row }])
    expect((await stored(row)).account_status).toBe('Active')
  })

  test('checks a pick, decides on one with why, and says why an account changed, and nothing else of the change', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const priya = await makePerson({ full_name: 'Priya Raman', email: 'priya.raman@example.test' })
    const row = await account('someone')
    const check = `/api/motherduck_accounts/${row}/check?person=${priya}`
    const decide = async (client: TestClient, decision: Record<string, unknown>) => {
      const [{ updated_at }] = await sql`select updated_at from motherduck_account where row_id = ${row}`
      return send(client, 'POST', `/api/motherduck_accounts/${row}/decide`, { ...decision, updated_at: (updated_at as Date).toISOString() })
    }
    expect(await status(asha, check)).toBe(403)
    expect((await decide(asha, { person: priya, why: 'She told me' })).status).toBe(403)
    await allow(admin, { person: asha.user }, LINK)

    // The check still compares the emails, and says so without telling hers what it is.
    const checked = await asha.get<{ email: string | null; email_kept?: boolean; checks: { words: string }[] }>(check)
    expect(checked).toMatchObject({ email: null, email_kept: true })
    expect(checked.checks.map((c) => c.words)).toContain('Priya Raman has another email here')
    expect((await admin.get<{ email: string; checks: { words: string }[] }>(check))).toMatchObject({ email: 'priya.raman@example.test' })

    expect((await decide(asha, { person: priya, why: 'She told me' })).status).toBe(200)
    expect((await stored(row)).person).toBe(priya)
    expect((await decide(asha, { outside_kind: 'Shared Login' })).status).toBe(200)
    expect(await sql`select person, outside_kind from motherduck_account where row_id = ${row}`).toEqual([{ person: null, outside_kind: 'Shared Login' }])

    await sql`insert into motherduck_account_change ${sql({ row_id: 'change-1', summary: 'someone · Removed', account: row, change_kind: 'Removed' })}`
    const explain = async (values: Record<string, unknown>) => {
      const [{ updated_at }] = await sql`select updated_at from motherduck_account_change where row_id = 'change-1'`
      return (await send(asha, 'PATCH', '/api/table/MotherDuck%20Account%20Change/change-1', { ...values, updated_at: (updated_at as Date).toISOString() })).status
    }
    expect(await explain({ reason: 'Left', details: 'In June', asked_by: null, our_team: false, ticket: null })).toBe(200)
    expect(await explain({ change_kind: 'Added' })).toBeLessThan(500)
    expect(await sql`select reason, change_kind from motherduck_account_change`).toEqual([{ reason: 'Left', change_kind: 'Removed' }])

    await link(asha, row, { came_back_on: '2026-12-30' })
    expect((await sql`select came_back_on from motherduck_account where row_id = ${row}`)[0]!.came_back_on).toBeNull()
    // Resigned also settles what the job can't set by hand: that the account came back, and why it went.
    const back = await account('came_back', { came_back_on: '2026-12-30', account_status: 'Deprovisioned' })
    await sql`insert into motherduck_account_change ${sql({ row_id: 'change-2', summary: 'came_back · Switched Off', account: back, change_kind: 'Switched Off' })}`
    const [{ updated_at }] = await sql`select updated_at from motherduck_account where row_id = ${back}`
    expect((await send(asha, 'POST', `/api/motherduck_accounts/${back}/decide`, { outside_kind: 'Resigned', updated_at: (updated_at as Date).toISOString() })).status).toBe(200)
    expect(await sql`select outside_kind, came_back_on from motherduck_account where row_id = ${back}`).toEqual([{ outside_kind: 'Resigned', came_back_on: null }])
    expect(await sql`select reason from motherduck_account_change where row_id = 'change-2'`).toEqual([{ reason: 'Left' }])
  })

  test('undoes a decision just made, with what it said of the changes (#2021)', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const back = await account('came_back', { came_back_on: '2026-12-30', account_status: 'Deprovisioned' })
    await sql`insert into motherduck_account_change ${sql({ row_id: 'change-2', summary: 'came_back · Switched Off', account: back, change_kind: 'Switched Off' })}`
    await allow(admin, { person: asha.user }, LINK)
    const path = `/api/motherduck_accounts/${back}/decide`
    const now = async () => ({ ...(await sql`select outside_kind, came_back_on::text from motherduck_account where row_id = ${back}`)[0],
      ...(await sql`select reason from motherduck_account_change where row_id = 'change-2'`)[0] })
    const [{ updated_at }] = await sql`select updated_at from motherduck_account where row_id = ${back}`
    const saved = await asha.post<{ updated_at: string; answered: unknown[] }>(path, { outside_kind: 'Resigned', updated_at: (updated_at as Date).toISOString() })
    expect(await now()).toEqual({ outside_kind: 'Resigned', came_back_on: null, reason: 'Left' })
    const undo = { undo: { answered: saved.answered }, updated_at: saved.updated_at }
    expect((await send(await createUser({ email: 'bram@example.test', roles: [] }), 'POST', path, undo)).status).toBe(403)
    expect((await send(asha, 'POST', path, undo)).status).toBe(200)
    expect(await now()).toEqual({ outside_kind: null, came_back_on: '2026-12-30', reason: null })
  })

  test('reads nothing of people beyond the names and lines the page gives', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const priya = await makePerson({ full_name: 'Priya Raman', email: 'priya.raman@example.test' })
    await account('priya', { person: priya })
    await account('priyaraman')
    await allow(admin, { person: asha.user }, LINK)

    expect(await status(asha, '/api/table/Person')).toBe(403)
    expect(await status(asha, `/api/table/Person/${priya}`)).toBe(403)
    expect(await status(asha, '/api/table/Person:meta')).toBe(403)
    expect(await post(asha, '/api/access_log', { table: 'Person', method: 'csv' })).toBe(403)
    expect(await post(asha, '/api/save_row', { table: 'Person', row: { full_name: 'Made Up', email: 'made.up@example.test', enabled: true } })).toBe(403)
    // What she may read of the account names the person, and carries no column of the person's own record.
    const row = await asha.get<Record<string, unknown>>(`${ACCOUNT}/md-priya`)
    expect(row.person).toBe(priya)
    expect(JSON.stringify(row)).not.toContain('priya.raman@example.test')
    expect(JSON.stringify(await asha.get('/api/motherduck_accounts/linking'))).not.toContain('priya.raman@example.test')
    expect((await searchHits(asha, 'priya.raman')).filter((hit) => hit.table === 'Person')).toEqual([])
    const hers = await connectAgent(await issueToken(asha))
    const listed = (await hers.ok<{ tables: { name: string }[] }>('list_tables')).tables.map((t) => t.name)
    expect(listed).toContain('MotherDuck Account')
    expect(listed).not.toContain('Person')
    expect((await hers.call('query_rows', { table: 'Person' })).isError).toBe(true)
    expect((await hers.call('get_row', { table: 'Person', row_id: priya })).isError).toBe(true)
  })

  test('is refused every other management page and request, and the refusal names the job that would open it', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const other = await createUser({ email: 'bram@example.test', roles: [] })
    await allow(admin, { person: asha.user }, LINK)
    const job = await failedJob()

    const health = await asha.fetch('/api/instance-health')
    expect(health.status).toBe(403)
    expect(await said(health)).toContain('This needs the job Watch Health And Jobs in the Admin')
    expect(await post(asha, '/api/retry_job', { row_id: job })).toBe(403)
    expect(await status(asha, '/api/table/Background%20Job')).toBe(403)
    expect(await status(asha, '/api/table/Scheduled%20Job')).toBe(403)
    for (const [path, body] of [
      ['/api/enqueue_job', { method: 'sync_motherduck_accounts' }],
      ['/api/install_app', { name: 'claims' }],
      ['/api/leaver_sign_in/refresh', {}],
      ['/api/set_password', { user: other.user, password: 'Made-Up-Password-1772!' }],
    ] as const) expect(await post(asha, path, body), path).toBe(403)
    for (const path of ['/api/app_rights/apps', '/api/app_rights/app/admin', '/api/leaver_sign_in/status', `/api/people/${asha.user}/scope`])
      expect(await status(asha, path), path).toBe(403)
  })

  test('an assistant can still change a Table while someone holds a job of the Admin', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await allow(admin, { person: asha.user }, LINK)
    const assistant = await connectAgent(await issueToken(admin))
    // Changing a Table rebuilds what the Admin's jobs give, which an assistant may not write itself.
    const made = await assistant.call('create_table', { table: 'Made Up Shelf', columns: [{ name: 'title', label: 'Title', type: 'Data' }] })
    expect(made.isError, JSON.stringify(made.content)).toBeFalsy()
    for (const table of ['Permission', 'Role']) expect((await assistant.call('create_row', { table, values: { row_id: 'Made Up Role', ref_table: 'Person', role: 'All', operation: 'read' } })).isError, table).toBe(true)
    expect(await status(asha, ACCOUNT)).toBe(200)
  })

  test('cannot widen their own access with it', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    const manager = await createUser({ email: 'manager@example.test', roles: ['System Manager'] })
    await allow(admin, { person: asha.user }, LINK)
    const before = (await asha.get<{ roles: string[] }>('/api/whoami')).roles

    // Giving, to herself or anyone, is a System Manager's.
    expect(await post(asha, '/api/app_rights/allow', { person: asha.user, app: 'admin', duty: WATCH })).toBe(403)
    expect(await post(asha, '/api/app_rights/give', { person: asha.user, app: 'admin' })).toBe(403)
    // The Tables that decide access stay closed, by the plain API and by a connected assistant.
    expect(await post(asha, '/api/save_row', { table: 'Role', row: { row_id: 'Made Up Role' } })).toBe(403)
    expect(await post(asha, '/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'All', operation: 'read' } })).toBe(403)
    expect(await post(asha, '/api/save_row', { table: 'Person', row: { row_id: asha.user, roles: [{ role: 'System Manager' }] } })).toBe(403)
    expect(await post(asha, '/api/save_row', { table: 'System Settings', row: { everyone_roles: 'System Manager' } })).toBe(403)
    const hers = await connectAgent(await issueToken(asha))
    expect((await hers.call('create_row', { table: 'Has Role', values: { parent: asha.user, parenttype: 'Person', parentfield: 'roles', role: 'System Manager' } })).isError).toBe(true)
    // The role her job is compiled into gives nothing to someone who ticks it by hand.
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await sql`insert into has_role (row_id, parent, parenttype, parentfield, role) values (${randomUUID()}, ${bram.user}, 'Person', 'roles', ${`admin:${LINK}`})`
    expect(await status(bram, '/api/motherduck_accounts/linking')).toBe(403)
    expect(await status(bram, ACCOUNT)).toBe(403)

    // Linking an account to herself, or to a System Manager, is the job; it gives her nothing.
    const mine = await account('asha_md')
    const theirs = await account('manager_md')
    expect((await link(asha, mine, { person: asha.user })).status).toBe(200)
    expect((await link(asha, theirs, { person: manager.user })).status).toBe(200)
    const after = await asha.get<{ roles: string[]; capabilities: { manage: boolean; tables: string[] } }>('/api/whoami')
    expect(after.roles).toEqual(before)
    expect(after.capabilities.manage).toBe(false)
    expect(after.capabilities.tables).not.toContain('Person')
    expect(await status(asha, '/api/instance-health')).toBe(403)
    expect(await status(asha, '/api/table/Person')).toBe(403)
  })

  test('holds it through a role, and only until its last day', async ({ admin, createUser }) => {
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Data Team' } })
    const asha = await createUser({ email: 'asha@example.test', roles: ['Data Team'] })
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await allow(admin, { role: 'Data Team' }, LINK, { ends_on: '2099-01-31' })
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(200)
    expect(await status(bram, '/api/motherduck_accounts/linking')).toBe(403)
    await sql`update featherbase.app_grant set ends_on = current_date - 1 where holder = 'Data Team'`
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(403)
    expect(await status(asha, ACCOUNT)).toBe(403)
  })
})

describe('someone who holds only Watch Health And Jobs', () => {
  test('reads health and the jobs and runs a failed job again, and changes nothing else', async ({ admin, createUser }) => {
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    const job = await failedJob()
    expect(await status(bram, '/api/instance-health')).toBe(403)
    await allow(admin, { person: bram.user }, WATCH)

    expect(await status(bram, '/api/instance-health')).toBe(200)
    expect(await status(bram, '/api/table/Background%20Job')).toBe(200)
    expect(await status(bram, '/api/table/Scheduled%20Job')).toBe(200)
    // The queue as the page lists it, and what says whether a run is still alive (#1978).
    const queue = `/api/table/Background%20Job?order_by=${encodeURIComponent('updated_at desc')}&fields=${encodeURIComponent(JSON.stringify(['row_id', 'method', 'error', 'heartbeat_at', 'due_at']))}`
    const listed = (await bram.get<{ data: Record<string, unknown>[] }>(queue)).data.find((each) => each.row_id === job)
    expect(listed).toEqual(expect.objectContaining({ method: 'ping_job', error: 'made-up failure', heartbeat_at: null, due_at: null }))
    expect(await post(bram, '/api/retry_job', { row_id: job })).toBe(200)
    expect((await sql`select job_status from background_job where row_id = ${job}`)[0].job_status).toBe('queued')

    // Starting a job, or switching one off, is not watching.
    expect(await post(bram, '/api/enqueue_job', { method: 'sync_motherduck_accounts' })).toBe(403)
    const [scheduled] = await sql`select row_id, method, cadence, enabled, updated_at from scheduled_job order by row_id limit 1`
    expect(await post(bram, '/api/save_row', { table: 'Scheduled Job', row: { row_id: scheduled.row_id, method: scheduled.method, cadence: scheduled.cadence, enabled: !scheduled.enabled, updated_at: (scheduled.updated_at as Date).toISOString() } })).toBe(403)
    expect((await sql`select enabled from scheduled_job where row_id = ${scheduled.row_id}`)[0].enabled).toBe(scheduled.enabled)
    // The other job's page stays closed, and says which job opens it.
    const linking = await bram.fetch('/api/motherduck_accounts/linking')
    expect(linking.status).toBe(403)
    expect(await said(linking)).toContain('This needs the job Link MotherDuck Accounts in the Admin')
    expect(await status(bram, ACCOUNT)).toBe(403)
  })

  test("does not read what a job was handed: a job's payload can carry a copy of any record", async ({ admin, createUser }) => {
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await allow(admin, { person: bram.user }, WATCH)
    const job = await failedJob()
    await sql`update background_job set payload = ${sql.json({ row: { salary: 'made-up-secret-figure' } })} where row_id = ${job}`
    const read = async (path: string) => { const answer = await bram.fetch(path); return `${answer.status} ${await answer.text()}` }
    const table = '/api/table/Background%20Job'
    for (const path of [table, `${table}/${job}`, `${table}?fields=${encodeURIComponent('["row_id","payload"]')}`,
      `${table}?filters=${encodeURIComponent('[["payload","like","%made-up-secret%"]]')}`, `${table}?order_by=${encodeURIComponent('payload asc')}`]) {
      const answer = await read(path)
      expect(answer, path).not.toContain('made-up-secret-figure')
      // A filter on what she cannot read must not say which rows match it.
      if (path.includes('filters')) expect(answer, path).not.toContain(job)
    }
    expect(await read(`${table}/${job}`)).toContain('made-up failure')
    expect(JSON.stringify(await (await connectAgent(await issueToken(bram))).call('get_row', { table: 'Background Job', row_id: job }))).not.toContain('made-up-secret-figure')
    expect(await (await admin.fetch(`${table}/${job}`)).text()).toContain('made-up-secret-figure')
  })
})

describe('no road round a job (review, round two)', () => {
  test('a linker cannot retire an account, bring one back, or change another column by a bulk change, an import, a rename or an undo', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await allow(admin, { person: asha.user }, LINK)
    const row = await account('priya')
    const gone = await account('retired_one', { retired_at: new Date(), retired_by: 'Administrator', retired_reason: 'Left' })
    // The platform drops a hand edit of a column it writes itself, from anybody. Here those columns are opened to
    // hand edits, so each road is tried for real: only the job's own limit can stop it.
    await sql`update column_def set read_only = false where parent = 'MotherDuck Account' and column_name in ('username', 'account_status', 'full_name')`
    invalidateMeta('MotherDuck Account')
    const before = await stored(row)
    const table = '/api/table/MotherDuck%20Account'
    const tried: [string, string, unknown][] = [
      ['retire', `${table}/${row}:retire`, { reason: 'Made up' }],
      ['bring back', `${table}/${gone}:reactivate`, {}],
      ['rename', `${table}/${row}:rename`, { new_name: 'md-renamed' }],
      ['bulk edit of another column', `${table}:bulk-edit`, { rows: [row], values: { username: 'changed', account_status: 'Suspended' } }],
      ['bulk delete', `${table}:bulk-delete`, { rows: [row] }],
      ['import', `${table}:import`, { rows: [{ row_id: row, username: 'changed' }, { username: 'made_up_new' }] }],
      ['purge', `${table}:purge`, {}],
      ['submit', `${table}/${row}:submit`, {}],
    ]
    for (const [what, path, body] of tried) {
      const answer = await send(asha, 'POST', path, body)
      expect(answer.status, `${what}: ${await answer.text()}`).toBeGreaterThanOrEqual(400)
    }
    expect(await stored(row)).toEqual(before)
    expect((await sql`select retired_at from motherduck_account where row_id = ${gone}`)[0].retired_at).not.toBeNull()
    expect(Number((await sql`select count(*)::int as n from motherduck_account`)[0].n)).toBe(2)
    // A connected assistant has the same limits.
    const hers = await connectAgent(await issueToken(asha))
    expect((await hers.call('update_row', { table: 'MotherDuck Account', row_id: row, values: { username: 'changed' } })).isError).toBe(true)
    expect((await hers.call('delete_row', { table: 'MotherDuck Account', row_id: row })).isError).toBe(true)
    expect(await stored(row)).toEqual(before)
  })

  test("an installed app's role named like an Admin job is no job, and gives none of its rights", async ({ admin, createUser }) => {
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await allow(admin, { person: asha.user }, WATCH)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Store Team' } })
    await sql`insert into has_role (row_id, parent, parenttype, parentfield, role) values (${randomUUID()}, ${bram.user}, 'Person', 'roles', 'Store Team')`
    // As an installed, running app that declares the role and a binding of it would leave the database.
    const named = `admin:${WATCH}`
    const { discoverPackages, parseManifest } = await import('../src/runtime-packages')
    const { loadInstalledApps } = await import('../src/apps')
    expect(await discoverPackages([resolve('../..', 'test-apps/lending')])).toEqual([])
    await admin.post('/api/install_app', { name: 'lending' })
    await loadInstalledApps()
    await sql`update installed_app set manifest = manifest || ${sql.json({ roles: [named, 'Plain Helper'], orgChartRoles: [named] })},
      roles = ${sql.json([named, 'Plain Helper'])} where name = 'lending'`
    for (const app_role of [named, 'Plain Helper'])
      await sql`insert into app_role_binding ${sql({ row_id: randomUUID(), app: 'lending', app_role, bound_role: 'Store Team' })}`
    const me = await bram.get<{ roles: string[]; capabilities: { duties: Record<string, string[]> } }>('/api/whoami')
    // The binding itself works: the plainly named role of the same app is held.
    expect(me.roles).toContain('Plain Helper')
    expect(me.roles).not.toContain(named)
    expect(me.capabilities.duties).toEqual({})
    expect(await status(bram, '/api/instance-health')).toBe(403)
    expect(await status(bram, '/api/table/Background%20Job')).toBe(403)
    // An app may not declare such a role in the first place.
    expect(() => parseManifest({ manifestVersion: 1, platformVersion: '2026-10', name: 'lookalike', title: 'Lookalike', entryTable: 'lookalike.thing', roles: [named], tables: [{ name: 'lookalike.thing', columns: [{ column_name: 'title', column_type: 'Data' }] }] }))
      .toThrow(/role/)
  })

  test('a grant ends with its role or its person, does not come back with the name, and a leftover can be removed', async ({ admin, createUser }) => {
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Data Team' } })
    await allow(admin, { role: 'Data Team' }, LINK)
    const gone = await createUser({ email: 'gone@example.test', roles: [] })
    await allow(admin, { person: gone.user }, WATCH)
    expect(Number((await sql`select count(*)::int as n from featherbase.app_grant`)[0].n)).toBe(2)

    expect((await send(admin, 'DELETE', '/api/table/Role/Data%20Team')).status).toBeLessThan(300)
    expect((await send(admin, 'DELETE', `/api/table/Person/${gone.user}`)).status).toBeLessThan(300)
    expect(await sql`select holder from featherbase.app_grant`).toEqual([])
    // The same name made again starts with nothing.
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Data Team' } })
    const asha = await createUser({ email: 'asha@example.test', roles: ['Data Team'] })
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(403)

    // A leftover from before (a row whose role is gone) opens nothing, is listed, and can be removed on the page.
    await sql`insert into featherbase.app_grant ${sql({ holder_kind: 'role', holder: 'Old Team', app: 'admin', kind: 'duty', thing: LINK, given_by: 'Administrator' })}`
    await sql`insert into has_role (row_id, parent, parenttype, parentfield, role) values (${randomUUID()}, ${asha.user}, 'Person', 'roles', 'Old Team')`
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(403)
    const listed = await admin.get<{ holders: { holder: string; name: string }[] }>('/api/app_rights/app/admin')
    expect(listed.holders.map((h) => h.holder)).toEqual(['Old Team'])
    expect(await post(admin, '/api/app_rights/disallow', { role: 'Old Team', app: 'admin', duty: LINK })).toBe(200)
    expect(await sql`select holder from featherbase.app_grant`).toEqual([])
  })

  test('a site-made Table that stops being givable loses the rights its jobs gave at once', async ({ admin, createUser }) => {
    const { makeTable } = await import('./fixtures')
    await makeTable(admin, { name: 'Made Up Notes', columns: ['title'] })
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await allow(admin, { person: asha.user }, 'view:Made Up Notes')
    expect(await status(asha, '/api/table/Made%20Up%20Notes')).toBe(200)
    // The Table is archived: it is no longer one a job can be given on.
    expect((await send(admin, 'POST', '/api/table_def/Made%20Up%20Notes/archive', {})).status).toBeLessThan(300)
    expect((await admin.get<{ duties: { key: string }[] }>('/api/app_rights/app/admin')).duties.map((d) => d.key)).not.toContain('view:Made Up Notes')
    expect((await asha.get<{ roles: string[] }>('/api/whoami')).roles).not.toContain('admin:view:Made Up Notes')
    expect(await sql`select 1 from permission where role = 'admin:view:Made Up Notes'`).toEqual([])
    // Brought back, it does not come back by itself to someone who was given it before.
    expect((await send(admin, 'POST', '/api/table_def/Made%20Up%20Notes/unarchive', {})).status).toBeLessThan(300)
    expect(await status(asha, '/api/table/Made%20Up%20Notes')).toBe(403)
  })

  test('a renamed role keeps what it was given, and its old name gives nothing to a new role (review, round two)', async ({ admin, createUser }) => {
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Data Team' } })
    await allow(admin, { role: 'Data Team' }, LINK)
    const asha = await createUser({ email: 'asha@example.test', roles: ['Data Team'] })
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(200)
    expect((await send(admin, 'POST', '/api/table/Role/Data%20Team:rename', { new_name: 'Data Group' })).status).toBeLessThan(300)
    expect(await sql`select holder from featherbase.app_grant`).toEqual([{ holder: 'Data Group' }])
    expect(await status(asha, '/api/motherduck_accounts/linking')).toBe(200)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Data Team' } })
    const bram = await createUser({ email: 'bram@example.test', roles: ['Data Team'] })
    expect(await status(bram, '/api/motherduck_accounts/linking')).toBe(403)
  })

  test('a Table deleted by another road ends its jobs too: made again, it gives nothing by itself (review, round two)', async ({ admin, createUser }) => {
    const { makeTable } = await import('./fixtures')
    const { deleteTable } = await import('../src/table-engine')
    await makeTable(admin, { name: 'Made Up Notes', columns: ['title'] })
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    await allow(admin, { person: asha.user }, 'view:Made Up Notes')
    // As deleting the Tables an import made does: the engine, not the Table's own address.
    await deleteTable('Made Up Notes')
    expect(await sql`select thing from featherbase.app_grant`).toEqual([])
    await makeTable(admin, { name: 'Made Up Notes', columns: ['title'] })
    expect(await status(asha, '/api/table/Made%20Up%20Notes')).toBe(403)
  })

  test('the health job does not count the check kept for System Managers, so its result tells a watcher nothing more (review, round two)', async ({ admin }) => {
    const { enqueue, drainJobs } = await import('../src/jobs')
    const { HEALTH_CHECK_JOB } = await import('../src/instance-health')
    /** What the job says once these checks have changed since it last looked: a check with no history is a change. */
    const says = async (changed: string[]) => {
      await sql`delete from health_check_event where check_key in ${sql(changed)}`
      await sql`delete from background_job`
      await enqueue(HEALTH_CHECK_JOB, {}, { trigger: 'manual' })
      await sql`update background_job set run_at = now() where job_status = 'queued'`
      await drainJobs()
      return (await sql`select result from job_execution where method = ${HEALTH_CHECK_JOB} order by started_at desc limit 1`)[0].result
    }
    // Settle first: the prepared test database may be over an hour old, and then the job itself is overdue until it has run.
    await says(['administrator-password'])
    await says(['administrator-password'])
    const full = await admin.get<{ checks: { key: string; ok: boolean }[] }>('/api/instance-health')
    const open = full.checks.filter((c) => c.key !== 'administrator-password')
    const failing = open.filter((c) => !c.ok).length
    const count = failing ? `${failing} of ${open.length} checks fail` : `all ${open.length} checks pass`
    expect(await says([open[0]!.key, 'administrator-password'])).toBe(`${count}; 1 change recorded`)
    // Since #1978 the job speaks only when something changed, so speaking at all would tell a watcher of the kept one.
    expect(await says(['administrator-password'])).toBeNull()
    expect(await sql`select 1 from health_check_event where check_key = 'administrator-password'`).toHaveLength(1)
  })

  test('a watcher is not told whether the Administrator still has the default password', async ({ admin, createUser }) => {
    const bram = await createUser({ email: 'bram@example.test', roles: [] })
    await allow(admin, { person: bram.user }, WATCH)
    type Health = { checks: { key: string; ok: boolean; message: string; fix: string | null; reserved?: boolean; history: unknown[] }[]; failing: number; worst: string | null }
    const full = await admin.get<Health>('/api/instance-health')
    const real = full.checks.find((c) => c.key === 'administrator-password')!
    expect(real.reserved).toBeUndefined()
    const seen = await bram.get<Health>('/api/instance-health')
    const kept = seen.checks.find((c) => c.key === 'administrator-password')!
    expect(kept).toMatchObject({ reserved: true, message: 'Only a System Manager is told the result of this check.', fix: null, history: [] })
    expect(JSON.stringify(seen)).not.toContain(real.message)
    // Nor by the totals: they count only what the watcher is shown.
    expect(seen.failing).toBe(full.checks.filter((c) => c.key !== 'administrator-password' && (c as { state?: string }).state === 'fault').length)
  })
})

describe('what is never a job', () => {
  const duty = (more: Record<string, unknown>) => [{ ...ADMIN_DUTIES[0], key: 'made_up', name: 'Made Up', pages: [], records: {}, columns: {}, routes: [], ...more }] as typeof ADMIN_DUTIES
  const refused = (more: Record<string, unknown>) => { try { checkAdminDuties(duty(more)) } catch (error) { return (error as Error).message } return null }
  test("the Admin's own jobs name none of it", () => {
    expect(() => checkAdminDuties(ADMIN_DUTIES)).not.toThrow()
  })
  test('a job that names one is refused in words', () => {
    expect(refused({ records: { Role: { view: 'all' } } })).toBe('The job Made Up names the Table Role, which is never given by a job: it decides who can do what')
    expect(refused({ records: { 'Access Token': { view: 'all' } } })).toBe('The job Made Up names the Table Access Token, which is never given by a job: it decides who can do what')
    expect(refused({ records: { 'System Settings': { view: 'all', edit: 'all' } } })).toBe('The job Made Up names the Table System Settings, which is never given by a job: it decides who can do what')
    expect(refused({ pages: ['apps'] })).toBe('The job Made Up names the page apps, which is never given by a job: it stays with System Managers')
    expect(refused({ pages: ['access'] })).toBe('The job Made Up names the page access, which is never given by a job: it stays with System Managers')
    expect(refused({ routes: ['POST /api/install_app'] })).toBe('The job Made Up names the request POST /api/install_app, which is never given by a job: only the requests a job is built for are')
  })
  test('it cannot be given by name either', async ({ admin, createUser }) => {
    const asha = await createUser({ email: 'asha@example.test', roles: [] })
    for (const name of ['view:Role', 'change:Person', 'change:System Settings', 'view:Access Token', 'manage_everything'])
      expect(await post(admin, '/api/app_rights/allow', { person: asha.user, app: 'admin', duty: name }), name).toBe(417)
  })
})

describe('a job, and a column worked out from another Table (#2001)', () => {
  test('a Lookup or a Count shows what the jobs held on the other Table show, and nothing without one', async ({ admin, createUser }) => {
    const { makeTable } = await import('./fixtures')
    await makeTable(admin, { name: 'Made Up Client', id_pattern: 'prompt', columns: ['city'] })
    const columns = [{ column_name: 'client', column_type: 'Reference', reference_table: 'Made Up Client' }, { column_name: 'client_city', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'city' }]
    await makeTable(admin, { name: 'Made Up Project', id_pattern: 'prompt', columns })
    await makeTable(admin, { name: 'Made Up Task', columns: [{ column_name: 'project', column_type: 'Reference', reference_table: 'Made Up Project' }] })
    await admin.put('/api/table_def/Made%20Up%20Project', { columns: [...columns, { column_name: 'tasks', column_type: 'Count', count_table: 'Made Up Task', count_reference: 'project' }] })
    await admin.post('/api/table/Made%20Up%20Client', { row_id: 'Acme', city: 'Kochi' })
    await admin.post('/api/table/Made%20Up%20Project', { row_id: 'P-1', client: 'Acme' })
    await admin.post('/api/table/Made%20Up%20Task', { project: 'P-1' })

    const asha = await createUser({ roles: [] })
    const opened = async () => {
      const row = await asha.get<Record<string, unknown>>('/api/table/Made%20Up%20Project/P-1')
      return [row.client_city, row.tasks]
    }
    await allow(admin, { person: asha.user }, 'change:Made Up Project')
    expect(await opened()).toEqual([null, null])
    await allow(admin, { person: asha.user }, 'view:Made Up Client')
    expect(await opened()).toEqual(['Kochi', null])
    await allow(admin, { person: asha.user }, 'view:Made Up Task')
    expect(await opened()).toEqual(['Kochi', 1])
  })
})
