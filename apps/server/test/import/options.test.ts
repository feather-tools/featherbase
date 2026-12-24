// #1667: what an import may offer a person, said by the server: adding, changing, the columns they may give, the ones
// they may match on, and the last run's match. Each answer here is one the import itself then keeps to.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { invalidateMeta } from '../../src/meta'
import { test } from '../pg-test'
import { createUserWithRole, expectApiError, grantRole, makeTable } from '../fixtures'

const T = 'Imp Offer'
const url = (table: string, action: string) => `/api/table/${encodeURIComponent(table)}:${action}`
interface Options {
  may_add: boolean; may_change: boolean; reason: string | null
  columns: { column_name: string; label: string | null; column_type: string }[]
  match_on: string[]; last_match: { key: string; empty_cells: string } | null
}
const options = (who: TestClient, table = T) => who.get<Options>(url(table, 'import-options'))
const names = (o: Options) => o.columns.map((c) => c.column_name)

const offer = (admin: TestClient) => makeTable(admin, { name: T, id_pattern: 'IOF-.###', columns: [
  'item', 'price:Int',
  { column_name: 'cost', column_type: 'Int', tier: 'restricted' },
  { column_name: 'total', column_type: 'Int', read_only: true },
  { column_name: 'secret', column_type: 'Data', hidden: true },
  { column_name: 'part', column_type: 'Section Break' },
] })

describe('what an import may offer', () => {
  test('two people whose rights differ are offered different columns and matches', async ({ admin, createUser }) => {
    await offer(admin)
    const buyer = await createUserWithRole(admin, createUser, { role: 'Offer Buyer', table: T, can_read: true, can_write: true, can_create: true })
    await grantRole(admin, { role: 'Offer Buyer', table: T, can_read: true, can_write: true, can_create: true, tier: 'restricted' })
    const shop = await createUserWithRole(admin, createUser, { role: 'Offer Shop', table: T, can_read: true, can_create: true })
    await grantRole(admin, { role: 'Offer Shop', table: T, can_create: true, tier: 'restricted' })

    const buyers = await options(buyer)
    expect(buyers).toMatchObject({ may_add: true, may_change: true, reason: null, last_match: null })
    expect(names(buyers)).toEqual(['item', 'price', 'cost'])
    expect(buyers.match_on).toEqual(['row_id', 'item', 'price', 'cost'])

    // The shop may give a cost it can't read back, and so never match on it; it changes no rows, so it matches none.
    const shops = await options(shop)
    expect(shops).toMatchObject({ may_add: true, may_change: false, reason: null, match_on: [] })
    expect(names(shops)).toEqual(['item', 'price', 'cost'])
    const changer = await createUserWithRole(admin, createUser, { role: 'Offer Changer', table: T, can_read: true, can_write: true })
    await grantRole(admin, { role: 'Offer Changer', table: T, can_write: true, tier: 'restricted' })
    expect(await options(changer)).toMatchObject({ may_add: false, may_change: true, match_on: ['row_id', 'item', 'price'] })
  })

  test('the last keyed run is offered back, to those who may match on its column', async ({ admin, createUser }) => {
    await offer(admin)
    await admin.post(url(T, 'import'), { key_column: 'cost', empty_cells: 'clear', columns: ['item', 'cost'], rows: [{ item: 'Rice', cost: 4 }] })
    const shop = await createUserWithRole(admin, createUser, { role: 'Offer Shop', table: T, can_read: true, can_write: true, can_create: true })
    expect((await options(admin)).last_match).toEqual({ key: 'cost', empty_cells: 'clear' })
    expect((await options(shop)).last_match).toBeNull()
  })

  test('someone who may only look, or a Table nobody may import into, gets the reason', async ({ admin, createUser }) => {
    await offer(admin)
    const reader = await createUserWithRole(admin, createUser, { role: 'Offer Reader', table: T, can_read: true })
    expect(await options(reader)).toMatchObject({ may_add: false, may_change: false, columns: [], match_on: [], reason: "You may look at these rows, but not add or change them." })
    expect((await options(admin, 'Import Log')).reason).toMatch(/only the platform/i)
    await sql`update featherbase.table_def set archived_at = now() where name = ${T}`
    invalidateMeta(T)
    expect((await options(admin)).reason).toMatch(/archived/)
  })

  test('someone with no rights there is refused, as they are its description', async ({ admin, createUser }) => {
    await offer(admin)
    const stranger = await createUser({ roles: [] })
    await expectApiError(options(stranger), { status: 403 })
  })
})
