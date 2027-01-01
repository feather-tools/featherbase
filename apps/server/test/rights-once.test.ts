// #2013: what a person may do is asked of the database once in a request, and never answered from another person's, an
// earlier request's, or what the request read before it changed a right itself.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { QueryCount, countingQueries } from '../src/query-count'
import { createUserWithRole, grantRole, makePerson, makeTable, patchDoc } from './fixtures'
import { sql, withTransaction } from '../src/db'
import { saveDoc } from '../src/document'
import { getRoles, getScopeMap, hasPermission } from '../src/permissions'
import { RIGHTS_TABLES, askRightsAgain, mayChangeRights, rememberingRights, rightsOnce } from '../src/rights-once'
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
  test('a list, one row and a save each read the roles and the permissions once', async ({ admin, createUser }) => {
    const { table, clerk, row, updated_at } = await notes(admin, createUser)
    const once = { roles: 1, permissions: 1 }
    expect(await rightsReadBy(() => clerk.get(table.url))).toEqual(once)
    expect(await rightsReadBy(() => clerk.get(row))).toEqual(once)
    expect(await rightsReadBy(() => patchDoc(clerk, row, { title: 'Second', updated_at }))).toEqual(once)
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

  test('a permission taken from a role counts at once', async ({ admin }) => {
    const { table, mayRead, give } = await outsider(admin)
    await give()
    await rememberingRights(async () => {
      expect(await mayRead()).toBe(true)
      await sql`delete from permission where ref_table = ${table.name}`
      expect(await mayRead()).toBe(false)
    })
  })

  test('each person is answered for themself, also while viewed or acted as', async ({ admin }) => {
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
    const read = [...new Set(asked.flatMap((text) => [...text.matchAll(/featherbase\.(\w+)/g)].map((found) => found[1]!)))]
    expect(read).toEqual(expect.arrayContaining(['has_role', 'permission', 'data_scope', 'table_def']))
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
