// #2010: what uses a column, one test for each kind of thing that can name one. The world is a "Cu Customer" whose
// `city` is asked about; each test adds one use. The promises a person reads are the fenced scenarios
// (test/scenarios/tables-and-fields.test.ts, agent-access.test.ts and the web's).
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { rowHref, tableHref } from 'shared'
import { NOT_KNOWN, type ColumnUses } from '../src/column-uses'
import { sql } from '../src/db'
import { invalidateMeta } from '../src/meta'
import { discoverPackages } from '../src/runtime-packages'
import { expectRefused, grantRole, makeTable, tableRef } from './fixtures'
import { removeRulePackages, rulePackage } from './package-rules-world'
import { test } from './pg-test'

const DT = 'Cu Customer'
const ORDER = 'Cu Order'

const usesOf = (client: TestClient, column = 'city', table = DT) =>
  client.get<ColumnUses>(`/api/table_def/${encodeURIComponent(table)}/columns/${column}/uses`)
const save = (admin: TestClient, table: string, row: Record<string, unknown>) =>
  admin.post<{ row_id: string }>('/api/save_row', { table, row })

/** The customer Table, plain: nothing but its own columns. */
async function customers(admin: TestClient, extra: Record<string, unknown> = {}) {
  await makeTable(admin, { name: DT, module: 'Custom', columns: ['customer_name', 'city', 'nickname', 'response_by:Datetime', 'done:Check'], ...extra })
}
/** What is listed, as "kind · name · how · after a rename". */
const lines = (answer: ColumnUses) => answer.uses.map((use) => `${use.kind} · ${use.name} · ${use.how} · ${use.after_rename}`)

afterEach(removeRulePackages)

describe('#2010: the rows that hold a value', () => {
  test('a column nothing uses says so, and what cannot be known is said', async ({ admin }) => {
    await customers(admin)
    expect(await usesOf(admin, 'nickname')).toEqual({ table: DT, column: 'nickname', rows: 0, uses: [], more: false, not_known: NOT_KNOWN })
  })

  test('counts the rows with a value, not the blank ones; a Check counts the ticked', async ({ admin }) => {
    await customers(admin)
    for (const row of [{ city: 'Chennai', done: true }, { city: 'Madurai' }, { city: '' }, {}]) await save(admin, DT, row)
    expect((await usesOf(admin)).rows).toBe(2)
    expect((await usesOf(admin, 'done')).rows).toBe(1)
  })

  test('a Sub-table column counts the records that have rows in it', async ({ admin }) => {
    await makeTable(admin, { name: 'Cu Line', module: 'Custom', kind: 'sub_table', columns: ['item'] })
    await makeTable(admin, { name: ORDER, module: 'Custom', columns: ['note', { column_name: 'lines', column_type: 'Sub-table', row_table: 'Cu Line' }] })
    await save(admin, ORDER, { lines: [{ item: 'a' }, { item: 'b' }] })
    await save(admin, ORDER, { note: 'none' })
    expect((await usesOf(admin, 'lines', ORDER)).rows).toBe(1)
  })
})

