// notifications-email-and-webhooks: what a notice says, what it opens, and who marks it as read (#1669).
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { listed, notices, read, runDailyJobs, shiftsWorld, unread } from '../bell-world'
import { answer, ask, closeUnanswered, conversationWorld, loseAccess } from '../conversation-world'
import { expectRefused } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { tableRelation } from '../../src/table-engine'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
type World = Awaited<ReturnType<typeof conversationWorld>>

describe('notifications-email-and-webhooks', () => {
  scenario('The order is renamed', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      expect(await listed(w.ravi)).toEqual(['Asha Rao: Asked you a question on [Racks]'])
    })
    await step('the order "Racks" is renamed "Tall Racks"', async () =>
      sql`update ${sql(await tableRelation(w.racks.table))} set title = 'Tall Racks' where row_id = ${w.racks.row_id}`)
    await step('Ravi\'s notice is about "Tall Racks"', async () => expect(await listed(w.ravi)).toEqual(['Asha Rao: Asked you a question on [Tall Racks]']))
  })

  scenario('Ravi can no longer open the order', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", then closed the question, saying "Found it on the bill"', async () => {
      w = await conversationWorld(admin, createUser)
      await closeUnanswered(w.asha, await ask(w.asha, w.racks, w.ravi, 'Which supplier?'), 'Found it on the bill')
      expect((await listed(w.ravi)).sort()).toEqual(['Asha Rao: Asked you a question on [Racks]', 'Asha Rao: Closed a question to you on [Racks]. No answer is needed. | Found it on the bill'])
    })
    await step('Ravi can no longer open the order', () => loseAccess(w.ravi))
    await step('his notices say so, and say neither "Racks" nor "Found it on the bill"', async () => {
      expect((await listed(w.ravi)).sort()).toEqual([
        'Asha Rao: Asked you a question on a record. You can no longer open it.', 'Asha Rao: Closed a question to you on a record. No answer is needed. You can no longer open it.'])
      expect(JSON.stringify(await w.ravi.get('/api/notices'))).not.toMatch(/Racks|Found it/)
    })
  })

  scenario('A notice names a page of its app', async ({ admin, createUser }, step) => {
    let ravi!: TestClient
    await step('the app Shifts told Ravi "Nothing running since 9:00 am", naming its page "My Day"', async () => {
      ravi = (await shiftsWorld(admin, createUser)).ravi
      await runDailyJobs()
    })
    let [notice] = await notices(ravi)
    await step('Ravi opens his notices', async () => { [notice] = await notices(ravi) })
    await step('the notice links to "My Day"', () => {
      expect(read(notice!)).toBe('Shifts: Nothing running since 9:00 am | Start something, or log the time. | [My Day]')
      expect(notice!.link).toEqual({ page: { label: 'My Day', href: '/shifts/?day=today' } })
    })
    await step('once Shifts is switched off, the notice is still there and links to nothing', async () => {
      await admin.post('/api/set_app_enabled', { name: 'shifts', enabled: false })
      expect(await listed(ravi)).toEqual(['Shifts: Nothing running since 9:00 am | Start something, or log the time. | My Day'])
    })
  })

  scenario('Ravi marks all, then takes it back', async ({ createUser }, step) => {
    let ravi!: TestClient, before!: string[]
    await step('Ravi has 3 unread notices and 1 he has read', async () => {
      ravi = await createUser({ roles: [] })
      await sql`insert into notification_log ${sql(['a', 'b', 'c', 'd'].map((id) => ({ row_id: `bell-${id}`, for_user: ravi.user, subject: id, read: id === 'b' })) as never)}`
      before = (await notices(ravi)).filter((n) => !n.read).map((n) => n.id)
    })
    await step('Ravi marks all as read, and then undoes it', async () => {
      const { ids } = await ravi.put<{ ids: string[] }>('/api/notices/read', { up_to: (await notices(ravi))[0]!.id, read: true })
      expect(await unread(ravi)).toBe(0)
      await ravi.put('/api/notices/read', { ids, read: false })
    })
    await step('the same 3 are unread again', async () => {
      expect(before).toHaveLength(3)
      expect((await notices(ravi)).filter((n) => !n.read).map((n) => n.id)).toEqual(before)
    })
  })

  scenario('Ravi answers', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    })
    await step('Ravi answers it', () => answer(w.ravi, w.racks, question, 'The second one'))
    await step('his notice about the question is read', async () => expect((await notices(w.ravi)).map((n) => n.read)).toEqual([true]))
  })

  scenario("Asha tries Ravi's notice", async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    })
    const tried = async (id: string) => { const { status, message } = await expectRefused(w.asha.put('/api/notices/read', { ids: [id], read: true }), 404); return { status, message } }
    let hers!: unknown
    await step("Asha marks Ravi's notice as read", async () => { hers = await tried((await notices(w.ravi))[0]!.id) })
    await step('she is answered as for a notice that never existed', async () => expect(hers).toEqual(await tried('never-there')))
    await step("Ravi's notice is still unread", async () => expect(await unread(w.ravi)).toBe(1))
  })
})
