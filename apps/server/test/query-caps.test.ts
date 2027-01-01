// #1997: what the calls people make most ask of the database, held to today's numbers. A number may always go down:
// lower it here. Before raising one, read the list the failure prints: a line repeated once per row is the fault this
// file is for. Each call is made once first, because the first one also reads what the server then keeps.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { atMostQueries, createUserWithRole, grantRole, makePerson, makeTable, patchDoc } from './fixtures'

// A cap is the exact number of today, so a question asked once per row passes it with a few rows. More only makes the
// set-up slow, and a slow set-up fails on a busy machine.
const ROWS = 5
const LONG = 120_000
const held = async <T>(most: number, call: () => Promise<T>): Promise<T> => { await call(); return atMostQueries(most, call) }

describe('a Table whose rows name a person and a store, as someone who may read and change them', () => {
  async function visits(admin: TestClient, createUser: Parameters<typeof createUserWithRole>[1]) {
    const store = await makeTable(admin, { name: 'Qc Store', title_column: 'title', columns: ['title'] })
    const visit = await makeTable(admin, { name: 'Qc Visit', title_column: 'title', columns: ['title', 'minutes:Int',
      { column_name: 'visitor', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'store', column_type: 'Reference', reference_table: store.name }] })
    const clerk = await createUserWithRole(admin, createUser, { role: 'Qc Clerk', table: [store.name, visit.name], can_read: true, can_write: true, can_create: true })
    const add = async (table: string, row: Record<string, unknown>) => (await admin.post<{ row_id: string }>('/api/save_row', { table, row })).row_id
    let last = ''
    for (let n = 1; n <= ROWS; n++)
      last = await add(visit.name, { title: `Visit ${n}`, minutes: n, store: await add(store.name, { title: `Store ${n}` }), visitor: await makePerson({ full_name: `Visitor ${n}` }) })
    return { clerk, visit, row: `${visit.url}/${last}` }
  }

  test('its list, one row, and a save of that row', async ({ admin, createUser }) => {
    const { clerk, visit, row } = await visits(admin, createUser)
    const columns = encodeURIComponent(JSON.stringify(['row_id', 'title', 'minutes', 'visitor', 'store']))
    expect((await held(11, () => clerk.get<{ data: unknown[] }>(`${visit.url}?limit_page_length=100&fields=${columns}`))).data).toHaveLength(ROWS)
    await held(10, () => clerk.get(row))

    // A save says which version of the row it changes, so each needs the row as it now is.
    const save = async (minutes: number) => {
      const { updated_at } = await clerk.get<{ updated_at: string }>(row)
      return () => patchDoc<{ minutes: number }>(clerk, row, { minutes, updated_at })
    }
    await (await save(100))()
    expect((await atMostQueries(28, await save(101))).minutes).toBe(101)
  }, LONG)
})

// The list that took 14 to 17 seconds (#1298) asked once per person.
test('the people list of a Table', async ({ admin, createUser }) => {
  const table = await makeTable(admin, { name: 'Qc Notes', access_policy: { version: 1, roles: ['Qc Member'] }, columns: ['title'] })
  await grantRole(admin, { table: table.name, role: 'Qc Member', can_read: true })
  const member = await createUser({ roles: ['Qc Member'] })
  for (let n = 1; n < ROWS; n++) await makePerson({ full_name: `Member ${n}`, enabled: true, roles: [{ role: 'Qc Member' }] })
  const list = () => member.get<{ data: unknown[] }>(`/api/table_members/${encodeURIComponent(table.name)}`)
  expect((await held(9, list)).data).toHaveLength(ROWS)
}, LONG)
