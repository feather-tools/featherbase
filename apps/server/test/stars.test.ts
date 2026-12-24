import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { installApp, registerApp, uninstallApp, type AppManifest } from '../src/apps'
import { viewAsRoute } from '../src/view-as'
import { test } from './pg-test'
import { createUserWithRole, expectApiError, grantRole, makeTable } from './fixtures'

// #1650: what the star routes promise beyond the spec's scenarios (test/scenarios/starred-records.test.ts).
const TASK = 'Stars Task'
type Star = { table: string; row_id: string; title: string; status: string | null; finished: boolean }
const star = (as: TestClient, row_id: string, table = TASK) => as.put('/api/stars', { table, row_id })
const stars = async (as: TestClient) => (await as.get<{ stars: Star[] }>('/api/stars')).stars
const ids = async (as: TestClient) => (await stars(as)).map((s) => s.row_id)
const move = (as: TestClient, row_id: string, above: string | null) =>
  as.post('/api/stars/move', { table: TASK, row_id, above: above && { table: TASK, row_id: above } })

async function tasks(admin: TestClient, columns: (string | Record<string, unknown>)[] = ['title', 'task_status']) {
  await makeTable(admin, { name: TASK, id_pattern: 'prompt', title_column: 'title', columns })
  for (const row_id of ['A', 'B', 'C']) await admin.post('/api/save_row', { table: TASK, row: { row_id, title: `Task ${row_id}` } })
}

