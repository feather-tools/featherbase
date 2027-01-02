// #2013: what a person may do is asked of the database once in a request, and never answered from another person's, an
// earlier request's, or what the request read before it changed a right itself.
import { AsyncLocalStorage } from 'node:async_hooks'
import { tracingChannel } from 'node:diagnostics_channel'
import postgres from 'postgres'
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { committedTest } from './pg-test-shared'
import { QueryCount, countingQueries } from '../src/query-count'
import { createUserWithRole, expectRefused, grantRole, makePerson, makeTable, patchDoc } from './fixtures'
import { config } from '../src/config'
import { sql, withTransaction } from '../src/db'
import { allowDuty } from '../src/app-rights'
import { clearControllers, registerController } from '../src/controllers'
import { saveDoc } from '../src/document'
import { tableAccessPolicy } from '../src/mandatory-access'
import { getRoles, getScopeMap, hasPermission } from '../src/permissions'
import { RIGHTS_TABLES, askRightsAgain, mayChangeRights, mayWaitForLock, rememberingRights, rightsOnce } from '../src/rights-once'
import { runViewingAs } from '../src/view-as-context'

const ROLES = /join featherbase\.has_role h on h\.parent/
const PERMISSIONS = /from featherbase\.permission p left join/

/** How many times a call reads who holds which role, and what those roles may do. */
async function rightsReadBy(call: () => Promise<unknown>): Promise<{ roles: number; permissions: number }> {
  const asked: string[] = []
  await countingQueries(new QueryCount((text) => asked.push(text)), async () => { await call() })
  const times = (what: RegExp) => asked.filter((text) => what.test(text)).length
  return { roles: times(ROLES), permissions: times(PERMISSIONS) }
}

async function notes(admin: TestClient, createUser: Parameters<typeof createUserWithRole>[1]) {
  const table = await makeTable(admin, { name: 'Ro Note', title_column: 'title', columns: ['title'] })
  const clerk = await createUserWithRole(admin, createUser, { role: 'Ro Clerk', table: table.name, can_read: true, can_write: true })
  const { row_id, updated_at } = await admin.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: table.name, row: { title: 'First' } })
  return { table, clerk, row: `${table.url}/${row_id}`, updated_at }
}

describe('one request', () => {
  test('a list and one row read the roles and the permissions once; a save, once before its lock and once after', async ({ admin, createUser }) => {
    const { table, clerk, row, updated_at } = await notes(admin, createUser)
    const once = { roles: 1, permissions: 1 }
    expect(await rightsReadBy(() => clerk.get(table.url))).toEqual(once)
    expect(await rightsReadBy(() => clerk.get(row))).toEqual(once)
    expect(await rightsReadBy(() => patchDoc(clerk, row, { title: 'Second', updated_at }))).toEqual({ roles: 2, permissions: 2 })
  })

  test('a role given between two requests counts on the next, and so does one taken away', async ({ admin, createUser }) => {
    const { table } = await notes(admin, createUser)
    await grantRole(admin, { table: table.name, role: 'Ro Reader', can_read: true })
    const person = await createUser({ roles: [] })
    const give = async (roles: string[]) => {
      const url = `/api/table/Person/${person.user}`
      const { updated_at } = await admin.get<{ updated_at: string }>(url)
      await patchDoc(admin, url, { roles: roles.map((role) => ({ role })), updated_at })
    }
    const list = () => person.get<{ data: unknown[] }>(table.url)
    await expect(list()).rejects.toMatchObject({ status: 403 })
    await give(['Ro Reader'])
    expect((await list()).data).toHaveLength(1)
    await give([])
    await expect(list()).rejects.toMatchObject({ status: 403 })
  })
})

