// starred-records (#1650): what the server promises about a star. The scenarios about the list, the
// sidebar and the record's page are in apps/web/test/scenarios/starred-records.test.tsx.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { grantRole, makeTable, patchDoc } from '../fixtures'

const scenario = scenarioFor(test, 'starred-records')
const TASK = 'Star Task'
const CALL = 'T-1'
const PAINT = 'T-2'
const VAN = 'T-3'
const TITLES: Record<string, string> = { [CALL]: 'Call the electrician', [PAINT]: 'Order the paint', [VAN]: 'Book the van' }

type Star = { table: string; row_id: string; title: string; status: string | null; finished: boolean }
type CreateUser = (spec: { email?: string; roles?: string[] }) => Promise<TestClient>

/** The to-do list every scenario uses, which everyone may read, and its reader. */
async function tasks(admin: TestClient, createUser: CreateUser, ids = [CALL, PAINT, VAN]) {
  await makeTable(admin, { name: TASK, id_pattern: 'prompt', title_column: 'title', columns: ['title', 'status'] })
  for (const id of ids) await admin.post('/api/save_row', { table: TASK, row: { row_id: id, title: TITLES[id], status: 'Open' } })
  const grants = await grantRole(admin, { table: TASK, role: 'All', can_read: true })
  return { user: await createUser({ email: 'star.user@example.test', roles: [] }), grants }
}
async function store(admin: TestClient) {
  await makeTable(admin, { name: 'Star Store', id_pattern: 'prompt', title_column: 'store_name', columns: ['store_name'] })
  await admin.post('/api/save_row', { table: 'Star Store', row: { row_id: 'AN', store_name: 'Anna Nagar' } })
  await grantRole(admin, { table: 'Star Store', role: 'All', can_read: true })
}
const star = (as: TestClient, row_id: string, table = TASK) => as.put('/api/stars', { table, row_id })
const stars = async (as: TestClient) => (await as.get<{ stars: Star[] }>('/api/stars')).stars
const listed = async (as: TestClient) => (await stars(as)).filter((s) => !s.finished).map((s) => s.title)
const finished = async (as: TestClient) => (await stars(as)).filter((s) => s.finished).map((s) => s.title)
/** Saves a change over the row as it is now. */
async function change(admin: TestClient, table: string, id: string, values: Record<string, unknown>) {
  const path = `/api/table/${encodeURIComponent(table)}/${id}`
  const { updated_at } = await admin.get<{ updated_at: string }>(path)
  await patchDoc(admin, path, { ...values, updated_at })
}
const status = (admin: TestClient, id: string, value: string) => change(admin, TASK, id, { status: value })