describe('#2010: the Table itself, and other Tables', () => {
  test('its own settings', async ({ admin }) => {
    await customers(admin, { title_column: 'city', id_pattern: 'field:city', search_columns: ['city'], sort_column: 'city', correction_path: '/fix?city={city}' })
    const answer = await usesOf(admin)
    expect(lines(answer)).toEqual([
      `This Table · ${DT} · names each row · follows`,
      `This Table · ${DT} · makes each new row's id · follows`,
      `This Table · ${DT} · search matches it · follows`,
      `This Table · ${DT} · its list is sorted by it · keeps`,
      `This Table · ${DT} · the address where a row is corrected carries it · keeps`,
    ])
    expect(answer.uses[0]).toMatchObject({ record: { table: 'Table', row_id: DT }, href: `${tableHref(DT)}/settings` })
  })

  test('a column kept for some people, one that needs it, and one that takes its Table from it', async ({ admin }) => {
    await makeTable(admin, { name: DT, module: 'Custom', columns: [
      { column_name: 'about', column_type: 'Reference', reference_table: 'Table', tier: 'restricted' },
      { column_name: 'about_row', label: 'About Row', column_type: 'Reference', table_column: 'about' },
      { column_name: 'reason', label: 'Reason', column_type: 'Data', needs_column: 'about' },
    ] })
    expect(lines(await usesOf(admin, 'about'))).toEqual([
      `This Table · ${DT} · only people given restricted columns may read it · follows`,
      'Column · About Row · links to a row of the Table it names · follows',
      'Column · Reason · needs it filled first · follows',
    ])
  })

  test('a view that filters on it stops the rename', async ({ admin }) => {
    await customers(admin)
    await admin.post('/api/table_def', { name: 'Cu Chennai', kind: 'view', view_of: DT, view_filters: [['city', '=', 'Chennai']] })
    expect(lines(await usesOf(admin))).toEqual(['View · Cu Chennai · chooses its rows by it · refused'])
  })

  test('links from other Tables, when it is the row\'s id or its name', async ({ admin }) => {
    await customers(admin, { title_column: 'customer_name', id_pattern: 'field:city' })
    await makeTable(admin, { name: ORDER, module: 'Custom', columns: [{ column_name: 'customer', label: 'Customer', column_type: 'Reference', reference_table: DT }] })
    const link = (answer: ColumnUses) => lines(answer).filter((line) => line.startsWith('Link'))
    expect(link(await usesOf(admin))).toEqual([`Link · ${ORDER} · its Customer holds it, as the row's id · follows`])
    expect(link(await usesOf(admin, 'customer_name'))).toEqual([`Link · ${ORDER} · its Customer shows it, as the row's name · follows`])
    expect(link(await usesOf(admin, 'nickname'))).toEqual([])
  })
})

// #2001: a Lookup or a Count names columns of its own Table and of another. Removing one from under it is not refused
// across Tables: the Lookup or the Count then shows nothing, to everyone. So the list says it.
describe('#2001: the Lookups and Counts that name it', () => {
  async function world(admin: TestClient) {
    await customers(admin, { title_column: 'customer_name' })
    await makeTable(admin, { name: ORDER, module: 'Custom', columns: [
      'note', 'stage',
      { column_name: 'customer', label: 'Customer', column_type: 'Reference', reference_table: DT },
      { column_name: 'customer_city', label: 'Customer City', column_type: 'Lookup', lookup_reference: 'customer', lookup_column: 'city' },
    ] })
    const described = (await admin.get<{ columns: Record<string, unknown>[] }>(`${tableRef(DT).url}:meta`)).columns
    await admin.put(tableRef(DT).defUrl, { columns: [...described,
      { column_name: 'orders', label: 'Orders', column_type: 'Count', count_table: ORDER, count_reference: 'customer' },
      { column_name: 'open_orders', label: 'Open Orders', column_type: 'Count', count_table: ORDER, count_reference: 'customer', count_filters: [['stage', '=', 'Open']] }] })
  }

  test('a Lookup on the same Table goes through it, and stops its removal', async ({ admin }) => {
    await world(admin)
    const answer = await usesOf(admin, 'customer', ORDER)
    expect(lines(answer)).toContain('Column · Customer City · shows a value of the row it points at · follows')
    expect(answer.uses.find((use) => use.name === 'Customer City')).toMatchObject({ stops_removal: true, href: `${tableHref(ORDER)}/settings` })
    const columns = (await admin.get<{ columns: { column_name: string }[] }>(`${tableRef(ORDER).url}:meta`)).columns
    await expectRefused(admin.fetch(tableRef(ORDER).defUrl, { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ columns: columns.filter((column) => column.column_name !== 'customer'), remove_columns: ['customer'] }) }), 417)
  })

  test('a Lookup on another Table shows it: it follows a rename, and a removal empties it', async ({ admin }) => {
    await world(admin)
    const answer = await usesOf(admin)
    expect(lines(answer)).toEqual([`Lookup · ${ORDER} · its Customer City shows it; removing the column leaves that empty for everyone · follows`])
    expect(answer.uses[0]).toMatchObject({ record: { table: 'Table', row_id: ORDER }, href: `${tableHref(ORDER)}/settings` })
    expect(answer.uses[0]).not.toHaveProperty('stops_removal')
    expect(lines(await usesOf(admin, 'nickname'))).toEqual([])
  })

  test('a Count counts through it, and another filters by it: both follow a rename, and a removal empties them', async ({ admin }) => {
    await world(admin)
    expect(lines(await usesOf(admin, 'customer', ORDER)).filter((line) => line.startsWith('Count'))).toEqual([
      // In the order of their column names.
      `Count · ${DT} · its Open Orders counts the rows that point there through it; removing the column leaves that empty for everyone · follows`,
      `Count · ${DT} · its Orders counts the rows that point there through it; removing the column leaves that empty for everyone · follows`,
    ])
    expect(lines(await usesOf(admin, 'stage', ORDER))).toEqual([
      `Count · ${DT} · its Open Orders counts only the rows it chooses; removing the column leaves that empty for everyone · follows`,
    ])
    expect(lines(await usesOf(admin, 'note', ORDER))).toEqual([])
  })
})