// What no route shows by itself, asked of the same scope a request runs in.
describe('inside one request', () => {
  /** A role that may read a Table, and someone who doesn't hold it. */
  async function outsider(admin: TestClient) {
    const table = await makeTable(admin, { name: 'Ro Ledger', columns: ['title'] })
    await grantRole(admin, { table: table.name, role: 'Ro Keeper', can_read: true })
    const person = await makePerson({ full_name: 'Ro Outsider' })
    const mayRead = () => hasPermission(person, table.name, 'read')
    const give = () => sql`insert into has_role ${sql({ row_id: `ro_${person}`, created_by: 'Administrator', updated_by: 'Administrator', parent: person, parenttype: 'Person', parentfield: 'roles', role: 'Ro Keeper' })}`
    return { table, person, mayRead, give }
  }

  test('a save that gives a role counts at once', async ({ admin }) => {
    const { person, mayRead } = await outsider(admin)
    await rememberingRights(async () => {
      expect(await mayRead()).toBe(false)
      const [{ updated_at }] = await sql`select updated_at from person where row_id = ${person}`
      await saveDoc('Person', { row_id: person, roles: [{ role: 'Ro Keeper' }], updated_at }, 'Administrator', 'update')
      expect(await mayRead()).toBe(true)
    })
  })

  test('so does plain SQL, and a role whose giving was rolled back is not held', async ({ admin }) => {
    const { mayRead, give } = await outsider(admin)
    await rememberingRights(async () => {
      expect(await mayRead()).toBe(false)
      await expect(withTransaction(async () => {
        await give()
        expect(await mayRead()).toBe(true)
        throw new Error('refused after all')
      })).rejects.toThrow('refused after all')
      expect(await mayRead()).toBe(false)
      await give()
      expect(await mayRead()).toBe(true)
    })
  })

  test('an Admin job given (#1772) counts at once, and so does taking it away in plain SQL', async ({ admin, createUser }) => {
    const { user } = await createUser({ roles: [] }) as TestClient & { user: string }
    const holds = async () => (await getRoles(user)).includes('admin:watch_health_and_jobs')
    await rememberingRights(async () => {
      expect(await holds()).toBe(false)
      await allowDuty('Administrator', { person: user, app: 'admin', duty: 'watch_health_and_jobs' })
      expect(await holds()).toBe(true)
    })
    await rememberingRights(async () => {
      expect(await holds()).toBe(true)
      await sql`delete from featherbase.app_grant where holder = ${user}`
      expect(await holds()).toBe(false)
    })
  })

  test('a permission taken from a role counts at once', async ({ admin }) => {
    const { table, mayRead, give } = await outsider(admin)
    await give()
    await rememberingRights(async () => {
      expect(await mayRead()).toBe(true)
      await sql`delete from permission where ref_table = ${table.name}`
      expect(await mayRead()).toBe(false)
    })
  })

  test('each person is answered for themself, and still is while someone views or acts as them', async ({ admin }) => {
    const { table, person: tester, mayRead, give } = await outsider(admin)
    await give()
    const person = await makePerson({ full_name: 'Ro Viewed' })
    await rememberingRights(async () => {
      expect(await mayRead()).toBe(true)
      expect(await hasPermission(person, table.name, 'read')).toBe(false)
      for (const as of [{ tester, person, name: 'Ro Viewed' }, { tester, person, name: 'Ro Viewed', acting: true, session: 'ro' }])
        await runViewingAs(as, async () => {
          expect(await getRoles(person)).not.toContain('Ro Keeper')
          expect(await hasPermission(person, table.name, 'read')).toBe(false)
        })
      expect(await getRoles(tester)).toContain('Ro Keeper')
    })
  })

  test("each person's data scopes are their own", async ({ admin }) => {
    const { table, person: scoped } = await outsider(admin)
    const open = await makePerson({ full_name: 'Ro Open' })
    await saveDoc('Data Scope', { person: scoped, allow_table: table.name, for_value: 'A' }, 'Administrator', 'insert')
    await rememberingRights(async () => {
      expect([...await getScopeMap(scoped)]).toEqual([[table.name, new Set(['A'])]])
      expect([...await getScopeMap(open)]).toEqual([])
    })
  })

  test("each Table's access policy is its own", async ({ admin }) => {
    const { table: open } = await outsider(admin)
    const kept = await makeTable(admin, { name: 'Ro Private', access_policy: { version: 1, roles: ['Ro Keeper'] }, columns: ['title'] })
    await rememberingRights(async () => {
      expect(await tableAccessPolicy(kept.name)).toMatchObject({ roles: ['Ro Keeper'] })
      expect(await tableAccessPolicy(open.name)).toBeUndefined()
    })
  })

  test('a call made inside another asks for itself, and what it changes counts in the outer one', async ({ admin }) => {
    const { person, mayRead, give } = await outsider(admin)
    await rememberingRights(async () => {
      expect(await mayRead()).toBe(false)
      expect(await rightsReadBy(() => getRoles(person))).toMatchObject({ roles: 0 })
      expect(await rightsReadBy(() => rememberingRights(() => getRoles(person)))).toMatchObject({ roles: 1 })
      await rememberingRights(async () => { await give() })
      expect(await mayRead()).toBe(true)
    })
  })

  test('a question that failed is asked again, and so is every one after askRightsAgain', async () => {
    let reads = 0
    const read = async () => { if (++reads === 1) throw new Error('lost connection'); return reads }
    await rememberingRights(async () => {
      await expect(rightsOnce('k', read)).rejects.toThrow('lost connection')
      expect(await rightsOnce('k', read)).toBe(2)
      expect(await rightsOnce('k', read)).toBe(2)
      askRightsAgain()
      expect(await rightsOnce('k', read)).toBe(3)
    })
  })

  test('what a request left running asks again once the request is over', async ({ admin }) => {
    const { mayRead } = await outsider(admin)
    let over = () => {}
    const ended = new Promise<void>((resolve) => { over = resolve })
    let left: Promise<{ roles: number }> | undefined
    await rememberingRights(async () => {
      await mayRead()
      left = ended.then(() => rightsReadBy(mayRead))
    })
    over()
    expect(await left).toMatchObject({ roles: 1 })
  })
})

