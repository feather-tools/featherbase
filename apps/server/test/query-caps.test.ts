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

// #2014: what follows a save's commit is given the row's Lookup and Count columns, which cost queries to work out. They
// are worked out only when something will read them (an Email Rule, a webhook, an after_commit hook), and once.
test('a save of a Table with a Lookup: nothing more while nothing listens, and the Lookup worked out once when a webhook does', async ({ admin, createUser }) => {
  const depot = await makeTable(admin, { name: 'Qc Depot', title_column: 'title', columns: ['title'] })
  const round = await makeTable(admin, { name: 'Qc Round', title_column: 'title', columns: ['title', 'minutes:Int',
    { column_name: 'depot', column_type: 'Reference', reference_table: depot.name },
    { column_name: 'depot_title', column_type: 'Lookup', lookup_reference: 'depot', lookup_column: 'title' }] })
  const clerk = await createUserWithRole(admin, createUser, { role: 'Qc Rounds Clerk', table: [depot.name, round.name], can_read: true, can_write: true, can_create: true })
  const add = async (table: string, row: Record<string, unknown>) => (await admin.post<{ row_id: string }>('/api/save_row', { table, row })).row_id
  const row = `${round.url}/${await add(round.name, { title: 'Morning', minutes: 1, depot: await add(depot.name, { title: 'North' }) })}`
  const save = async (minutes: number) => {
    const { updated_at } = await clerk.get<{ updated_at: string }>(row)
    return () => patchDoc<{ minutes: number }>(clerk, row, { minutes, updated_at })
  }
  await (await save(100))()
  // What the same save asks on main, where nothing after the commit is given a Lookup.
  expect((await atMostQueries(30, await save(101))).minutes).toBe(101)

  const webhook = { table: 'Webhook', row: { webhook_table: round.name, webhook_event: 'on_update', request_url: 'http://127.0.0.1:9/hook', webhook_secret: 's', enabled: true } }
  await admin.post('/api/save_row', webhook)
  await (await save(102))()
  // The webhook's own work, and the Lookup worked out for it.
  expect((await atMostQueries(ONE, await save(103))).minutes).toBe(103)
  await admin.post('/api/save_row', webhook)
  await admin.post('/api/save_row', { table: 'Email Rule', row: { row_id: 'qc-round-saved', ref_table: round.name, event: 'on_save', recipient: 'a@example.test', subject: 's', message: '{{ doc.depot_title }}', enabled: true } })
  await (await save(104))()
  // A second webhook and an Email Rule: their own work only. The Lookup is worked out once for the three of them.
  expect((await atMostQueries(THREE, await save(105))).minutes).toBe(105)
}, LONG)
const ONE = 32
const THREE = 37

// The list that took 14 to 17 seconds (#1298) asked once per person.
test('the people list of a Table', async ({ admin, createUser }) => {
  const table = await makeTable(admin, { name: 'Qc Notes', access_policy: { version: 1, roles: ['Qc Member'] }, columns: ['title'] })
  await grantRole(admin, { table: table.name, role: 'Qc Member', can_read: true })
  const member = await createUser({ roles: ['Qc Member'] })
  for (let n = 1; n < ROWS; n++) await makePerson({ full_name: `Member ${n}`, enabled: true, roles: [{ role: 'Qc Member' }] })
  const list = () => member.get<{ data: unknown[] }>(`/api/table_members/${encodeURIComponent(table.name)}`)
  expect((await held(9, list)).data).toHaveLength(ROWS)
}, LONG)
