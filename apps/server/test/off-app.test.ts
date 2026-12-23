// #1764: an app that is switched off, or can't run on this server, stops only itself. Everything that goes through the
// Tables of several apps passes over its Tables, except what would change or remove a row one of its records may name.
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { invalidateMeta } from '../src/meta'
import { sql } from '../src/db'
import { connectAgent, issueToken } from './agent-driver'
import { grantRole } from './fixtures'
import { depotAndShop, removeDepotAndShop, WAYS } from './off-app-world'
import { test } from './pg-test'

afterEach(removeDepotAndShop)

const MINE = ['Order', 'Trip', 'depot.place', 'shop.till']
const reader = async (admin: TestClient, createUser: (opts?: { roles?: string[] }) => Promise<TestClient>) => {
  await grantRole(admin, { role: 'Yard Clerk', table: [...MINE, 'Packing Line'], can_read: true, can_write: true })
  return createUser({ roles: ['Yard Clerk'] })
}

describe.for(WAYS)('while Depot is %s', (way) => {
  test('an agent, and whoever picks a Table, is given the other apps\' Tables and none of its', async ({ admin, createUser }) => {
    const { stop } = await depotAndShop(admin)
    const clerk = await reader(admin, createUser)
    await stop(way)
    for (const client of [admin, clerk]) {
      const agent = await connectAgent(await issueToken(client))
      const { tables } = await agent.ok<{ tables: { name: string; label: string }[] }>('list_tables')
      expect(tables.filter((t) => MINE.includes(t.name))).toEqual([{ name: 'Order', label: 'Order', description: null }, { name: 'shop.till', label: 'Till', description: null }])
      expect((await client.get<{ tables: string[] }>('/api/navigable_tables')).tables.filter((t) => MINE.includes(t))).toEqual(['Order', 'shop.till'])
    }
  })

  test('the packing lines both apps\' records hold are listed for the orders alone', async ({ admin, createUser }) => {
    const { add, stop } = await depotAndShop(admin)
    await add('Order', { row_id: 'O1', title: 'Pens', lines: [{ item: 'box' }] })
    await add('Trip', { row_id: 'T1', title: 'Morning run', lines: [{ item: 'crate' }] })
    const clerk = await reader(admin, createUser)
    const items = async (client: TestClient) => (await client.get<{ data: { item: string }[] }>(`/api/table/Packing Line?fields=${encodeURIComponent('["item"]')}`)).data.map((r) => r.item).sort()
    expect(await items(clerk)).toEqual(['box', 'crate'])
    await stop(way)
    for (const client of [admin, clerk]) expect(await items(client)).toEqual(['box'])
  })
})

test('a failure that is no switched-off app still shows in the list of Tables', async ({ admin }) => {
  const { stop } = await depotAndShop(admin)
  await stop('switched off')
  // Stored before the platform refused such an override: the Till's definition can't be read.
  await sql`insert into metadata_override ${sql({ row_id: 'off-app-bad', table_name: 'shop.till', column_name: null, property: 'system', value: 'false' })}`
  invalidateMeta('shop.till')
  const answer = await (await connectAgent(await issueToken(admin))).call('list_tables')
  expect(answer.isError).toBe(true)
  expect(answer.content[0]!.text).toMatch(/^ValidationError: Metadata property/)
})
