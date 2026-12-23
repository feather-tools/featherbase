// #1759: whether a file's rows are already in the Table, however many times: what the append warning asks. Matching to
// change rows keeps its own rule, one stored row per value (upsert.test.ts).
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { createUserWithRole, expectApiError, grantRole, makeTable } from '../fixtures'

const T = 'Already There'
const PATH = `/api/table/${encodeURIComponent(T)}:import`
interface Analysis { key_candidates: unknown[]; rows_there?: number }
const COLUMNS = ['item', 'shelf', 'quantity', 'bought', 'seen_at', 'price']
const ask = (who: TestClient, rows: Record<string, unknown>[], columns = COLUMNS) =>
  who.post<Analysis>(PATH, { analyze_keys: true, count_rows_there: true, columns, rows })

const rice = { item: 'Rice', shelf: 'Top', quantity: 60, bought: '2026-01-02', seen_at: '2026-01-02T04:05:00.000Z', price: 4.5 }
const salt = { item: 'Salt', shelf: 'Top', quantity: 20, bought: '2026-01-03', seen_at: '2026-01-03T04:05:00.000Z', price: 1 }

const stock = (admin: TestClient) => makeTable(admin, { name: T, id_pattern: 'ALT-.###', columns: [
  'item', { column_name: 'shelf', column_type: 'Choice', choices: 'Top\nLow' }, 'quantity:Int', 'bought:Date', 'seen_at:Datetime',
  { column_name: 'price', column_type: 'Currency', tier: 'restricted' },
] })

describe('rows that are already there', () => {
  test('are counted however many times they are there, and still offer no match', async ({ admin }) => {
    await stock(admin)
    expect((await ask(admin, [rice, salt])).rows_there).toBe(0)
    for (let times = 1; times <= 3; times++) {
      await admin.post(PATH, { rows: [rice, salt] })
      expect((await ask(admin, [rice, salt])).rows_there).toBe(2)
    }
    expect((await ask(admin, [rice, salt])).key_candidates).toEqual([])
    // Blanks around a value and an empty cell do not make it another row; the same row twice in the file is there twice.
    expect((await ask(admin, [{ ...rice, item: ' Rice ' }, { item: 'Rice' }, { item: 'Rice' }])).rows_there).toBe(3)
  })

  test('are not guessed from a value rows share: every value given has to be in one stored row', async ({ admin }) => {
    await stock(admin)
    await admin.post(PATH, { rows: [rice, rice, salt] })
    expect((await ask(admin, [{ item: 'Dal', shelf: 'Top', quantity: 60 }, { item: 'Rice', quantity: 20 }, {}])).rows_there).toBe(0)
    expect((await ask(admin, [rice, { item: 'Dal' }])).rows_there).toBe(1)
  })

  test("count only rows and columns the person can read", async ({ admin, createUser }) => {
    await stock(admin)
    const own = await createUserWithRole(admin, createUser, { role: 'Already Own', table: T, can_read: true, can_create: true, own_rows_only: true })
    const shop = await createUserWithRole(admin, createUser, { role: 'Already Shop', table: T, can_read: true, can_create: true })
    await grantRole(admin, { role: 'Already Shop', table: T, can_create: true, tier: 'restricted' })
    await admin.post(PATH, { rows: [rice, rice] })
    expect((await ask(own, [rice])).rows_there).toBe(0)
    expect((await ask(own, [rice])).rows_there).toBe((await ask(own, [salt])).rows_there)
    // The shop can't read the price: the answer is the same whether the file has the stored one or not.
    expect(await ask(shop, [rice])).toEqual({ key_candidates: [], rows_there: 1 })
    expect(await ask(shop, [{ ...rice, price: 9 }])).toEqual({ key_candidates: [], rows_there: 1 })
    expect((await ask(shop, [{ price: 4.5 }])).rows_there).toBe(0)
  })

  test('are counted only when asked for', async ({ admin }) => {
    await stock(admin)
    expect(await admin.post(PATH, { analyze_keys: true, columns: ['item'], rows: [rice] })).not.toHaveProperty('rows_there')
    await expectApiError(admin.post(PATH, { analyze_keys: true, count_rows_there: 'yes', columns: ['item'], rows: [rice] }), { status: 417 })
  })
})
