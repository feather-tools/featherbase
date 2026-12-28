// #1759: whether a file already put rows in a Table, for the person who imported it: what an import asks before it adds.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { test } from '../pg-test'
import { createUserWithRole, expectApiError, makeTable } from '../fixtures'

const T = 'Brought Before'
const PATH = `/api/table/${encodeURIComponent(T)}:import`
interface Brought { told: { file_name: string | null; at: string; rows: number } | null }
interface Before { same: Brought | null; alike: string[] | null; recorded: boolean; unique: string[]; left_ms: number }
interface Asked { name?: string; print?: string; sheet?: string; begun?: string }
const zones = (admin: TestClient) => makeTable(admin, { name: T, columns: ['zone', 'pop:Int', { column_name: 'code', column_type: 'Data', unique: true }] })
const ask = (as: TestClient, { name = 'zones.csv', print = 'one', sheet = 'Sheet1', begun }: Asked = {}) =>
  as.post<Before>(`${PATH}-before`, { columns: ['zone'], file: { name, sheets: [{ name: sheet, fingerprint: print }], begun } })
/** Whether rows of `zones` are among the ones that run added. */
const compare = async (as: TestClient, run_id: string | string[], rows: Record<string, unknown>[], more = {}) =>
  (await as.post<{ brought: Brought | null; left_ms: number }>(`${PATH}-before`, { run_ids: [run_id].flat(), columns: ['zone', 'pop'], rows, within_ms: 2000, ...more }))
const bring = (as: TestClient, run_id: string, zones: string[], { name = 'zones.csv', print = 'one', part = 1, parts = 1 } = {}) =>
  as.post(PATH, { rows: zones.map((zone) => ({ zone })), context: { run_id, file_name: name, sheet_name: 'Sheet1', fingerprint: print, part, parts } })
const everything = { role: 'Zone Keeper', table: T, can_read: true, can_write: true, can_create: true, can_delete: true }

const undo = (as: TestClient, run_id: string) => as.post(`${PATH}-revert`, { run_id })

