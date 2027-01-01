// #1764: an app that is switched off, or can't run on this server, stops only itself. Everything that goes through the
// Tables of several apps passes over its Tables, except what would change or remove a row one of its records may name.
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { invalidateMeta } from '../src/meta'
import { sql } from '../src/db'
import { connectAgent, issueToken } from './agent-driver'
import { expectRefused, grantRole } from './fixtures'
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

  test('an order linking to its places opens, and saves with those links as they were', async ({ admin, createUser }) => {
    const { add, stop } = await depotAndShop(admin)
    const links = { place: 'P1', north: 'P1', about_table: 'depot.place', about: 'P1' }
    await add('Order', { row_id: 'O1', title: 'Pens', ...links })
    const clerk = await reader(admin, createUser)
    await stop(way)
    for (const client of [admin, clerk]) {
      const order = await client.get<Record<string, unknown>>('/api/table/Order/O1')
      expect(order).toMatchObject(links)
      expect(await client.post('/api/save_row', { table: 'Order', row: { row_id: 'O1', updated_at: order.updated_at, title: `Pens for ${client.user}` } }))
        .toMatchObject({ title: `Pens for ${client.user}`, ...links })
      for (const read of ['/api/table/Order/O1:connections', '/api/table/Order/O1:capabilities', '/api/activity/Order/O1', '/api/table/Order'])
        expect((await client.fetch(read)).status, read).toBe(200)
    }
  })

  // Whether a place is there is Depot's to say, so a link to one is not taken on trust, nor told about.
  test.for([{ place: 'P2' }, { place: 'P9' }, { north: 'P2' }, { about: 'P2' }, { about_table: 'depot.place', about: 'P1' }])(
    'a new link to one of its places is refused: %o', async (link, { admin }) => {
      const { add, stop } = await depotAndShop(admin)
      const held = 'about_table' in link ? {} : { place: 'P1', north: 'P1', about_table: 'depot.place', about: 'P1' }
      await add('Order', { row_id: 'O1', title: 'Pens', ...held })
      await stop(way)
      const [{ updated_at }] = await sql`select updated_at from featherbase."order" where row_id = 'O1'`
      await expectRefused(admin.post('/api/save_row', { table: 'Order', row: { row_id: 'O1', updated_at, ...link } }), 403, 'PermissionError: App depot')
    })

  test('a page naming its Table and another app\'s is saved, and the other app\'s columns are still checked', async ({ admin }) => {
    const { stop } = await depotAndShop(admin)
    await stop(way)
    const page = (html: string) => admin.post('/api/table/Page', { row_id: 'yard', title: 'Yard', module: 'Yard', draft_html: html })
    await expectRefused(page('<fb-list table="depot.place"></fb-list>\n<fb-list table="Order" columns="titel"></fb-list>'), 417, 'The page has a mistake. Nothing was saved.')
    await page('<h2>Today</h2><fb-list table="depot.place"></fb-list>\n<fb-list table="Order" columns="title"></fb-list>')
  })

  test('an order one of its trips links to is not removed, for good or as if never', async ({ admin }) => {
    const { add, stop } = await depotAndShop(admin)
    await add('Order', { row_id: 'O1', title: 'Pens' })
    await add('Trip', { row_id: 'T1', title: 'Morning run', order: 'O1' })
    await stop(way)
    const { updated_at } = await admin.get<{ updated_at: string }>('/api/table/Order/O1')
    // #1966: a plain Delete keeps the order, and the trip's link with it. Gone as if it had never been, or for good, it would leave the trip pointing at nothing.
    await expectRefused(await admin.fetch(`/api/table/Order/O1?${new URLSearchParams({ updated_at, as_if_never: '1' })}`, { method: 'DELETE' }), 403, 'App depot')
    await expectRefused(admin.post('/api/table/Order:purge', { ids: ['O1'], reason: 'Made by mistake', confirm: true }), 403, 'App depot')
    expect(await sql`select o.row_id from featherbase."order" o join featherbase.trip t on t."order" = o.row_id`).toEqual([{ row_id: 'O1' }])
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

test('a page of Depot from before its upgrade is still told to reload when it saves an order linking to a place', async ({ admin }) => {
  const { add } = await depotAndShop(admin)
  await add('Order', { row_id: 'O1', title: 'Pens', place: 'P1' })
  const { updated_at } = await admin.get<{ updated_at: string }>('/api/table/Order/O1')
  await sql`update installed_app set migration_ledger = '[{"id":"an-upgrade"}]'::jsonb where name = 'depot'`
  await expectRefused(admin.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Featherbase-App-Version': 'depot@0.0.1' },
    body: JSON.stringify({ table: 'Order', row: { row_id: 'O1', updated_at, title: 'Pencils' } }) }), 409, 'App depot was upgraded')
})
