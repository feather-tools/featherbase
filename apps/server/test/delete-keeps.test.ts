import { describe, expect } from 'vitest'
import { test } from './pg-test'
import type { TestClient } from 'feather-testing-postgres'
import { createUserWithRole, expectApiError, expectRefused, makeTable, patchDoc, searchHits, type TableRef } from './fixtures'
import { sql } from '../src/db'
import { AppError } from '../src/errors'
import { registerController, unregisterController, type TableController } from '../src/controllers'

// #1966: Delete keeps the row. It leaves every list, is never refused for what the row has gathered, and comes back.
const SHOP = 'Dk Shop'
const VISIT = 'Dk Visit'

async function shops(admin: TestClient): Promise<{ shop: TableRef; visit: TableRef }> {
  const shop = await makeTable(admin, { name: SHOP, id_pattern: 'prompt', columns: ['city'] })
  const visit = await makeTable(admin, { name: VISIT, columns: [{ column_name: 'shop', column_type: 'Reference', reference_table: SHOP }] })
  for (const row_id of ['Lakeside', 'Riverbend']) await admin.post(shop.url, { row_id, city: 'Kochi' })
  return { shop, visit }
}
const listed = async (admin: TestClient, url: string) => (await admin.get<{ data: { row_id: string }[] }>(url)).data.map((r) => r.row_id)
const restore = (client: TestClient, shop: TableRef, id: string) => client.post<Record<string, unknown>>(`${shop.rowUrl(id)}:reactivate`, {})