describe('starred-records', () => {
  scenario('Star a task', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step('the task "Call the electrician"', async () => { user = (await tasks(admin, createUser)).user })
    await step('the user stars it', () => star(user, CALL))
    await step(/is among the user's starred records/, async () => expect(await listed(user)).toEqual(['Call the electrician']))
  })

  scenario('Take the star off', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/has starred the task/, async () => { user = (await tasks(admin, createUser)).user; await star(user, CALL) })
    await step('the user takes the star off', () => user.delete(`/api/stars/${encodeURIComponent(TASK)}/${CALL}`))
    await step('the user has no starred records', async () => expect(await stars(user)).toEqual([]))
  })

  scenario('A task and a store on one page', async ({ admin, createUser }, step) => {
    let user!: TestClient
    let seen: Star[] = []
    await step(/has starred the task "Call the electrician", whose status is Open/, async () => {
      user = (await tasks(admin, createUser)).user
      await star(user, CALL)
    })
    await step('the user has starred the store "Anna Nagar"', async () => { await store(admin); await star(user, 'AN', 'Star Store') })
    await step('the user opens their starred records', async () => { seen = await stars(user) })
    await step('both are listed, each with its table', () =>
      expect(seen.map((s) => [s.title, s.table])).toEqual([['Anna Nagar', 'Star Store'], ['Call the electrician', TASK]]))
    await step(/shows its status, Open/, () => expect(seen.map((s) => s.status)).toEqual([null, 'Open']))
  })

  scenario('The newest star is on top', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step('the user has starred the task "Order the paint"', async () => { user = (await tasks(admin, createUser)).user; await star(user, PAINT) })
    await step('the user stars "Call the electrician"', () => star(user, CALL))
    await step(/is above "Order the paint"/, async () => expect(await listed(user)).toEqual(['Call the electrician', 'Order the paint']))
  })

  scenario('Move a task to the bottom', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/in that order/, async () => {
      user = (await tasks(admin, createUser)).user
      for (const id of [VAN, PAINT, CALL]) await star(user, id)
      expect(await listed(user)).toEqual(['Call the electrician', 'Order the paint', 'Book the van'])
    })
    await step(/moves "Call the electrician" to the bottom/, () => user.post('/api/stars/move', { table: TASK, row_id: CALL, above: null }))
    await step(/the order is/, async () => expect(await listed(user)).toEqual(['Order the paint', 'Book the van', 'Call the electrician']))
  })

  scenario('A task is done', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/has starred the task/, async () => { user = (await tasks(admin, createUser)).user; await star(user, CALL) })
    await step('its status changes to Done', () => status(admin, CALL, 'Done'))
    await step(/in the finished group and no longer in the list/, async () => {
      expect(await finished(user)).toEqual(['Call the electrician'])
      expect(await listed(user)).toEqual([])
    })
  })

  scenario('A task is ticked off', async ({ admin, createUser }, step) => {
    const ERRAND = 'Star Errand'
    let user!: TestClient
    await step(/has a done box and no status/, async () => {
      await makeTable(admin, { name: ERRAND, id_pattern: 'prompt', title_column: 'title', columns: ['title', 'done:Check'] })
      await admin.post('/api/save_row', { table: ERRAND, row: { row_id: 'E-1', title: 'Call the electrician' } })
      await grantRole(admin, { table: ERRAND, role: 'All', can_read: true })
      user = await createUser({ email: 'star.user@example.test', roles: [] })
      await star(user, 'E-1', ERRAND)
      expect(await listed(user)).toEqual(['Call the electrician'])
    })
    await step('its done box is ticked', () => change(admin, ERRAND, 'E-1', { done: true }))
    await step(/in the finished group and no longer in the list/, async () => {
      expect(await finished(user)).toEqual(['Call the electrician'])
      expect(await listed(user)).toEqual([])
    })
  })

  scenario('A finished task is reopened', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/was above "Order the paint" and is now Done/, async () => {
      user = (await tasks(admin, createUser)).user
      for (const id of [PAINT, CALL]) await star(user, id)
      await status(admin, CALL, 'Done')
      expect(await listed(user)).toEqual(['Order the paint'])
    })
    await step('its status changes back to Open', () => status(admin, CALL, 'Open'))
    await step(/is above "Order the paint" again/, async () => expect(await listed(user)).toEqual(['Call the electrician', 'Order the paint']))
  })

  scenario('A store has no status', async ({ admin, createUser }, step) => {
    let user!: TestClient
    let seen: Star[] = []
    await step(/the store "Anna Nagar", which has no status/, async () => {
      await store(admin)
      user = await createUser({ email: 'star.user@example.test', roles: [] })
      await star(user, 'AN', 'Star Store')
    })
    await step('the user opens their starred records', async () => { seen = await stars(user) })
    await step(/is in the list, not in the finished group/, () =>
      expect(seen).toEqual([{ table: 'Star Store', row_id: 'AN', title: 'Anna Nagar', status: null, finished: false }]))
  })

  scenario('A store is retired', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/has starred the store "Anna Nagar"/, async () => {
      await store(admin)
      user = await createUser({ email: 'star.user@example.test', roles: [] })
      await star(user, 'AN', 'Star Store')
    })
    await step('the store is retired', () => admin.post('/api/table/Star%20Store/AN:retire', { reason: 'Closed down' }))
    await step(/in the finished group and no longer in the list/, async () => {
      expect(await finished(user)).toEqual(['Anna Nagar'])
      expect(await listed(user)).toEqual([])
    })
  })

  scenario('Clear the finished group', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/which is Done, and "Order the paint", which is Open/, async () => {
      user = (await tasks(admin, createUser)).user
      for (const id of [PAINT, CALL]) await star(user, id)
      await status(admin, CALL, 'Done')
    })
    await step('the user clears the finished stars', () => user.post('/api/stars/clear_finished', {}))
    await step('only "Order the paint" is still starred', async () => expect((await stars(user)).map((s) => s.title)).toEqual(['Order the paint']))
  })

  scenario('A colleague sees no star', async ({ admin, createUser }, step) => {
    let user!: TestClient
    let seen: Star[] = []
    await step('a colleague has starred the task "Call the electrician"', async () => {
      user = (await tasks(admin, createUser)).user
      const colleague = await createUser({ email: 'star.colleague@example.test', roles: [] })
      await star(colleague, CALL)
      expect(await listed(colleague)).toEqual(['Call the electrician'])
    })
    await step('the user opens their starred records', async () => { seen = await stars(user) })
    await step('the user has no starred records', () => expect(seen).toEqual([]))
  })

  scenario('Access to tasks is taken away', async ({ admin, createUser }, step) => {
    let user!: TestClient
    let grants: string[] = []
    await step(/has starred the task/, async () => { ({ user, grants } = await tasks(admin, createUser)); await star(user, CALL) })
    await step('the user may no longer read tasks', async () => { for (const id of grants) await admin.delete(`/api/table/Permission/${id}`) })
    await step('the user has no starred records', async () => expect(await stars(user)).toEqual([]))
  })

  scenario('Access comes back', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/is closed to them/, async () => {
      const made = await tasks(admin, createUser)
      user = made.user
      await star(user, CALL)
      for (const id of made.grants) await admin.delete(`/api/table/Permission/${id}`)
      expect(await stars(user)).toEqual([])
    })
    await step('the user may read tasks again', () => grantRole(admin, { table: TASK, role: 'All', can_read: true }))
    await step(/is among the user's starred records/, async () => expect(await listed(user)).toEqual(['Call the electrician']))
  })

  scenario("Star a task the user can't open", async ({ admin, createUser }, step) => {
    let user!: TestClient
    const answers: { status: number; body: string }[] = []
    await step(/that the user may not open/, async () => {
      const made = await tasks(admin, createUser)
      user = made.user
      for (const id of made.grants) await admin.delete(`/api/table/Permission/${id}`)
    })
    await step(/tries to star it, and then a task that does not exist/, async () => {
      for (const row_id of [CALL, 'T-404']) {
        const res = await user.fetch('/api/stars', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: TASK, row_id }) })
        answers.push({ status: res.status, body: await res.text() })
      }
    })
    await step('both are refused in the same words', () => {
      expect(answers[0]!.status).toBe(404)
      expect(answers[0]!.body).toContain('No such record')
      expect(answers[1]).toEqual(answers[0])
    })
  })

  scenario('A task gets a new number', async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/numbered T-1/, async () => {
      user = (await tasks(admin, createUser)).user
      for (const id of [VAN, CALL, PAINT]) await star(user, id)
    })
    await step('its number changes to T-100', () => admin.post(`/api/table/${encodeURIComponent(TASK)}/${CALL}:rename`, { new_name: 'T-100' }))
    await step(/in the same place/, async () => expect((await stars(user)).map((s) => s.row_id)).toEqual([PAINT, 'T-100', VAN]))
  })

  scenario("A deleted task's number is used again", async ({ admin, createUser }, step) => {
    let user!: TestClient
    await step(/numbered T-1/, async () => { user = (await tasks(admin, createUser)).user; await star(user, CALL) })
    await step('it is deleted and a new task is numbered T-1', async () => {
      // #1966: a plain Delete keeps the task and its number; the number is free again once it is gone as if it had never been.
      await admin.delete(`/api/table/${encodeURIComponent(TASK)}/${CALL}?as_if_never=1`)
      await admin.post('/api/save_row', { table: TASK, row: { row_id: CALL, title: 'Call the electrician', status: 'Open' } })
    })
    await step('the user has no starred records', async () => expect(await stars(user)).toEqual([]))
  })
})