// On the same Table the Table is not saved without the column, so the removal is refused: the list says that, not
// that something will be empty.
describe('#2001: a Lookup or a Count of the Table\'s own rows stops the removal', () => {
  const TASK = 'Cu Task'
  async function stops(admin: TestClient, column: string, worked: Record<string, unknown>, line: string) {
    await makeTable(admin, { name: TASK, module: 'Custom', columns: ['title', 'stage'] })
    // A step at a time: the link to itself once the Table is there, then what is worked out through it.
    for (const column of [{ column_name: 'parent_task', label: 'Parent', column_type: 'Reference', reference_table: TASK }, worked]) {
      const stored = (await admin.get<{ columns: object[] }>(`${tableRef(TASK).url}:meta`)).columns
      await admin.put(tableRef(TASK).defUrl, { columns: [...stored, column] })
    }
    const answer = await usesOf(admin, column, TASK)
    expect(lines(answer)).toContain(line)
    const use = answer.uses[lines(answer).indexOf(line)]
    expect(use).toMatchObject({ stops_removal: true })
    expect(JSON.stringify(answer)).not.toContain('empty for everyone')
    const columns = (await admin.get<{ columns: { column_name: string }[] }>(`${tableRef(TASK).url}:meta`)).columns
    await expectRefused(admin.fetch(tableRef(TASK).defUrl, { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ columns: columns.filter((c) => c.column_name !== column), remove_columns: [column] }) }), 417)
  }

  test('the Reference a Count of its own rows counts through', async ({ admin }) => {
    await stops(admin, 'parent_task', { column_name: 'sub_tasks', label: 'Sub Tasks', column_type: 'Count', count_table: TASK, count_reference: 'parent_task' },
      `Count · ${TASK} · its Sub Tasks counts the rows that point there through it · follows`)
  })

  test('a column such a Count filters by', async ({ admin }) => {
    await stops(admin, 'stage', { column_name: 'open_sub_tasks', label: 'Open Sub Tasks', column_type: 'Count', count_table: TASK, count_reference: 'parent_task', count_filters: [['stage', '=', 'Open']] },
      `Count · ${TASK} · its Open Sub Tasks counts only the rows it chooses · follows`)
  })

  test('the column a Lookup of its own rows shows', async ({ admin }) => {
    await stops(admin, 'stage', { column_name: 'parent_stage', label: 'Parent Stage', column_type: 'Lookup', lookup_reference: 'parent_task', lookup_column: 'stage' },
      `Lookup · ${TASK} · its Parent Stage shows it · follows`)
  })
})

