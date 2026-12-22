// notifications-email-and-webhooks' fenced scenarios about a conversation (#1654), and act-as's.
import { afterEach, describe, expect } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { drainJobs, enqueue } from '../../src/jobs'
import { sql } from '../../src/db'
import { expectRefused, makeTable, grantRole } from '../fixtures'
import { actAsWorld, removeActAsApps, start } from '../act-as-app'
import { activity, answer, ask, conversationWorld, follow, loseAccess, one, say, seen, toldOf } from '../conversation-world'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
const acting = scenarioFor(test, 'act-as')
type World = Awaited<ReturnType<typeof conversationWorld>>
afterEach(removeActAsApps)

const yesterday = () => new Date(Date.now() - 36 * 3_600_000).toISOString().slice(0, 10)
const dailyWorkTwice = async () => { for (const _ of [1, 2]) { await enqueue('remind_questions', {}, { runAt: new Date(0) }); await drainJobs() } }
const reminders = async (who: Parameters<typeof toldOf>[0]) => (await toldOf(who)).filter((s) => /not answered|still waits/.test(s))

describe('notifications-email-and-webhooks', () => {
  scenario('Ravi is asked, Asha is answered', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Ravi muted the conversation on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); await follow(w.ravi, w.racks, 'Muted') })
    await step('Asha asks Ravi "Which supplier?" on "Racks" and Ravi answers it', async () =>
      answer(w.ravi, w.racks, await ask(w.asha, w.racks, w.ravi, 'Which supplier?'), 'The second one'))
    await step('Ravi was told that Asha has a question for him', async () => expect(await toldOf(w.ravi)).toEqual(['Asha Rao has a question for you']))
    await step('Asha was told that Ravi answered her question', async () => expect(await toldOf(w.asha)).toEqual(['Ravi Nair answered your question']))
  })

  scenario('The day passes', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and nobody answered', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?', { needed_by: yesterday() })
      expect((await one(w.dev, w.racks, 'Which supplier?'))!.question).toMatchObject({ needed_by: yesterday(), overdue: true })
    })
    await step('the daily work of the system runs twice', dailyWorkTwice)
    await step('Asha and Ravi each have one reminder about it', async () => {
      expect(await reminders(w.asha)).toEqual(['Ravi Nair has not answered your question yet'])
      expect(await reminders(w.ravi)).toEqual(['Asha Rao still waits for your answer to a question'])
    })
  })

  scenario('Answered in time', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", needed by yesterday, and Ravi answered', async () => {
      w = await conversationWorld(admin, createUser)
      await answer(w.ravi, w.racks, await ask(w.asha, w.racks, w.ravi, 'Which supplier?', { needed_by: yesterday() }), 'The second one')
    })
    await step('the daily work of the system runs twice', dailyWorkTwice)
    await step('nobody is reminded', async () => expect([...await reminders(w.asha), ...await reminders(w.ravi)]).toEqual([]))
  })

  scenario('Ravi follows once he comments', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Ravi commented on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); await say(w.ravi, w.racks, 'When?') })
    await step('Asha comments "They arrived" on "Racks"', () => say(w.asha, w.racks, 'They arrived'))
    await step('Ravi is told, once, that Asha commented', async () => expect(await toldOf(w.ravi)).toEqual(['Asha Rao commented on a record you follow']))
  })

  scenario('Ravi mutes it', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Ravi commented on the order "Racks" and then muted its conversation', async () => {
      w = await conversationWorld(admin, createUser)
      await say(w.ravi, w.racks, 'When?'); await follow(w.ravi, w.racks, 'Muted')
    })
    await step('Asha comments "They arrived, @ravi-1654" on "Racks"', () => say(w.asha, w.racks, 'They arrived, @ravi-1654'))
    await step('Ravi is told nothing', async () => expect(await toldOf(w.ravi)).toEqual([]))
  })

  scenario("Commenting keeps Ravi's own choice", async ({ admin, createUser }, step) => {
    let w!: World
    await step('Ravi muted the conversation on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); await follow(w.ravi, w.racks, 'Muted') })
    await step('Ravi comments "Seen" on "Racks"', () => say(w.ravi, w.racks, 'Seen'))
    await step('its conversation is still muted for him', async () => {
      expect((await activity(w.ravi, w.racks)).follow).toBe('Muted')
      expect((await activity(w.asha, w.racks)).follow).toBe('Only When Named')
    })
  })

  scenario('Ravi can no longer open the record', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Ravi commented on the order "Racks", and can no longer open it', async () => {
      w = await conversationWorld(admin, createUser)
      await say(w.ravi, w.racks, 'When?'); await loseAccess(w.ravi)
    })
    await step('Asha comments "They arrived" on "Racks"', () => say(w.asha, w.racks, 'They arrived'))
    await step('Ravi is told nothing', async () => expect(await toldOf(w.ravi)).toEqual([]))
  })
})

describe('act-as', () => {
  acting('Priya acts as Meena', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof actAsWorld>>, record!: { table: string; row_id: string }, question!: string, call!: Promise<unknown>
    await step('Meena keeps the note "Ask for a raise" on her own row only for herself, and is asked "Is it counted?" on it', async () => {
      w = await actAsWorld(admin, createUser)
      await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
      await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
      await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true })
      record = { table: 'Shelf Count', row_id: (await w.meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
      await say(w.meena, record, 'Ask for a raise', { kind: 'Note', only_me: true })
      question = await ask(w.arun, record, w.meena, 'Is it counted?')
    })
    let shown!: string[]
    await step('Priya, acting as Meena, looks at the row and tries to answer the question', async () => {
      await start(w.priya, w.meena.user)
      shown = (await seen(w.priya, record)).map((c) => c.content)
      call = answer(w.priya, record, question, 'Yes')
      await call.catch(() => {})
    })
    await step('Priya sees the question and not the note', async () => expect(shown).toEqual(['Is it counted?']))
    await step('the answer is refused, and the question stays open', async () => {
      await expectRefused(call, 403, 'acting as someone')
      expect((await sql`select question_state from comment where row_id = ${question}`)[0]!.question_state).toBe('Open')
    })
  })
})
