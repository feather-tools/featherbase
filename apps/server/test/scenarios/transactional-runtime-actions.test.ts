// transactional-runtime-actions (#1196): an app counts rows as its caller, proved through Repairs' read that counts a
// linked Table.
import { describe, expect } from 'vitest'
import { callerDocuments } from '../../src/runtime-actions'
import { grantRole, makeTable } from '../fixtures'
import { REPAIRS } from '../made-up-app'
import { test as pgTest } from '../pg-test'
import { TEAM, Repairs, setting } from '../repairs-world'
import { scenarioFor } from '../scenario'

const test = pgTest.extend(REPAIRS.pinning)
const scenario = scenarioFor(test, 'transactional-runtime-actions')
const BUYERS = 'Buyer Assignment'
const BLANK = { table: BUYERS, filters: [['role', '=', 'Buyer'], ['person', 'is blank', null]] }

/** Three rows with no buyer, and two that do not match, in a linked Table only the repairs team reads. */
async function world(admin: Repairs['admin'], createUser: Repairs['createUser']) {
  const w = await new Repairs(admin, createUser).setup()
  await makeTable(admin, { name: BUYERS, columns: ['role', 'person', 'store'] })
  await grantRole(admin, { role: TEAM, table: BUYERS, can_read: true })
  await setting(admin, 'repairs.linked_tables', [BUYERS])
  for (const row of [{ role: 'Buyer', store: 'North' }, { role: 'Buyer', store: 'South' }, { role: 'Buyer', store: 'East' },
    { role: 'Buyer', store: 'West', person: 'Asha' }, { role: 'Category head', store: 'West' }]) await admin.post('/api/save_row', { table: BUYERS, row })
  return w
}

describe('transactional-runtime-actions', () => {
  scenario('An app counts only what its caller reads', async ({ admin, createUser }, step) => {
    let w!: Repairs
    await step('a linked Table "Buyer Assignment" with 3 rows, and a person who may not read it', async () => { w = await world(admin, createUser) })
    let answer: { count: number | null } = { count: -1 }
    await step('the app counts the rows of "Buyer Assignment" for that person', async () => { answer = await w.read('count', BLANK, 'Colleague') })
    await step('there is no count', () => expect(answer.count).toBeNull())
    await step('for a person who reads it, the count is 3', async () => expect((await w.read('count', BLANK, 'Farida')).count).toBe(3))
  })
})

test("documents.count counts the app's own Tables, refuses related filters, and lets a real failure through", async ({ admin, createUser }) => {
  const w = await world(admin, createUser)
  await w.report()
  await w.assign('Bala')
  const own = callerDocuments('repairs', ['repairs.event'], 'Administrator', [BUYERS])
  expect(await own.documents.count('repairs.event', [['repair', '=', w.repair.row_id]])).toBe(1)
  await own.close()
  const related = callerDocuments('repairs', [], 'Administrator', [BUYERS])
  await expect(related.documents.count(BUYERS, [['role', 'related', {}]])).rejects.toMatchObject({ message: 'Action counts do not support cross-table related filters' })
  await expect(related.close()).rejects.toBeDefined()
  const broken = callerDocuments('repairs', [], 'Administrator', [BUYERS])
  // Not a refusal of the caller or the filter: the database's own failure is not hidden as "no count".
  await expect(broken.documents.count(BUYERS, [['created_at', '>', 'not a date']])).rejects.toBeDefined()
  await expect(broken.close()).rejects.toBeDefined()
})
