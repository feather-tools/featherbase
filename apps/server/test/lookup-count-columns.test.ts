// #2001: Lookup and Count columns. What a person may read through one is decided here, as one list of cases; what the
// spec promises in its own words is in scenarios/lookup-count-columns.test.ts. A made-up office: a Client has
// Projects, a Project has Tasks, and a Task may have a parent Task.
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { patchDoc, test } from './pg-test'
import { expectRefused, grantRole, makeTable, tableRef, type ColumnSpec } from './fixtures'
import { sql } from '../src/db'
import { invalidateMeta } from '../src/meta'
import { operationSchema, replayForward } from '../src/runtime-migrations'
import { discoverPackages } from '../src/runtime-packages'
import { indexCountedLinks, storedRelation } from '../src/table-engine'

const CLIENT = tableRef('Lk Client')
const PROJECT = tableRef('Lk Project')
const TASK = tableRef('Lk Task')
type Who = TestClient & { user: string }
type CreateUser = (spec: { roles?: string[]; fullName?: string }) => Promise<TestClient>

const PROJECT_COLUMNS: ColumnSpec[] = [
  'title',
  { column_name: 'client', column_type: 'Reference', reference_table: CLIENT.name },
  { column_name: 'client_city', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'city' },
  { column_name: 'client_limit', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'credit_limit' },
  { column_name: 'client_since', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'since' },
]
const PROJECT_COUNTS: ColumnSpec[] = [
  { column_name: 'tasks', column_type: 'Count', count_table: TASK.name, count_reference: 'project' },
  { column_name: 'open_tasks', column_type: 'Count', count_table: TASK.name, count_reference: 'project', count_filters: [['status', '=', 'Open']] },
]
const TASK_COLUMNS: ColumnSpec[] = [
  'title',
  { column_name: 'project', column_type: 'Reference', reference_table: PROJECT.name },
  { column_name: 'status', column_type: 'Choice', choices: 'Open\nDone' },
  { column_name: 'parent_task', column_type: 'Reference', reference_table: TASK.name },
  { column_name: 'parent_title', column_type: 'Lookup', lookup_reference: 'parent_task', lookup_column: 'title' },
  { column_name: 'sub_tasks', column_type: 'Count', count_table: TASK.name, count_reference: 'parent_task' },
  { column_name: 'hours', column_type: 'Int' },
  { column_name: 'due', column_type: 'Date' },
  { column_name: 'billable', column_type: 'Check' },
  { column_name: 'rate', column_type: 'Float' },
]

/** Acme (Kochi) has Harbour Bridge, with three tasks, two of them open; Zenith (Chennai) has Metro Depot, with none;
 *  Ring Road has no client. */
async function office(admin: TestClient, more: { project?: Record<string, unknown>[]; task?: Record<string, unknown>[]; client?: Record<string, unknown>[] } = {}) {
  const withMore = (columns: ColumnSpec[], changes: Record<string, unknown>[] = []) => columns.map((column) => {
    const spec = typeof column === 'string' ? { column_name: column, column_type: 'Data' } : column
    return { ...spec, ...changes.find((change) => change.column_name === spec.column_name) }
  })
  await makeTable(admin, { name: CLIENT.name, id_pattern: 'prompt', title_column: 'name', columns: withMore([
    'name', 'city',
    { column_name: 'credit_limit', column_type: 'Currency', tier: 'restricted' },
    { column_name: 'since', column_type: 'Date' },
  ], more.client) })
  await makeTable(admin, { name: PROJECT.name, id_pattern: 'prompt', title_column: 'title', columns: withMore(PROJECT_COLUMNS, more.project) })
  await makeTable(admin, { name: TASK.name, id_pattern: 'prompt', title_column: 'title', columns: withMore(TASK_COLUMNS, more.task) })
  await admin.put(PROJECT.defUrl, { columns: withMore([...PROJECT_COLUMNS, ...PROJECT_COUNTS], more.project) })
  await admin.post(CLIENT.url, { row_id: 'Acme', name: 'Acme', city: 'Kochi', credit_limit: 5000, since: '2024-03-01' })
  await admin.post(CLIENT.url, { row_id: 'Zenith', name: 'Zenith', city: 'Chennai', credit_limit: 90, since: '2025-07-15' })
  await admin.post(PROJECT.url, { row_id: 'P-1', title: 'Harbour Bridge', client: 'Acme' })
  await admin.post(PROJECT.url, { row_id: 'P-2', title: 'Metro Depot', client: 'Zenith' })
  await admin.post(PROJECT.url, { row_id: 'P-3', title: 'Ring Road' })
  await admin.post(TASK.url, { row_id: 'T-1', title: 'Survey', project: 'P-1', status: 'Open' })
  await admin.post(TASK.url, { row_id: 'T-2', title: 'Soil test', project: 'P-1', status: 'Open', parent_task: 'T-1' })
  await admin.post(TASK.url, { row_id: 'T-3', title: 'Permit', project: 'P-1', status: 'Done', parent_task: 'T-1' })
}