describe('#2010: lists, reports and dashboards', () => {
  test('a saved view of the Table, of a view of it, and of another Table that filters through a link', async ({ admin }) => {
    await customers(admin)
    await admin.post('/api/table_def', { name: 'Cu Named', kind: 'view', view_of: DT, view_filters: [['customer_name', '!=', 'x']] })
    await makeTable(admin, { name: ORDER, module: 'Custom', columns: [{ column_name: 'customer', column_type: 'Reference', reference_table: DT }, 'city'] })
    const view = (table: string, label: string, filters: unknown) => admin.post<{ row_id: string }>('/api/saved_views', { table, label, filters })
    const own = await view(DT, 'Own', [['city', '=', 'Chennai']])
    await view('Cu Named', 'Of the view', [['city', '=', 'Chennai']])
    await view(ORDER, 'Through the link', [['customer', 'related', { table: DT, filters: [['city', '=', 'Chennai']] }]])
    await view(ORDER, 'Its own city', [['city', '=', 'Chennai']])
    await view(DT, 'The word alone', [['customer_name', '=', 'city']])
    const answer = await usesOf(admin)
    expect(answer.uses.map((use) => use.name).sort()).toEqual(['Of the view', 'Own', 'Through the link'])
    expect(answer.uses.find((use) => use.name === 'Own')).toMatchObject({
      kind: 'Saved view', after_rename: 'keeps', record: { table: 'Saved View', row_id: own.row_id }, href: rowHref('Saved View', own.row_id),
    })
  })

  test('the link column a related filter goes through', async ({ admin }) => {
    await customers(admin)
    await makeTable(admin, { name: ORDER, module: 'Custom', columns: [{ column_name: 'customer', column_type: 'Reference', reference_table: DT }] })
    await admin.post('/api/saved_views', { table: DT, label: 'Has orders', filters: [['row_id', 'related', { table: ORDER, column: 'customer' }]] })
    expect(lines(await usesOf(admin, 'customer', ORDER))).toEqual(['Saved view · Has orders · filters by it · keeps'])
  })

  test("the Table's default view now, not an earlier one, and how people arranged their own list", async ({ admin, createUser }) => {
    await customers(admin)
    const path = `/api/table_view_default/${encodeURIComponent(DT)}`
    await admin.put(path, { settings: { sort: { field: 'nickname', dir: 'asc' } } })
    await sql`update table_view_default set created_at = created_at - interval '1 minute' where ref_table = ${DT}`
    await admin.put(path, { settings: { shownCols: ['city'] } })
    await admin.put(`/api/user_settings/${encodeURIComponent(DT)}`, { hiddenCols: ['city'] })
    await (await createUser()).put(`/api/user_settings/${encodeURIComponent(DT)}`, { sort: { field: 'city', dir: 'asc' } })
    expect(lines(await usesOf(admin))).toEqual([
      `Default view · ${DT}'s list · shows, hides, groups or sorts by it · keeps`,
      'List choices · You · arranged the list with it · keeps',
      'List choices · 1 other person · arranged the list with it · keeps',
    ])
    expect(lines(await usesOf(admin, 'nickname'))).toEqual([])
  })

  test('a report, and a dashboard that draws the Table or the report', async ({ admin }) => {
    await customers(admin)
    await save(admin, 'Report', { row_id: 'Cu Cities', ref_table: DT, report_type: 'Report Builder', config: { columns: ['customer_name'], group_by: 'city', filters: [] } })
    await save(admin, 'Report', { row_id: 'Cu In Chennai', ref_table: DT, report_type: 'Report Builder', config: { columns: ['customer_name'], filters: [['city', '=', 'Chennai']] } })
    await save(admin, 'Dashboard', { row_id: 'Cu Board', label: 'Cu Board', config: { charts: [{ label: 'By city', report: 'Cu Cities', group_by: 'city' }] } })
    await save(admin, 'Dashboard', { row_id: 'Cu Count', label: 'Cu Count', config: { cards: [{ label: 'n', table: DT, filters: [['city', '=', 'Chennai']] }] } })
    expect(lines(await usesOf(admin)).sort()).toEqual([
      'Dashboard · Cu Board · counts or draws by it · keeps',
      'Dashboard · Cu Count · counts or draws by it · keeps',
      'Report · Cu Cities · shows or groups by it · keeps',
      'Report · Cu In Chennai · filters by it · keeps',
    ])
  })
})

