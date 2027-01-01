// #1667: a Table's past imports, one import's rows, and an undo, to people whose rights stop short. What an undo does
// to each row is revert.test.ts's; here it is who may see and undo what. Two people ask the same thing over the API.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { invalidateSources } from '../../src/sources/registry'
import { test } from '../pg-test'
import { createUserWithRole, expectApiError, grantRole, makeTable, patchDoc } from '../fixtures'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'import-history-and-undo')
const LIST = 'Past Price List'
const PATH = `/api/table/${encodeURIComponent(LIST)}`

interface Run {
  run_id: string; file_name: string | null; inserted: number; updated: number; failed: number; added_there: number
  others: boolean; mine: boolean; reverted_at: string | null; undo_refusal: string | null
}
interface Opened { run: Run; rows: { row_id: string; wrote: string; now: string }[]; more_rows: number }
interface Undone { restored: number; deleted: number; skipped: { row_id: string; reason: string }[]; skipped_unseen?: boolean; failed: { row_id: string; message: string }[] }

const prices = (admin: TestClient) => makeTable(admin, {
  name: LIST, id_pattern: 'PPL-.###', columns: ['item', 'price:Int', { column_name: 'cost', column_type: 'Int', tier: 'restricted' }],
})
const runs = async (as: TestClient) => (await as.get<{ runs: Run[] }>(`${PATH}:import-runs`)).runs
const open = (as: TestClient, run: string) => as.get<Opened>(`${PATH}:import-run?run_id=${run}`)
const undo = (as: TestClient, run_id: string, more = {}) => as.post<Undone>(`${PATH}:import-revert`, { run_id, ...more })
const bring = (as: TestClient, run_id: string, rows: Record<string, unknown>[], more = {}) =>
  as.post<{ failed: unknown[] }>(`${PATH}:import`, { rows, context: { run_id, file_name: `${run_id}.csv` }, ...more })
const change = (as: TestClient, run_id: string, rows: Record<string, unknown>[]) => bring(as, run_id, rows, { key_column: 'item' })
const ids = async () => Object.fromEntries((await sql`select item, row_id from featherbase.past_price_list`).map((r) => [r.item as string, String(r.row_id)]))
const stored = async () => Object.fromEntries((await sql`select item, price from featherbase.past_price_list`).map((r) => [r.item as string, Number(r.price)]))

const EVERYTHING = { table: LIST, can_read: true, can_write: true, can_create: true, can_delete: true }
const readsRecords = (admin: TestClient, role: string) => grantRole(admin, { role, table: 'Import Log', can_read: true })
/** Adds, reads, changes and deletes only their own rows. */
const ownRows = { ...EVERYTHING, role: 'Past Own Rows', own_rows_only: true }
const keeper = { ...EVERYTHING, role: 'Past Keeper' }

