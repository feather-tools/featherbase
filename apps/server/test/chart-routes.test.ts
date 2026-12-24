// #1664: GET /api/chart, the one read behind every chart: what each reader may see of the bars and of the records
// they stand for. The counting itself is in dashboard.test.ts and report-chart.test.ts.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { tableRelation } from '../src/table-engine'
import { test } from './pg-test'
import { expectApiError, grantRole, makeTable } from './fixtures'

const JOB = 'Crt Job'
const SHOP = 'Crt Shop'
type Answer = { data: { label: string; value: number; row_id?: string }[]; table?: string }
const chart = (as: TestClient, spec: object) => as.get<Answer>(`/api/chart?of=${encodeURIComponent(JSON.stringify(spec))}`)

async function jobs(admin: TestClient) {
  await makeTable(admin, { name: SHOP, id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: SHOP, row: { row_id: 'S-1', title: 'Lakeside' } })
  await makeTable(admin, { name: JOB, id_pattern: 'prompt', columns: ['title', { column_name: 'shop', column_type: 'Reference', reference_table: SHOP }] })
  await admin.post('/api/save_row', { table: JOB, row: { row_id: 'J-1', title: 'Fix the door', shop: 'S-1' } })
  await admin.post('/api/save_row', { table: JOB, row: { row_id: 'J-2', title: 'No shop' } })
}
const report = (admin: TestClient, config: object) => admin.post('/api/save_row', { table: 'Report', row: { row_id: 'Crt jobs', ref_table: JOB, report_type: 'Report Builder', config } })