describe('#2010: rules', () => {
  // Each rule's own way of naming the column, and what the list says of it.
  const RULES: { table: string; kind: string; how: string; row: Record<string, unknown>; column?: string; off?: true }[] = [
    { table: 'Workflow', kind: 'Workflow', how: "keeps each row's state in it", row: { ref_table: DT, is_active: true, state_field: 'city', states: [{ state: 'Open', target_status: 'draft' }], transitions: [] } },
    { table: 'Workflow', kind: 'Workflow', how: 'a step depends on it', row: { ref_table: DT, is_active: true, state_field: 'nickname',
      states: [{ state: 'Open', target_status: 'draft' }, { state: 'Done', target_status: 'draft' }],
      transitions: [{ state: 'Open', action: 'Close', next_state: 'Done', allowed: 'System Manager', condition: 'doc.city === "Chennai"' }] } },
    { table: 'Assignment Rule', kind: 'Assignment rule', how: 'writes who is assigned into it', row: { ref_table: DT, assign_to_field: 'city', users: [] } },
    { table: 'Assignment Rule', kind: 'Assignment rule', how: 'assigns by it', row: { ref_table: DT, assign_condition: 'doc["city"] === "Chennai"', users: [] } },
    { table: 'Email Rule', kind: 'Email rule', how: 'sends by its value', row: { ref_table: DT, event: 'on_save', condition_field: 'city', condition_value: 'Chennai', recipient: 'a@example.test', enabled: true } },
    { table: 'Email Rule', kind: 'Email rule', how: 'writes it in the email', off: true, row: { ref_table: DT, event: 'on_save', recipient: 'a@example.test', message: 'From {{ doc.city }}', enabled: false } },
    { table: 'Service Level Agreement', kind: 'Deadline rule', how: 'sets the deadline by it', row: { ref_table: DT, enabled: true, priority_field: 'city', priorities: [] } },
    { table: 'Service Level Agreement', kind: 'Deadline rule', how: 'keeps the deadline in it', column: 'response_by', row: { ref_table: DT, enabled: true, priority_field: 'city', priorities: [] } },
    { table: 'Server Script', kind: 'Server script', how: 'its code names it', row: { ref_table: DT, script_type: 'Document Event', event: 'validate', script: 'doc.city = "x"', enabled: true } },
    { table: 'Client Script', kind: 'Client script', how: 'its code names it', row: { ref_table: DT, script: 'form.set("city", "x")', enabled: true } },
    { table: 'Print Format', kind: 'Print format', how: 'prints it', row: { ref_table: DT, template: '<b>{{ raw.city }}</b>' } },
  ]
  for (const { table, kind, how, row, column = 'city', off } of RULES)
    test(`${kind}: ${how}`, async ({ admin }) => {
      await customers(admin)
      await save(admin, table, { row_id: 'Cu Rule', ...row })
      const answer = await usesOf(admin, column)
      expect(answer.uses).toEqual([{ kind, name: 'Cu Rule', how, after_rename: 'keeps', record: { table, row_id: 'Cu Rule' }, href: rowHref(table, 'Cu Rule'), ...(off ? { off } : {}) }])
      // The same rule is no use of a column it does not name.
      expect((await usesOf(admin, 'done')).uses).toEqual([])
    })

  test('a setting changed here for the column, and one that names it', async ({ admin }) => {
    await customers(admin)
    const set = (row: Record<string, unknown>) => save(admin, 'Metadata Override', { table_name: DT, ...row })
    await set({ column_name: 'city', property: 'label', value: 'Town' })
    await set({ property: 'search_columns', value: 'nickname, city' })
    await set({ property: 'title_column', value: 'city' })
    expect(lines(await usesOf(admin)).sort()).toEqual([
      `Setting · ${DT}: label · sets its label here · follows`,
      `Setting · ${DT}: search_columns · names it · follows`,
      `Setting · ${DT}: title_column · names it · keeps`,
    ])
  })

  test('a column added as a Custom Field', async ({ admin }) => {
    await customers(admin)
    await save(admin, 'Custom Field', { row_id: 'Cu Extra', dt: DT, column_name: 'extra', label: 'Extra', column_type: 'Data' })
    expect(lines(await usesOf(admin, 'extra'))).toEqual(['Custom field · Cu Extra · adds the column to this Table · keeps'])
  })
})

describe('#2010: access', () => {
  test('a permission that lists the column, and one that finds the person through it', async ({ admin }) => {
    await makeTable(admin, { name: DT, module: 'Custom', columns: ['city', { column_name: 'helper', column_type: 'Reference', reference_table: 'Person' }] })
    await save(admin, 'Role', { row_id: 'Cu Clerk' })
    const columns = (await admin.get<{ columns: { row_id: string; column_name: string }[] }>(tableRef(DT).metaUrl)).columns
    const id = (name: string) => columns.find((c) => c.column_name === name)!.row_id
    await save(admin, 'Permission', { ref_table: DT, role: 'Cu Clerk', operation: 'read', column_rule: 'listed', columns: [{ target_column: id('city') }] })
    await save(admin, 'Permission', { ref_table: DT, role: 'Cu Clerk', operation: 'update', scope_mode: 'creator', person_columns: [{ target_column: id('helper') }] })
    expect(lines(await usesOf(admin))).toEqual([`Permission · Cu Clerk may read ${DT} · lists it among the columns they reach · follows`])
    expect(lines(await usesOf(admin, 'helper'))).toEqual([`Permission · Cu Clerk may update ${DT} · a row is theirs when it names them · follows`])
  })
})

