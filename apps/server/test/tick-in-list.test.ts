// tick-in-list (D1, D2): the column setting, and the list's own answer about
// which cells the caller may change. That answer is only worth having if it
// never disagrees with a save, so each case compares it with real saves, row
// by row, for the same person.
import { afterAll, beforeAll, describe, expect } from 'vitest'
import postgres from 'postgres'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { runViewingAs } from '../src/view-as-context'
import { writableCells } from '../src/document'
import { getMeta } from '../src/meta'
import { operationSchema, replayForward } from '../src/runtime-migrations'
import { tableDefSchema, tableRelation } from '../src/table-engine'
import { EXTERNAL_DATABASE_URL } from './external-database'
import { expectRefused, grantRole, makeTable, tableRef } from './fixtures'
import { patchDoc, test } from './pg-test'

const TASK = 'Tick Task'
const task = tableRef(TASK)
const COLUMNS = [
  'title',
  { column_name: 'done', label: 'Done', column_type: 'Check', tick_in_list: true, in_list_view: true },
  { column_name: 'checked', label: 'Checked', column_type: 'Check', tick_in_list: true, tier: 'restricted' },
  { column_name: 'synced', label: 'Synced', column_type: 'Check', tick_in_list: true, read_only: true },
]
const CELLS = ['done', 'checked', 'synced']
type List = { data: { row_id: string; updated_at: string | null }[]; writable?: Record<string, string[]> }

const listed = (as: TestClient, table = task, columns = CELLS) =>
  as.get<List>(table.listUrl({ fields: ['row_id', 'updated_at'], writable: columns, limit_page_length: 100 }))

/** What the list says `as` may change is what a save then lets them change, for every listed row and column. */
async function agrees(as: TestClient, table = task, columns = CELLS): Promise<Record<string, string[]>> {
  const { data, writable } = await listed(as, table, columns)
  const saved: Record<string, string[]> = Object.fromEntries(columns.map((c) => [c, []]))
  for (const row of data) {
    let stamp = row.updated_at
    for (const column of columns) {
      const stored = async () => (await sql`select ${sql(column)} as v from ${sql(await tableRelation(TASK))} where row_id = ${row.row_id}`)[0]!.v as boolean | null
      const was = await stored()
      const res = await as.fetch(table.rowUrl(row.row_id), { method: 'PATCH', body: JSON.stringify({ updated_at: stamp, [column]: !was }) })
      if (!res.ok) continue
      const after = (await res.json()) as Record<string, unknown>
      stamp = String(after.updated_at)
      // Read from the row itself: a read-only column is dropped from a save, not refused, and
      // the answer leaves out a column the person may change but not read.
      if (await stored() === !was) saved[column]!.push(row.row_id)
    }
  }
  const sorted = (cells: Record<string, string[]>) => Object.fromEntries(Object.entries(cells).map(([c, ids]) => [c, [...ids].sort()]))
  expect(sorted(writable!)).toEqual(sorted(saved))
  return sorted(saved)
}

const add = async (as: TestClient, row_id: string, values: object = {}) => {
  await as.post(task.url, { row_id, title: row_id, ...values })
}

