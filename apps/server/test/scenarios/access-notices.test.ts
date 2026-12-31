// notifications-email-and-webhooks: who is told about access, in the bell (#1669). The emails are access-requests'.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { listed, notices, shiftsWorld } from '../bell-world'
import { expectStatus } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { requestAccess } from '../../src/waiting-for-access'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
const ask = async (who: TestClient) => {
  expect(await requestAccess(who.user!, 'shifts')).toMatchObject({ state: 'waiting' })
  return String((await sql`select row_id from access_request where person = ${who.user!}`)[0]!.row_id)
}
const decide = async (by: TestClient, id: string, what: string, body: unknown) =>
  expectStatus(await by.fetch(`/api/access_request/${id}/${what}`, { method: 'POST', body: JSON.stringify(body) }), 200)

describe('notifications-email-and-webhooks', () => {
  scenario('Ravi is given access', async ({ admin, createUser }, step) => {
    let ravi!: TestClient, manager!: TestClient, id!: string
    await step('Ravi asked for access to the app Shifts', async () => {
      await shiftsWorld(admin, createUser)
      manager = await createUser({ roles: ['System Manager'] })
      ravi = await createUser({ fullName: 'Ravi New', roles: [] })
      id = await ask(ravi)
      await requestAccess(ravi.user!, 'shifts')
    })
    await step('an administrator gives him access', () => decide(manager, id, 'approve', { roles: ['Shift Worker'] }))
    await step('the administrator was told that Ravi asked', async () => {
      expect(await listed(manager)).toEqual(['Ravi New: Asked for access to Shifts | [Waiting for access]'])
      expect((await notices(manager))[0]!.link).toEqual({ page: { label: 'Waiting for access', href: '/featherbase/admin/waiting-for-access' } })
    })
    await step('Ravi is told that he can open Shifts, with a link to it', async () => {
      expect(await listed(ravi)).toEqual(['Featherbase: You can now open [Shifts].'])
      expect((await notices(ravi))[0]!.link).toEqual({ page: { label: 'Shifts', href: '/shifts/' } })
    })
  })

  scenario('Ravi is declined', async ({ admin, createUser }, step) => {
    let ravi!: TestClient, id!: string
    await step('Ravi asked for access to the app Shifts', async () => {
      await shiftsWorld(admin, createUser)
      ravi = await createUser({ fullName: 'Ravi New', roles: [] })
      id = await ask(ravi)
    })
    await step('an administrator declines, saying "Not his work"', () => decide(admin, id, 'decline', { reason: 'Not his work' }))
    await step('Ravi is told that his request was declined, and not why', async () => {
      expect(await listed(ravi)).toEqual(['Featherbase: Your request to open Shifts was declined. | Ask your manager if you need it.'])
      expect(JSON.stringify(await sql`select * from notification_log where for_user = ${ravi.user!}`)).not.toContain('Not his work')
    })
  })
})

describe('who hears of it', () => {
  test('given a role that does not open the app, they are not told that it opens; given by hand on their Person, they are', async ({ admin, createUser }) => {
    await shiftsWorld(admin, createUser)
    const ravi = await createUser({ roles: [] })
    const id = await ask(ravi)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Bell Other' } })
    await decide(admin, id, 'approve', { roles: ['Bell Other'] })
    expect(await listed(ravi)).toEqual([])
    const person = await admin.get<Record<string, unknown>>(`/api/table/Person/${ravi.user}`)
    await admin.post('/api/save_row', { table: 'Person', row: { row_id: ravi.user, updated_at: person.updated_at, roles: [{ role: 'Shift Worker' }] } })
    await admin.get('/api/people/waiting_for_access/count')
    expect(await listed(ravi)).toEqual(['Featherbase: You can now open [Shifts].'])
  })

  test('declined twice, told once; a request that goes for another reason tells nobody', async ({ admin, createUser }) => {
    await shiftsWorld(admin, createUser)
    const [ravi, gone] = [await createUser({ roles: [] }), await createUser({ roles: [] })]
    const id = await ask(ravi)
    for (const reason of ['Not his work', 'Still not']) await decide(admin, id, 'decline', { reason })
    expect(await listed(ravi)).toHaveLength(1)
    await ask(gone)
    await sql`update person set enabled = false where row_id = ${gone.user!}`
    await admin.get('/api/people/waiting_for_access/count')
    expect(await sql`select 1 from access_request where person = ${gone.user!}`).toEqual([])
    expect(await sql`select 1 from notification_log where for_user = ${gone.user!}`).toEqual([])
  })

  test("the app's own approvers are told, once each, and sent to the page where they give access", async ({ admin, createUser }) => {
    await shiftsWorld(admin, createUser)
    const { accessApprovers } = await import('../../src/runtime-packages')
    expect(accessApprovers('shifts')).toEqual({ roles: ['Shift Lead'], page: '/shifts/?view=swaps' })
    const both = await createUser({ roles: ['Shift Lead', 'System Manager'] })
    const lead = await createUser({ email: null as never, roles: ['Shift Lead'] })
    await sql`update person set email = null where row_id = ${lead.user!}`
    const ravi = await createUser({ fullName: 'Ravi New', roles: [] })
    await ask(ravi)
    expect(await listed(lead)).toEqual(['Ravi New: Asked for access to Shifts | [Swaps]'])
    expect(await listed(both)).toEqual(['Ravi New: Asked for access to Shifts | [Waiting for access]'])
  })
})