const FIELDS = ['row_id', 'client_city', 'client_limit', 'client_since', 'tasks', 'open_tasks']
type Row = Record<string, unknown>
const list = async (as: TestClient, fields = FIELDS, more: Record<string, unknown> = {}) =>
  (await as.get<{ data: Row[] }>(PROJECT.listUrl({ fields, order_by: 'row_id asc', ...more }))).data
const project = (as: TestClient, id = 'P-1') => as.get<Row>(PROJECT.rowUrl(id))
const of = (rows: Row[], column: string) => rows.map((row) => row[column])
/** A change to a row as its form sends it: with the stamp of the row as loaded. The reply is the row as saved. */
const change = async (as: TestClient, url: string, values: Row) => patchDoc<Row>(as, url, { ...values, updated_at: (await as.get<Row>(url)).updated_at })

/** A person with these roles, each a plain read of one Table unless the grant says more. */
async function reader(admin: TestClient, createUser: CreateUser, grants: Record<string, Record<string, unknown>>): Promise<Who> {
  const roles: string[] = []
  for (const [table, grant] of Object.entries(grants)) {
    const role = `Lk ${table} ${JSON.stringify(grant)}`.slice(0, 60)
    await grantRole(admin, { role, table, can_read: true, ...grant })
    roles.push(role)
  }
  return createUser({ roles }) as Promise<Who>
}

describe('a Lookup and a Count, read by someone who may read everything', () => {
  test('a list and a row show the linked row\'s value and the number of rows that link here', async ({ admin }) => {
    await office(admin)
    expect(await list(admin)).toEqual([
      { row_id: 'P-1', client_city: 'Kochi', client_limit: '5000.000000000', client_since: expect.anything(), tasks: 3, open_tasks: 2 },
      { row_id: 'P-2', client_city: 'Chennai', client_limit: '90.000000000', client_since: expect.anything(), tasks: 0, open_tasks: 0 },
      { row_id: 'P-3', client_city: null, client_limit: null, client_since: null, tasks: 0, open_tasks: 0 },
    ])
    expect(await project(admin)).toMatchObject({ client_city: 'Kochi', client_limit: '5000.000000000', tasks: 3, open_tasks: 2 })
    expect(await project(admin, 'P-3')).toMatchObject({ client_city: null, tasks: 0, open_tasks: 0 })
  })

  test('the value is the linked row\'s as it is now, and a save that sends one changes nothing', async ({ admin }) => {
    await office(admin)
    await change(admin, CLIENT.rowUrl('Acme'), { city: 'Thrissur' })
    expect((await project(admin)).client_city).toBe('Thrissur')
    const saved = await change(admin, PROJECT.rowUrl('P-1'), { title: 'Harbour Bridge II', client_city: 'Madurai', tasks: 99 })
    expect(saved).toMatchObject({ title: 'Harbour Bridge II', client_city: 'Thrissur', tasks: 3 })
    expect(await project(admin)).toMatchObject({ title: 'Harbour Bridge II', client_city: 'Thrissur', tasks: 3 })
    expect((await admin.get<Row>(CLIENT.rowUrl('Acme'))).city).toBe('Thrissur')
  })

  test('a Table looks up and counts its own rows', async ({ admin }) => {
    await office(admin)
    const tasks = (await admin.get<{ data: Row[] }>(TASK.listUrl({ fields: ['row_id', 'parent_title', 'sub_tasks'], order_by: 'row_id asc' }))).data
    expect(tasks).toEqual([
      { row_id: 'T-1', parent_title: null, sub_tasks: 2 },
      { row_id: 'T-2', parent_title: 'T-1', sub_tasks: 0 },
      { row_id: 'T-3', parent_title: 'T-1', sub_tasks: 0 },
    ])
    expect(await admin.get<Row>(TASK.rowUrl('T-2'))).toMatchObject({ parent_title: 'T-1', sub_tasks: 0 })
  })

  test('a list sorts and filters by either, and counts its rows by a filter on one', async ({ admin }) => {
    await office(admin)
    await admin.post(TASK.url, { row_id: 'T-9', title: 'Fence', project: 'P-2', status: 'Open' })
    expect(of(await list(admin, ['row_id'], { filters: [['client_city', '=', 'Kochi']] }), 'row_id')).toEqual(['P-1'])
    expect(of(await list(admin, ['row_id'], { filters: [['client_city', 'like', '%nn%']] }), 'row_id')).toEqual(['P-2'])
    expect(of(await list(admin, ['row_id'], { filters: [['client_city', 'is blank', null]] }), 'row_id')).toEqual(['P-3'])
    expect(of(await list(admin, ['row_id'], { filters: [['tasks', '>', 0]] }), 'row_id')).toEqual(['P-1', 'P-2'])
    expect(of(await list(admin, ['row_id'], { order_by: 'tasks desc' }), 'row_id')).toEqual(['P-1', 'P-2', 'P-3'])
    expect(of(await list(admin, ['row_id'], { order_by: 'client_city asc', filters: [['client_city', 'is not blank', null]] }), 'row_id')).toEqual(['P-2', 'P-1'])
    const counted = await admin.get<{ total: number }>(PROJECT.listUrl({ filters: [['open_tasks', '>=', 2]] }))
    expect(counted.total).toBe(1)
  })

  test('a Count leaves retired rows out, as a list does; a Lookup still shows a retired row\'s value', async ({ admin }) => {
    await office(admin)
    await admin.post(`${TASK.rowUrl('T-3')}:retire`, { reason: 'Not needed' })
    await admin.post(`${CLIENT.rowUrl('Acme')}:retire`, { reason: 'Closed' })
    expect(await project(admin)).toMatchObject({ tasks: 2, open_tasks: 2, client_city: 'Kochi' })
  })
})