describe('which cells the list says may be changed', () => {
  test('nothing is said unless asked, and an unknown column is refused', async ({ admin }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    await add(admin, 'a')
    expect(await admin.get<List>(task.listUrl({ fields: ['row_id'] }))).not.toHaveProperty('writable')
    // The ids it needs are read even when the caller did not list them.
    expect((await admin.get<List>(task.listUrl({ fields: ['title'], writable: ['done'] }))).writable).toEqual({ done: ['a'] })
    await expectRefused(admin.get(task.listUrl({ writable: ['nope'] })), 417, 'nope')
    await expectRefused(admin.get(task.listUrl({ writable: 'done' })), 417)
    await expectRefused(admin.get(task.listUrl({ writable: { done: true } })), 417)
  })

  test('an administrator: every column but the read-only one; a submitted or cancelled row, none', async ({ admin }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', is_submittable: true, columns: COLUMNS })
    for (const id of ['draft', 'submitted', 'cancelled']) await add(admin, id)
    for (const id of ['submitted', 'cancelled']) await admin.post(`${task.rowUrl(id)}:submit`)
    await admin.post(`${task.rowUrl('cancelled')}:cancel`)
    expect(await agrees(admin)).toEqual({ done: ['draft'], checked: ['draft'], synced: [] })
  })

  test('someone who may only look, then with one row shared to them for writing', async ({ admin, createUser }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    for (const id of ['a', 'b']) await add(admin, id)
    await grantRole(admin, { role: 'Tick Reader', table: TASK, can_read: true })
    const user = await createUser({ email: 'looks@example.com', roles: ['Tick Reader'] })
    expect(await agrees(user)).toEqual({ done: [], checked: [], synced: [] })
    await admin.post('/api/table/Share', { share_table: TASK, share_name: 'b', person: user.user, read: true, write: true })
    expect(await agrees(user)).toEqual({ done: ['b'], checked: ['b'], synced: [] })
  })

  test('own rows only, and a restricted column only on one\'s own', async ({ admin, createUser }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    await grantRole(admin, { role: 'Tick Everyone', table: TASK, can_read: true, can_create: true })
    await grantRole(admin, { role: 'Tick Own', table: TASK, own_rows_only: true, can_write: true })
    const user = await createUser({ roles: ['Tick Everyone', 'Tick Own'] })
    await add(user, 'mine')
    await add(admin, 'theirs')
    expect(await agrees(user)).toEqual({ done: ['mine'], checked: [], synced: [] })
    // Every row's basic columns, but the restricted column only on one's own rows.
    await grantRole(admin, { role: 'Tick Everyone', table: TASK, can_write: true })
    await grantRole(admin, { role: 'Tick Own', table: TASK, own_rows_only: true, can_write: true, tier: 'restricted' })
    expect(await agrees(user)).toEqual({ done: ['mine', 'theirs'], checked: ['mine'], synced: [] })
  })

  test('data scopes: a readable row outside them is not writable', async ({ admin, createUser }) => {
    const site = await makeTable(admin, { name: 'Tick Site', id_pattern: 'prompt', columns: ['title'] })
    for (const id of ['north', 'south']) await admin.post(site.url, { row_id: id, title: id })
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: [...COLUMNS, { column_name: 'site', column_type: 'Reference', reference_table: 'Tick Site' }] })
    await add(admin, 'n', { site: 'north' })
    await add(admin, 's', { site: 'south' })
    await grantRole(admin, { role: 'Tick Writer', table: [TASK, 'Tick Site'], can_read: true, can_write: true })
    const user = await createUser({ email: 'scoped@example.com', roles: ['Tick Writer'] })
    await admin.post('/api/table/Data%20Scope', { person: user.user, allow_table: 'Tick Site', for_value: 'north' })
    expect(await agrees(user)).toEqual({ done: ['n'], checked: [], synced: [] })
    // The list hides what is out of scope, so ask about it directly.
    expect(await writableCells(TASK, ['done'], ['n', 's'], user.user!)).toEqual({ done: ['n'] })
  })

  test('a view, an archived Table and one only the platform writes: none', async ({ admin }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    await add(admin, 'a')
    await admin.post('/api/table_def', { name: 'Tick Open', kind: 'view', view_of: TASK, view_filters: [['title', '=', 'a']] })
    expect(await agrees(admin, tableRef('Tick Open'))).toEqual({ done: [], checked: [], synced: [] })
    await sql`update table_def set archived_at = now() where name = ${TASK}`
    const { invalidateMeta } = await import('../src/meta')
    invalidateMeta(TASK)
    expect(await agrees(admin)).toEqual({ done: [], checked: [], synced: [] })
    const logs = tableRef('Access Log')
    expect((await admin.get<List>(logs.listUrl({ writable: ['operation'] }))).writable).toEqual({ operation: [] })
  })

  test('viewing as someone: none; acting as them: what they may', async ({ admin }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    await add(admin, 'a')
    const as = { tester: 'Administrator', person: 'Administrator', name: 'Admin' }
    const ask = () => writableCells(TASK, ['done'], ['a'], 'Administrator')
    expect(await runViewingAs(as, ask)).toEqual({ done: [] })
    expect(await runViewingAs({ ...as, acting: true, session: 's' }, ask)).toEqual({ done: ['a'] })
  })

  test('columns with rules of their own: a workflow\'s state, a sign-in switch, a value an app declares', async ({ admin, createUser }) => {
    await grantRole(admin, { role: 'Tick People', table: 'Person', can_read: true, can_write: true })
    const user = await createUser({ email: 'people@example.com', roles: ['Tick People'] })
    expect(await writableCells('Person', ['enabled'], [user.user!], user.user!)).toEqual({ enabled: [] })
    expect(await writableCells('Person', ['enabled'], [user.user!], 'Administrator')).toEqual({ enabled: [user.user] })

    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    await add(admin, 'a')
    await sql`insert into workflow (row_id, ref_table, state_field, is_active) values ('Tick Flow', ${TASK}, 'done', true)`
    expect(await writableCells(TASK, ['done', 'checked'], ['a'], 'Administrator')).toEqual({ done: [], checked: ['a'] })
  })
})

describe('a tick is an ordinary save', () => {
  test('its history names the person, the old value and the new one, and an older version is refused', async ({ admin, createUser }) => {
    await makeTable(admin, { name: TASK, id_pattern: 'prompt', columns: COLUMNS })
    await add(admin, 'Buy milk', { done: false })
    await grantRole(admin, { role: 'Tick Writer', table: TASK, can_read: true, can_write: true })
    const user = await createUser({ email: 'ticks@example.com', roles: ['Tick Writer'] })
    const [row] = (await listed(user)).data
    await patchDoc(user, task.rowUrl('Buy milk'), { updated_at: row!.updated_at, done: true })
    const [version] = await sql`select created_by, data from version where ref_table = ${TASK} and ref_name = 'Buy milk' order by created_at desc limit 1`
    expect(version).toMatchObject({ created_by: user.user, data: { changed: [['done', false, true]] } })
    await expectRefused(patchDoc(user, task.rowUrl('Buy milk'), { updated_at: row!.updated_at, done: false }), 409)
  })
})

