// questions-and-notes' fenced scenarios (#1654).
import { describe, expect } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { answer, ask, collected, conversationWorld, follow, loseAccess, passOn, say, waiting } from '../conversation-world'

const scenario = scenarioFor(test, 'questions-and-notes')
type World = Awaited<ReturnType<typeof conversationWorld>>

describe('questions-and-notes', () => {
  const TWO = 'Asha asked Ravi "Which supplier?" on the order "Racks" and "Who has the key?" on the store "Lakeside"'

  scenario('Two questions wait for Ravi', async ({ admin, createUser }, step) => {
    let w!: World
    await step(TWO, async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?'); await ask(w.asha, w.lakeside, w.ravi, 'Who has the key?')
    })
    let list!: Awaited<ReturnType<typeof collected>>
    await step('Ravi looks at the questions to him', async () => { list = await collected(w.ravi, 'to_me') })
    await step('both questions are there, each naming its record, and the count is 2', async () => {
      expect(list.items.map((q) => [q.content, q.record.title])).toEqual([['Which supplier?', 'Racks'], ['Who has the key?', 'Lakeside']])
      expect([list.total, list.counts.to_me, await waiting(w.ravi)]).toEqual([2, 2, 2])
    })
  })

  scenario('Ravi answers one', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step(TWO, async () => {
      w = await conversationWorld(admin, createUser)
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?'); await ask(w.asha, w.lakeside, w.ravi, 'Who has the key?')
    })
    await step('Ravi answers "Which supplier?"', () => answer(w.ravi, w.racks, question, 'The second one'))
    await step('"Which supplier?" is still there, answered, after "Who has the key?"', async () => {
      const { items } = await collected(w.ravi, 'to_me')
      expect(items.map((q) => [q.content, q.question!.state])).toEqual([['Who has the key?', 'Open'], ['Which supplier?', 'Answered']])
      expect(items[1]!.replies.map((r) => r.content)).toEqual(['The second one'])
    })
    await step('the count is 1', async () => expect(await waiting(w.ravi)).toBe(1))
  })

  scenario('Asha follows up', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", and Ravi passed it on to Dev', async () => {
      w = await conversationWorld(admin, createUser)
      await passOn(w.ravi, await ask(w.asha, w.racks, w.ravi, 'Which supplier?'), w.dev)
    })
    let list!: Awaited<ReturnType<typeof collected>>
    await step('Asha looks at the questions she asked', async () => { list = await collected(w.asha, 'asked') })
    await step('"Which supplier?" is there, open, and with Dev', async () => {
      expect(list.items).toHaveLength(1)
      expect(list.items[0]).toMatchObject({ content: 'Which supplier?', question: { state: 'Open', with: { name: 'Dev Pillai' } } })
      expect([(await collected(w.ravi, 'to_me')).total, await waiting(w.dev)]).toEqual([0, 1])
    })
  })

  scenario('Asha finds a link again', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha kept the note "Repair form: https://example.com/form" on the store "Lakeside" and the note "Call before noon" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      await say(w.asha, w.lakeside, 'Repair form: https://example.com/form', { kind: 'Note' }); await say(w.asha, w.racks, 'Call before noon', { kind: 'Note', only_me: true })
      expect((await collected(w.asha, 'notes')).total).toBe(2)
    })
    let list!: Awaited<ReturnType<typeof collected>>
    await step('Asha searches her notes for "repair"', async () => { list = await collected(w.asha, 'notes', { q: 'repair' }) })
    await step('she finds the note on "Lakeside" and not the other', async () => expect([list.total, list.items.map((n) => n.record.title)]).toEqual([1, ['Lakeside']]))
  })

  scenario('Asha follows one of two records', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha follows the order "Racks" and not the store "Lakeside", and each has a decision by Ravi', async () => {
      w = await conversationWorld(admin, createUser)
      await follow(w.asha, w.racks, 'Following')
      await say(w.ravi, w.racks, 'Buy two', { kind: 'Decision' }); await say(w.ravi, w.lakeside, 'Closed at 20:00', { kind: 'Decision' })
    })
    const found = async (more = {}) => (await collected(w.asha, 'decisions', more)).items.map((d) => d.content).sort()
    let first!: string[]
    await step('Asha looks at decisions', async () => { first = await found() })
    await step('she finds the one on "Racks"', async () => expect(first).toEqual(['Buy two']))
    await step('when she asks for every record she can open, she finds both', async () => expect(await found({ reach: 'all' })).toEqual(['Buy two', 'Closed at 20:00']))
  })

  scenario('Ravi loses access to the store', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha asked Ravi "Who has the key?" on the store "Lakeside"', async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.lakeside, w.ravi, 'Who has the key?')
      expect(await waiting(w.ravi)).toBe(1)
    })
    await step('Ravi can no longer open "Lakeside"', async () => { await loseAccess(w.ravi) })
    await step('the question is not among the questions to him, and the count is 0', async () =>
      expect([(await collected(w.ravi, 'to_me')).items, await waiting(w.ravi)]).toEqual([[], 0]))
  })
})