describe('how a Table describes a Lookup and a Count to whoever draws it', () => {
  const described = async (as: TestClient, table = PROJECT) =>
    Object.fromEntries((await as.get<{ columns: Row[] }>(table.metaUrl)).columns.map((column) => [column.column_name as string, column]))

  test('a Lookup as the column it shows, a Count as a whole number, both read-only and marked as worked out', async ({ admin }) => {
    await office(admin, { client: [{ column_name: 'city', column_type: 'Choice', choices: 'Kochi\nChennai' }] })
    const columns = await described(admin)
    expect(columns.client_city).toMatchObject({ column_type: 'Choice', choices: 'Kochi\nChennai', read_only: true, worked_out: 'Lookup', lookup_reference: 'client', lookup_column: 'city' })
    expect(columns.client_limit).toMatchObject({ column_type: 'Currency', read_only: true, worked_out: 'Lookup' })
    expect(columns.client_since).toMatchObject({ column_type: 'Date', worked_out: 'Lookup' })
    expect(columns.tasks).toMatchObject({ column_type: 'Int', read_only: true, worked_out: 'Count', count_table: TASK.name })
    expect(columns.client).not.toHaveProperty('worked_out')
    const task = await described(admin, TASK)
    expect(task.hours).not.toHaveProperty('worked_out')
  })

  // Every record shown is a link that opens it. A linked row's title is that row, shown by name: so a Lookup of the
  // title column is the row itself, which every screen draws as a link, as it draws the Reference.
  test('a Lookup of the linked Table\'s title column is the linked row: its id, described as a Reference to that Table', async ({ admin, createUser }) => {
    await office(admin)
    const stored = Object.values(await described(admin))
    await admin.put(PROJECT.defUrl, { columns: [...stored, { column_name: 'client_name', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'name' }] })
    expect((await described(admin)).client_name).toMatchObject({ column_type: 'Reference', reference_table: CLIENT.name, worked_out: 'Lookup', read_only: true })
    expect(await project(admin)).toMatchObject({ client_name: 'Acme' })
    expect(await project(admin, 'P-3')).toMatchObject({ client_name: null })
    expect((await described(admin, TASK)).parent_title).toMatchObject({ column_type: 'Reference', reference_table: TASK.name, worked_out: 'Lookup' })
    // Someone who may not read clients is told nothing and shown nothing; one who reads only their own sees only those.
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {} })
    expect((await described(coordinator)).client_name).toMatchObject({ column_type: 'Data', reference_table: null })
    expect(await project(coordinator)).toMatchObject({ client_name: null })
    const own = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: { own_rows_only: true } })
    expect(await project(own)).toMatchObject({ client_name: null })
  })

  test('and it is empty for who may not read that title column, though they read the Table', async ({ admin, createUser }) => {
    await office(admin, { client: [{ column_name: 'name', tier: 'restricted' }] })
    const stored = Object.values(await described(admin))
    await admin.put(PROJECT.defUrl, { columns: [...stored, { column_name: 'client_name', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'name' }] })
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: {} })
    expect(await project(admin)).toMatchObject({ client_name: 'Acme' })
    expect(await project(coordinator)).toMatchObject({ client_name: null, client_city: 'Kochi' })
    expect((await described(coordinator)).client_name).toMatchObject({ column_type: 'Data', reference_table: null })
  })

  test('a Lookup of a Reference is described as a Reference to the same Table', async ({ admin }) => {
    await office(admin)
    const stored = Object.values(await described(admin, TASK))
    await admin.put(TASK.defUrl, { columns: [...stored, { column_name: 'project_client', column_type: 'Lookup', lookup_reference: 'project', lookup_column: 'client' }] })
    expect((await described(admin, TASK)).project_client).toMatchObject({ column_type: 'Reference', reference_table: CLIENT.name, worked_out: 'Lookup' })
    expect((await admin.get<Row>(TASK.rowUrl('T-1'))).project_client).toBe('Acme')
  })

  test('to someone who may not read the linked Table, or the column, it is plain text: nothing of that Table is told', async ({ admin, createUser }) => {
    await office(admin, { client: [{ column_name: 'city', column_type: 'Choice', choices: 'Kochi\nChennai' }] })
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {} })
    expect((await described(coordinator)).client_city).toMatchObject({ column_type: 'Data', choices: null, worked_out: 'Lookup' })
    const clientReader = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: {} })
    expect((await described(clientReader)).client_city).toMatchObject({ column_type: 'Choice', choices: 'Kochi\nChennai' })
    expect((await described(clientReader)).client_limit).toMatchObject({ column_type: 'Data', worked_out: 'Lookup' })
  })

  test('a list that asks which cells may be changed is told none of a Lookup or a Count', async ({ admin }) => {
    await office(admin)
    const listed = await admin.get<{ writable: Record<string, string[]> }>(PROJECT.listUrl({ fields: ['row_id', 'client_city', 'tasks'], writable: ['title', 'client_city', 'tasks'] }))
    expect({ ...listed.writable, title: [...listed.writable.title!].sort() }).toEqual({ title: ['P-1', 'P-2', 'P-3'], client_city: [], tasks: [] })
  })

  test('a Table\'s settings send its columns back as described, and each stays what it was', async ({ admin }) => {
    await office(admin)
    const columns = Object.values(await described(admin))
    await admin.put(PROJECT.defUrl, { columns: columns.map((column) => (column.column_name === 'title' ? { ...column, label: 'Project' } : column)) })
    const after = await described(admin)
    expect(after.title.label).toBe('Project')
    expect(after.client_city).toMatchObject({ worked_out: 'Lookup', column_type: 'Data', lookup_column: 'city' })
    expect(after.tasks).toMatchObject({ worked_out: 'Count', column_type: 'Int' })
    expect(await project(admin)).toMatchObject({ client_city: 'Kochi', tasks: 3 })
  })
})

