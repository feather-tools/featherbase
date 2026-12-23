// #1667: what a check and an import say to a person whose rights stop short: rows and values they can't read stay
// unsaid, and a refused import writes nothing. Two people with different rights ask the same thing over the API.
import { describe, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { test } from '../pg-test'
import { createUserWithRole, expectApiError, grantRole, makeTable } from '../fixtures'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'spreadsheet-import')
const TABLE = 'Imp Price List'
const PATH = `/api/table/${encodeURIComponent(TABLE)}:import`

interface Check {
  valid: number; inserted?: number; updated?: number; changed: number; unchanged: number
  fields_updated: number; fields_kept: number; fields_unseen: number
  failed: { index: number; message: string; forbidden?: boolean }[]
}

const prices = (admin: TestClient) => admin.post('/api/table_def', {
  name: TABLE, id_pattern: 'IPL-.###', columns: [
    { column_name: 'item', column_type: 'Data' },
    { column_name: 'price', column_type: 'Int' },
    { column_name: 'cost', column_type: 'Int', tier: 'restricted' },
    { column_name: 'supplier_code', column_type: 'Data', tier: 'restricted' },
  ],
})

/** A shop assistant: reads the basic columns, changes every column. */
async function shopAssistant(admin: TestClient, createUser: CreateUserFn) {
  const user = await createUserWithRole(admin, createUser, { role: 'Imp Shop', table: TABLE, can_read: true, can_write: true, can_create: true })
  await grantRole(admin, { role: 'Imp Shop', table: TABLE, can_write: true, can_create: true, tier: 'restricted' })
  return user
}