describe('#1966 Delete keeps the row', () => {
  test('a row with history, comments, a file, a share and a row linking to it is deleted, and nothing of it is lost', async ({ admin }) => {
    const { shop, visit } = await shops(admin)
    const read = await admin.get<{ updated_at: string }>(shop.rowUrl('Lakeside'))
    await patchDoc(admin, shop.rowUrl('Lakeside'), { updated_at: read.updated_at, city: 'Pune' })
    await sql`insert into comment (row_id, ref_table, ref_name, content) values ('dk-c', ${SHOP}, 'Lakeside', 'called them today')`
    await sql`insert into file (row_id, ref_table, ref_name, file_name) values ('dk-f', ${SHOP}, 'Lakeside', 'bill.txt')`
    await sql`insert into share (row_id, share_table, share_name, person, read) values ('dk-s', ${SHOP}, 'Lakeside', 'Administrator', true)`
    const held = await admin.post<{ row_id: string }>(visit.url, { shop: 'Lakeside' })

    await admin.delete(shop.rowUrl('Lakeside'))

    expect(await listed(admin, shop.url)).toEqual(['Riverbend'])
    const kept = await admin.get<Record<string, unknown>>(shop.rowUrl('Lakeside'))
    expect(kept).toMatchObject({ city: 'Pune', retired_by: 'Administrator', retired_reason: null })
    expect(Number.isFinite(Date.parse(String(kept.retired_at)))).toBe(true)
    expect(await admin.get(visit.rowUrl(held.row_id))).toMatchObject({ shop: 'Lakeside' })
    expect(await sql`select (select count(*)::int from comment where ref_name = 'Lakeside' and ref_table = ${SHOP}) as comments,
      (select count(*)::int from file where ref_name = 'Lakeside' and ref_table = ${SHOP}) as files,
      (select count(*)::int from share where share_name = 'Lakeside' and share_table = ${SHOP}) as shares`).toEqual([{ comments: 1, files: 1, shares: 1 }])
  })

  test('it comes back as it was, and its history says who deleted it and who brought it back', async ({ admin }) => {
    const { shop } = await shops(admin)
    await admin.delete(shop.rowUrl('Lakeside'))
    expect(await restore(admin, shop, 'Lakeside')).toMatchObject({ city: 'Kochi', retired_at: null, retired_by: null })
    expect(await listed(admin, shop.url)).toEqual(['Lakeside', 'Riverbend'])
    const activity = await admin.get<{ versions: { created_by: string; data: { retirement?: unknown } }[] }>(`/api/activity/${encodeURIComponent(SHOP)}/Lakeside`)
    expect(activity.versions.flatMap((v) => (v.data.retirement ? [[v.created_by, v.data.retirement]] : []))).toEqual([
      ['Administrator', { action: 'retired', reason: '', as: 'deleted' }], ['Administrator', { action: 'reactivated', as: 'restored' }],
    ])
  })

  test('a deleted row is not deleted again, and one that is not there is not found', async ({ admin }) => {
    const { shop } = await shops(admin)
    await admin.delete(shop.rowUrl('Lakeside'))
    await expectApiError(admin.delete(shop.rowUrl('Lakeside')), { status: 417, message: expect.stringContaining('already deleted') })
    await expectRefused(admin.delete(shop.rowUrl('Nowhere')), 404)
  })

  test('deleting needs the right to delete; whoever deleted a row brings it back, whatever they may edit', async ({ admin, createUser }) => {
    const { shop } = await shops(admin)
    const editor = await createUserWithRole(admin, createUser, { role: 'Dk Editor', table: SHOP, can_read: true, can_write: true, can_delete: false })
    await expectRefused(editor.delete(shop.rowUrl('Lakeside')), 403)
    const deleter = await createUserWithRole(admin, createUser, { role: 'Dk Deleter', table: SHOP, can_read: true, can_write: false, can_delete: true }, { email: 'dk-deleter@example.com' })
    await deleter.delete(shop.rowUrl('Lakeside'))
    await admin.delete(shop.rowUrl('Riverbend'))
    // Their own comes back; one somebody else deleted needs the right to edit.
    await expectRefused(restore(deleter, shop, 'Riverbend'), 403)
    expect(await restore(deleter, shop, 'Lakeside')).toMatchObject({ retired_at: null })
    await restore(editor, shop, 'Riverbend')
  })

  test('a submitted row is cancelled first', async ({ admin }) => {
    const bill = await makeTable(admin, { name: 'Dk Bill', is_submittable: true, columns: ['note'] })
    const made = await admin.post<{ row_id: string }>(bill.url, { note: 'final' })
    await admin.post(`${bill.rowUrl(made.row_id)}:submit`, {})
    await expectApiError(admin.delete(bill.rowUrl(made.row_id)), { status: 417, message: expect.stringContaining('cancel it first') })
    expect(await admin.get(bill.rowUrl(made.row_id))).toMatchObject({ retired_at: null })
  })

  test('what a Table rules about deleting its rows still holds, and a refusal changes nothing', async ({ admin }) => {
    const { shop } = await shops(admin)
    const controller: TableController = { table: SHOP, hooks: { async on_trash({ row }) { if (row.row_id === 'Lakeside') throw new AppError('ValidationError', 'Lakeside is the head office') } } }
    registerController(controller)
    try {
      await expect(admin.delete(shop.rowUrl('Lakeside'))).rejects.toMatchObject({ message: expect.stringContaining('head office') })
      expect(await admin.get(shop.rowUrl('Lakeside'))).toMatchObject({ retired_at: null })
      await admin.delete(shop.rowUrl('Riverbend'))
    } finally {
      unregisterController(controller)
    }
  })

  test('the platform’s own records, and nested rows, end as before', async ({ admin }) => {
    const { shop } = await shops(admin)
    const said = await admin.post<{ row_id: string }>('/api/table/Comment', { ref_table: SHOP, ref_name: 'Lakeside', content: 'a note' })
    await admin.delete(`/api/table/Comment/${said.row_id}`)
    expect(await sql`select 1 from comment where row_id = ${said.row_id}`).toHaveLength(0)
    expect(await admin.get(shop.rowUrl('Lakeside'))).toMatchObject({ retired_at: null })
  })
})

