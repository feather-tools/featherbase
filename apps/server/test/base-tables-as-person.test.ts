// ADR 0030 (review row 12, option A): a base-Table read made for a person, in an action, a read or a
// validator, runs as that person. Their grants decide, whatever package asks, and the instance needs no
// linked_tables line. A Table they may not read reads as nothing. Declared columns are still the only
// columns a package reads. A job has no person, so it reads as the platform, still only once linked.
import { describe, expect } from 'vitest'
import { test } from './pg-test'
import { grantRole, makeTable } from './fixtures'
import { baseTablesReader, proposalsWriter } from '../src/change-proposals'

const declared = { read: { 'Shop Shelf': ['label'] }, propose: {} } as never

async function shelves(admin: Parameters<typeof makeTable>[0]) {
  await makeTable(admin, { name: 'Shop Shelf', columns: ['label', 'secret'] })
  const first = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Shop Shelf', row: { label: 'Front', secret: 's1' } })
  const second = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Shop Shelf', row: { label: 'Back', secret: 's2' } })
  return [first.row_id, second.row_id]
}

describe('a base-Table read for a person', () => {
  test('reads only what the person may read, with no linked_tables line', async ({ admin, createUser }) => {
    await shelves(admin)
    await grantRole(admin, { role: 'Shelf Reader', table: 'Shop Shelf', can_read: true })
    const reader = await createUser({ email: 'shelf.reader@example.test', roles: ['Shelf Reader'] })
    const stranger = await createUser({ email: 'shelf.stranger@example.test', roles: [] })
    const as = (user: string) => baseTablesReader('someapp', declared, [], user).helper
    const list = (user: string) => as(user).list('Shop Shelf', { fields: ['label'], order_by: 'label asc' })
    expect((await list(reader.user!)).map((row) => row.label)).toEqual(['Back', 'Front'])
    expect(await list(stranger.user!)).toEqual([])
    expect([await as(reader.user!).available('Shop Shelf'), await as(stranger.user!).available('Shop Shelf')]).toEqual([true, false])
  })

  test('still reads only the columns the package declares', async ({ admin, createUser }) => {
    await shelves(admin)
    await grantRole(admin, { role: 'Shelf Reader', table: 'Shop Shelf', can_read: true })
    const reader = await createUser({ email: 'shelf.cols@example.test', roles: ['Shelf Reader'] })
    await expect(baseTablesReader('someapp', declared, [], reader.user!).helper.list('Shop Shelf', { fields: ['secret'] }))
      .rejects.toThrow('The app has not declared column secret of Table Shop Shelf')
  })

  test("says who changed a column only for rows the person may read", async ({ admin, createUser }) => {
    const ids = await shelves(admin)
    for (const id of ids) {
      const row = await admin.get<{ updated_at: string }>(`/api/table/${encodeURIComponent('Shop Shelf')}/${id}`)
      await admin.post('/api/save_row', { table: 'Shop Shelf', row: { row_id: id, updated_at: row.updated_at, label: `${id} moved` } })
    }
    await grantRole(admin, { role: 'Shelf Reader', table: 'Shop Shelf', can_read: true })
    const reader = await createUser({ email: 'shelf.history@example.test', roles: ['Shelf Reader'] })
    const stranger = await createUser({ email: 'shelf.nohistory@example.test', roles: [] })
    const changed = (user: string) => baseTablesReader('someapp', declared, [], user).helper.changedBy('Shop Shelf', { rows: ids, column: 'label' })
    expect(Object.keys(await changed(reader.user!)).sort()).toEqual([...ids].sort())
    expect(await changed(stranger.user!)).toEqual({})
  })

  test('a job, with no person, reads as the platform and only once the instance links the Table', async ({ admin }) => {
    await shelves(admin)
    const job = (linked: string[]) => baseTablesReader('someapp', declared, linked).helper
    await expect(job([]).list('Shop Shelf', { fields: ['label'] })).rejects.toThrow("Table Shop Shelf is not listed in this app's linked Tables setting")
    expect(await job(['Shop Shelf']).list('Shop Shelf', { fields: ['label'] })).toHaveLength(2)
  })

  test('a proposal, even for a person, still uses a Table only once the instance links it', async ({ admin, createUser }) => {
    const [first] = await shelves(admin)
    await grantRole(admin, { role: 'Shelf Reader', table: 'Shop Shelf', can_read: true })
    const reader = await createUser({ email: 'shelf.proposer@example.test', roles: ['Shelf Reader'] })
    const writer = (linked: string[]) => proposalsWriter('someapp', declared, linked, reader.user!, 'Shop Shelf').helper
    await expect(writer([]).lockRow('Shop Shelf', first!)).rejects.toThrow("Table Shop Shelf is not listed in this app's linked Tables setting")
    await expect(writer(['Shop Shelf']).lockRow('Shop Shelf', first!)).resolves.toBeUndefined()
  })
})