/** Runs `call`; the person's roles are gone once its first statement that `at` matches is done. */
async function losingRolesAt(at: RegExp, person: string, call: () => Promise<unknown>): Promise<void> {
  const asSomeoneElse = AsyncLocalStorage.snapshot()
  let taken = 0
  const channel = tracingChannel<{ query: string | null }, { query: string | null }>('postgres:query')
  const watch = {
    start: ({ query }: { query: string | null }) => {
      if (taken || !at.test(query ?? '')) return
      taken++
      // Behind that statement on the test's one connection, and ahead of whatever the call asks next.
      queueMicrotask(() => asSomeoneElse(() => { void sql`delete from has_role where parent = ${person}`.execute() }))
    },
    end() {}, asyncStart() {}, asyncEnd() {}, error() {},
  }
  channel.subscribe(watch)
  try { await call() } finally { channel.unsubscribe(watch) }
  expect(taken).toBe(1)
}

// While a call waits for a lock, someone else may take a right away. What is checked after the wait sees that.
describe('access taken away while a call waits for a lock', () => {
  const ROW = /"ro_slip"[\s\S]* for update/
  const post = (suffix: string, body: unknown) => (clerk: TestClient, row: string) => clerk.post(`${row}:${suffix}`, body)
  test.for<[string, RegExp, (clerk: TestClient, row: string, updated_at: string, other: string) => Promise<unknown>]>([
    ['a save', ROW, (clerk, row, updated_at) => patchDoc(clerk, row, { title: 'Changed', updated_at })],
    ['a submit', ROW, post('submit', {})],
    ['a delete', ROW, (clerk, row) => clerk.delete(row)],
    ['a retirement', ROW, post('retire', { reason: 'Not needed' })],
    ['a rename', ROW, post('rename', { new_name: 'slip-2' })],
    ['a workflow action', ROW, post('apply_workflow_action', { action: 'Send' })],
    ['a share', /pg_advisory_xact_lock\(hashtextextended/, (clerk, _row, _at, other) => clerk.post('/api/shares', { table: 'Ro Slip', row_id: 'slip-1', person: other, may: 'view' })],
  ])('%s is refused', async ([what, lock, call], { admin, createUser }) => {
    const slips = await makeTable(admin, { name: 'Ro Slip', title_column: 'title', id_pattern: 'prompt', is_submittable: what === 'a submit', columns: ['title'] })
    const clerk = await createUserWithRole(admin, createUser, { role: 'Ro Clerk', table: slips.name,
      can_read: true, can_write: true, can_create: true, can_delete: true, can_submit: true })
    if (what === 'a workflow action')
      await admin.post('/api/save_row', { table: 'Workflow', row: { row_id: 'Ro Flow', ref_table: slips.name, is_active: true,
        states: [{ state: 'Here', target_status: 'draft' }, { state: 'Sent', target_status: 'draft' }],
        transitions: [{ state: 'Here', action: 'Send', next_state: 'Sent', allowed: 'Ro Clerk' }] } })
    const { updated_at } = await admin.post<{ updated_at: string }>('/api/save_row', { table: slips.name, row: { row_id: 'slip-1', title: 'First' } })
    const other = await makePerson({ full_name: 'Ro Other' })
    await losingRolesAt(lock, clerk.user!, () => expectRefused(call(clerk, `${slips.url}/slip-1`, updated_at, other), 403))
    expect((await admin.get<{ data: { title: string }[] }>(`${slips.url}?fields=${encodeURIComponent('["row_id","title"]')}`)).data).toMatchObject([{ row_id: 'slip-1', title: 'First' }])
  })

  // The others imitate the wait on one connection. Here a second one holds the row, and the save really waits for it.
  committedTest('a save that waits for a row held by another connection is refused', async ({ admin, createUser }) => {
    const slips = await makeTable(admin, { name: 'Ro Slip', title_column: 'title', id_pattern: 'prompt', columns: ['title'] })
    const clerk = await createUserWithRole(admin, createUser, { role: 'Ro Clerk', table: slips.name, can_read: true, can_write: true })
    const { updated_at } = await admin.post<{ updated_at: string }>('/api/save_row', { table: slips.name, row: { row_id: 'slip-1', title: 'First' } })
    const holder = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
    const watcher = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
    const saveWaits = async () => {
      for (let n = 0; n < 500; n++) {
        const [{ waiting }] = await watcher`select count(*)::int as waiting from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and query ilike '%ro_slip%for update%'`
        if (waiting > 0) return
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      throw new Error('the save never waited for the row')
    }
    try {
      let saved: Promise<unknown> | undefined
      await holder.begin(async (tx) => {
        await tx`select 1 from featherbase.ro_slip where row_id = 'slip-1' for update`
        saved = patchDoc(clerk, `${slips.url}/slip-1`, { title: 'Changed', updated_at }).then(() => 200, (e: { status?: number }) => e.status)
        await saveWaits()
        await tx`delete from featherbase.has_role where parent = ${clerk.user!}`
      })
      expect(await saved).toBe(403)
      expect(await sql`select title from featherbase.ro_slip where row_id = 'slip-1'`).toMatchObject([{ title: 'First' }])
    } finally {
      await holder.end({ timeout: 5 })
      await watcher.end({ timeout: 5 })
    }
  }, 120_000)
})

// Its hooks may change what was read, so the roles are asked again for each row.
test('a role taken away partway through an import into a Table with a controller refuses the rows after it', async ({ admin, createUser }) => {
  const table = await makeTable(admin, { name: 'Ro Bulk', columns: ['title'] })
  const clerk = await createUserWithRole(admin, createUser, { role: 'Ro Clerk', table: table.name, can_read: true, can_create: true })
  const asSomeoneElse = AsyncLocalStorage.snapshot()
  registerController({ table: table.name, hooks: { after_insert: async ({ row }) => {
    if (row.title === 'Row 2') await asSomeoneElse(async () => { await sql`delete from has_role where parent = ${clerk.user}` })
  } } })
  try {
    await expectRefused(clerk.post(`${table.url}:import`, { rows: [1, 2, 3, 4].map((n) => ({ title: `Row ${n}` })) }), 403)
  } finally { clearControllers(table.name) }
})

// #1042: nothing an import into a Table someone made runs can change a right, so the whole run goes by what was read first.
test('an import into a Table without a controller reads the roles once, and a role taken away partway counts on the next call', async ({ admin, createUser }) => {
  const table = await makeTable(admin, { name: 'Ro Bulk', columns: ['title'] })
  const clerk = await createUserWithRole(admin, createUser, { role: 'Ro Clerk', table: table.name, can_read: true, can_create: true })
  const importRows = () => clerk.post<{ inserted: number }>(`${table.url}:import`, { rows: [1, 2, 3, 4].map((n) => ({ title: `Row ${n}` })) })
  const read = await rightsReadBy(() => losingRolesAt(/^\s*insert into "?featherbase"?\."?ro_bulk"?/i, clerk.user!,
    async () => { expect((await importRows()).inserted).toBe(4) }))
  expect(read.roles).toBe(1)
  await expectRefused(importRows(), 403)
})

// What is remembered is dropped only after a statement known to take a lock, so each way of taking one is named here.
describe('a statement that may wait for a lock', () => {
  test.each([
    ['select * from x for update', true],
    ['select * from x for no key update', true],
    ['select * from x for share', true],
    ['select * from x for key share', true],
    ['select * from x join y on true for update of x', true],
    ['select * from x for update skip locked', true],
    ['select * from x for update nowait', true],
    ['SELECT * FROM x FOR UPDATE', true],
    ['select * from x\n  for\n  no key\n  update', true],
    ['select pg_advisory_lock(1)', true],
    ['select pg_advisory_lock_shared(1)', true],
    ['select pg_advisory_xact_lock(1)', true],
    ['select pg_advisory_xact_lock_shared(1)', true],
    ['\n  lock table x in share mode', true],
    ['select pg_try_advisory_lock(1)', false],
    ['select pg_try_advisory_xact_lock(1)', false],
    ['select * from x', false],
  ])('%s: %s', (statement, may) => { expect(mayWaitForLock(statement)).toBe(may) })
})

// A right remembered past a change of it is a right someone should not have, so the change must be noticed however it
// is written, and whichever Table it is in.
describe('a statement that may change a right', () => {
  test.each([
    ['insert into featherbase.has_role ("row_id") values ($1)', true],
    ['update "featherbase"."person" set enabled = false', true],
    ['delete from only "permission" where row_id = $1', true],
    ['-- a note\n with gone as (delete from featherbase.data_scope returning 1) select * from gone', true],
    ['truncate featherbase.qc_visit, featherbase.has_role', true],
    ['alter table featherbase.qc_visit add column x text', true],
    ['do $$ begin perform 1; end $$', true],
    ['', true],
    ['insert into /* whoever asked */ featherbase.has_role values ($1)', true],
    ['update -- the grant\n featherbase.permission set operation = $1', true],
    ["select '--'; delete from featherbase.has_role", true],
    ['select * from featherbase.has_role for update', false],
    ['insert into featherbase.version (person, role) values ($1, $2)', false],
    ['update featherbase.person_credential set password_hash = $1', false],
    ['savepoint nested_1', false],
  ])('%s: %s', (statement, may) => { expect(mayChangeRights(statement)).toBe(may) })

  test('every Table the answers are read from is watched', async ({ admin, createUser }) => {
    const { table, clerk } = await notes(admin, createUser)
    const asked: string[] = []
    await countingQueries(new QueryCount((text) => asked.push(text)), async () => {
      await hasPermission(clerk.user!, table.name, 'read')
      await getScopeMap(clerk.user!)
    })
    // A function is not a Table: instance_today (#1772, until when something is given) reads single_value, watched above.
    const read = [...new Set(asked.flatMap((text) => [...text.matchAll(/featherbase\.(\w+)\b(?!\()/g)].map((found) => found[1]!)))]
    expect(read).toEqual(expect.arrayContaining(['has_role', 'permission', 'data_scope', 'table_def', 'app_grant', 'app_level_duty']))
    expect(read.filter((name) => !RIGHTS_TABLES.includes(name))).toEqual([])
  })

  test('no delete in another Table takes one of their rows with it', async () => {
    const cascades = await sql<{ parent: string; child: string }[]>`
      select p.relname as parent, c.relname as child from pg_constraint k
      join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
      where k.contype = 'f' and (k.confdeltype not in ('a', 'r') or k.confupdtype not in ('a', 'r'))`
    expect(cascades.filter(({ parent, child }) => RIGHTS_TABLES.includes(child) && !RIGHTS_TABLES.includes(parent))).toEqual([])
  })
})