describe('#1966 a row just added is taken back as if it had never been', () => {
  test('an Undo of adding it removes it, and its id is free again', async ({ admin }) => {
    const { shop } = await shops(admin)
    await admin.post(shop.url, { row_id: 'Hilltop' })
    await admin.delete(`${shop.rowUrl('Hilltop')}?as_if_never=1`)
    expect(await sql`select 1 from featherbase.dk_shop where row_id = 'Hilltop'`).toHaveLength(0)
    await admin.post(shop.url, { row_id: 'Hilltop' })
  })

  test('one that somebody has worked on since is not removed so', async ({ admin }) => {
    const { shop, visit } = await shops(admin)
    await admin.post(visit.url, { shop: 'Lakeside' })
    await expectApiError(admin.delete(`${shop.rowUrl('Lakeside')}?as_if_never=1`), { status: 417, message: expect.stringContaining('linked from') })
  })
})

// From the first review round.
describe('#1966 what the screen is told, and what finds a deleted row', () => {
  test('whoever deleted a row is offered to bring it back, and a deleted row is not offered to be deleted again', async ({ admin, createUser }) => {
    const { shop } = await shops(admin)
    const caps = (who: TestClient, id: string) => who.get<Record<string, boolean>>(`${shop.rowUrl(id)}:capabilities`)
    const deleter = await createUserWithRole(admin, createUser, { role: 'Dk Cap Deleter', table: SHOP, can_read: true, can_write: false, can_delete: true })
    expect(await caps(deleter, 'Lakeside')).toMatchObject({ keeps: true, delete: true, retire: true, reactivate: false })
    await deleter.delete(shop.rowUrl('Lakeside'))
    await admin.delete(shop.rowUrl('Riverbend'))
    expect(await caps(deleter, 'Lakeside')).toMatchObject({ reactivate: true, delete: false, retire: false })
    // One that somebody else deleted is theirs to bring back only with the right to edit.
    expect(await caps(deleter, 'Riverbend')).toMatchObject({ reactivate: false, delete: false })
  })

  test('search does not find a deleted row, and finds it again once it is back', async ({ admin }) => {
    const { shop } = await shops(admin)
    const found = async () => (await searchHits(admin, 'Lakeside')).filter((hit) => hit.table === SHOP).map((hit) => hit.row_id)
    expect(await found()).toEqual(['Lakeside'])
    await admin.delete(shop.rowUrl('Lakeside'))
    expect(await found()).toEqual([])
    await restore(admin, shop, 'Lakeside')
    expect(await found()).toEqual(['Lakeside'])
  })

  test('a name held by a deleted row says so', async ({ admin }) => {
    const { shop } = await shops(admin)
    await admin.delete(shop.rowUrl('Lakeside'))
    await expectApiError(admin.post(shop.url, { row_id: 'Lakeside' }), { status: 409, message: expect.stringContaining('already exists as a deleted record. Restore it, or use another name') })
    await expectApiError(admin.post(shop.url, { row_id: 'Riverbend' }), { status: 409, message: expect.stringMatching(/Dk Shop Riverbend already exists$/) })
  })
})