describe('#1650: stars', () => {
  test('starring twice keeps one star, where it was', async ({ admin }) => {
    await tasks(admin)
    for (const id of ['A', 'B', 'A']) await star(admin, id)
    expect(await ids(admin)).toEqual(['B', 'A'])
  })

  test('a record moves above another, and an unstarred one is refused', async ({ admin }) => {
    await tasks(admin)
    for (const id of ['C', 'B', 'A']) await star(admin, id)
    await move(admin, 'C', 'B')
    expect(await ids(admin)).toEqual(['A', 'C', 'B'])
    await admin.delete(`/api/stars/${encodeURIComponent(TASK)}/B`)
    await expectApiError(move(admin, 'B', 'A'), { status: 404 })
    await expectApiError(move(admin, 'A', 'B'), { status: 404 })
    expect(await ids(admin)).toEqual(['A', 'C'])
  })

  test('rows only their creator may read are starred by their creator alone', async ({ admin, createUser }) => {
    await tasks(admin)
    const maker = await createUserWithRole(admin, createUser, { table: TASK, role: 'Stars Maker', can_read: true, can_create: true, own_rows_only: true }, { email: 'stars.maker@example.test' })
    await maker.post('/api/save_row', { table: TASK, row: { row_id: 'MINE', title: 'My own' } })
    await star(maker, 'MINE')
    await expectApiError(star(maker, 'A'), { status: 404 })
    expect(await ids(maker)).toEqual(['MINE'])
  })

  test('a status the person may not read is neither shown nor used', async ({ admin, createUser }) => {
    await tasks(admin, ['title', { column_name: 'task_status', column_type: 'Data', tier: 'restricted' }])
    await admin.post('/api/save_row', { table: TASK, row: { row_id: 'D', title: 'Task D', task_status: 'Done' } })
    const reader = await createUserWithRole(admin, createUser, { table: TASK, role: 'Stars Reader', can_read: true }, { email: 'stars.reader@example.test' })
    await star(reader, 'D')
    expect(await stars(reader)).toEqual([{ table: TASK, row_id: 'D', title: 'Task D', status: null, finished: false }])
    await star(admin, 'D')
    expect(await stars(admin)).toMatchObject([{ status: 'Done', finished: true }])
  })

  test('clearing the finished keeps the star of a finished record the person may not read now', async ({ admin, createUser }) => {
    await tasks(admin)
    await admin.post('/api/save_row', { table: TASK, row: { row_id: 'D', title: 'Task D', task_status: 'Done' } })
    const grants = await grantRole(admin, { table: TASK, role: 'All', can_read: true })
    const reader = await createUser({ email: 'stars.reader@example.test', roles: [] })
    await star(reader, 'D')
    for (const id of grants) await admin.delete(`/api/table/Permission/${id}`)
    await reader.post('/api/stars/clear_finished', {})
    await grantRole(admin, { table: TASK, role: 'All', can_read: true })
    expect(await ids(reader)).toEqual(['D'])
  })

  test('moving a star on a record closed since is refused as if it were not starred', async ({ admin, createUser }) => {
    await tasks(admin)
    const grants = await grantRole(admin, { table: TASK, role: 'All', can_read: true })
    const reader = await createUser({ email: 'stars.reader@example.test', roles: [] })
    for (const id of ['A', 'B']) await star(reader, id)
    for (const id of grants) await admin.delete(`/api/table/Permission/${id}`)
    await expectApiError(move(reader, 'A', null), { status: 404, message: expect.stringContaining('Not starred') })
    await expectApiError(move(reader, 'gone', null), { status: 404, message: expect.stringContaining('Not starred') })
  })

  test("an uninstalled app's Table leaves no stars for the next install", async ({ admin }) => {
    const app = { name: 'test-stars-app', tables: [{ name: 'Stars App Item', module: 'Test', id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] }] } as AppManifest
    const add = () => admin.post('/api/save_row', { table: 'Stars App Item', row: { row_id: 'I-1', title: 'first' } })
    registerApp(app)
    try {
      await installApp(app.name)
      await add()
      await star(admin, 'I-1', 'Stars App Item')
      await uninstallApp(app.name)
      await installApp(app.name)
      await add()
      expect(await stars(admin)).toEqual([])
    } finally {
      await uninstallApp(app.name).catch(() => {})
    }
  })

  test('a star made through a view is the star of its Table', async ({ admin }) => {
    await tasks(admin)
    await admin.post('/api/table_def', { name: 'Stars Task View', kind: 'view', view_of: TASK, view_filters: [['title', '=', 'Task A']] })
    await star(admin, 'A', 'Stars Task View')
    expect(await stars(admin)).toMatchObject([{ table: TASK, row_id: 'A' }])
    await admin.delete(`/api/stars/${encodeURIComponent('Stars Task View')}/A`)
    expect(await stars(admin)).toEqual([])
  })

  test('stars follow a renamed Table and go with a deleted one', async ({ admin }) => {
    await tasks(admin)
    await star(admin, 'A')
    await admin.post(`/api/table_def/${encodeURIComponent(TASK)}/rename`, { to: 'Stars Errand' })
    expect(await stars(admin)).toMatchObject([{ table: 'Stars Errand', row_id: 'A' }])
    await admin.delete(`/api/table_def/${encodeURIComponent('Stars Errand')}`)
    expect(await sql`select 1 from starred_record where ref_table = 'Stars Errand'`).toEqual([])
  })

  test('a row renamed onto an id a leftover star names keeps one star', async ({ admin }) => {
    await tasks(admin)
    await star(admin, 'A')
    // A star left by an earlier row of that id, as a row removed outside Featherbase would leave.
    await sql`insert into starred_record ${sql({ person: admin.user, ref_table: TASK, ref_name: 'Z', place: 99 })}`
    await admin.post(`/api/table/${encodeURIComponent(TASK)}/A:rename`, { new_name: 'Z' })
    expect(await ids(admin)).toEqual(['Z'])
  })

  test('a malformed request is refused, and viewing as someone may read stars but not change them', async ({ admin }) => {
    await expectApiError(admin.put('/api/stars', { table: TASK }), { status: 417 })
    await expectApiError(admin.post('/api/stars/move', { table: TASK, row_id: 'A' }), { status: 417 })
    expect(viewAsRoute('GET', '/api/stars', 'tester')).toBe('read')
    for (const acting of [false, true])
      for (const [method, path] of [['PUT', '/api/stars'], ['DELETE', '/api/stars/T/A'], ['POST', '/api/stars/move'], ['POST', '/api/stars/clear_finished']])
        expect(viewAsRoute(method!, path!, 'tester', acting)).toBe('refuse')
  })
})
