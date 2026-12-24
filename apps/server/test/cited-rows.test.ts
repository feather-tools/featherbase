// #1194: a Table built on an instance cites an app's rows through a text column, so a
// repair's Map and Tree (both read :connections) miss its rows. #911's "Turn
// into a link" is the fix: refused while a row names no repair, then in place.
import { expect } from 'vitest'
import { test as pgTest } from './pg-test'
import { expectStatus } from './fixtures'
import { REPAIRS } from './made-up-app'
import { Repairs } from './repairs-world'

const test = pgTest.extend(REPAIRS.pinning)
const ROWS = 'Tcr Affected Row'
const REPAIR = 'repairs.repair'
const STRAY = 'DQ-0078'

const repairColumn = (type: 'Data' | 'Reference') =>
  ({ column_name: 'repair', label: 'Repair', column_type: type, reqd: true, ...(type === 'Reference' ? { reference_table: REPAIR } : {}) })
const affected = { column_name: 'affected_row', label: 'Affected row', column_type: 'Data' }

async function world(admin: Repairs['admin'], createUser: ConstructorParameters<typeof Repairs>[1]) {
  const repair = (await new Repairs(admin, createUser).report()).row_id
  await admin.post('/api/table_def', { name: ROWS, columns: [repairColumn('Data'), affected] })
  for (const [cites, row] of [[repair, 'Plant 1100'], [repair, 'Plant 1200'], [STRAY, 'Plant 1300']])
    await admin.post('/api/save_row', { table: ROWS, row: { repair: cites, affected_row: row } })
  return repair
}

const turnIntoLink = (admin: Repairs['admin']) =>
  admin.fetch(`/api/table_def/${encodeURIComponent(ROWS)}`, {
    method: 'PUT', body: JSON.stringify({ columns: [repairColumn('Reference'), affected] }),
  })

/** What a repair's Map and Tree list: the Tables whose rows link to it, with counts. */
const cited = async (admin: Repairs['admin'], repair: string) =>
  (await admin.get<{ connections: { table: string; column: string; count: number }[] }>(
    `/api/table/${encodeURIComponent(REPAIR)}/${encodeURIComponent(repair)}:connections`)).connections.filter(c => c.table === ROWS)

const rows = async (admin: Repairs['admin']) =>
  (await admin.get<{ data: { row_id: string; updated_at: string; repair: string; affected_row: string }[] }>(
    `/api/table/${encodeURIComponent(ROWS)}?fields=${encodeURIComponent(JSON.stringify(['row_id', 'updated_at', 'repair', 'affected_row']))}&order_by=affected_row`)).data

test("while one row names no repair the link is refused, naming it, and the repair's Map lists none", async ({ admin, createUser }) => {
  const repair = await world(admin, createUser)
  expect(await cited(admin, repair)).toEqual([])
  const response = await turnIntoLink(admin)
  await expectStatus(response, 417)
  const { error } = await response.json() as { error: { fields: Record<string, string> } }
  expect(error.fields.repair).toBe(`${STRAY} names no ${REPAIR} row`)
  expect((await rows(admin)).map(r => r.repair)).toEqual([repair, repair, STRAY])
  expect(await cited(admin, repair)).toEqual([])
})

test("once that row names its repair the column becomes a link in place, and the repair's Map lists every row", async ({ admin, createUser }) => {
  const repair = await world(admin, createUser)
  const stray = (await rows(admin)).find(r => r.repair === STRAY)!
  await admin.post('/api/save_row', { table: ROWS, row: { row_id: stray.row_id, updated_at: stray.updated_at, repair } })
  await expectStatus(await turnIntoLink(admin), 200)
  expect((await rows(admin)).map(r => [r.repair, r.affected_row]))
    .toEqual([[repair, 'Plant 1100'], [repair, 'Plant 1200'], [repair, 'Plant 1300']])
  expect(await cited(admin, repair)).toMatchObject([{ table: ROWS, column: 'repair', count: 3 }])
  const history = await admin.get<{ versions: unknown[] }>(`/api/activity/${encodeURIComponent(ROWS)}/${stray.row_id}`)
  expect(JSON.stringify(history.versions)).toContain(STRAY)
})