describe('#2010: apps and pages', () => {
  test('an app that reads the column of a Table not its own, and one whose own Table has it', async ({ admin }) => {
    await customers(admin)
    const dir = await rulePackage('cuapp', '', { title: 'Cu App', baseTables: { read: { [DT]: ['city'] } } })
    expect(await discoverPackages([dir])).toEqual([])
    await admin.post('/api/install_app', { name: 'cuapp' })
    expect((await usesOf(admin)).uses).toEqual([{ kind: 'App', name: 'Cu App', how: 'reads it', after_rename: 'keeps', record: null, href: '/featherbase/admin/apps' }])
    expect(lines(await usesOf(admin, 'nickname'))).toEqual([])
    expect(lines(await usesOf(admin, 'body', 'cuapp.note'))).toEqual(['App · Cu App · declares it, so its code may read it · keeps'])
  })

  test('a page that places the column, and a draft only who may build sees', async ({ admin, createUser }) => {
    await customers(admin)
    await grantRole(admin, { role: 'Cu Reader', table: DT, can_read: true })
    const reader = await createUser({ roles: ['Cu Reader'] })
    await admin.post('/api/table/Page', { row_id: 'cu-board', title: 'Cu board', module: 'Custom', draft_html: `<fb-list table="${DT}" where="city = Chennai"></fb-list>` })
    expect((await usesOf(admin)).uses).toMatchObject([{ kind: 'Page', name: 'Cu board', how: 'places it in its draft', href: '/featherbase/admin/page/cu-board' }])
    expect(await usesOf(reader)).toMatchObject({ uses: [], more: true })
  })
})

describe('#2010: imports, copies and the glossary', () => {
  test('a copied Table matched by it, a sync rule that fills it, and the last import matched by it', async ({ admin }) => {
    await customers(admin)
    await makeTable(admin, { name: 'Cu Copy', module: 'Custom', columns: ['code', 'town'] })
    await makeTable(admin, { name: 'Cu Ids', module: 'Custom', columns: ['system', 'key', 'customer'] })
    await sql`insert into featherbase.data_source (row_id) values ('src')`
    await sql`insert into featherbase.table_copy ${sql({ target_table: 'Cu Copy', data_source: 'src', database: 'd', source_schema: 'hr', source_table: 'people', key_column: 'code' })}`
    await sql`insert into featherbase.master_sync ${sql({ copied_table: 'Cu Copy', updated_by: 'Administrator', rule: sql.json({
      master_table: DT, source_system: 'hr', link: { table: 'Cu Ids', system_column: 'system', key_column: 'key', master_column: 'customer' }, columns: { city: { source: 'town', owner: 'source' } },
    }) } as never)}`
    await admin.post(`${tableRef(DT).url}:import`, { key_column: 'city', columns: ['city', 'nickname'], rows: [{ city: 'Chennai', nickname: 'a' }], context: { run_id: 'r1', batch_id: 'r1', part: 1, parts: 1, file_name: 'cities.csv' } })
    expect(lines(await usesOf(admin))).toEqual([
      `Data sync · Cu Copy into ${DT} · fills it · follows`,
      'Import · cities.csv · the last file matched to rows by it; the next one will name it too · keeps',
    ])
    expect(lines(await usesOf(admin, 'code', 'Cu Copy'))).toEqual(['Copy · hr.people · matches each row by it · follows'])
    expect(lines(await usesOf(admin, 'town', 'Cu Copy'))).toEqual([`Data sync · Cu Copy into ${DT} · copies it into ${DT} · follows`])
    expect(lines(await usesOf(admin, 'key', 'Cu Ids'))).toEqual([`Data sync · Cu Copy into ${DT} · finds each row by it · follows`])
  })

  test('a glossary term that explains it', async ({ admin }) => {
    await customers(admin)
    await save(admin, 'Glossary Term', { term: 'Town', definition: 'Where the customer is', describes: [{ link_table: DT, link_column: 'city' }] })
    expect(lines(await usesOf(admin))).toEqual(['Glossary term · Town · explains it · follows'])
  })
})