describe('a Lookup never shows more than the viewer may read on the linked Table', () => {
  test('with no right to read the linked Table it is empty, in the list and on the row, and the list still opens', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {} })
    const rows = await list(coordinator)
    expect(of(rows, 'row_id')).toEqual(['P-1', 'P-2', 'P-3'])
    expect(of(rows, 'client_city')).toEqual([null, null, null])
    expect(of(rows, 'client_limit')).toEqual([null, null, null])
    expect(await project(coordinator)).toMatchObject({ client: 'Acme', client_city: null, client_limit: null, client_since: null })
  })

  test('a column above their tier on the linked Table is empty, and the others show', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: {} })
    expect(of(await list(coordinator), 'client_city')).toEqual(['Kochi', 'Chennai', null])
    expect(of(await list(coordinator), 'client_limit')).toEqual([null, null, null])
    expect(await project(coordinator)).toMatchObject({ client_city: 'Kochi', client_limit: null })
  })

  test('a linked row outside the rows they may read is empty; their own shows', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: { own_rows_only: true, can_create: true } })
    await coordinator.post(CLIENT.url, { row_id: 'Mine', name: 'Mine', city: 'Salem' })
    await admin.post(PROJECT.url, { row_id: 'P-4', title: 'Bypass', client: 'Mine' })
    expect(of(await list(coordinator), 'client_city')).toEqual([null, null, null, 'Salem'])
    expect((await project(coordinator)).client_city).toBeNull()
    expect((await project(coordinator, 'P-4')).client_city).toBe('Salem')
  })

  test('with the Reference column itself above their tier, what it leads to is empty too', async ({ admin, createUser }) => {
    await office(admin, { project: [{ column_name: 'client', tier: 'restricted' }] })
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: {} })
    expect(of(await list(coordinator), 'client_city')).toEqual([null, null, null])
    const row = await project(coordinator)
    expect(row).not.toHaveProperty('client')
    expect(row.client_city).toBeNull()
  })

  test('a Lookup above their tier on its own Table is not theirs to read or to name', async ({ admin, createUser }) => {
    await office(admin, { project: [{ column_name: 'client_city', tier: 'restricted' }] })
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: {} })
    expect(await project(coordinator)).not.toHaveProperty('client_city')
    await expectRefused(coordinator.get(PROJECT.listUrl({ fields: ['row_id', 'client_city'] })), 417)
    await expectRefused(coordinator.get(PROJECT.listUrl({ filters: [['client_city', '=', 'Kochi']] })), 417)
  })

  test('a filter or a sort on it tells them nothing of what they may not read', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {} })
    expect(await list(coordinator, ['row_id'], { filters: [['client_city', '=', 'Kochi']] })).toEqual([])
    expect(await list(coordinator, ['row_id'], { filters: [['client_city', 'like', '%']] })).toEqual([])
    expect(of(await list(coordinator, ['row_id'], { filters: [['client_city', 'is blank', null]] }), 'row_id')).toEqual(['P-1', 'P-2', 'P-3'])
    expect(of(await list(coordinator, ['row_id'], { order_by: 'client_city desc' }), 'row_id')).toEqual(['P-1', 'P-2', 'P-3'])
    const limited = await reader(admin, createUser, { [PROJECT.name]: {}, [CLIENT.name]: {} })
    expect(await list(limited, ['row_id'], { filters: [['client_limit', '>', 100]] })).toEqual([])
  })

  test('a row opened through a share shows what its reader may read on the linked Table, no more', async ({ admin, createUser }) => {
    await office(admin)
    await grantRole(admin, { table: 'Person', role: 'Lk People', can_read: true })
    const guest = await createUser({ roles: ['Lk People'] }) as Who
    await admin.post('/api/shares', { table: PROJECT.name, row_id: 'P-1', person: guest.user, may: 'view' })
    expect(await project(guest)).toMatchObject({ title: 'Harbour Bridge', client: 'Acme', client_city: null, tasks: null })
    const clientReader = await reader(admin, createUser, { [CLIENT.name]: {}, Person: {} })
    await admin.post('/api/shares', { table: PROJECT.name, row_id: 'P-1', person: clientReader.user, may: 'view' })
    expect(await project(clientReader)).toMatchObject({ client_city: 'Kochi', client_limit: null, tasks: null })
  })
})