describe('whether a file already put rows in a Table', () => {
  test('one cut part-way is known by its contents, under its name and under another', async ({ admin }) => {
    await zones(admin)
    expect(await ask(admin)).toMatchObject({ same: null, alike: null })
    await bring(admin, 'cut', ['A', 'B'], { parts: 3 })
    await bring(admin, 'cut', ['C'], { part: 2, parts: 3 })
    const same = { told: { file_name: 'zones.csv', at: expect.any(String), rows: 3 } }
    expect(await ask(admin)).toMatchObject({ same, alike: null })
    expect(await ask(admin, { name: 'copy.csv' })).toMatchObject({ same })
    expect(await ask(admin, { print: 'corrected' })).toMatchObject({ same: null, alike: ['cut'] })
    expect(await ask(admin, { print: 'other', sheet: 'Sheet2' })).toMatchObject({ same: null, alike: null })
    expect(await ask(admin, { name: 'other.csv', print: 'other' })).toMatchObject({ same: null, alike: null })
    const kept = JSON.stringify(await sql`select fingerprint, file_name, sheet_name, error_summary, touched from featherbase.import_log where run_id = 'cut'`)
    expect(kept).not.toMatch(/"[ABC]"/)
  })

  test('a corrected file is compared with the rows its earlier import added, not with others that look the same', async ({ admin }) => {
    await zones(admin)
    await bring(admin, 'mine', ['A', 'B'])
    await bring(admin, 'elsewhere', ['X', 'Y'], { name: 'other.csv', print: 'two' })
    await admin.post('/api/save_row', { table: T, row: { zone: 'Z', pop: 4 } })
    expect((await compare(admin, 'mine', [{ zone: 'X' }, { zone: 'Y' }, { zone: 'Z', pop: 4 }, {}])).brought).toBeNull()
    expect((await compare(admin, 'mine', [{ zone: 'X' }, { zone: ' B ' }])).brought).toMatchObject({ told: { rows: 2 } })
    // Every value a row gives has to be there.
    expect((await compare(admin, 'mine', [{ zone: 'B', pop: 7 }])).brought).toBeNull()
    // A value the column can't hold is no stored value, an empty one least of all.
    expect((await compare(admin, 'mine', [{ zone: 'B', pop: 'many' }])).brought).toBeNull()
    await undo(admin, 'mine')
    expect((await compare(admin, 'mine', [{ zone: 'B' }])).brought).toBeNull()
  })

  test('a corrected file is known by any of the last few imports of its name', async ({ admin }) => {
    await zones(admin)
    await bring(admin, 'first', ['A', 'B'])
    await bring(admin, 'second', ['C', 'D', 'E'], { print: 'two' })
    const { same, alike } = await ask(admin, { print: 'first, corrected' })
    expect([same, alike]).toEqual([null, ['second', 'first']])
    expect((await compare(admin, alike!, [{ zone: 'A' }, { zone: 'b' }])).brought).toMatchObject({ told: { rows: 2 } })
    expect((await compare(admin, alike!, [{ zone: 'E' }, { zone: 'A' }])).brought).toMatchObject({ told: { rows: 3 } })
    expect((await compare(admin, alike!, [{ zone: 'F' }])).brought).toBeNull()
  })

  test('has a limited time, past which nothing is asked', async ({ admin }) => {
    await zones(admin)
    await bring(admin, 'mine', ['A'])
    expect(await compare(admin, 'mine', [{ zone: 'A' }], { within_ms: 0 })).toEqual({ brought: null, left_ms: 0 })
    expect(await compare(admin, 'mine', [{ zone: 'A' }], { within_ms: 0.001 })).toEqual({ brought: null, left_ms: 0 })
    const { left_ms } = await compare(admin, 'mine', [{ zone: 'A' }], { within_ms: 60_000 })
    expect(left_ms).toBeGreaterThan(0)
    expect(left_ms).toBeLessThan(2000)
  })

  test('not once it was undone, or its rows are gone', async ({ admin }) => {
    await zones(admin)
    await bring(admin, 'undone', ['A'])
    await undo(admin, 'undone')
    expect(await ask(admin, { begun: 'undone' })).toMatchObject({ same: null, alike: null, recorded: true })
    await bring(admin, 'deleted', ['B'])
    await sql`delete from featherbase.brought_before where zone = 'B'`
    expect(await ask(admin, { begun: 'never-arrived' })).toMatchObject({ same: null, recorded: false })
    expect((await compare(admin, 'deleted', [{ zone: 'B' }])).brought).toBeNull()
  })

  test('is told of a person\'s own imports only', async ({ admin, createUser }) => {
    await zones(admin)
    const asha = await createUserWithRole(admin, createUser, everything)
    await bring(admin, 'theirs', ['A'])
    expect(await ask(asha, { begun: 'theirs' })).toMatchObject({ same: null, alike: null, recorded: false })
    expect((await compare(asha, 'theirs', [{ zone: 'A' }])).brought).toBeNull()
  })

  test('someone who may no longer read the Table is asked, but not told which import it was', async ({ admin, createUser }) => {
    await zones(admin)
    const asha = await createUserWithRole(admin, createUser, everything)
    await bring(asha, 'hers', ['A', 'B'])
    expect((await ask(asha)).same).toMatchObject({ told: { rows: 2 } })
    await sql`delete from featherbase.permission where role = ${everything.role} and operation = 'read'`
    expect((await ask(asha)).same).toEqual({ told: null })
    expect((await compare(asha, 'hers', [{ zone: 'A' }])).brought).toBeNull()
  })

  test('someone who reads fewer of the rows is told the count Past imports gives', async ({ admin, createUser }) => {
    await zones(admin)
    const asha = await createUserWithRole(admin, createUser, { ...everything, own_rows_only: true })
    await bring(asha, 'hers', ['A', 'B', 'C'])
    // One of them is someone else's now.
    await sql`update featherbase.brought_before set created_by = 'Administrator' where zone = 'C'`
    const [past] = (await asha.get<{ runs: { inserted: number }[] }>(`${PATH}-runs`)).runs
    expect(past!.inserted).toBe(2)
    expect((await ask(asha)).same).toMatchObject({ told: { rows: 2 } })
    expect((await compare(asha, 'hers', [{ zone: 'A' }])).brought).toMatchObject({ told: { rows: 2 } })
    expect((await compare(asha, 'hers', [{ zone: 'C' }])).brought).toBeNull()
  })

  test('names the columns that take each value once, and refuses a file it cannot read', async ({ admin }) => {
    await zones(admin)
    expect((await admin.post<Before>(`${PATH}-before`, { columns: ['row_id', 'zone', 'code'], file: { name: 'x.csv', sheets: [] } })).unique).toEqual(['row_id', 'code'])
    await expectApiError(admin.fetch(`${PATH}-before`, { method: 'POST', body: JSON.stringify({ file: { sheets: 'no' } }), headers: { 'content-type': 'application/json' } }), { status: 417 })
  })
})