describe('#1966 Delete\'s rules hold whichever way the row is taken out of use', () => {
  test('a Table\'s rule about deleting is not run for someone who may not delete', async ({ admin, createUser }) => {
    const { shop } = await shops(admin)
    let ran = 0
    const controller: TableController = { table: SHOP, hooks: { async on_trash() { ran++ } } }
    registerController(controller)
    try {
      const reader = await createUserWithRole(admin, createUser, { role: 'Dk Reader', table: SHOP, can_read: true, can_delete: false })
      await expectRefused(reader.delete(shop.rowUrl('Lakeside')), 403)
      expect(ran).toBe(0)
      await admin.delete(shop.rowUrl('Lakeside'))
      expect(ran).toBe(1)
    } finally {
      unregisterController(controller)
    }
  })

  test('Retire, which does the same here, keeps to them: a submitted row is cancelled first, and the Table\'s rule may refuse', async ({ admin }) => {
    const bill = await makeTable(admin, { name: 'Dk Bill Two', is_submittable: true, columns: ['note'] })
    const made = await admin.post<{ row_id: string }>(bill.url, { note: 'final' })
    await admin.post(`${bill.rowUrl(made.row_id)}:submit`, {})
    await expectApiError(admin.post(`${bill.rowUrl(made.row_id)}:retire`, {}), { status: 417, message: expect.stringContaining('cancel it first') })
    const { shop } = await shops(admin)
    const controller: TableController = { table: SHOP, hooks: { async on_trash() { throw new AppError('ValidationError', 'Not this one') } } }
    registerController(controller)
    try {
      await expectApiError(admin.post(`${shop.rowUrl('Lakeside')}:retire`, { reason: 'Closed' }), { status: 417, message: expect.stringContaining('Not this one') })
      expect(await admin.get(shop.rowUrl('Lakeside'))).toMatchObject({ retired_at: null })
    } finally {
      unregisterController(controller)
    }
  })
})

