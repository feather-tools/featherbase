// notifications-email-and-webhooks' fenced scenarios about a conversation (#1654).
import { describe, expect } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { drainJobs, enqueue } from '../../src/jobs'
import { listed } from '../bell-world'
import { activity, answer, ask, closeUnanswered, conversationWorld, follow, loseAccess, one, say, toldOf, yesterday } from '../conversation-world'

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
type World = Awaited<ReturnType<typeof conversationWorld>>

const dailyWorkTwice = async () => { for (const _ of [1, 2]) { await enqueue('remind_questions', {}, { runAt: new Date(0) }); await drainJobs() } }
const reminders = async (who: Parameters<typeof toldOf>[0]) => (await toldOf(who)).filter((s) => /not answered|still waits/.test(s))

describe('notifications-email-and-webhooks', () => {
  scenario('Ravi is asked, Asha is answered', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Ravi muted the conversation on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); await follow(w.ravi, w.racks, 'Muted') })
    await step('Asha asks Ravi "Which supplier?" on "Racks" and Ravi answers it', async () =>
      answer(w.ravi, w.racks, await ask(w.asha, w.racks, w.ravi, 'Which supplier?'), 'The second one'))
    await step('Ravi was told that Asha has a question for him', async () => expect(await toldOf(w.ravi)).toEqual(['Asha Rao asked you a question on a record']))
    await step('Asha was told that Ravi answered her question', async () => expect(await toldOf(w.asha)).toEqual(['Ravi Nair answered your question on a record']))
  })

  scenario('Asha is answered on a record she muted', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", and then muted its conversation', async () => {
      w = await conversationWorld(admin, createUser)
      await sql`update person set username = 'asha-1654' where row_id = ${w.asha.user!}`
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      await follow(w.asha, w.racks, 'Muted')
    })
    await step('Dev comments "They arrived, @asha-1654" on "Racks" and Ravi answers the question', async () => {
      await say(w.dev, w.racks, 'They arrived, @asha-1654'); await answer(w.ravi, w.racks, question, 'The second one')
    })
    await step("Asha is told that Ravi answered her question, and nothing about Dev's comment", async () =>
      expect(await toldOf(w.asha)).toEqual(['Ravi Nair answered your question on a record']))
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
      expect(await reminders(w.asha)).toEqual(['Ravi Nair has not answered your question on a record yet'])
      expect(await reminders(w.ravi)).toEqual(['Asha Rao still waits for your answer on a record'])
    })
  })

  scenario('Asha closes her question to Ravi', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step(/^Asha asked Ravi/, async () => {
      w = await conversationWorld(admin, createUser)
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?', { needed_by: yesterday() })
      await follow(w.ravi, w.racks, 'Muted')
    })
    await step(/^Asha closes the question/, () => closeUnanswered(w.asha, question, 'Found it on the bill'))
    await step('Ravi is told that no answer is needed, and why', async () => {
      expect(await toldOf(w.ravi)).toEqual(['Asha Rao asked you a question on a record', 'Asha Rao closed a question to you on a record. No answer is needed.'])
      expect(await listed(w.ravi)).toContain('Asha Rao: Closed a question to you on [Racks]. No answer is needed. | Found it on the bill')
    })
    await step('the daily work of the system reminds nobody', async () => {
      await dailyWorkTwice()
      expect([...await reminders(w.asha), ...await reminders(w.ravi)]).toEqual([])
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
    await step('Ravi is told, once, that Asha commented', async () => expect(await toldOf(w.ravi)).toEqual(['Asha Rao commented on a record']))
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