describe('#2010: who is told what', () => {
  test('someone who may not read the Table, or the column, is told nothing', async ({ admin, createUser }) => {
    await makeTable(admin, { name: DT, module: 'Custom', columns: ['city', { column_name: 'limit_amount', column_type: 'Int', tier: 'restricted' }] })
    await grantRole(admin, { role: 'Cu Reader', table: DT, can_read: true })
    await expectRefused(usesOf(await createUser()), 403)
    await expectRefused(usesOf(await createUser({ roles: ['Cu Reader'] }), 'limit_amount'), 404)
    await expectRefused(usesOf(admin, 'region'), 404)
  })

  test("another person's own view is more, never named; one's own and a shared one open as a list", async ({ admin, createUser }) => {
    await customers(admin)
    await grantRole(admin, { role: 'Cu Reader', table: DT, can_read: true })
    const reader = await createUser({ roles: ['Cu Reader'] })
    const filters = [['city', '=', 'Chennai']]
    await admin.post('/api/saved_views', { table: DT, label: 'Shared', filters, shared: true })
    await reader.post('/api/saved_views', { table: DT, label: 'Mine', filters })
    expect(await usesOf(reader)).toMatchObject({ more: false })
    await admin.post('/api/saved_views', { table: DT, label: 'Private', filters })
    const answer = await usesOf(reader)
    expect(answer.more).toBe(true)
    expect(answer.uses.map((use) => use.name).sort()).toEqual(['Mine', 'Shared'])
    expect(answer.uses[0]!.href).toBe(`${tableHref(DT)}?filters=${encodeURIComponent(JSON.stringify(filters))}`)
  })

  test('the rows counted are those the person may read', async ({ admin, createUser }) => {
    await customers(admin)
    await grantRole(admin, { role: 'Cu Own', table: DT, can_read: true, can_create: true, own_rows_only: true })
    const clerk = await createUser({ roles: ['Cu Own'] })
    await save(admin, DT, { city: 'Chennai' })
    await save(clerk, DT, { city: 'Madurai' })
    expect((await usesOf(clerk)).rows).toBe(1)
    expect((await usesOf(admin)).rows).toBe(2)
  })
})

// What the list promises about a rename, held against the rename itself.
test('#2010: after a rename, what was said to follow names the new column, and the rest does not', async ({ admin }) => {
  await customers(admin, { title_column: 'city', id_pattern: 'field:city', search_columns: ['city'], sort_column: 'city', correction_path: '/fix?city={city}' })
  await admin.post('/api/saved_views', { table: DT, label: 'Chennai', filters: [['city', '=', 'Chennai']] })
  await save(admin, 'Metadata Override', { table_name: DT, column_name: 'city', property: 'label', value: 'Town' })
  await save(admin, 'Metadata Override', { table_name: DT, property: 'sort_column', value: 'city' })
  await save(admin, 'Email Rule', { row_id: 'Cu Mail', ref_table: DT, event: 'on_save', condition_field: 'city', condition_value: 'x', recipient: 'a@example.test', enabled: true })
  await save(admin, 'Glossary Term', { term: 'Town', definition: 'Where the customer is', describes: [{ link_table: DT, link_column: 'city' }] })
  const before = await usesOf(admin)
  await admin.post(`${tableRef(DT).defUrl}/rename_column`, { from: 'city', to: 'town' })
  const said = lines(before)
  expect(said.filter((line) => line.endsWith('keeps')).length).toBeGreaterThan(3)
  expect(lines(await usesOf(admin, 'town')).sort()).toEqual(said.filter((line) => line.endsWith('follows')).sort())
})