describe('spreadsheet-import', () => {
  scenario("Another person's row is not there", async ({ admin, createUser }, step) => {
    const VISITS = 'Imp Visit'
    const path = `/api/table/${encodeURIComponent(VISITS)}:import`
    let asha!: TestClient
    const check = (code: string) => asha.post<Check>(path, { dry_run: true, key_column: 'code', columns: ['code', 'note'], rows: [{ code, note: 'x' }] })
    let answer!: Check
    await step('a visit list where each person reads and changes only their own visits', async () => {
      await makeTable(admin, { name: VISITS, id_pattern: 'IVI-.###', columns: ['code', 'note'] })
    })
    await step('Ben has a visit with the code "V-7"', async () => {
      const own = { role: 'Imp Visitor', table: VISITS, can_read: true, can_write: true, can_create: true, own_rows_only: true }
      const ben = await createUserWithRole(admin, createUser, own)
      asha = await createUser({ roles: ['Imp Visitor'] })
      await ben.post(path, { rows: [{ code: 'V-7', note: 'mine' }] })
    })
    await step('Asha checks a file with the code "V-7", matched on the code', async () => { answer = await check('V-7') })
    await step('the check says 1 row is added, as it does for a code nobody has', async () => {
      expect(answer).toMatchObject({ inserted: 1, updated: 0, failed: [] })
      expect(answer).toEqual(await check('V-8'))
      // Nor does the question asked before a check: which columns match rows that are there.
      const keys = (code: string) => asha.post(path, { analyze_keys: true, columns: ['code'], rows: [{ code }] })
      expect(await keys('V-7')).toEqual(await keys('V-8'))
      // The import does as the check said, and Ben's visit is as it was.
      expect(await asha.post(path, { key_column: 'code', columns: ['code', 'note'], rows: [{ code: 'V-7', note: 'hers' }] })).toMatchObject({ inserted: 1, updated: 0 })
      expect((await sql`select note from featherbase.imp_visit where code = 'V-7' order by row_id`).map((r) => r.note)).toEqual(['mine', 'hers'])
    })
  })

  scenario("A hidden value can't be guessed", async ({ admin, createUser }, step) => {
    let shop!: TestClient
    const check = (cost: number) => shop.post<Check>(PATH, { dry_run: true, key_column: 'item', columns: ['item', 'cost'], rows: [{ item: 'Rice', cost }] })
    const answers: Check[] = []
    await step('a price list whose cost column shop assistants may change but not read', async () => {
      await prices(admin)
      shop = await shopAssistant(admin, createUser)
    })
    await step('"Rice" costs 41', () => admin.post(PATH, { rows: [{ item: 'Rice', price: 60, cost: 41 }] }))
    await step('a shop assistant checks a file giving "Rice" a cost of 41, and then one giving 42', async () => { answers.push(await check(41), await check(42)) })
    await step('both checks give the same answer', () => { expect(answers[0]).toEqual(answers[1]) })
    await step("they say 1 value is in a column the person can't read", async () => {
      expect(answers[0]).toMatchObject({ updated: 1, changed: 1, fields_updated: 1, fields_unseen: 1, failed: [] })
      // The import still writes it.
      await shop.post(PATH, { key_column: 'item', columns: ['item', 'cost'], rows: [{ item: 'Rice', cost: 42 }] })
      expect((await sql`select cost from featherbase.imp_price_list`).map((r) => Number(r.cost))).toEqual([42])
    })
  })

  scenario("A hidden column can't be matched on", async ({ admin, createUser }, step) => {
    let shop!: TestClient
    const run = { key_column: 'supplier_code', columns: ['supplier_code', 'price'], rows: [{ supplier_code: 'S-1', price: 1 }] }
    let refusal!: Promise<unknown>
    await step('a price list whose supplier code only buyers may read', async () => {
      await prices(admin)
      shop = await shopAssistant(admin, createUser)
      await admin.post(PATH, { rows: [{ item: 'Rice', price: 60, supplier_code: 'S-1' }] })
    })
    await step('a shop assistant checks a file matched on the supplier code', () => {
      refusal = shop.post(PATH, { ...run, dry_run: true })
      refusal.catch(() => {})
    })
    await step("the check is refused, saying they can't match on a column they can't read", async () => {
      const says = { status: 403, type: 'PermissionError', message: expect.stringMatching(/can't match on supplier.code.*can't read/i) }
      await expect(refusal).rejects.toMatchObject(says)
      await expect(shop.post(PATH, run)).rejects.toMatchObject(says)
      expect((await sql`select price from featherbase.imp_price_list`).map((r) => Number(r.price))).toEqual([60])
    })
  })

  scenario('A refused row in the middle stops the whole file', async ({ admin, createUser }, step) => {
    const VISITS = 'Imp Region Visit'
    const path = `/api/table/${encodeURIComponent(VISITS)}:import`
    const rows = [{ note: 'one', region: 'North' }, { note: 'two', region: 'South' }, { note: 'three', region: 'North' }]
    let person!: TestClient
    let refusal!: Promise<unknown>
    let answer!: Check
    await step('a person who may add visits only for the North region', async () => {
      await makeTable(admin, { name: 'Imp Region', id_pattern: 'prompt', columns: ['title'] })
      for (const row_id of ['North', 'South']) await admin.post('/api/save_row', { table: 'Imp Region', row: { row_id, title: row_id } })
      await admin.post('/api/table_def', { name: VISITS, id_pattern: 'IRV-.###', columns: [
        { column_name: 'note', column_type: 'Data' },
        { column_name: 'region', column_type: 'Reference', reference_table: 'Imp Region' },
      ] })
      person = await createUserWithRole(admin, createUser, { role: 'Imp Region Visitor', table: [VISITS, 'Imp Region'], can_read: true, can_create: true, can_write: true })
      await admin.post('/api/save_row', { table: 'Data Scope', row: { person: person.user, allow_table: 'Imp Region', for_value: 'North' } })
    })
    await step('they import a file of three visits, the second for the South region', () => {
      refusal = person.post(path, { rows })
      refusal.catch(() => {})
    })
    await step('the import is refused, naming the South region', () =>
      expectApiError(refusal, { status: 403, message: /South/ }))
    await step('no visit was added', async () => {
      expect(await sql`select row_id from featherbase.imp_region_visit`).toEqual([])
      expect(await sql`select row_id from featherbase.import_log where ref_table = ${VISITS}`).toEqual([])
    })
    await step('they check the same file', async () => { answer = await person.post<Check>(path, { rows, dry_run: true }) })
    await step('the check says two rows are ready and names the second as the one they may not add', () => {
      expect(answer.valid).toBe(2)
      expect(answer.failed).toEqual([{ index: 1, message: expect.stringMatching(/South/), forbidden: true }])
    })
  })
  test('a check names the rows a person may not add or change; one who may do neither is refused', async ({ admin, createUser }) => {
    const LIST = 'Imp Rights List'
    const path = `/api/table/${encodeURIComponent(LIST)}:import`
    await makeTable(admin, { name: LIST, id_pattern: 'IRL-.###', columns: ['code', 'note'] })
    const adder = await createUserWithRole(admin, createUser, { role: 'Imp Adder', table: LIST, can_read: true, can_create: true })
    const changer = await createUserWithRole(admin, createUser, { role: 'Imp Changer', table: LIST, can_read: true, can_write: true })
    const reader = await createUserWithRole(admin, createUser, { role: 'Imp Reader', table: LIST, can_read: true })
    await admin.post(path, { rows: [{ code: 'A', note: 'old' }] })
    const run = { key_column: 'code', columns: ['code', 'note'], rows: [{ code: 'A', note: 'new' }, { code: 'B', note: 'new' }] }
    expect((await adder.post<Check>(path, { ...run, dry_run: true })).failed).toEqual([{ index: 0, message: 'You may not change the row this matches', forbidden: true }])
    expect((await changer.post<Check>(path, { ...run, dry_run: true })).failed).toEqual([{ index: 1, message: 'This matches no row, and you may not add one', forbidden: true }])
    await expectApiError(reader.post(path, { ...run, dry_run: true }), { status: 403 })
    // Refused before its rows are looked at, so a file with only unusable keys is no way round it.
    await expectApiError(reader.post(path, { ...run, rows: [{ note: 'no code' }], dry_run: true }), { status: 403 })
    for (const person of [adder, changer, reader]) await expectApiError(person.post(path, run), { status: 403 })
    expect((await sql`select code, note from featherbase.imp_rights_list`).map((r) => [r.code, r.note])).toEqual([['A', 'old']])
  })

  test('someone who may change a row only because it is shared with them can check what they can import', async ({ admin, createUser }) => {
    const LIST = 'Imp Shared List'
    const path = `/api/table/${encodeURIComponent(LIST)}:import`
    await makeTable(admin, { name: LIST, id_pattern: 'ISL-.###', columns: ['code', 'note'] })
    const reader = await createUserWithRole(admin, createUser, { role: 'Imp Shared Reader', table: LIST, can_read: true })
    await admin.post(path, { rows: [{ code: 'A', note: 'old' }, { code: 'B', note: 'old' }] })
    const [shared] = await sql`select row_id from featherbase.imp_shared_list where code = 'A'`
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: LIST, share_name: shared.row_id, person: reader.user, read: true, write: true } })
    const run = (codes: string[]) => ({ key_column: 'code', columns: ['code', 'note'], rows: codes.map((code) => ({ code, note: 'new' })) })
    expect(await reader.post<Check>(path, { ...run(['A']), dry_run: true })).toMatchObject({ valid: 1, changed: 1, failed: [] })
    // The row beside it is not shared: refused by the check as by the import, naming the right that is missing.
    for (const more of [{ dry_run: true }, {}]) await expectApiError(reader.post(path, { ...run(['A', 'B']), ...more }), { status: 403, message: /write permission/ })
    expect(await reader.post(path, run(['A']))).toMatchObject({ updated: 1, failed: [] })
    expect((await sql`select code, note from featherbase.imp_shared_list order by code`).map((r) => [r.code, r.note])).toEqual([['A', 'new'], ['B', 'old']])
  })
})
