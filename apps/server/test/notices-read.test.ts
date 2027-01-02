// #1669: marking notices as read, and back: one's own only, and what settles a question's.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { notices, unread } from './bell-world'
import { answer, ask, close, conversationWorld, passOn, say, yesterday } from './conversation-world'
import { expectRefused } from './fixtures'
import { test } from './pg-test'
import { sql } from '../src/db'
import { drainJobs, enqueue } from '../src/jobs'
import { onEvent } from '../src/realtime'

const mark = (who: TestClient, body: unknown) => who.put<{ ids: string[] }>('/api/notices/read', body)
const write = async (who: TestClient, ...ids: string[]) => {
  for (const [i, row_id] of ids.entries())
    await sql`insert into notification_log ${sql({ row_id, for_user: who.user, subject: row_id, created_at: new Date(Date.UTC(2026, 0, 1, 0, i)) } as never)}`
}
const unreadIds = async (who: TestClient) => (await notices(who)).filter((n) => !n.read).map((n) => n.id).sort()

describe('marking', () => {
  test('one, some, and back; each answer names only what changed', async ({ createUser }) => {
    const ravi = await createUser({ roles: [] })
    await write(ravi, 'n1', 'n2', 'n3')
    expect(await mark(ravi, { ids: ['n1'], read: true })).toEqual({ ids: ['n1'] })
    expect((await mark(ravi, { ids: ['n1', 'n2'], read: true }))).toEqual({ ids: ['n2'] })
    expect(await unread(ravi)).toBe(1)
    expect((await mark(ravi, { ids: ['n1', 'n2'], read: false })).ids.sort()).toEqual(['n1', 'n2'])
    expect(await unread(ravi)).toBe(3)
  })

  test('all, up to the newest shown: one that came meanwhile stays unread', async ({ createUser }) => {
    const ravi = await createUser({ roles: [] })
    await write(ravi, 'n1', 'n2', 'n3')
    expect((await mark(ravi, { up_to: 'n2', read: true })).ids.sort()).toEqual(['n1', 'n2'])
    expect(await unreadIds(ravi)).toEqual(['n3'])
  })

  test("someone else's, or one that never was, is not found, and changes nothing", async ({ admin, createUser }) => {
    const [ravi, asha] = [await createUser({ roles: [] }), await createUser({ roles: [] })]
    await write(ravi, 'n1')
    for (const who of [asha, admin]) for (const id of ['n1', 'never-there'])
      for (const body of [{ ids: [id], read: true }, { up_to: id, read: true }]) {
        const { message } = await expectRefused(mark(who, body), 404)
        expect(message).toContain('That notice is no longer there')
      }
    expect(await unreadIds(ravi)).toEqual(['n1'])
  })

  test('anything else asked is refused', async ({ createUser }) => {
    const ravi = await createUser({ roles: [] })
    for (const body of [{}, { ids: [], read: true }, { ids: ['n1'] }, { read: true }, { ids: ['n1'], up_to: 'n1', read: true }, { up_to: 'n1', read: false }])
      await expectRefused(mark(ravi, body), 417)
  })

  test('their other open pages hear of it', async ({ createUser }) => {
    const ravi = await createUser({ roles: [] })
    await write(ravi, 'n1')
    const heard: string[] = []
    const stop = onEvent((e) => heard.push(`${e.channel} ${e.event} ${JSON.stringify(e.payload)}`))
    await mark(ravi, { ids: ['n1'], read: true })
    stop()
    expect(heard).toEqual([`user:${ravi.user} notification undefined`])
  })

  test("somebody else's among one's own, or older than the newest shown, stays unread", async ({ createUser }) => {
    const [ravi, asha] = [await createUser({ roles: [] }), await createUser({ roles: [] })]
    await write(asha, 'a1', 'a2')
    await write(ravi, 'r1', 'r2', 'r3')
    expect(await mark(ravi, { ids: ['r1', 'a1'], read: true })).toEqual({ ids: ['r1'] })
    expect((await mark(ravi, { up_to: 'r3', read: true })).ids.sort()).toEqual(['r2', 'r3'])
    expect(await unreadIds(asha)).toEqual(['a1', 'a2'])
  })
})

describe('what settles a question', () => {
  test('passing it on settles the notice of whoever passed it, and answering that of whoever has it', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    await ask(w.asha, w.racks, w.ravi, 'And when?')
    await passOn(w.ravi, question, w.dev)
    expect(await unread(w.ravi)).toBe(1)
    expect(await unread(w.dev)).toBe(1)
    // Not the asker's reminder: her question still waits.
    await sql`insert into notification_log ${sql({ row_id: 'late', for_user: w.asha.user, kind: 'Not Answered', question, subject: 'Late' } as never)}`
    await passOn(w.dev, question, w.ravi)
    expect(await unread(w.asha)).toBe(1)
    await passOn(w.ravi, question, w.dev)
    await say(w.dev, w.racks, 'Looking', {})
    expect(await unread(w.dev)).toBe(1)
    await answer(w.dev, w.racks, question, 'The second one')
    expect(await unread(w.dev)).toBe(0)
    // Asha is told of the answer, which is news to her until she reads it.
    expect((await notices(w.asha)).filter((n) => !n.read).map((n) => n.words[0]).sort()).toEqual(['Answered your question on ', 'Commented on '])
  })

  test('its reminders are settled with it, for both, by an answer or by closing it', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?', { needed_by: yesterday() })
    await enqueue('remind_questions', {}, { runAt: new Date(0) }); await drainJobs()
    expect([await unread(w.asha), await unread(w.ravi)]).toEqual([1, 2])
    await answer(w.ravi, w.racks, question, 'The second one')
    expect([(await notices(w.asha)).filter((n) => !n.read).length, await unread(w.ravi)]).toEqual([1, 0])
    await say(w.asha, w.racks, 'Sure?', { reply_to: question, reply_as: 'Ask Again' })
    expect(await unread(w.ravi)).toBe(1)
    await answer(w.ravi, w.racks, question, 'Sure')
    await close(w.asha, question)
    expect(await unread(w.ravi)).toBe(0)
  })
})
