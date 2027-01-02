// #2025: the server's own client sends a statement and its values in one trip once it knows the statement
// (test/one-trip-statements.test.ts holds the client library to its rule). Here: the server has the option on, a real
// read gains from it, and a Table changed inside a transaction, as every test's is, is read and written right after.
import { describe, expect } from 'vitest'
import { _getRootSql, sql } from '../src/db'
import { changeColumnType } from '../src/table-engine'
import { test } from './pg-test'
import { createUserWithRole, makePerson, makeTable, patchDoc } from './fixtures'

/** Statements the server's client sent with values, and how many of them it first had to ask the types for. */
function trips(): { sent: number; asked: number } {
  const { remembered } = _getRootSql().options as unknown as { remembered?: { sent: number; asked: number } }
  if (!remembered) throw new Error('the server\'s client does not remember types')
  return { sent: remembered.sent, asked: remembered.asked }
}
async function during(call: () => Promise<unknown>): Promise<{ sent: number; asked: number }> {
  const before = trips()
  await call()
  const after = trips()
  return { sent: after.sent - before.sent, asked: after.asked - before.asked }
}

describe('the server\'s own statements', () => {
  test('a list, a row and a save ask the types of few statements once the server has made the call before', async ({ admin, createUser }) => {
    const store = await makeTable(admin, { name: 'Ot Store', title_column: 'title', columns: ['title'] })
    const visit = await makeTable(admin, { name: 'Ot Visit', title_column: 'title', columns: ['title', 'minutes:Int',
      { column_name: 'visitor', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'store', column_type: 'Reference', reference_table: store.name }] })
    const clerk = await createUserWithRole(admin, createUser, { role: 'Ot Clerk', table: [store.name, visit.name], can_read: true, can_write: true, can_create: true })
    const add = async (table: string, row: Record<string, unknown>) => (await admin.post<{ row_id: string }>('/api/save_row', { table, row })).row_id
    let last = ''
    for (let n = 1; n <= 5; n++)
      last = await add(visit.name, { title: `Visit ${n}`, minutes: n, store: await add(store.name, { title: `Store ${n}` }), visitor: await makePerson({ full_name: `Visitor ${n}` }) })
    const row = `${visit.url}/${last}`
    const columns = encodeURIComponent(JSON.stringify(['row_id', 'title', 'minutes', 'visitor', 'store']))
    const list = () => clerk.get(`${visit.url}?limit_page_length=100&fields=${columns}`)
    const save = async (minutes: number) => {
      const { updated_at } = await clerk.get<{ updated_at: string }>(row)
      return () => patchDoc(clerk, row, { minutes, updated_at })
    }
    await list(); await clerk.get(row); await (await save(100))()

    const counts = { list: await during(list), row: await during(() => clerk.get(row)), save: await during(await save(101)) }
    console.info('[#2025] statements with values, and how many asked their types first:', JSON.stringify(counts))
    for (const { sent, asked } of Object.values(counts)) {
      expect(sent).toBeGreaterThan(0)
      // Most go in one trip. What still asks: a value whose text depends on its type (a date, JSON, a number as text).
      expect(asked / sent).toBeLessThan(0.25)
    }
  }, 120_000)

  test('a column that changes type, and one that is added, inside a transaction: the same statements are right at once', async ({ admin }) => {
    const table = await makeTable(admin, { name: 'Ot Changing', columns: ['flag:Check', 'qty:Int', 'note'] })
    const save = (row: Record<string, unknown>) => admin.post<{ row_id: string }>('/api/save_row', { table: table.name, row })
    const first = await save({ flag: true, qty: 3, note: 'short' })
    for (let i = 0; i < 3; i++) { await save({ flag: false, qty: i, note: `warm ${i}` }); await admin.get(`${table.url}/${first.row_id}`) }

    const { columns } = await admin.get<{ columns: Record<string, unknown>[] }>(`${table.url}:meta`)
    await admin.put(`/api/table_def/${encodeURIComponent(table.name)}`, { columns: [...columns, { column_name: 'added', column_type: 'Data' }] })
    for (const [column, to] of [['flag', 'Int'], ['qty', 'Float'], ['note', 'Long Text']]) await changeColumnType(table.name, column!, to!)

    const long = 'long '.repeat(60)
    const next = await save({ flag: 41, qty: 1.5, note: long, added: 'new' })
    expect(await admin.get(`${table.url}/${next.row_id}`)).toMatchObject({ flag: 41, qty: 1.5, note: long, added: 'new' })
    expect(await admin.get(`${table.url}/${first.row_id}`)).toMatchObject({ flag: 1, qty: 3, note: 'short', added: null })

    // The same through plain SQL, with a change that is undone: the statement's text is the same before, inside and after.
    await sql.unsafe('create table featherbase.ot_plain (c text)')
    const write = (value: unknown) => sql`insert into featherbase.ot_plain (c) values (${value as never}) returning c`
    for (let i = 0; i < 3; i++) expect(await write('7')).toEqual([{ c: '7' }])
    await sql.begin(async (tx) => {
      await tx.unsafe('alter table featherbase.ot_plain alter column c type jsonb using to_jsonb(c)')
      expect(await tx`insert into featherbase.ot_plain (c) values (${'7'}) returning c`).toEqual([{ c: '7' }])
      expect(await tx`insert into featherbase.ot_plain (c) values (${tx.json({ a: 1 })}) returning c`).toEqual([{ c: { a: 1 } }])
      throw new Error('undone')
    }).catch((error: Error) => { if (error.message !== 'undone') throw error })
    expect(await write('8')).toEqual([{ c: '8' }])
    await sql.unsafe('alter table featherbase.ot_plain alter column c type bigint using c::bigint')
    expect(await write(9)).toEqual([{ c: 9 }])
    expect(await write('10')).toEqual([{ c: 10 }])
  }, 120_000)
})
