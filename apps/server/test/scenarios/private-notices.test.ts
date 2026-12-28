// notifications-email-and-webhooks: only you read your notices (#1669). Every way in is tried, since each route that
// reads a Table could forget the rule on its own.
import { afterAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import type { Notices } from 'shared'
import { NOT_ACTING, VIEW_ONLY, actAsWorld, answer, removeActAsApps, send, start } from '../act-as-app'
import { connectAgent, issueToken } from '../agent-driver'
import { ask, conversationWorld } from '../conversation-world'
import { expectRefused, expectStatus, grantRole, tableRef } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { getDoc } from '../../src/document'
import { eventVisibleTo } from '../../src/realtime'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
afterAll(removeActAsApps)
const NOTICE = tableRef('Notification Log')
type World = Awaited<ReturnType<typeof conversationWorld>>

const noticeOf = async (who: TestClient) => String((await sql`select row_id from notification_log where for_user = ${who.user!}`)[0]!.row_id)
const listed = async (who: TestClient, filters: unknown[] = []) =>
  who.get<{ total: number; data: { subject: string }[] }>(NOTICE.listUrl({ fields: ['row_id', 'subject', 'for_user'], filters }))
/** What a refusal says, without the id that was asked about. */
const refusal = async (who: TestClient, url: string, id: string) => {
  const { status, message } = await expectRefused(who.get(url.replace('ID', id)), 403)
  return { status, message: message.replaceAll(id, 'ID') }
}

describe('notifications-email-and-webhooks', () => {
  scenario("An administrator looks for Ravi's notices", async ({ admin, createUser }, step) => {
    let w!: World, manager!: TestClient, notice!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      notice = await noticeOf(w.ravi)
      manager = await createUser({ roles: ['System Manager'] })
    })
    await step('a System Manager and the Administrator list, count and open the notices', async () => {})
    await step("neither finds Ravi's notice", async () => {
      for (const who of [manager, admin]) {
        expect(await listed(who)).toMatchObject({ total: 0, data: [] })
        expect(await listed(who, [['for_user', '=', w.ravi.user]])).toMatchObject({ total: 0, data: [] })
        expect(await who.post('/api/dashboard/count', { table: NOTICE.name })).toEqual({ count: 0 })
        expect(await who.post('/api/dashboard/chart', { table: NOTICE.name, group_by: 'subject' })).toEqual({ data: [] })
        expect((await who.get<{ counts: Record<string, number> }>('/api/table_counts')).counts[NOTICE.name]).toBe(0)
        expect(await who.post('/api/row_titles', { rows: [{ table: NOTICE.name, row_id: notice }] })).toEqual({ titles: [] })
        const event = { channel: `list:${NOTICE.name}`, event: 'updated', payload: { table: NOTICE.name, row_id: notice } }
        expect(await eventVisibleTo(who.user!, event)).toBe(false)
      }
    })
    await step('opening it by its id answers as an id that was never there', async () => {
      for (const who of [manager, admin])
        for (const url of [NOTICE.rowUrl('ID'), `${NOTICE.rowUrl('ID')}:capabilities`, `/api/activity/${encodeURIComponent(NOTICE.name)}/ID`, `/api/print/${encodeURIComponent(NOTICE.name)}/ID`])
          expect(await refusal(who, url, notice)).toEqual(await refusal(who, url, 'never-there'))
    })
    await step("Ravi's own unread count is 1", async () => expect(await w.ravi.get('/api/unread_count')).toEqual({ count: 1 }))
  })

  scenario("An assistant with an administrator's access", async ({ admin, createUser }, step) => {
    let w!: World, notice!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      notice = await noticeOf(w.ravi)
    })
    let rows!: { total: number }, one!: { isError?: boolean }
    await step("a System Manager's assistant asks for the notices", async () => {
      const agent = await connectAgent(await issueToken(await createUser({ roles: ['System Manager'] })))
      rows = await agent.ok('query_rows', { table: NOTICE.name })
      one = await agent.call('get_row', { table: NOTICE.name, id: notice })
    })
    await step("it is given none of Ravi's", async () => {
      expect(JSON.stringify(rows)).not.toContain('Which supplier')
      expect(JSON.stringify(rows)).not.toContain(notice)
      expect(one.isError).toBe(true)
    })
  })

  scenario('A tester views as Ravi', async ({ admin, createUser }, step) => {
    let w!: World, testers!: TestClient[]
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      const { priya, ravi: viewer } = await actAsWorld(admin, createUser)
      testers = [viewer, priya]
    })
    // One tester only looks. The other acts as him, and may change some things in his name, but not this.
    let seen!: { list: Notices; refused: readonly [number, string] }[]
    await step('a tester viewing as Ravi opens the notices and marks all as read', async () => {
      seen = await Promise.all(testers.map(async (tester) => {
        await expectStatus(await start(tester, w.ravi.user), 200)
        const list = await tester.get<Notices>('/api/notices')
        return { list, refused: await answer(send(tester, 'PUT', '/api/notices/read', { up_to: list.notices[0]!.id, read: true })) }
      }))
    })
    await step("the tester reads Ravi's notice, and the marking is refused", async () => {
      for (const { list } of seen) expect(list).toMatchObject({ unread: 1, may_mark: false, notices: [{ words: ['Asked you a question on ', ''] }] })
      expect(seen.map(({ refused }) => refused)).toEqual([[403, expect.stringContaining(VIEW_ONLY)], [403, expect.stringContaining(NOT_ACTING)]])
    })
    await step("Ravi's notice is still unread", async () => expect(await w.ravi.get('/api/notices')).toMatchObject({ unread: 1, may_mark: true }))
  })
})

test('a role that reads the Table opens only its holder\'s own notices', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await grantRole(admin, { role: 'Notice Reader', table: NOTICE.name, can_read: true })
  const reader = await createUser({ roles: ['Notice Reader'] })
  await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
  const notice = await noticeOf(w.ravi)
  expect(await listed(reader)).toMatchObject({ total: 0 })
  await sql`update notification_log set for_user = ${reader.user!} where row_id = ${notice}`
  expect(await listed(reader)).toMatchObject({ total: 1 })
  expect(await getDoc(NOTICE.name, notice, reader.user!)).toMatchObject({ for_user: reader.user })
  await sql`update notification_log set for_user = null where row_id = ${notice}`
  await expectRefused(admin.get(NOTICE.rowUrl(notice)), 403)
})