describe('GET /api/chart', () => {
  test('a bar that stands for a record carries its name and its id, from a Table and from a report', async ({ admin }) => {
    await jobs(admin)
    await report(admin, { columns: ['shop'], filters: [] })
    const want = { table: SHOP, data: expect.arrayContaining([{ label: 'Lakeside', value: 1, row_id: 'S-1' }, { label: '', value: 1 }]) }
    expect(await chart(admin, { table: JOB, group_by: 'shop' })).toEqual(want)
    expect(await chart(admin, { report: 'Crt jobs', group_by: 'shop' })).toEqual(want)
  })

  test("a reader who may not read the shops gets neither a shop's name nor a way to open it", async ({ admin, createUser }) => {
    await jobs(admin)
    await grantRole(admin, { role: 'Crt Reader', table: JOB, can_read: true })
    const reader = await createUser({ roles: ['Crt Reader'] })
    const { data } = await chart(reader, { table: JOB, group_by: 'shop' })
    expect(data).toEqual(expect.arrayContaining([{ label: 'S-1', value: 1 }, { label: '', value: 1 }]))
    expect(JSON.stringify(data)).not.toContain('Lakeside')
  })

  test('a person on rows the reader may read is named, though their record is closed to the reader', async ({ admin, createUser }) => {
    await makeTable(admin, { name: JOB, id_pattern: 'prompt', columns: ['title', { column_name: 'doer', column_type: 'Reference', reference_table: 'Person' }] })
    await grantRole(admin, { role: 'Crt Reader', table: JOB, can_read: true })
    const [reader, doer] = [await createUser({ roles: ['Crt Reader'] }), await createUser({})]
    await admin.post('/api/save_row', { table: JOB, row: { row_id: 'J-1', doer: doer.user } })
    const [bar] = (await chart(reader, { table: JOB, group_by: 'doer' })).data
    expect(bar).toEqual({ label: expect.not.stringContaining('psn_'), value: 1 })
    expect((await chart(admin, { table: JOB, group_by: 'doer' })).data).toEqual([{ label: bar.label, value: 1, row_id: doer.user }])
  })

  test("a report's groups come largest first, as a Table's do", async ({ admin }) => {
    await makeTable(admin, { name: JOB, id_pattern: 'prompt', columns: ['state'] })
    await report(admin, { columns: ['state'], filters: [] })
    for (const [row_id, state] of [['1', 'Done'], ['2', 'Open'], ['3', 'Open'], ['4', 'Away']]) await admin.post('/api/save_row', { table: JOB, row: { row_id, state } })
    const want = [{ label: 'Open', value: 2 }, { label: 'Away', value: 1 }, { label: 'Done', value: 1 }]
    expect((await chart(admin, { report: 'Crt jobs', group_by: 'state' })).data).toEqual(want)
    expect((await chart(admin, { table: JOB, group_by: 'state' })).data).toEqual(want)
  })

  test('a chart counting the rows of a report counts all of them, past the first 500', async ({ admin }) => {
    await makeTable(admin, { name: JOB, columns: ['state'] })
    await report(admin, { columns: ['state'], filters: [] })
    await sql`insert into ${sql(await tableRelation(JOB))} (row_id, state, created_by, updated_by)
      select 'J-' || n, 'Open', 'Administrator', 'Administrator' from generate_series(1, 501) n`
    expect((await chart(admin, { report: 'Crt jobs', group_by: 'state' })).data).toEqual([{ label: 'Open', value: 501 }])
  }, 60_000)

  test("a report is counted by a column it does not show, and a day reads as a day, counted or not", async ({ admin }) => {
    await makeTable(admin, { name: JOB, id_pattern: 'prompt', columns: ['title', { column_name: 'day', column_type: 'Date' }, { column_name: 'minutes', column_type: 'Int' }] })
    await report(admin, { columns: ['title'], filters: [] })
    await admin.post('/api/save_row', { table: JOB, row: { row_id: 'J-1', title: 'Paint', day: '2026-12-22', minutes: 5 } })
    expect((await chart(admin, { report: 'Crt jobs', group_by: 'day' })).data).toEqual([{ label: '2026-12-22', value: 1 }])
    await admin.post('/api/save_row', { table: 'Report', row: { row_id: 'Crt days', ref_table: JOB, report_type: 'Report Builder', config: { columns: ['day', 'minutes'] } } })
    // one bar a row: it opens the row
    expect(await chart(admin, { report: 'Crt days' })).toEqual({ table: JOB, data: [{ label: '2026-12-22', value: 5, row_id: 'J-1' }] })
  })

  test('bars for who created a row name the person, and bars for the rows themselves open them', async ({ admin, createUser }) => {
    await makeTable(admin, { name: JOB, id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    await grantRole(admin, { role: 'Crt Reader', table: JOB, can_read: true, can_create: true })
    const reader = await createUser({ roles: ['Crt Reader'] })
    await reader.post('/api/save_row', { table: JOB, row: { row_id: 'J-1', title: 'Paint' } })
    const [bar] = (await chart(reader, { table: JOB, group_by: 'created_by' })).data
    expect(bar.label).not.toBe(reader.user)
    expect(bar.label).not.toBe('Unknown person')
    await report(admin, { columns: ['title'], filters: [] })
    expect(await chart(admin, { report: 'Crt jobs', label_field: 'row_id' })).toEqual({ table: JOB, data: [{ label: 'Paint', value: 0, row_id: 'J-1' }] })
    await sql`update ${sql(await tableRelation(JOB))} set created_by = 'psn_gone'`
    expect((await chart(admin, { table: JOB, group_by: 'created_by' })).data).toEqual([{ label: 'Unknown person', value: 1 }])
  })

  test('a column the reader may not read is refused as theirs not to see; one the Table lacks is unknown', async ({ admin, createUser }) => {
    await makeTable(admin, { name: JOB, id_pattern: 'prompt', columns: ['title', { column_name: 'grade', column_type: 'Data', tier: 'restricted' }] })
    await grantRole(admin, { role: 'Crt Reader', table: [JOB, 'Report'], can_read: true })
    await report(admin, { columns: ['title', 'grade'], filters: [] })
    await admin.post('/api/save_row', { table: JOB, row: { row_id: 'J-1', title: 'Paint', grade: 'A' } })
    const reader = await createUser({ roles: ['Crt Reader'] })
    for (const spec of [{ table: JOB, group_by: 'grade' }, { report: 'Crt jobs', group_by: 'grade' }, { report: 'Crt jobs' }, { table: JOB, group_by: 'title', filters: [['grade', '=', 'A']] }])
      await expectApiError(chart(reader, spec), { status: 403, type: 'PermissionError' })
    const count = (filters: unknown[]) => reader.get(`/api/number?of=${encodeURIComponent(JSON.stringify({ table: JOB, filters }))}`)
    expect(await count([['title', '=', 'Paint']])).toEqual({ count: 1 })
    await expectApiError(count([['grade', '=', 'A']]), { status: 403, type: 'PermissionError' })
    await expectApiError(count([['nope', '=', 'A']]), { status: 417, type: 'ValidationError' })
    await expectApiError(chart(reader, { table: JOB, group_by: 'nope' }), { status: 417, type: 'ValidationError' })
  })

  test('someone who may not read the Table, or the report, is refused', async ({ admin, createUser }) => {
    await jobs(admin)
    await report(admin, { columns: ['shop'], filters: [] })
    const stranger = await createUser({})
    await expectApiError(chart(stranger, { table: JOB, group_by: 'shop' }), { status: 403 })
    await expectApiError(chart(stranger, { report: 'Crt jobs', group_by: 'shop' }), { status: 403 })
  })

  test('a chart that says nothing to draw, or is not JSON, is refused in words', async ({ admin }) => {
    await expectApiError(admin.get('/api/chart'), { status: 417, type: 'ValidationError' })
    await expectApiError(admin.get('/api/number'), { status: 417, type: 'ValidationError' })
    await expectApiError(admin.get('/api/chart?of=%7B'), { status: 417, type: 'ValidationError' })
    await expectApiError(chart(admin, { table: JOB }), { status: 417, type: 'ValidationError' })
  })
})