// What the list says stops a removal, held against the removal itself, sent as the Admin and an agent send it.
describe('#2010: what stops a removal', () => {
  const about = { column_name: 'city', column_type: 'Reference', reference_table: 'Table' }
  const WORLDS: [string, Record<string, unknown>][] = [
    ['a title', { title_column: 'city' }],
    ['an id pattern', { id_pattern: 'field:city' }],
    ['search', { search_columns: ['city'] }],
    ['the sort', { sort_column: 'city' }],
    ['the correction address', { correction_path: '/fix?city={city}' }],
    ['the reading layout', { reading_presentation: { title: 'city', headers: [], body: 'nickname' } }],
    ['the person column', { columns: [{ column_name: 'city', column_type: 'Reference', reference_table: 'Person' }, 'nickname'], person_column: 'city' }],
    ['a data scope', { columns: [{ column_name: 'city', column_type: 'Reference', reference_table: 'Person' }, 'nickname'], scope_on: ['city'] }],
    ['a tier', { columns: [{ column_name: 'city', column_type: 'Data', tier: 'restricted' }, 'nickname'] }],
    ['a column that needs it', { columns: ['city', { column_name: 'nickname', column_type: 'Data', needs_column: 'city' }] }],
    ['a column that takes its Table from it', { columns: [about, { column_name: 'about_row', column_type: 'Reference', table_column: 'city' }] }],
  ]
  const holds = async (admin: TestClient) => {
    const { uses } = await usesOf(admin)
    expect(uses.length).toBeGreaterThan(0)
    const def = await admin.get<{ columns: { column_name: string }[] }>(tableRef(DT).metaUrl)
    const removal = await admin.fetch(tableRef(DT).defUrl, { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...def, columns: def.columns.filter((c) => c.column_name !== 'city'), remove_columns: ['city'] }) })
    expect({ stops: uses.some((use) => use.stops_removal), removal: removal.status === 200 ? 'done' : await removal.text() })
      .toEqual(removal.status === 200 ? { stops: false, removal: 'done' } : { stops: true, removal: expect.any(String) })
    return removal.status
  }
  for (const [what, extra] of WORLDS)
    test(`${what}: said to stop it exactly when it does`, async ({ admin }) => {
      await customers(admin, extra)
      await holds(admin)
    })

  for (const property of ['title_column', 'search_columns', 'sort_column', 'person_column'])
    test(`a setting changed here, ${property}: said to stop it exactly when it does`, async ({ admin }) => {
      await customers(admin, { columns: [{ column_name: 'city', column_type: 'Reference', reference_table: 'Person' }, 'nickname'] })
      await save(admin, 'Metadata Override', { table_name: DT, property, value: 'city' })
      await holds(admin)
    })

  // The server checks the settings as they stand, overrides included: one that is replaced stops nothing.
  const person = (column_name: string) => ({ column_name, column_type: 'Reference', reference_table: 'Person' })
  for (const [property, stored] of [['sort_column', 'city'], ['search_columns', ['city']], ['person_column', 'city']] as const)
    test(`a stored ${property} that a setting changed here replaces does not stop it`, async ({ admin }) => {
      await customers(admin, { columns: [person('city'), person('helper')], [property]: stored })
      await save(admin, 'Metadata Override', { table_name: DT, property, value: 'helper' })
      expect(await holds(admin)).toBe(200)
    })

  test('a person column set here that is no link to a person has no effect, so it does not stop it', async ({ admin }) => {
    await customers(admin)
    await save(admin, 'Metadata Override', { table_name: DT, property: 'person_column', value: 'city' })
    expect(await holds(admin)).toBe(200)
  })

  test('a view that filters on it stops it; a saved view does not', async ({ admin }) => {
    await customers(admin)
    await admin.post('/api/saved_views', { table: DT, label: 'Chennai', filters: [['city', '=', 'Chennai']] })
    await admin.post('/api/table_def', { name: 'Cu Chennai', kind: 'view', view_of: DT, view_filters: [['city', '=', 'Chennai']] })
    expect(await holds(admin)).toBe(417)
    expect((await usesOf(admin)).uses.map((use) => [use.kind, use.stops_removal])).toEqual([['View', true], ['Saved view', undefined]])
  })

  test('mandatory access stops it', async ({ admin }) => {
    await customers(admin, { columns: [{ column_name: 'city', column_type: 'Check' }, 'nickname'] })
    await sql`update table_def set access_policy = ${sql.json({ version: 1, roles: ['System Manager'], shared_column: 'city' })} where name = ${DT}`
    invalidateMeta(DT)
    expect(await holds(admin)).toBe(403)
  })
})