describe('a Count counts only the rows the viewer may read', () => {
  test('with no right to read the counted Table it is empty, not zero', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {} })
    expect(of(await list(coordinator), 'tasks')).toEqual([null, null, null])
    expect(await project(coordinator)).toMatchObject({ tasks: null, open_tasks: null })
  })

  test('and so is its total: no sum of a Count they may not work out, overall or by group', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {} })
    const q = (value: unknown) => encodeURIComponent(JSON.stringify(value))
    expect(await coordinator.get(`${PROJECT.url}:aggregate?sum=tasks`)).toEqual({ count: 3, sum: null })
    expect(await admin.get(`${PROJECT.url}:aggregate?sum=tasks`)).toEqual({ count: 3, sum: '3' })
    const summary = await coordinator.get<{ sums: Row; groups: { value: unknown; sums: Row }[] }>(`${PROJECT.url}:summary?group_by=client&sums=${q(['tasks', 'open_tasks'])}`)
    expect(summary.sums).toEqual({ tasks: null, open_tasks: null })
    expect(summary.groups.map((group) => group.sums)).toEqual([{ tasks: null, open_tasks: null }, { tasks: null, open_tasks: null }, { tasks: null, open_tasks: null }])
    // Someone who may work it out still gets 0 where nothing points: a fact they may read.
    expect((await admin.get<{ sum: string }>(`${PROJECT.url}:aggregate?sum=tasks&filters=${q([['row_id', '=', 'P-3']])}`)).sum).toBe('0')
  })

  test('with only their own rows of it, it counts those', async ({ admin, createUser }) => {
    await office(admin)
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [TASK.name]: { own_rows_only: true, can_create: true } })
    await coordinator.post(TASK.url, { row_id: 'T-8', title: 'Mine', project: 'P-1', status: 'Done' })
    expect(of(await list(coordinator), 'tasks')).toEqual([1, 0, 0])
    expect(of(await list(coordinator), 'open_tasks')).toEqual([0, 0, 0])
    expect(await project(coordinator)).toMatchObject({ tasks: 1, open_tasks: 0 })
    expect((await project(admin)).tasks).toBe(4)
  })

  test('with its Reference column above their tier there, or a column its filter names, it is empty', async ({ admin, createUser }) => {
    await office(admin, { task: [{ column_name: 'status', tier: 'restricted' }] })
    const coordinator = await reader(admin, createUser, { [PROJECT.name]: {}, [TASK.name]: {} })
    expect(await project(coordinator)).toMatchObject({ tasks: 3, open_tasks: null })
    await admin.put(TASK.defUrl, { columns: TASK_COLUMNS.map((column) => (typeof column === 'string' ? { column_name: column, column_type: 'Data' }
      : column.column_name === 'project' ? { ...column, tier: 'restricted' } : column)) })
    expect(await project(coordinator)).toMatchObject({ tasks: null, open_tasks: null })
  })
})

