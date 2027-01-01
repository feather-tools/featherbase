// #2013: what a person may do is asked of the database once in a request, and never answered from another person's, an
// earlier request's, or what the request read before it changed a right itself.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { QueryCount, countingQueries } from '../src/query-count'
import { createUserWithRole, grantRole, makeTable, patchDoc } from './fixtures'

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