describe('the column setting', () => {
  test('is kept through a definition read back and saved, and cleared by false', async ({ admin }) => {
    await makeTable(admin, { name: TASK, columns: COLUMNS })
    const marks = async () => Object.fromEntries((await getMeta(TASK)).columns.map((c) => [c.column_name, c.tick_in_list]))
    const def = await admin.get<{ columns: { column_name: string }[] }>(task.metaUrl)
    await admin.put(task.defUrl, def)
    expect(await marks()).toEqual({ title: false, done: true, checked: true, synced: true })
    await admin.put(task.defUrl, { ...def, columns: def.columns.map((c) => c.column_name === 'done' ? { ...c, tick_in_list: false } : c) })
    expect(await marks()).toMatchObject({ done: false, checked: true })
    await expectRefused(makeTable(admin, { name: 'Tick Bad', columns: [{ column_name: 'title', column_type: 'Data', tick_in_list: true }] }), 417)
  })

  test('an instance may turn it on or off for itself, on a yes/no column only, and saving the definition ends that', async ({ admin }) => {
    await makeTable(admin, { name: TASK, columns: ['title', 'done:Check'] })
    const override = (column_name: string) => admin.post('/api/table/Metadata%20Override', { table_name: TASK, column_name, property: 'tick_in_list', value: 'true' })
    const done = async () => (await getMeta(TASK)).columns.find((c) => c.column_name === 'done')!.tick_in_list
    await expectRefused(override('title'), 417, 'Title')
    await override('done')
    expect(await done()).toBe(true)
    const def = await admin.get<{ columns: { column_name: string }[] }>(task.metaUrl)
    await admin.put(task.defUrl, { ...def, columns: def.columns.map((c) => ({ ...c, tick_in_list: false })) })
    expect(await done()).toBe(false)
  })

  test('an app\'s upgrade step is refused on any other column, before anything runs', () => {
    const table = tableDefSchema.parse({ name: 'chores.task', label: 'Task', columns: [{ column_name: 'due', column_type: 'Date' }] })
    const step = operationSchema.parse({ kind: 'alterColumn', table: 'chores.task', column: 'due', from: { tick_in_list: null }, to: { tick_in_list: true } })
    expect(() => replayForward('chores', [table], [step])).toThrow('alterColumn chores.task.due: Due is a Date column')
  })
})

describe('a Table connected to an outside database', () => {
  let outside: ReturnType<typeof postgres>
  beforeAll(async () => {
    process.env.TICK_FIXTURE_URL = EXTERNAL_DATABASE_URL
    outside = postgres(EXTERNAL_DATABASE_URL, { max: 1 })
    await outside.unsafe(`drop schema if exists tick_fixture cascade; create schema tick_fixture;
      create table tick_fixture.chore (code text primary key, done boolean, updated_at timestamptz not null default now());
      insert into tick_fixture.chore values ('a', false), ('b', true)`)
  })
  afterAll(async () => {
    await outside.unsafe('drop schema if exists tick_fixture cascade')
    await outside.end()
  })

  test('its rows may be ticked only where the source takes changes', async ({ admin, createUser }) => {
    await admin.post('/api/table/Data%20Source', { row_id: 'tick-src', engine: 'postgres', url_env: 'TICK_FIXTURE_URL', access: 'read_write', default_schema: 'tick_fixture' })
    await admin.post('/api/table_def', { name: 'Tick Chore', data_source: 'tick-src', external_schema: 'tick_fixture', external_table: 'chore',
      external_pk: 'code', external_modified: 'updated_at', columns: [{ column_name: 'done', column_type: 'Check', tick_in_list: true }] })
    const chore = tableRef('Tick Chore')
    await grantRole(admin, { role: 'Tick Chore Reader', table: 'Tick Chore', can_read: true })
    const reader = await createUser({ roles: ['Tick Chore Reader'] })
    const { data, writable } = await listed(admin, chore, ['done'])
    expect(writable).toEqual({ done: expect.arrayContaining(['a', 'b']) })
    await patchDoc(admin, chore.rowUrl('a'), { updated_at: data.find((r) => r.row_id === 'a')!.updated_at, done: true })
    expect((await listed(reader, chore, ['done'])).writable).toEqual({ done: [] })
    const [source] = await sql`select row_id, updated_at from data_source where row_id = 'tick-src'`
    await patchDoc(admin, tableRef('Data Source').rowUrl(String(source!.row_id)), { updated_at: source!.updated_at, access: 'read_only' })
    expect((await listed(admin, chore, ['done'])).writable).toEqual({ done: [] })
  })
})