describe('#1667 who sees which past imports', () => {
  test('a person sees the imports they ran, and nothing of anyone else\'s', async ({ admin, createUser }) => {
    await prices(admin)
    const asha = await createUserWithRole(admin, createUser, keeper)
    const ben = await createUser({ roles: [keeper.role] })
    await bring(asha, 'asha-run', [{ item: 'Rice', price: 60 }])
    await bring(ben, 'ben-run', [{ item: 'Salt', price: 20 }, { item: 'Dal', price: 90 }])
    expect(await runs(asha)).toEqual([expect.objectContaining({ run_id: 'asha-run', file_name: 'asha-run.csv', inserted: 1, updated: 0, failed: 0, mine: true, others: false, reverted_at: null })])
    expect((await runs(ben)).map((r) => r.run_id)).toEqual(['ben-run'])
    // An id is not a way in, and says no more than one nobody has.
    const none = { status: 404, message: '404 NotFoundError: No import run ben-run on Past Price List' }
    await expectApiError(open(asha, 'ben-run'), none)
    await expectApiError(undo(asha, 'ben-run', { dry_run: true }), none)
    await expectApiError(undo(asha, 'ben-run'), none)
    expect(Object.keys(await stored()).sort()).toEqual(['Dal', 'Rice', 'Salt'])
  })

  test('a run id someone else has used gives neither person the other\'s rows', async ({ admin, createUser }) => {
    await prices(admin)
    const asha = await createUserWithRole(admin, createUser, keeper)
    const ben = await createUser({ roles: [keeper.role] })
    await bring(ben, 'shared-id', [{ item: 'Salt', price: 20 }])
    await bring(asha, 'shared-id', [{ item: 'Rice', price: 60 }])
    expect(await runs(asha)).toEqual([expect.objectContaining({ inserted: 1 })])
    expect(await undo(asha, 'shared-id')).toMatchObject({ deleted: 1 })
    expect(Object.keys(await stored())).toEqual(['Salt'])
    expect((await runs(ben))[0].reverted_at).toBeNull()
  })

  test('someone who may do nothing with the Table is refused; someone who may only look sees no imports', async ({ admin, createUser }) => {
    await prices(admin)
    await bring(admin, 'admin-run', [{ item: 'Rice', price: 60 }])
    const stranger = await createUser({ roles: [] })
    await expectApiError(runs(stranger), { status: 403 })
    await expectApiError(open(stranger, 'admin-run'), { status: 403 })
    const reader = await createUserWithRole(admin, createUser, { role: 'Past Reader', table: LIST, can_read: true })
    expect(await runs(reader)).toEqual([])
  })

  scenario('Two people look at one import', async ({ admin, createUser }, step) => {
    let asha!: TestClient, ben!: TestClient
    await step('a price list where Ben may read import records but only the rows he added', async () => {
      await prices(admin)
      ben = await createUserWithRole(admin, createUser, ownRows)
      await readsRecords(admin, ownRows.role)
    })
    await step(/Asha, who reads every row, imported changes to 1 of Ben's rows and 2 of her own/, async () => {
      asha = await createUserWithRole(admin, createUser, keeper)
      await bring(ben, 'ben-run', [{ item: 'Rice', price: 60 }])
      await bring(asha, 'first', [{ item: 'Salt', price: 20 }, { item: 'Dal', price: 90 }])
      await change(asha, 'second', [{ item: 'Rice', price: 65 }, { item: 'Salt', price: 25 }, { item: 'Dal', price: 95 }])
    })
    await step('Asha and Ben each open that import', () => {})
    const rice = (await ids()).Rice
    await step('Asha sees 3 rows changed', async () => {
      expect(await open(asha, 'second')).toMatchObject({ run: { updated: 3, others: false }, rows: [{ row_id: rice, wrote: 'changed', now: 'there' }, {}, {}] })
    })
    await step("Ben sees 1 row changed, named, and that it wrote others he can't see", async () => {
      const seen = await open(ben, 'second')
      expect(seen).toMatchObject({ run: { updated: 1, inserted: 0, others: true, mine: false }, rows: [{ row_id: rice, wrote: 'changed' }], more_rows: 0 })
      expect((await runs(ben)).find((r) => r.run_id === 'second')).toEqual(seen.run)
    })
  })

  test('an import nothing of which can be read says only that it wrote rows', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await readsRecords(admin, ownRows.role)
    await bring(admin, 'admin-run', [{ item: 'Rice', price: 60 }, { item: 'Salt', price: 'many' }])
    expect(await open(ben, 'admin-run')).toEqual({ run: expect.objectContaining({ inserted: 0, updated: 0, failed: 1, others: true }), rows: [], more_rows: 0 })
  })

  test('an import tells which of its rows were edited since and which are gone', async ({ admin, createUser }) => {
    await prices(admin)
    const asha = await createUserWithRole(admin, createUser, keeper)
    await bring(asha, 'asha-run', [{ item: 'Rice', price: 60 }, { item: 'Salt', price: 20 }, { item: 'Dal', price: 90 }])
    const { Rice, Salt, Dal } = await ids()
    await change(admin, 'later', [{ item: 'Salt', price: 21 }])
    await sql`delete from version where ref_name = ${Dal}`
    await admin.delete(`${PATH}/${Dal}`)
    expect(await open(asha, 'asha-run')).toMatchObject({
      run: { inserted: 3, added_there: 2, others: false },
      rows: [{ row_id: Rice, wrote: 'added', now: 'there' }, { row_id: Salt, wrote: 'added', now: 'edited' }, { row_id: Dal, wrote: 'added', now: 'gone' }],
    })
  })
})

