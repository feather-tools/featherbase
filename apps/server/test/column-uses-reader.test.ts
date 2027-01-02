// #2010: a person is told only of what they may open. One narrow reader: reads the customer Table and nothing else,
// with no app, no other Table and no right to manage. Each test sets up one thing they may not open, which the
// Administrator is told of by name and the reader only as "more".
import { mkdir, writeFile } from 'node:fs/promises'
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { rowHref, tableHref } from 'shared'
import type { ColumnUses } from '../src/column-uses'
import { sql } from '../src/db'
import { discoverPackages } from '../src/runtime-packages'
import { grantRole, makeTable, tableRef } from './fixtures'
import { removeRulePackages, rulePackage } from './package-rules-world'
import { test } from './pg-test'

const DT = 'Cur Customer'
const ORDER = 'Cur Order'
const CITY = [['city', '=', 'Chennai']]
type CreateUser = (o?: { roles?: string[] }) => Promise<TestClient>

const usesOf = (client: TestClient, column = 'city') => client.get<ColumnUses>(`/api/table_def/${encodeURIComponent(DT)}/columns/${column}/uses`)
const names = (answer: ColumnUses) => answer.uses.map((use) => use.name)

/** The customer Table, an order Table that links to it, and the reader of the first. */
async function world(admin: TestClient, createUser: CreateUser) {
  await makeTable(admin, { name: DT, module: 'Custom', title_column: 'customer_name',
    columns: ['customer_name', 'city', { column_name: 'limit_reason', label: 'Limit Reason', column_type: 'Data', tier: 'restricted', needs_column: 'city' }] })
  await makeTable(admin, { name: ORDER, module: 'Custom', columns: [{ column_name: 'customer', column_type: 'Reference', reference_table: DT }] })
  await grantRole(admin, { role: 'Cur Reader', table: DT, can_read: true })
  return createUser({ roles: ['Cur Reader'] })
}

/** The Administrator is told `name`; the reader that there is more, and no word of it. */
async function onlyMore(admin: TestClient, reader: TestClient, name: string, { column = 'city', words = [name] }: { column?: string; words?: string[] } = {}) {
  expect(names(await usesOf(admin, column))).toContain(name)
  const told = await usesOf(reader, column)
  expect(told.more).toBe(true)
  for (const word of words) expect(JSON.stringify(told)).not.toContain(word)
}

afterEach(removeRulePackages)

/** "Cur App", which reads the city and has pages of its own. */
async function app(admin: TestClient) {
  const dir = await rulePackage('curapp', '', { title: 'Cur App', client: 'dist', baseTables: { read: { [DT]: ['city'] } } })
  await mkdir(`${dir}/dist`)
  await writeFile(`${dir}/dist/index.html`, '<!doctype html><title>Cur App</title>')
  expect(await discoverPackages([dir])).toEqual([])
  await admin.post('/api/install_app', { name: 'curapp' })
}
const pageDefault = (admin: TestClient) =>
  admin.put(`/api/table_view_default/${encodeURIComponent(DT)}`, { page: 'curapp:mine', settings: { group: 'city' } })

describe('#2010: what a narrow reader is told', () => {
  test('a link from a Table they cannot read', async ({ admin, createUser }) => {
    await onlyMore(admin, await world(admin, createUser), ORDER, { column: 'customer_name' })
  })

  test('a link column they may not read, of a Table they can', async ({ admin, createUser }) => {
    await world(admin, createUser)
    await makeTable(admin, { name: 'Cur Visit', module: 'Custom', columns: ['note', { column_name: 'visited', label: 'Visited', column_type: 'Reference', reference_table: DT, tier: 'restricted' }] })
    await grantRole(admin, { role: 'Cur Visit Reader', table: 'Cur Visit', can_read: true })
    const reader = await createUser({ roles: ['Cur Reader', 'Cur Visit Reader'] })
    await onlyMore(admin, reader, 'Cur Visit', { column: 'customer_name', words: ['Cur Visit', 'Visited'] })
  })

  test('a shared saved view on a Table they cannot read', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await admin.post('/api/saved_views', { table: ORDER, label: 'Orders from Chennai', shared: true, filters: [['customer', 'related', { table: DT, filters: CITY }]] })
    await onlyMore(admin, reader, 'Orders from Chennai')
  })

  test('a data sync from a Table they cannot read', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await makeTable(admin, { name: 'Cur Copy', module: 'Custom', columns: ['town'] })
    await sql`insert into featherbase.data_source (row_id) values ('cursrc')`
    await sql`insert into featherbase.table_copy ${sql({ target_table: 'Cur Copy', data_source: 'cursrc', database: 'd', source_schema: 'hr', source_table: 'people', key_column: 'town' })}`
    await sql`insert into featherbase.master_sync ${sql({ copied_table: 'Cur Copy', updated_by: 'Administrator', rule: sql.json({
      master_table: DT, source_system: 'hr', link: { table: ORDER, system_column: 's', key_column: 'k', master_column: 'customer' }, columns: { city: { source: 'town', owner: 'source' } },
    }) } as never)}`
    await onlyMore(admin, reader, `Cur Copy into ${DT}`, { words: ['Cur Copy'] })
  })

  test("how many other people arranged their list with it; their own choice they are told", async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    const choose = (client: TestClient) => client.put(`/api/user_settings/${encodeURIComponent(DT)}`, { hiddenCols: ['city'] })
    await choose(await createUser({ roles: ['Cur Reader'] }))
    await onlyMore(admin, reader, '1 other person', { words: ['other person'] })
    await choose(reader)
    expect(names(await usesOf(reader))).toContain('You')
  })

  test('a column they may not read that needs it', async ({ admin, createUser }) => {
    await onlyMore(admin, await world(admin, createUser), 'Limit Reason')
  })

  test('an app they may not open', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await app(admin)
    await onlyMore(admin, reader, 'Cur App')
  })

  test("the default view of a page of an app they may not open", async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await app(admin)
    await pageDefault(admin)
    await onlyMore(admin, reader, 'The list "mine" in Cur App', { words: ['mine', 'Cur App', 'curapp'] })
  })

  test('an app they may open, and its page, are named and open the app', async ({ admin, createUser }) => {
    await world(admin, createUser)
    await app(admin)
    await pageDefault(admin)
    // #1772: an app that declares no role is opened by being given it.
    const reader = await createUser({ roles: ['Cur Reader'] })
    await admin.post('/api/app_rights/give', { person: reader.user, app: 'curapp' })
    const { uses } = await usesOf(reader)
    expect(uses.filter((use) => use.kind !== 'Column').map((use) => [use.name, use.href])).toEqual([['The list "mine" in Cur App', '/curapp/'], ['Cur App', '/curapp/']])
  })

  test('the default view of a page the site no longer has the app of', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await pageDefault(admin)
    await onlyMore(admin, reader, 'The list "mine" in curapp', { words: ['mine', 'curapp'] })
    expect((await usesOf(admin)).uses.find((use) => use.kind === 'Default view')).toMatchObject({ href: null })
  })
})

