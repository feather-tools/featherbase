// comments-and-history's fenced scenarios (#1654): kinds, notes, threads and questions.
import { describe, expect } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { expectRefused, patchDoc } from '../fixtures'
import { activity, answer, ask, close, closeUnanswered, collected, conversationWorld, one, passOn, say, seen, toldOf, waiting } from '../conversation-world'

const scenario = scenarioFor(test, 'comments-and-history')
type World = Awaited<ReturnType<typeof conversationWorld>>

describe('comments-and-history', () => {
  scenario('A decision is kept as a decision', async ({ admin, createUser }, step) => {
    let w!: World
    await step('Asha and Ravi can both open the order "Racks"', async () => { w = await conversationWorld(admin, createUser) })
    await step('Asha comments "We buy the cheaper racks" on "Racks" as a decision', () => say(w.asha, w.racks, 'We buy the cheaper racks', { kind: 'Decision' }))
    await step('Ravi sees it on "Racks" as a decision by Asha', async () =>
      expect(await one(w.ravi, w.racks, 'We buy the cheaper racks')).toMatchObject({ kind: 'Decision', author_name: 'Asha Rao', question: null }))
  })

  scenario("Asha's note", async ({ admin, createUser }, step) => {
    let w!: World
    const words = 'Ask for the yearly price, @ravi-1654'
    await step('Asha and Ravi can both open the order "Racks"', async () => { w = await conversationWorld(admin, createUser) })
    await step(`Asha keeps the note "${words}" on "Racks"`, () => say(w.asha, w.racks, words, { kind: 'Note' }))
    await step('Ravi sees the note on "Racks", and is told that Asha mentioned him', async () => {
      expect(await one(w.ravi, w.racks, words)).toMatchObject({ kind: 'Note' })
      expect(await toldOf(w.ravi)).toEqual(['Asha Rao mentioned you in a comment'])
    })
    await step('someone who can\'t open "Racks" does not see it', () => expectRefused(seen(w.meena, w.racks), 403))
  })

  scenario('A reply to a reply', async ({ admin, createUser }, step) => {
    let w!: World, first!: string, reply!: string
    await step('Asha commented "The racks came late" on the order "Racks" and Ravi replied "By two days"', async () => {
      w = await conversationWorld(admin, createUser)
      first = await say(w.asha, w.racks, 'The racks came late')
      reply = await say(w.ravi, w.racks, 'By two days', { reply_to: first })
    })
    await step('Asha replies "Noted" to Ravi\'s reply', () => say(w.asha, w.racks, 'Noted', { reply_to: reply }))
    await step('"By two days" and "Noted" are both in the thread under "The racks came late", in that order', async () =>
      expect((await seen(w.dev, w.racks)).filter((c) => c.reply_to === first).map((c) => c.content)).toEqual(['By two days', 'Noted']))
  })

  scenario('A comment with replies', async ({ admin, createUser }, step) => {
    let w!: World, first!: string, call!: Promise<unknown>
    await step('Asha commented "The racks came late" on the order "Racks" and Ravi replied "By two days"', async () => {
      w = await conversationWorld(admin, createUser)
      first = await say(w.asha, w.racks, 'The racks came late')
      await say(w.ravi, w.racks, 'By two days', { reply_to: first })
    })
    await step('a System Manager deletes "The racks came late"', async () => { call = admin.delete(`/api/table/Comment/${first}`); await call.catch(() => {}) })
    await step('it is refused because the comment has replies, and both stay', async () => {
      await expectRefused(call, 417, 'has 1 reply')
      expect(await seen(w.dev, w.racks)).toHaveLength(2)
    })
  })

  scenario('Ravi answers', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      expect((await one(w.dev, w.racks, 'Which supplier?'))!.question).toMatchObject({ state: 'Open', with: { name: 'Ravi Nair' } })
    })
    await step('Ravi replies "The second one"', () => answer(w.ravi, w.racks, question, 'The second one'))
    await step('the question is answered, with "The second one" as its answer', async () => {
      expect((await one(w.dev, w.racks, 'Which supplier?'))!.question).toMatchObject({ state: 'Answered' })
      expect(await one(w.dev, w.racks, 'The second one')).toMatchObject({ reply_to: question, reply_as: 'Answer', author_name: 'Ravi Nair' })
    })
  })

  scenario('Asha adds a word to her own question', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    })
    await step('Asha replies "For the tall racks" to her question', () => say(w.asha, w.racks, 'For the tall racks', { reply_to: question }))
    await step('the question still waits for Ravi, with "For the tall racks" in its thread', async () => {
      expect((await one(w.ravi, w.racks, 'Which supplier?'))!.question).toMatchObject({ state: 'Open', with: { name: 'Ravi Nair' } })
      expect(await one(w.ravi, w.racks, 'For the tall racks')).toMatchObject({ reply_to: question, reply_as: null })
      expect(await waiting(w.ravi)).toBe(1)
    })
  })

  scenario("Someone who can't open the record", async ({ admin, createUser }, step) => {
    let w!: World, call!: Promise<unknown>
    await step(`Meena can't open the order "Racks"`, async () => { w = await conversationWorld(admin, createUser) })
    await step('Asha asks Meena "Which supplier?" on "Racks"', async () => { call = ask(w.asha, w.racks, w.meena, 'Which supplier?'); await call.catch(() => {}) })
    await step("it is refused because Meena can't open it, and nothing is asked", async () => {
      await expectRefused(call, 417, "can't open this record")
      expect(await seen(w.asha, w.racks)).toEqual([])
      expect(await toldOf(w.meena)).toEqual([])
    })
  })

  scenario('Ravi passes it to Dev', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", and Dev can open "Racks"', async () => {
      w = await conversationWorld(admin, createUser)
      question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    })
    await step('Ravi passes the question on to Dev with the words "You signed the bill"', () => passOn(w.ravi, question, w.dev, 'You signed the bill'))
    await step('the question is with Dev, and shows that Ravi passed it on with "You signed the bill"', async () =>
      expect((await one(w.asha, w.racks, 'Which supplier?'))!.question).toMatchObject({ state: 'Open', with: { name: 'Dev Pillai' },
        passes: [{ from: { name: 'Ravi Nair' }, to: { name: 'Dev Pillai' }, words: 'You signed the bill' }] }))
  })

  scenario('Only the person it is with passes it on', async ({ admin, createUser }, step) => {
    let w!: World, call!: Promise<unknown>
    await step('Asha asked Ravi "Which supplier?" on the order "Racks", and Dev can open "Racks"', async () => { w = await conversationWorld(admin, createUser) })
    await step('Dev tries to pass the question on to Dev', async () => {
      call = passOn(w.dev, await ask(w.asha, w.racks, w.ravi, 'Which supplier?'), w.dev)
      await call.catch(() => {})
    })
    await step('it is refused, and the question is still with Ravi', async () => {
      await expectRefused(call, 403)
      expect((await one(w.asha, w.racks, 'Which supplier?'))!.question).toMatchObject({ with: { name: 'Ravi Nair' }, passes: [] })
    })
  })

  const answered = async (admin: Parameters<typeof conversationWorld>[0], createUser: Parameters<typeof conversationWorld>[1]) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    await answer(w.ravi, w.racks, question, 'The second one')
    return { ...w, question }
  }
  const ANSWERED = `Ravi answered Asha's question "Which supplier?" on the order "Racks"`

  scenario('Asha is satisfied', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof answered>>
    await step(ANSWERED, async () => { w = await answered(admin, createUser) })
    await step('Asha closes the question', () => close(w.asha, w.question))
    await step('the question is closed', async () => expect((await one(w.ravi, w.racks, 'Which supplier?'))!.question!.state).toBe('Closed'))
  })

  scenario("The answer isn't enough", async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof answered>>
    await step(ANSWERED, async () => { w = await answered(admin, createUser) })
    await step('Asha asks again "What did it cost?"', () => say(w.asha, w.racks, 'What did it cost?', { reply_to: w.question, reply_as: 'Ask Again' }))
    await step('the question is open again with Ravi, and "What did it cost?" is in its thread', async () => {
      expect((await one(w.ravi, w.racks, 'Which supplier?'))!.question).toMatchObject({ state: 'Open', with: { name: 'Ravi Nair' } })
      expect(await one(w.ravi, w.racks, 'What did it cost?')).toMatchObject({ reply_to: w.question })
    })
  })

  scenario("Ravi can't close Asha's question", async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof answered>>, call!: Promise<unknown>
    await step(ANSWERED, async () => { w = await answered(admin, createUser) })
    await step('Ravi tries to close the question', async () => { call = close(w.ravi, w.question); await call.catch(() => {}) })
    await step('it is refused, and the question stays answered', async () => {
      await expectRefused(call, 403)
      expect((await one(w.ravi, w.racks, 'Which supplier?'))!.question!.state).toBe('Answered')
    })
  })

  scenario('Asha found it out herself', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof conversationWorld>>, question!: string
    await step(/^Asha asked Ravi/, async () => { w = await conversationWorld(admin, createUser); question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?'); expect(await waiting(w.ravi)).toBe(1) })
    await step(/^Asha says that it is no longer needed/, () => closeUnanswered(w.asha, question, ' Found it on the bill '))
    await step(/^the question is no longer needed/, async () =>
      expect((await one(w.dev, w.racks, 'Which supplier?'))!.question).toMatchObject({ state: 'Closed', no_longer_needed: { words: 'Found it on the bill' } }))
    await step('no question waits for Ravi', async () => {
      expect(await waiting(w.ravi)).toBe(0)
      expect((await collected(w.ravi, 'to_me')).total).toBe(0)
    })
  })

  scenario("Ravi can't close a question he was asked", async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof conversationWorld>>, call!: Promise<unknown>
    let question!: string
    await step(/^Asha asked Ravi/, async () => { w = await conversationWorld(admin, createUser); question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?') })
    await step(/^Ravi tries to say that it is no longer needed/, async () => { call = closeUnanswered(w.ravi, question, 'Not mine'); await call.catch(() => {}) })
    await step('it is refused, and the question still waits for Ravi', async () => {
      await expectRefused(call, 403)
      expect(await waiting(w.ravi)).toBe(1)
    })
  })

  const edit = async (who: World['asha'], id: string, change: Record<string, unknown>) => {
    const { updated_at } = await who.get<{ updated_at: string }>(`/api/table/Comment/${id}`)
    return patchDoc(who, `/api/table/Comment/${id}`, { ...change, updated_at })
  }

  /** Everyone reads and writes comments, and nobody is given to edit or delete them, as sites are set up. */
  const onlyWriting = async (admin: Parameters<typeof conversationWorld>[0], createUser: Parameters<typeof conversationWorld>[1]) => {
    const w = await conversationWorld(admin, createUser)
    await sql`delete from permission where ref_table = 'Comment' and operation not in ('read', 'create')`
    return w
  }

  scenario('A comment becomes a question', async ({ admin, createUser }, step) => {
    let w!: World, comment!: string
    await step('Asha commented "Which supplier?" on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); comment = await say(w.asha, w.racks, 'Which supplier?') })
    await step('she edits it into a question for Ravi, needed by 5-Jan-2099', () => edit(w.asha, comment, { kind: 'Question', asked_of: w.ravi.user, needed_by: '2099-01-05' }))
    await step('the question waits for Ravi, and he is told once', async () => {
      expect(await waiting(w.ravi)).toBe(1)
      expect(await toldOf(w.ravi)).toEqual(['Asha Rao has a question for you'])
    })
  })

  scenario('A question for the wrong person', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step(/^Asha asked Ravi/, async () => { w = await conversationWorld(admin, createUser); question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?') })
    await step('she edits it to be for Dev', () => edit(w.asha, question, { asked_of: w.dev.user }))
    await step('the question waits for Dev and no longer for Ravi', async () => expect([await waiting(w.dev), await waiting(w.ravi)]).toEqual([1, 0]))
  })

  scenario('A question Ravi has answered', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof answered>>, call!: Promise<unknown>
    await step(ANSWERED, async () => { w = await answered(admin, createUser) })
    await step('Asha tries to make it a note', async () => { call = edit(w.asha, w.question, { kind: 'Note', asked_of: null }); await call.catch(() => {}) })
    await step('it is refused because Ravi has answered, and the question and its answer stay', async () => {
      await expectRefused(call, 417, 'answered this question')
      expect((await one(w.asha, w.racks, 'Which supplier?'))!.question!.state).toBe('Answered')
      expect(await one(w.asha, w.racks, 'The second one')).toMatchObject({ reply_as: 'Answer' })
    })
  })

  scenario('Asha takes her comment back', async ({ admin, createUser }, step) => {
    let w!: World, comment!: string
    await step(/^Asha, who may only read and write comments/, async () => { w = await onlyWriting(admin, createUser); comment = await say(w.asha, w.racks, 'Wrong order') })
    await step('she deletes the comment', async () => {
      expect((await one(w.asha, w.racks, 'Wrong order'))!.may).toContain('delete')
      await w.asha.delete(`/api/table/Comment/${comment}`)
    })
    await step('nobody sees "Wrong order" on "Racks"', async () => expect([await seen(w.asha, w.racks), await seen(w.ravi, w.racks)]).toEqual([[], []]))
  })

  scenario("Ravi can't delete what Asha wrote", async ({ admin, createUser }, step) => {
    let w!: World, may!: string[]
    await step(/^Asha, who may only read and write comments/, async () => { w = await onlyWriting(admin, createUser); await say(w.asha, w.racks, 'Wrong order') })
    await step('Ravi reads "Racks"', async () => { may = (await one(w.ravi, w.racks, 'Wrong order'))!.may })
    await step('he is not offered to delete or edit "Wrong order"', async () => expect(may).toEqual(['reply']))
    // Nor by asking the server directly; and what is his own he may change.
    const id = (await one(w.asha, w.racks, 'Wrong order'))!.row_id
    await expectRefused(w.ravi.delete(`/api/table/Comment/${id}`), 403)
    await expectRefused(edit(w.ravi, id, { content: 'Right order' }), 403)
    const his = await say(w.ravi, w.racks, 'I see')
    await edit(w.ravi, his, { content: 'I see it' })
    await w.ravi.delete(`/api/table/Comment/${his}`)
    expect((await seen(w.asha, w.racks)).map((c) => c.content)).toEqual(['Wrong order'])
  })

  // #1936, owner 01-Jan-2027: nothing about a comment changes unseen.
  const lines = async (w: World) => (await activity(w.ravi, w.racks)).versions.flatMap((v) => { const { comment } = v.data as { comment?: Record<string, unknown> }; return comment ? [comment] : [] })

  scenario('A decision is reworded', async ({ admin, createUser }, step) => {
    let w!: World, decision!: string
    await step('Asha decided "Cheaper racks from A" on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); decision = await say(w.asha, w.racks, 'Cheaper racks from A', { kind: 'Decision' }) })
    await step('she edits it to "Dearer racks from B"', () => edit(w.asha, decision, { content: 'Dearer racks from B' }))
    await step(/^the decision says it was edited/, async () => {
      expect(Number.isFinite(Date.parse(String((await one(w.ravi, w.racks, 'Dearer racks from B') as { edited_at?: string }).edited_at)))).toBe(true)
      expect(await lines(w)).toEqual([{ action: 'edited', id: decision, kind: 'Decision', was: 'Cheaper racks from A', now: 'Dearer racks from B' }])
    })
  })

  scenario('A note is deleted', async ({ admin, createUser }, step) => {
    let w!: World, note!: string
    await step('Asha noted "The supplier rang" on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); note = await say(w.asha, w.racks, 'The supplier rang', { kind: 'Note' }) })
    await step('she deletes the note', () => w.asha.delete(`/api/table/Comment/${note}`))
    await step(/^the history of "Racks" says Asha deleted a note/, async () => {
      expect(await lines(w)).toEqual([{ action: 'deleted', kind: 'Note' }])
      expect(JSON.stringify(await activity(w.ravi, w.racks))).not.toContain('supplier rang')
    })
  })

  scenario('A question is taken back', async ({ admin, createUser }, step) => {
    let w!: World, question!: string
    await step('Asha asked Ravi "Which supplier?" on the order "Racks"', async () => { w = await conversationWorld(admin, createUser); question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?') })
    await step('she deletes the question', () => w.asha.delete(`/api/table/Comment/${question}`))
    await step(/^Ravi is told that Asha no longer needs an answer/, async () => expect(await toldOf(w.ravi)).toEqual(['Asha Rao no longer needs an answer from you.']))
  })
})