describe('#1667 who may undo what', () => {
  test('an undo that reaches a row the person may not change is refused whole, without naming it, rehearsed or not', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await grantRole(admin, { role: ownRows.role, table: LIST, can_read: true })
    await readsRecords(admin, ownRows.role)
    await bring(ben, 'ben-run', [{ item: 'Rice', price: 60 }])
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }, { item: 'Salt', price: 25 }])
    for (const dry_run of [true, false]) {
      const refused = await ben.fetch(`${PATH}:import-revert`, { method: 'POST', body: JSON.stringify({ run_id: 'second', dry_run }) })
      expect(refused.status).toBe(403)
      const said = await refused.text()
      expect(said).toContain('This import wrote rows you may not change back')
      expect(said).not.toContain((await ids()).Salt)
    }
    expect(await stored()).toEqual({ Rice: 65, Salt: 25 })
  })

  test('rows the person can\'t read are refused like rows they may not change', async ({ admin, createUser }) => {
    await prices(admin)
    // Changes and deletes every row, but reads only their own.
    const ben = await createUserWithRole(admin, createUser, { ...ownRows, can_write: false, can_delete: false })
    await grantRole(admin, { role: ownRows.role, table: LIST, can_write: true, can_delete: true })
    await readsRecords(admin, ownRows.role)
    await bring(admin, 'admin-run', [{ item: 'Salt', price: 20 }])
    await expectApiError(undo(ben, 'admin-run', { dry_run: true }), { status: 403 })
    await expectApiError(undo(ben, 'admin-run'), { status: 403 })
    expect(await stored()).toEqual({ Salt: 20 })
  })

  test('a row left alone that the person can\'t read is not named, and can\'t be found by naming it', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await readsRecords(admin, ownRows.role)
    await bring(ben, 'ben-run', [{ item: 'Rice', price: 60 }])
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }, { item: 'Salt', price: 25 }])
    await change(admin, 'third', [{ item: 'Salt', price: 26 }])
    const { Salt } = await ids()
    expect(await undo(ben, 'second', { dry_run: true })).toEqual({ dry_run: true, restored: 1, deleted: 0, skipped: [], skipped_unseen: true, failed: [] })
    await expectApiError(undo(ben, 'second', { override: [Salt] }), { status: 417, message: `417 ValidationError: override names ${Salt}, which this run never wrote` })
    expect(await undo(ben, 'second')).toMatchObject({ restored: 1, skipped: [], skipped_unseen: true })
    expect(await stored()).toEqual({ Rice: 60, Salt: 26 })
  })

  test('a column the person may not change refuses the undo before any row is put back', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, keeper)
    await readsRecords(admin, keeper.role)
    await bring(admin, 'first', [{ item: 'Rice', price: 60, cost: 40 }, { item: 'Salt', price: 20, cost: 10 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }, { item: 'Salt', price: 25, cost: 12 }])
    await expectApiError(undo(ben, 'second', { dry_run: true }), { status: 403 })
    await expectApiError(undo(ben, 'second'), { status: 403 })
    expect(await stored()).toEqual({ Rice: 65, Salt: 25 })
    // One that changed only what they may change is theirs to undo.
    await change(admin, 'third', [{ item: 'Rice', price: 70 }])
    expect(await undo(ben, 'third')).toMatchObject({ restored: 1, failed: [] })
  })

  test('a person can undo changes to rows shared with them to edit', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await readsRecords(admin, ownRows.role)
    await bring(admin, 'first', [{ item: 'Rice', price: 60 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }])
    await expectApiError(undo(ben, 'second'), { status: 403 })
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: LIST, share_name: (await ids()).Rice, person: ben.user, read: true, write: true } })
    expect((await runs(ben)).find((r) => r.run_id === 'second')).toMatchObject({ updated: 1, others: false, undo_refusal: null })
    expect(await undo(ben, 'second')).toMatchObject({ restored: 1 })
    expect(await stored()).toEqual({ Rice: 60 })
  })

  test('the history says beforehand when a person may not do what an undo does', async ({ admin, createUser }) => {
    await prices(admin)
    const clerk = await createUserWithRole(admin, createUser, { ...EVERYTHING, role: 'Past Clerk', can_delete: false })
    await bring(clerk, 'added', [{ item: 'Rice', price: 60 }])
    await expectApiError(undo(clerk, 'added'), { status: 403 })
    await change(clerk, 'changed', [{ item: 'Rice', price: 65 }])
    const said = Object.fromEntries((await runs(clerk)).map((r) => [r.run_id, r.undo_refusal]))
    expect(said).toEqual({ added: 'Undoing this removes rows, and you may not delete rows here.', changed: null })
  })

  test('an undo that left refused rows stays open: later only those are left to undo', async ({ admin }) => {
    await prices(admin)
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    await change(admin, 'second', [{ item: 'Salt', price: 25 }, { item: 'Rice', price: 60 }, { item: 'Dal', price: 90 }])
    const { Rice, Salt, Dal } = await ids()
    await makeTable(admin, { name: 'Past Order', columns: [{ column_name: 'price', column_type: 'Reference', reference_table: LIST }] })
    const order = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Past Order', row: { price: Rice } })
    expect(await undo(admin, 'second')).toMatchObject({ restored: 1, deleted: 1, failed: [{ row_id: Rice }] })
    // What the undo put back is not a later edit, nor offered as one.
    expect(await open(admin, 'second')).toMatchObject({
      run: { reverted_at: null }, rows: [{ row_id: Salt, now: 'put-back' }, { row_id: Rice, now: 'there' }, { row_id: Dal, now: 'gone' }],
    })
    await sql`delete from version where ref_name = ${order.row_id}`
    await admin.delete(`/api/table/Past%20Order/${order.row_id}?as_if_never=1`)
    // Nor is a tag: it changes nothing the import wrote.
    await admin.post('/api/tags', { table: LIST, row_id: Salt, tag: 'checked' })
    expect(await undo(admin, 'second', { dry_run: true })).toMatchObject({
      restored: 0, deleted: 1, skipped: [{ row_id: Salt, reason: 'put-back' }, { row_id: Dal, reason: 'already-gone' }],
    })
    expect(await undo(admin, 'second')).toMatchObject({ deleted: 1, failed: [] })
    expect((await runs(admin)).find((r) => r.run_id === 'second')!.reverted_at).not.toBeNull()
    expect(await stored()).toEqual({ Salt: 20 })
    // Edited after it was put back, it is an edit again.
    await change(admin, 'third', [{ item: 'Salt', price: 21 }])
    expect((await open(admin, 'second')).rows[0]).toMatchObject({ row_id: Salt, now: 'edited' })
  })

  test('an undo that only found later edits leaves the import open to undo those too', async ({ admin }) => {
    await prices(admin)
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    await change(admin, 'second', [{ item: 'Salt', price: 25 }])
    await change(admin, 'third', [{ item: 'Salt', price: 26 }])
    const { Salt } = await ids()
    expect(await undo(admin, 'second')).toMatchObject({ restored: 0, deleted: 0, skipped: [{ row_id: Salt, reason: 'edited-after' }] })
    expect((await runs(admin)).find((r) => r.run_id === 'second')!.reverted_at).toBeNull()
    expect(await undo(admin, 'second', { override: [Salt] })).toMatchObject({ restored: 1 })
    expect((await runs(admin)).find((r) => r.run_id === 'second')!.reverted_at).not.toBeNull()
  })

  test('a row two sheets of one import both wrote is one row, and goes all the way back', async ({ admin }) => {
    await prices(admin)
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    await change(admin, 'two-sheets', [{ item: 'Salt', price: 25 }, { item: 'Rice', price: 60 }])
    await change(admin, 'two-sheets', [{ item: 'Salt', price: 30 }, { item: 'Rice', price: 65 }])
    const { Salt, Rice } = await ids()
    expect((await open(admin, 'two-sheets')).rows).toEqual([{ row_id: Salt, wrote: 'changed', now: 'there' }, { row_id: Rice, wrote: 'added', now: 'there' }])
    expect(await undo(admin, 'two-sheets', { dry_run: true })).toMatchObject({ restored: 1, deleted: 1, skipped: [] })
    expect(await undo(admin, 'two-sheets')).toMatchObject({ restored: 1, skipped: [] })
    expect((await stored()).Salt).toBe(20)
  })

  test("undoing one's own rows does not close an import that also wrote an edited row they can't see", async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await readsRecords(admin, ownRows.role)
    await bring(ben, 'ben-run', [{ item: 'Rice', price: 60 }])
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }, { item: 'Salt', price: 25 }])
    await change(admin, 'third', [{ item: 'Salt', price: 26 }])
    expect(await undo(ben, 'second')).toMatchObject({ restored: 1, skipped_unseen: true })
    expect((await runs(admin)).find((r) => r.run_id === 'second')!.reverted_at).toBeNull()
  })
})