// #2001: a Lookup or a Count is a column of the Table that holds it: told to who may read that column there.
describe('#2001: a Lookup or a Count the reader may not read', () => {
  const VISIT = 'Cur Visit'
  const REGION = 'Cur Region'
  /** Adds columns to a Table as it stands. */
  async function addColumns(admin: TestClient, table: string, ...columns: Record<string, unknown>[]) {
    const stored = (await admin.get<{ columns: Record<string, unknown>[] }>(`${tableRef(table).url}:meta`)).columns
    await admin.put(tableRef(table).defUrl, { columns: [...stored, ...columns] })
  }
  const visits = (admin: TestClient, lookup: Record<string, unknown> = {}) => makeTable(admin, { name: VISIT, module: 'Custom', columns: [
    { column_name: 'customer', column_type: 'Reference', reference_table: DT },
    { column_name: 'visit_city', label: 'Visit City', column_type: 'Lookup', lookup_reference: 'customer', lookup_column: 'city', ...lookup }] })
  /** A region Table, which each customer points at. */
  async function regions(admin: TestClient) {
    await makeTable(admin, { name: REGION, module: 'Custom', columns: ['region_name'] })
    await addColumns(admin, DT, { column_name: 'region', column_type: 'Reference', reference_table: REGION })
  }

  test('a Lookup on a Table they cannot read is only "more"; who reads that Table is told of it', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await visits(admin)
    await onlyMore(admin, reader, VISIT, { words: [VISIT, 'Visit City'] })
    await grantRole(admin, { role: 'Cur Visitor', table: VISIT, can_read: true })
    expect(names(await usesOf(await createUser({ roles: ['Cur Reader', 'Cur Visitor'] })))).toContain(VISIT)
  })

  test('a Lookup they may not read, on a Table they can', async ({ admin, createUser }) => {
    await world(admin, createUser)
    await visits(admin, { tier: 'restricted' })
    await grantRole(admin, { role: 'Cur Visitor', table: VISIT, can_read: true })
    await onlyMore(admin, await createUser({ roles: ['Cur Reader', 'Cur Visitor'] }), VISIT, { words: ['Visit City'] })
  })

  test('a Count on a Table they cannot read, by the column it filters by and the one it counts through', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await regions(admin)
    await addColumns(admin, REGION, { column_name: 'chennai_customers', label: 'Chennai Customers', column_type: 'Count', count_table: DT, count_reference: 'region', count_filters: [['city', '=', 'Chennai']] })
    await onlyMore(admin, reader, REGION, { words: [REGION, 'Chennai Customers'] })
    await onlyMore(admin, reader, REGION, { column: 'region', words: ['Chennai Customers'] })
    await grantRole(admin, { role: 'Cur Regional', table: REGION, can_read: true })
    expect(names(await usesOf(await createUser({ roles: ['Cur Reader', 'Cur Regional'] })))).toContain(REGION)
  })

  test('a Lookup they may not read, on the same Table, that goes through the column', async ({ admin, createUser }) => {
    const reader = await world(admin, createUser)
    await regions(admin)
    await addColumns(admin, DT, { column_name: 'region_label', label: 'Region Label', column_type: 'Lookup', lookup_reference: 'region', lookup_column: 'region_name', tier: 'restricted' })
    await onlyMore(admin, reader, 'Region Label', { column: 'region' })
  })
})