// From the second review round: whatever still read a deleted row as a live one.
describe('#1966 a deleted row is out of use to what acts unasked', () => {
  test('a Table\'s rules for a save do not stand in the way of a Delete, and do of bringing the row back', async ({ admin }) => {
    const { shop } = await shops(admin)
    const controller: TableController = { table: SHOP, hooks: { async validate({ row }) { if (!row.city) throw new AppError('ValidationError', 'City is required now') } } }
    await sql`update featherbase.dk_shop set city = null where row_id = 'Lakeside'`
    registerController(controller)
    try {
      await admin.delete(shop.rowUrl('Lakeside'))
      expect((await admin.get<Record<string, unknown>>(shop.rowUrl('Lakeside'))).retired_at).not.toBeNull()
      await expectApiError(restore(admin, shop, 'Lakeside'), { status: 417, message: expect.stringContaining('City is required now') })
    } finally {
      unregisterController(controller)
    }
  })

  test('"has a visit" counts the visits a list shows; a link to a deleted shop still stands', async ({ admin }) => {
    const { shop, visit } = await shops(admin)
    const made = await admin.post<{ row_id: string }>(visit.url, { shop: 'Lakeside' })
    const withVisits = () => listed(admin, shop.listUrl({ fields: ['row_id'], filters: [['row_id', 'related', { table: VISIT, column: 'shop' }]] }))
    expect(await withVisits()).toEqual(['Lakeside'])
    await admin.delete(visit.rowUrl(made.row_id))
    expect(await withVisits()).toEqual([])
    // The other way round: the visit still names its shop once the shop is deleted.
    await restore(admin, visit, made.row_id)
    await admin.delete(shop.rowUrl('Lakeside'))
    expect(await listed(admin, visit.listUrl({ fields: ['row_id'], filters: [['shop', 'related', { table: SHOP }]] }))).toEqual([made.row_id])
  })

  test('several picked with one deleted already: that one is passed over and the rest are deleted', async ({ admin, createUser }) => {
    const { shop } = await shops(admin)
    await admin.delete(shop.rowUrl('Riverbend'))
    // It says what it deleted, and which it found deleted, so that an Undo brings back only its own.
    expect(await admin.post(`${shop.url}:bulk-delete`, { rows: ['Lakeside', 'Riverbend'] })).toEqual({ deleted: 1, already_deleted: ['Riverbend'] })
    expect((await admin.get<Record<string, unknown>>(shop.rowUrl('Lakeside'))).retired_at).not.toBeNull()
    // Someone with no right on the Table learns nothing from it.
    const stranger = await createUser()
    await expectRefused(stranger.post(`${shop.url}:bulk-delete`, { rows: ['Riverbend'] }), 403)
    const reader = await createUserWithRole(admin, createUser, { role: 'Dk Bulk Reader', table: SHOP, can_read: true, can_delete: false })
    await expectRefused(reader.post(`${shop.url}:bulk-delete`, { rows: ['Riverbend'] }), 403)
  })

  test('a submitted row is not offered a Delete that would be refused, by either name', async ({ admin }) => {
    const bill = await makeTable(admin, { name: 'Dk Bill Three', is_submittable: true, columns: ['note'] })
    const made = await admin.post<{ row_id: string }>(bill.url, { note: 'final' })
    await admin.post(`${bill.rowUrl(made.row_id)}:submit`, {})
    expect(await admin.get(`${bill.rowUrl(made.row_id)}:capabilities`)).toMatchObject({ keeps: true, delete: false, retire: false })
  })

  // From review, round three.
  test('the lines of a deleted order are in no list and no total, and are back with it', async ({ admin }) => {
    await admin.post('/api/table_def', { name: 'Dk Line', kind: 'sub_table', columns: [{ column_name: 'qty', column_type: 'Int' }] })
    const order = await makeTable(admin, { name: 'Dk Order', id_pattern: 'prompt', columns: [{ column_name: 'lines', column_type: 'Sub-table', row_table: 'Dk Line' }] })
    await admin.post(order.url, { row_id: 'O-1', lines: [{ qty: 5 }] })
    await admin.post(order.url, { row_id: 'O-2', lines: [{ qty: 2 }] })
    const lines = async (more = '') => (await admin.get<{ data: { qty: number }[] }>(`/api/table/Dk%20Line?fields=${encodeURIComponent('["qty"]')}${more}`)).data.map((r) => r.qty).sort()
    await admin.delete(order.rowUrl('O-1'))
    expect(await lines()).toEqual([2])
    expect(await admin.get(`/api/table/Dk%20Line:aggregate?sum=qty`)).toMatchObject({ count: 1, sum: '2' })
    expect(await lines('&with_retired=true')).toEqual([2, 5])
    // The order itself still shows its lines, to whoever opens it.
    expect((await admin.get<{ lines: unknown[] }>(order.rowUrl('O-1'))).lines).toHaveLength(1)
    await restore(admin, order, 'O-1')
    expect(await lines()).toEqual([2, 5])
  })

  test('"has a visit" asked through a view of the visits counts the same rows', async ({ admin }) => {
    const { shop, visit } = await shops(admin)
    await admin.post('/api/table_def', { name: 'Dk Visit View', kind: 'view', view_of: VISIT, view_filters: [['shop', '=', 'Lakeside']] })
    const made = await admin.post<{ row_id: string }>(visit.url, { shop: 'Lakeside' })
    await admin.delete(visit.rowUrl(made.row_id))
    expect(await listed(admin, shop.listUrl({ fields: ['row_id'], filters: [['row_id', 'related', { table: 'Dk Visit View', column: 'shop' }]] }))).toEqual([])
  })

  test('a job is given the rows in use when it lists, and the row it asks for by its id', async ({ admin }) => {
    const { shop } = await shops(admin)
    await admin.delete(shop.rowUrl('Lakeside'))
    const { everyRow } = await import('../src/app-jobs')
    expect((await everyRow(SHOP, {})).map((r) => r.row_id)).toEqual(['Riverbend'])
    expect((await everyRow(SHOP, { with_deleted: true })).map((r) => r.row_id).sort()).toEqual(['Lakeside', 'Riverbend'])
  })

  test('the Table\'s own layout says whether a Delete keeps its rows', async ({ admin }) => {
    const { shop } = await shops(admin)
    expect(await admin.get(`${shop.url}:meta`)).toMatchObject({ keeps_deleted: true })
    const roster = await makeTable(admin, { name: 'Dk Roster', decides_scope: true, columns: ['place'] })
    expect(await admin.get(`${roster.url}:meta`)).toMatchObject({ keeps_deleted: false })
    expect(await admin.get('/api/table/Person:meta')).toMatchObject({ keeps_deleted: false })
  })
})