describe('#1667 where a person\'s rights stop short of an undo', () => {
  const NOT_YOURS = '403 PermissionError: This import wrote rows you may not change back, so you cannot undo it.'

  test('someone who may only look is told so beforehand, and is refused', async ({ admin, createUser }) => {
    await prices(admin)
    const looker = await createUserWithRole(admin, createUser, { role: 'Past Looker', table: LIST, can_read: true })
    await readsRecords(admin, 'Past Looker')
    await bring(admin, 'first', [{ item: 'Rice', price: 60 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }])
    expect((await runs(looker)).find((r) => r.run_id === 'second')!.undo_refusal).toBe('Undoing this changes rows back, and you may not change rows here.')
    await expectApiError(undo(looker, 'second'), { status: 403 })
    expect(await stored()).toEqual({ Rice: 65 })
  })

  test('someone who may delete only their own rows undoes no import that added another person\'s', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await grantRole(admin, { role: ownRows.role, table: LIST, can_read: true })
    await readsRecords(admin, ownRows.role)
    await bring(admin, 'admin-run', [{ item: 'Salt', price: 20 }])
    await expectApiError(undo(ben, 'admin-run'), { status: 403, message: NOT_YOURS })
    expect(await stored()).toEqual({ Salt: 20 })
  })

  test('a row outside the person\'s Data Scope, though shared with them to view, is not theirs to put back', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, keeper)
    await readsRecords(admin, keeper.role)
    await bring(admin, 'first', [{ item: 'Rice', price: 60 }, { item: 'Salt', price: 20 }])
    await change(admin, 'second', [{ item: 'Rice', price: 65 }])
    const { Rice, Salt } = await ids()
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: ben.user, allow_table: LIST, for_value: Salt } })
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: LIST, share_name: Rice, person: ben.user, read: true } })
    expect((await open(ben, 'second')).rows).toMatchObject([{ row_id: Rice, wrote: 'changed' }])
    await expectApiError(undo(ben, 'second'), { status: 403, message: NOT_YOURS })
    expect(await stored()).toEqual({ Rice: 65, Salt: 20 })
  })

  /** Salt was corrected by hand, so the second import held its own price back; that import also changed Rice. */
  async function heldPrice(admin: TestClient, ben: TestClient) {
    await bring(ben, 'ben-run', [{ item: 'Rice', price: 60 }])
    await bring(admin, 'first', [{ item: 'Salt', price: 20 }])
    const { Salt } = await ids()
    const salt = await admin.get<{ updated_at: string }>(`${PATH}/${Salt}`)
    await patchDoc(admin, `${PATH}/${Salt}`, { price: 22, updated_at: salt.updated_at })
    await change(admin, 'second', [{ item: 'Rice', price: 65 }, { item: 'Salt', price: 25 }])
    expect(await sql`select ref_name, field from featherbase.import_conflict where run_id = 'second' and closed is not true`).toEqual([{ ref_name: Salt, field: 'price' }])
    return Salt!
  }

  test('an import that held a value back on a row the person can\'t read is not theirs to undo', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    await readsRecords(admin, ownRows.role)
    await heldPrice(admin, ben)
    await expectApiError(undo(ben, 'second'), { status: 403, message: NOT_YOURS })
    expect(await stored()).toEqual({ Rice: 65, Salt: 22 })
  })

  test('a value held back on a row deleted since stops no undo', async ({ admin, createUser }) => {
    await prices(admin)
    const ben = await createUserWithRole(admin, createUser, ownRows)
    const salt = await heldPrice(admin, ben)
    await sql`delete from featherbase.past_price_list where row_id = ${salt}`
    expect(await undo(admin, 'second')).toMatchObject({ restored: 1, failed: [] })
    expect(await stored()).toEqual({ Rice: 60 })
  })
})

