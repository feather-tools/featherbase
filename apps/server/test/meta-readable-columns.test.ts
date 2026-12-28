// #738 (list-columns-from-the-table, Decision 2): the :meta response carries
// the caller's readable Columns, so the list never offers a column the caller
// may not read. The meta itself stays cached per Table, shared by everyone.

import { expect } from 'vitest'
import { test } from './pg-test'
import { createUserWithRole, expectStatus, grantRole, makeTable } from './fixtures'
import { getMeta } from '../src/meta'

const DT = 'Rt Salary'

async function salaryTable(admin: Parameters<typeof makeTable>[0]) {
  return makeTable(admin, {
    name: DT,
    columns: ['employee', { column_name: 'salary', column_type: 'Currency', tier: 'restricted' }],
  })
}

test('a caller who may read only basic columns is told so', async ({ admin, createUser }) => {
  const dt = await salaryTable(admin)
  const user = await createUserWithRole(admin, createUser, {
    role: 'Rt Basic Reader',
    table: DT,
    tier: 'basic',
    can_read: true,
  })
  const meta = await user.get<{ readable_columns: string[] }>(dt.metaUrl)
  expect(meta.readable_columns).toEqual(['employee'])
})

test('a caller who may read every Column is told their names', async ({ admin }) => {
  const dt = await salaryTable(admin)
  const meta = await admin.get<{ readable_columns: string[] }>(dt.metaUrl)
  expect([...meta.readable_columns].sort()).toEqual(['employee', 'salary'])
})

test("the caller's selection never reaches the cached meta", async ({ admin }) => {
  const dt = await salaryTable(admin)
  await admin.get(dt.metaUrl)
  expect('readable_columns' in (await getMeta(DT))).toBe(false)
})

// #1755: the rows of a sub-table arrive with their record, so their layout does too, for whoever may read them there.
test('a reader of a record is told the layout of its sub-tables, and only the columns they read in them', async ({ admin, createUser }) => {
  const line = await makeTable(admin, { name: 'Rt Line', kind: 'sub_table', columns: ['item', { column_name: 'cost', column_type: 'Currency', tier: 'restricted' }] })
  await makeTable(admin, { name: 'Rt Bill', columns: ['title', { column_name: 'lines', column_type: 'Sub-table', row_table: 'Rt Line' }] })
  await makeTable(admin, { name: 'Rt Closed Bill', columns: ['title', { column_name: 'lines', column_type: 'Sub-table', row_table: 'Rt Line', tier: 'restricted' }] })
  const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Rt Bill', row: { title: 'June', lines: [{ item: 'Rice', cost: 40 }] } })
  const reader = await createUserWithRole(admin, createUser, { role: 'Rt Bill Reader', table: 'Rt Bill', can_read: true })
  const closed = await createUserWithRole(admin, createUser, { role: 'Rt Closed Reader', table: 'Rt Closed Bill', can_read: true })
  const shown = await reader.get<{ readable_columns: string[] }>(line.metaUrl)
  expect(shown.readable_columns).toEqual(['item'])
  // Someone who may not read the sub-table on its record, and who reads no other record holding one, is refused.
  await expectStatus(await closed.fetch(line.metaUrl), 403)
  // A shared record is read whole, its sub-tables with it.
  await admin.post('/api/save_row', { table: 'Share', row: { share_table: 'Rt Bill', share_name: row_id, person: closed.user, read: true } })
  expect((await closed.get<{ readable_columns: string[] }>(line.metaUrl)).readable_columns).toEqual(['item', 'cost'])
})

// A right on the sub-table itself adds to what the record gives, and never takes from it.
test('a reader of the sub-table itself is told the columns either right gives them', async ({ admin, createUser }) => {
  const line = await makeTable(admin, { name: 'Rt Line', kind: 'sub_table', columns: ['item', { column_name: 'cost', column_type: 'Currency', tier: 'restricted' }] })
  await makeTable(admin, { name: 'Rt Order', columns: ['title', { column_name: 'lines', column_type: 'Sub-table', row_table: 'Rt Line' }] })
  await grantRole(admin, { role: 'Rt Order Reader', table: 'Rt Order', can_read: true })
  await grantRole(admin, { role: 'Rt Order Costs', table: 'Rt Order', tier: 'restricted', can_read: true })
  await grantRole(admin, { role: 'Rt Line Reader', table: 'Rt Line', can_read: true })
  const told = async (...roles: string[]) => (await (await createUser({ roles })).get<{ readable_columns: string[] }>(line.metaUrl)).readable_columns
  expect(await told('Rt Order Reader', 'Rt Order Costs', 'Rt Line Reader')).toEqual(['item', 'cost'])
  expect(await told('Rt Order Reader', 'Rt Line Reader')).toEqual(['item'])
  expect(await told('Rt Line Reader')).toEqual(['item'])
})