describe('a Lookup or a Count must name what exists', () => {
  const refused = async (admin: TestClient, table: string, column: Record<string, unknown>, message: string) => {
    const stored = (await admin.get<{ columns: Record<string, unknown>[] }>(`${tableRef(table).url}:meta`)).columns
    const res = await expectRefused(admin.fetch(tableRef(table).defUrl, { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ columns: [...stored, { column_name: 'extra', ...column }] }) }), 417)
    expect(`${res.message} ${Object.values(res.fields ?? {}).join(' ')}`).toContain(message)
  }
  const lookup = (lookup_reference?: string, lookup_column?: string) => ({ column_type: 'Lookup', lookup_reference, lookup_column })
  const count = (count_table?: string, count_reference?: string, more: object = {}) => ({ column_type: 'Count', count_table, count_reference, ...more })

  test('a Lookup names a Reference column of its Table and a stored column of the Table it points at', async ({ admin }) => {
    await office(admin)
    await refused(admin, PROJECT.name, lookup(), 'A Lookup column names a Reference column of this Table (lookup_reference) and a column of the Table it points at (lookup_column)')
    await refused(admin, PROJECT.name, lookup('title', 'city'), 'title is not a Reference column of Lk Project')
    await refused(admin, PROJECT.name, lookup('nowhere', 'city'), 'nowhere is not a Reference column of Lk Project')
    await refused(admin, PROJECT.name, lookup('client', 'town'), 'Lk Client has no column town')
    await refused(admin, TASK.name, lookup('project', 'client_city'), 'client_city of Lk Project is itself a Lookup: a Lookup shows a stored column, one step away')
    await refused(admin, TASK.name, lookup('project', 'tasks'), 'tasks of Lk Project is itself a Count: a Lookup shows a stored column, one step away')
  })

  test('a Count names a Table and a Reference column of it that points here', async ({ admin }) => {
    await office(admin)
    await refused(admin, PROJECT.name, count(), 'A Count column names a Table (count_table) and a Reference column of it that points here (count_reference)')
    await refused(admin, PROJECT.name, count('Lk Nowhere', 'project'), 'Lk Nowhere does not exist')
    await refused(admin, PROJECT.name, count(TASK.name, 'title'), 'title of Lk Task is not a Reference to Lk Project')
    await refused(admin, PROJECT.name, count(TASK.name, 'parent_task'), 'parent_task of Lk Task is not a Reference to Lk Project')
    await refused(admin, PROJECT.name, count(TASK.name, 'project', { count_filters: [['stage', '=', 'Open']] }), 'Lk Task has no column stage to filter by')
    await refused(admin, PROJECT.name, count(TASK.name, 'project', { count_filters: [['status', 'related', { table: 'Lk Task' }]] }), 'a Count filters by plain values')
  })

  test('a Count filter\'s value fits the column it filters by', async ({ admin }) => {
    await office(admin)
    const filtered = (...count_filters: unknown[]) => count(TASK.name, 'project', { count_filters })
    await refused(admin, PROJECT.name, filtered(['hours', '>', 'abc']), 'hours of Lk Task is a whole number, which "abc" is not')
    await refused(admin, PROJECT.name, filtered(['hours', '>', 2.5]), 'hours of Lk Task is a whole number, which 2.5 is not')
    await refused(admin, PROJECT.name, filtered(['due', '>=', 'soon']), 'due of Lk Task is a date (2026-03-31), which "soon" is not')
    await refused(admin, PROJECT.name, filtered(['billable', '=', 'perhaps']), 'billable of Lk Task is yes or no (true or false), which "perhaps" is not')
    await refused(admin, PROJECT.name, filtered(['status', 'in', 'Open']), 'in takes a list of values')
    await refused(admin, PROJECT.name, filtered(['hours', 'in', [1, 'two']]), 'hours of Lk Task is a whole number, which "two" is not')
    await refused(admin, PROJECT.name, filtered(['updated_at', '>', 'lately']), 'updated_at of Lk Task is a date and time, which "lately" is not')
    // What the database would refuse is refused here, in words: a day the month does not have, words after the time,
    // the year 0000, a number too long to hold.
    for (const when of ['2026-02-30', '2026-02-30 10:00', '2026-03-31 (x)', '2026-03-31 25:00', '2026-03-31T10:00:00+99'])
      await refused(admin, PROJECT.name, filtered(['updated_at', '>', when]), `updated_at of Lk Task is a date and time, which "${when}" is not`)
    await refused(admin, PROJECT.name, filtered(['due', '>', '0000-01-01']), 'due of Lk Task is a date (2026-03-31), which "0000-01-01" is not')
    await refused(admin, PROJECT.name, filtered(['rate', '>', `1${'0'.repeat(400)}`]), 'rate of Lk Task is a number, which')
    const stored = (await admin.get<{ columns: Row[] }>(PROJECT.metaUrl)).columns
    await admin.put(PROJECT.defUrl, { columns: [...stored, { column_name: 'long_tasks', ...filtered(['hours', '>', '3'], ['rate', '<', '99.5'], ['updated_at', '>', '2020-03-31'], ['created_at', '>', '2020-03-31 10:00'], ['updated_at', '>', '2020-03-31T10:00:00.123Z'], ['updated_at', '>', '2020-03-31 10:00:00+05:30'], ['due', '>=', '2026-01-01'], ['billable', '=', true], ['status', 'in', ['Open', 'Done']], ['title', 'is not blank', null]) }] })
    await admin.post(TASK.url, { row_id: 'T-9', title: 'Piling', project: 'P-1', status: 'Open', hours: 8, due: '2026-04-01', billable: true, rate: 50 })
    expect(await project(admin)).toMatchObject({ long_tasks: 1 })
  })

  test('a filter value that no longer fits its column makes the Count empty, and the row still opens', async ({ admin }) => {
    await office(admin)
    await sql`update column_def set count_filters = ${sql.json([['hours', '>', 'abc']])} where parent = ${PROJECT.name} and column_name = 'open_tasks'`
    invalidateMeta()
    expect(await project(admin)).toMatchObject({ tasks: 3, open_tasks: null })
    expect(of(await list(admin), 'open_tasks')).toEqual([null, null, null])
    // Nothing the database would refuse reaches it.
    for (const misfit of [['updated_at', '>', '2026-02-30 10:00'], ['created_at', '<', '2026-03-31 (x)'], ['due', '>', '0000-01-01'], ['rate', '>', `1${'0'.repeat(400)}`], ['hours', '>', 1e300]]) {
      await sql`update column_def set count_filters = ${sql.json([misfit])} where parent = ${PROJECT.name} and column_name = 'open_tasks'`
      invalidateMeta()
      expect(of(await list(admin), 'open_tasks'), JSON.stringify(misfit)).toEqual([null, null, null])
    }
  })

  test('only a Lookup or a Count carries their properties, and neither takes a default, a required or a unique mark', async ({ admin }) => {
    await office(admin)
    await refused(admin, PROJECT.name, { column_type: 'Data', lookup_reference: 'client', lookup_column: 'city' }, 'Only a Lookup column names lookup_reference and lookup_column')
    await refused(admin, PROJECT.name, { column_type: 'Data', count_table: TASK.name, count_reference: 'project' }, 'Only a Count column names count_table, count_reference and count_filters')
    await refused(admin, PROJECT.name, { ...lookup('client', 'city'), reqd: true }, 'is worked out, so it cannot be required, unique or have a default')
    await refused(admin, PROJECT.name, { ...count(TASK.name, 'project'), unique: true }, 'is worked out, so it cannot be required, unique or have a default')
  })

  test('a column a Lookup or a Count is worked out from cannot be removed from under it', async ({ admin }) => {
    await office(admin)
    const columns = [...PROJECT_COLUMNS, ...PROJECT_COUNTS].map((column) => (typeof column === 'string' ? { column_name: column, column_type: 'Data' } : column))
    const res = await expectRefused(admin.fetch(PROJECT.defUrl, { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ columns: columns.filter((column) => column.column_name !== 'client'), remove_columns: ['client'] }) }), 417)
    expect(`${res.message} ${JSON.stringify(res.fields)}`).toContain('client is not a Reference column of Lk Project')
  })
})

