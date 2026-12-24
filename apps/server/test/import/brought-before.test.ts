// #1759: whether a file already put rows in a Table, for the person who imported it: what an import asks before it adds.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { test } from '../pg-test'
import { createUserWithRole, makeTable } from '../fixtures'

const T = 'Brought Before'
const PATH = `/api/table/${encodeURIComponent(T)}:import`
interface Before { run: { file_name: string | null; at: string; rows: number; same: boolean } | null; recorded: boolean; unique: string[] }
interface Asked { name?: string; print?: string; sheet?: string; begun?: string }
const zones = (admin: TestClient) => makeTable(admin, { name: T, columns: ['zone', 'pop:Int', { column_name: 'code', column_type: 'Data', unique: true }] })
const ask = async (as: TestClient, { name = 'zones.csv', print = 'one', sheet = 'Sheet1', begun }: Asked = {}) =>
  (await as.post<{ before: Before }>(PATH, { analyze_keys: true, count_rows_there: true, columns: ['zone'], rows: [{ zone: 'Z' }], file: { name, sheets: [{ name: sheet, fingerprint: print }], begun } })).before
const bring = (as: TestClient, run_id: string, zones: string[], { name = 'zones.csv', print = 'one', part = 1, parts = 1 } = {}) =>
  as.post(PATH, { rows: zones.map((zone) => ({ zone })), context: { run_id, file_name: name, sheet_name: 'Sheet1', fingerprint: print, part, parts } })
const everything = { role: 'Zone Keeper', table: T, can_read: true, can_write: true, can_create: true, can_delete: true }

describe('whether a file already put rows in a Table', () => {
  test('one cut part-way is known by the rows that went in, under its name and under another', async ({ admin }) => {
    await zones(admin)
    expect((await ask(admin)).run).toBeNull()
    await bring(admin, 'cut', ['A', 'B'], { parts: 3 })
    await bring(admin, 'cut', ['C'], { part: 2, parts: 3 })
    expect((await ask(admin)).run).toEqual({ file_name: 'zones.csv', at: expect.any(String), rows: 3, same: true })
    expect((await ask(admin, { name: 'copy.csv' })).run).toMatchObject({ file_name: 'zones.csv', same: true })
    expect((await ask(admin, { print: 'corrected' })).run).toMatchObject({ rows: 3, same: false })
    expect((await ask(admin, { print: 'other', sheet: 'Sheet2' })).run).toBeNull()
    expect((await ask(admin, { name: 'other.csv', print: 'other' })).run).toBeNull()
    const kept = JSON.stringify(await sql`select fingerprint, file_name, sheet_name, error_summary, touched from featherbase.import_log where run_id = 'cut'`)
    expect(kept).not.toMatch(/"[ABC]"/)
  })

  test('not once it was undone, or its rows are gone', async ({ admin }) => {
    await zones(admin)
    await bring(admin, 'undone', ['A'])
    await admin.post(`/api/table/${encodeURIComponent(T)}:import-revert`, { run_id: 'undone' })
    expect(await ask(admin, { begun: 'undone' })).toMatchObject({ run: null, recorded: true })
    await bring(admin, 'deleted', ['B'])
    await sql`delete from featherbase.brought_before where zone = 'B'`
    expect((await ask(admin, { begun: 'never-arrived' }))).toMatchObject({ run: null, recorded: false })
  })

  test('is told of a person\'s own imports only', async ({ admin, createUser }) => {
    await zones(admin)
    const asha = await createUserWithRole(admin, createUser, everything)
    await bring(admin, 'theirs', ['A'])
    expect(await ask(asha, { begun: 'theirs' })).toMatchObject({ run: null, recorded: false })
  })

  test('names the columns that take each value once, and answers without a file or with one it cannot read', async ({ admin }) => {
    await zones(admin)
    const analysis = (file?: unknown) => admin.post<{ before?: Before }>(PATH, { analyze_keys: true, columns: ['row_id', 'zone', 'code'], rows: [{ row_id: 'Z1', zone: 'A', code: 'a' }], file })
    expect((await analysis({ name: 'x.csv', sheets: [] })).before!.unique).toEqual(['row_id', 'code'])
    expect((await analysis()).before).toBeUndefined()
    expect((await analysis({ sheets: 'no' })).before).toBeUndefined()
  })
})