describe('#1667 which Tables list imports, and for whom', () => {
  test('someone a single row is shared with may open the history, and sees none of it', async ({ admin, createUser }) => {
    await prices(admin)
    await bring(admin, 'admin-run', [{ item: 'Rice', price: 60 }])
    const guest = await createUser({ roles: [] })
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: LIST, share_name: (await ids()).Rice, person: guest.user, read: true } })
    expect(await runs(guest)).toEqual([])
  })

  test('a limit that is no whole number of 1 or more is refused', async ({ admin }) => {
    await prices(admin)
    for (const limit of ['0', '2.5', 'many']) await expectApiError(admin.get(`${PATH}:import-runs?limit=${limit}`), { status: 417 })
  })

  test('a settings Table keeps no imports and takes none', async ({ admin }) => {
    await makeTable(admin, { name: 'Past Settings', kind: 'settings', columns: ['title'] })
    expect(await admin.get('/api/table/Past%20Settings:import-runs')).toEqual({ runs: [], more: false })
    expect(await admin.get('/api/table/Past%20Settings:import-options')).toMatchObject({ may_add: false, may_change: false, reason: 'Rows are not imported here. Import them into the Table that holds them.' })
  })

  test('a row its Table keeps private is not told of, though a share names it', async ({ admin, createUser }) => {
    const brief = await makeTable(admin, { name: 'Past Private Brief', access_policy: { version: 1, roles: ['Past Member'], shared_column: 'shared' }, columns: ['title', 'shared:Check'] })
    await grantRole(admin, { table: brief.name, role: 'Past Member', can_read: true, can_create: true, can_write: true })
    await readsRecords(admin, 'Past Member')
    const [owner, peer] = [await createUser({ roles: ['Past Member'] }), await createUser({ roles: ['Past Member'] })]
    await owner.post(`${brief.url}:import`, { rows: [{ title: 'Plan' }], context: { run_id: 'private-run', file_name: 'p.csv' } })
    const [row] = await sql`select row_id from featherbase.past_private_brief`
    await sql`insert into share (row_id, share_table, share_name, person, read) values ('past-peer', ${brief.name}, ${row!.row_id}, ${peer.user!}, true)`
    expect(await peer.get(`${brief.url}:import-run?run_id=private-run`)).toMatchObject({ run: { inserted: 0, others: true }, rows: [] })
    expect(await owner.get(`${brief.url}:import-run?run_id=private-run`)).toMatchObject({ run: { inserted: 1, others: false } })
  })
})

describe('#1667 a Table over a connected database', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fb-past-'))
  afterAll(() => { invalidateSources(); rmSync(dir, { recursive: true, force: true }) })

  test('lists no imports and says why it takes none', async ({ admin }) => {
    writeFileSync(path.join(dir, 'past_branch.csv'), 'code,city\nB1,Lakeside\n')
    invalidateSources()
    await admin.post('/api/table/Data%20Source', { row_id: 'past-fixture', engine: 'csv-folder', root_path: dir, access: 'read_only' })
    const { created } = await admin.post<{ created: { name: string }[] }>('/api/table/Data%20Source/past-fixture:reflect', { tables: ['past_branch.csv'] })
    const url = `/api/table/${encodeURIComponent(created[0]!.name)}`
    expect(await admin.get(`${url}:import-runs`)).toEqual({ runs: [], more: false })
    expect(await admin.get(`${url}:import-options`)).toMatchObject({ may_add: false, reason: 'These rows come from another data source, so nothing can be imported into them yet.' })
  })
})