describe('a Lookup and a Count follow a rename of what they name', () => {
  const renameColumn = (admin: TestClient, table: { name: string }, from: string, to: string) =>
    admin.post(`/api/table_def/${encodeURIComponent(table.name)}/rename_column`, { from, to })

  test('the Reference a Lookup goes through, and the column it shows', async ({ admin }) => {
    await office(admin)
    await renameColumn(admin, PROJECT, 'client', 'customer')
    expect(await project(admin)).toMatchObject({ customer: 'Acme', client_city: 'Kochi' })
    await renameColumn(admin, CLIENT, 'city', 'town')
    expect(await project(admin)).toMatchObject({ client_city: 'Kochi' })
  })

  test('the Reference a Count counts through, a column it filters by, and the Table it counts', async ({ admin }) => {
    await office(admin)
    await renameColumn(admin, TASK, 'project', 'job')
    expect(await project(admin)).toMatchObject({ tasks: 3, open_tasks: 2 })
    await renameColumn(admin, TASK, 'status', 'state')
    expect(await project(admin)).toMatchObject({ tasks: 3, open_tasks: 2 })
    await admin.post(`/api/table_def/${encodeURIComponent(TASK.name)}/rename`, { to: 'Lk Job' })
    expect(await project(admin)).toMatchObject({ tasks: 3, open_tasks: 2 })
  })
})

describe("an app's upgrade step that renames what a Lookup or a Count names", () => {
  const declared = () => [
    { name: 'ws.client', columns: [{ column_name: 'city', column_type: 'Data' }] },
    { name: 'ws.project', columns: [
      { column_name: 'client', column_type: 'Reference', reference_table: 'ws.client' },
      { column_name: 'client_city', column_type: 'Lookup', lookup_reference: 'client', lookup_column: 'city' },
      { column_name: 'open_tasks', column_type: 'Count', count_table: 'ws.task', count_reference: 'project', count_filters: [['status', '=', 'Open'], ['title', 'is not blank', null]] },
    ] },
    { name: 'ws.task', columns: [
      { column_name: 'title', column_type: 'Data' },
      { column_name: 'project', column_type: 'Reference', reference_table: 'ws.project' },
      { column_name: 'status', column_type: 'Choice', choices: 'Open\nDone' },
    ] },
  ] as unknown as Parameters<typeof replayForward>[1]
  const after = (...steps: object[]) => {
    const state = replayForward('ws', declared(), steps.map((step) => operationSchema.parse(step)))
    const project = state.find((table) => table.name === 'ws.project')!
    return Object.fromEntries(project.columns.map((column) => [column.column_name, column as Row]))
  }

  test('a renameColumn step carries the Reference a Lookup goes through and the column it shows', () => {
    expect(after({ kind: 'renameColumn', table: 'ws.project', from: 'client', to: 'customer' }).client_city).toMatchObject({ lookup_reference: 'customer', lookup_column: 'city' })
    expect(after({ kind: 'renameColumn', table: 'ws.client', from: 'city', to: 'town' }).client_city).toMatchObject({ lookup_reference: 'client', lookup_column: 'town' })
    // A column of the same name on another Table is not the one shown.
    expect(after({ kind: 'renameColumn', table: 'ws.task', from: 'title', to: 'city' }, { kind: 'renameColumn', table: 'ws.task', from: 'city', to: 'town' }).client_city).toMatchObject({ lookup_column: 'city' })
  })

  test('and the Reference a Count counts through, a column it filters by, and the Table it counts', () => {
    expect(after({ kind: 'renameColumn', table: 'ws.task', from: 'project', to: 'job' }).open_tasks).toMatchObject({ count_reference: 'job' })
    expect(after({ kind: 'renameColumn', table: 'ws.task', from: 'status', to: 'state' }).open_tasks).toMatchObject({ count_filters: [['state', '=', 'Open'], ['title', 'is not blank', null]] })
    expect(after({ kind: 'renameTable', from: 'ws.task', to: 'ws.job' }).open_tasks).toMatchObject({ count_table: 'ws.job', count_reference: 'project' })
  })
})

// A Count matches the counted Table's rows to each row by its Reference column. Without an index on it, every row of a
// list scans the whole counted Table: 100,000 tasks made a list of 5,000 projects take most of a minute.
describe('the Reference a Count counts through is indexed', () => {
  /** The indexes of a Table that lead with `column`. */
  const indexesOn = async (table: string, column: string) => {
    const relation = (await storedRelation(table)).split('.').map((part) => `"${part}"`).join('.')
    return sql`select i.indexrelid from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
      where i.indrelid = to_regclass(${relation}) and a.attname = ${column}`
  }

  test('once a Table with a Count is saved, and only once however often it is saved again', async ({ admin }) => {
    await office(admin)
    expect(await indexesOn(TASK.name, 'project')).toHaveLength(1)
    const described = (await admin.get<{ columns: Row[] }>(PROJECT.metaUrl)).columns
    await admin.put(PROJECT.defUrl, { columns: described.map((column) => (column.column_name === 'title' ? { ...column, label: 'Project' } : column)) })
    expect(await indexesOn(TASK.name, 'project')).toHaveLength(1)
    // A Reference nothing counts through has none.
    expect(await indexesOn(PROJECT.name, 'client')).toHaveLength(0)
  })

  test('and it follows a rename of that Reference, with no second one made', async ({ admin }) => {
    await office(admin)
    await admin.post(`/api/table_def/${encodeURIComponent(TASK.name)}/rename_column`, { from: 'project', to: 'job' })
    expect(await indexesOn(TASK.name, 'job')).toHaveLength(1)
    const described = (await admin.get<{ columns: Row[] }>(PROJECT.metaUrl)).columns
    await admin.put(PROJECT.defUrl, { columns: described })
    expect(await indexesOn(TASK.name, 'job')).toHaveLength(1)
  })

  test('once an app whose Tables have a Count is installed, whichever of its Tables is made first', async ({ admin }) => {
    expect(await discoverPackages([resolve('../..', 'test-apps/worksite')])).toEqual([])
    await admin.post('/api/install_app', { name: 'worksite' })
    expect(await indexesOn('worksite.task', 'project')).toHaveLength(1)
  })

  test('a Count that was there before its index is given one when the server migrates', async ({ admin }) => {
    await office(admin)
    const [{ indexrelid }] = await indexesOn(TASK.name, 'project')
    await sql.unsafe(`drop index ${(await sql`select ${indexrelid}::regclass::text as name`)[0]!.name}`)
    expect(await indexesOn(TASK.name, 'project')).toHaveLength(0)
    await indexCountedLinks()
    expect(await indexesOn(TASK.name, 'project')).toHaveLength(1)
  })
})
