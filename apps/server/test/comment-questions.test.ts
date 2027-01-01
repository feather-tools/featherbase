import { afterAll, describe, expect } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from './pg-test'
import { expectRefused, grantRole, patchDoc } from './fixtures'
import { sql } from '../src/db'
import { onEvent } from '../src/realtime'
import { invalidateSources } from '../src/sources/registry'
import { activity, answer, ask, close, closeUnanswered, collected, conversationWorld, follow, loseAccess, one, passOn, say, seen, toldOf, waiting, yesterday } from './conversation-world'
import type { TestClient } from 'feather-testing-postgres'

// #1654: what holds a question together when a comment is written or edited directly, not through a screen.
const edit = async (who: TestClient, id: string, change: Record<string, unknown>) => {
  const { updated_at } = await who.get<{ updated_at: string }>(`/api/table/Comment/${id}`)
  return patchDoc(who, `/api/table/Comment/${id}`, { ...change, updated_at })
}

describe('a comment written directly', () => {
  test('is refused when what it says it is does not hold', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const plain = await say(w.asha, w.racks, 'Hello')
    await expectRefused(say(w.asha, w.racks, 'Who?', { kind: 'Question' }), 417, 'who the question is for')
    await expectRefused(ask(w.asha, w.racks, w.asha, 'Me?'), 417, 'someone else')
    await expectRefused(say(w.asha, w.racks, 'x', { asked_of: w.ravi.user }), 417, 'Only a question')
    await expectRefused(say(w.asha, w.racks, 'x', { reply_as: 'Ask Again' }), 417)
    await expectRefused(say(w.asha, w.racks, 'x', { reply_to: plain, reply_as: 'Ask Again' }), 417, 'Only a question can be asked again')
    await expectRefused(say(w.asha, w.racks, 'x', { reply_to: plain, kind: 'Note' }), 417, 'plain comment')
    await expectRefused(say(w.asha, w.lakeside, 'x', { reply_to: plain }), 417, 'not on this record')
    expect(await seen(w.asha, w.racks)).toHaveLength(1)
  })

  test('cannot set a question\'s state', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await ask(w.asha, w.racks, w.ravi, 'Which?', { question_state: 'Closed' })
    expect((await one(w.asha, w.racks, 'Which?'))!.question!.state).toBe('Open')
  })

  test('someone who cannot comment cannot be asked', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const reader = await createUser({ email: 'reader-1654@example.test', fullName: 'Only Reads', roles: ['Conv Reader'] })
    await expectRefused(ask(w.asha, w.racks, reader, 'Which?'), 417, 'comment on it')
    const { people } = await admin.get<{ people: { row_id: string }[] }>(`/api/conversation/${encodeURIComponent(w.racks.table)}/${w.racks.row_id}/people?q=`)
    expect(people.map((p) => p.row_id).sort()).toEqual([w.asha.user, w.ravi.user, w.dev.user].sort())
  })

  test('whom a question may be put to says whether the asker may open them (#1827)', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const ravi = async (as: TestClient) => (await as.get<{ people: { can_open: boolean }[] }>(`/api/conversation/${encodeURIComponent(w.racks.table)}/${w.racks.row_id}/people?q=Ravi`)).people.map((p) => p.can_open)
    expect(await ravi(admin)).toEqual([true])
    expect(await ravi(w.asha)).toEqual([false])
  })
})

describe('a question', () => {
  test('is answered once, asked again only by its asker, and closed only when answered', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?')
    const again = (who: TestClient) => say(who, w.racks, 'More?', { reply_to: question, reply_as: 'Ask Again' })
    await expectRefused(close(w.asha, question), 409, 'Nobody has replied')
    await expectRefused(again(w.asha), 409)
    await answer(w.dev, w.racks, question, 'The first')
    await say(w.ravi, w.racks, 'I agree', { reply_to: question })
    expect((await seen(w.asha, w.racks)).filter((c) => c.reply_to).map((c) => [c.content, c.reply_as])).toEqual([['The first', 'Answer'], ['I agree', null]])
    await expectRefused(passOn(w.ravi, question, w.dev), 409, 'already answered')
    await expectRefused(again(w.ravi), 403)
    await again(w.asha)
    expect(await toldOf(w.ravi)).toEqual(['Asha Rao asked you again', 'Asha Rao has a question for you'])
    await answer(w.ravi, w.racks, question, 'The second')
    await close(w.asha, question)
    await expectRefused(close(w.asha, question), 409, 'already settled')
  })

  test('is closed unanswered only while it waits, and only by an asker who may still comment', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?')
    await answer(w.ravi, w.racks, question, 'This')
    await expectRefused(closeUnanswered(w.asha, question, 'Found it'), 409, 'Someone has replied')
    await close(w.asha, question)
    expect((await one(w.asha, w.racks, 'Which?'))!.question!.no_longer_needed).toBeNull()
    await expectRefused(closeUnanswered(w.asha, question), 409, 'already settled')
    // without a reason; and Ravi, who can no longer open the record, is not told
    const other = await ask(w.asha, w.racks, w.ravi, 'When?')
    await loseAccess(w.ravi)
    await closeUnanswered(w.asha, other)
    expect((await one(w.asha, w.racks, 'When?'))!.question!.no_longer_needed).toEqual({ words: null })
    expect((await toldOf(w.ravi)).filter((told) => told.includes('no longer needs an answer'))).toEqual([])
    // whoever was still writing under it only adds to the talk, and passing it on says what happened
    const gone = await ask(w.asha, w.racks, w.dev, 'Where?')
    await closeUnanswered(w.asha, gone)
    await say(w.dev, w.racks, 'Here', { reply_to: gone })
    expect([(await one(w.dev, w.racks, 'Where?'))!.question!.state, (await one(w.dev, w.racks, 'Here'))!.reply_as]).toEqual(['Closed', null])
    await expectRefused(passOn(w.dev, gone, w.meena), 409, 'no answer any more')
    const third = await ask(w.asha, w.racks, w.dev, 'Who?')
    await sql`delete from has_role where parent = ${w.asha.user!} and role = 'Conv Commenter'`
    expect((await one(w.asha, w.racks, 'Who?'))!.may).not.toContain('close_unanswered')
    await expectRefused(closeUnanswered(w.asha, third, 'Hm'), 403)
  })

  test('offers each person only what they may do', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?')
    const may = async (who: TestClient) => (await one(who, w.racks, 'Which?'))!.may
    expect([await may(w.asha), await may(w.ravi), await may(w.dev)]).toEqual([['reply', 'close_unanswered', 'edit', 'change_kind', 'delete'], ['reply', 'answer', 'pass_on'], ['reply', 'answer']])
    await answer(w.ravi, w.racks, question, 'This')
    expect([await may(w.asha), await may(w.ravi)]).toEqual([['reply', 'close', 'ask_again', 'edit', 'delete'], ['reply']])
  })

  test('is not passed to its asker, to oneself or to someone who cannot open the record', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?')
    await expectRefused(passOn(w.ravi, question, w.asha), 417)
    await expectRefused(passOn(w.ravi, question, w.ravi), 417)
    await expectRefused(passOn(w.ravi, question, w.meena), 417, "can't open this record")
    await expectRefused(passOn(w.meena, question, w.dev), 403)
    expect(await waiting(w.ravi)).toBe(1)
  })

  test('nobody has answered is asked another way by its asker, and whoever it is for now is told (#1936)', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?', { needed_by: '2099-01-05' })
    await expectRefused(edit(w.ravi, question, { asked_of: w.dev.user }), 403)
    await expectRefused(edit(w.asha, question, { asked_of: w.asha.user }), 417, 'someone else')
    await expectRefused(edit(w.asha, question, { asked_of: w.meena.user }), 417, 'open this record')
    await expectRefused(edit(w.asha, question, { needed_by: yesterday() }), 417, 'has passed')
    await expectRefused(edit(w.asha, question, { ref_table: w.lakeside.table, ref_name: w.lakeside.row_id }), 417)
    await edit(w.asha, question, { content: 'Which one?', needed_by: '2099-02-01' })
    expect(await toldOf(w.ravi)).toEqual(['Asha Rao has a question for you'])
    await edit(w.asha, question, { asked_of: w.dev.user })
    expect(await toldOf(w.dev)).toEqual(['Asha Rao has a question for you'])
    expect([await waiting(w.ravi), await waiting(w.dev)]).toEqual([0, 1])
    await edit(w.asha, question, { question_state: 'Closed' })
    expect(await one(w.asha, w.racks, 'Which one?')).toMatchObject({ kind: 'Question', question: { state: 'Open', needed_by: '2099-02-01', with: { row_id: w.dev.user } } })
    await edit(w.asha, question, { kind: 'Note', asked_of: null, needed_by: null })
    expect(await one(w.asha, w.racks, 'Which one?')).toMatchObject({ kind: 'Note', question: null })
    expect(await waiting(w.dev)).toBe(0)
  })

  test('a day that has passed stays as it is when something else about it changes', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?', { needed_by: yesterday() })
    await edit(w.asha, question, { asked_of: w.dev.user })
    expect((await one(w.asha, w.racks, 'Which?'))!.question).toMatchObject({ needed_by: yesterday(), with: { row_id: w.dev.user } })
  })

  test('answered or passed on, only its words change', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const answered = await ask(w.asha, w.racks, w.ravi, 'Which?'), passed = await ask(w.asha, w.racks, w.ravi, 'When?')
    await answer(w.ravi, w.racks, answered, 'This')
    await passOn(w.ravi, passed, w.dev)
    for (const id of [answered, passed]) {
      for (const change of [{ asked_of: w.ravi.user, needed_by: '2099-02-01' }, { kind: 'Note' }]) await expectRefused(edit(w.asha, id, change), 417, 'only its words')
      await edit(w.asha, id, { content: `${id}?` })
      expect((await one(w.asha, w.racks, `${id}?`))!.may).not.toContain('change_kind')
    }
  })

  test('opens again when its only answer is deleted', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?')
    const reply = await answer(w.ravi, w.racks, question, 'This')
    await w.ravi.delete(`/api/table/Comment/${reply}`)
    expect((await one(w.asha, w.racks, 'Which?'))!.question!.state).toBe('Open')
  })
})

test('only its writer changes what a comment is', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const comment = await say(w.asha, w.racks, 'We buy two')
  await expectRefused(edit(w.ravi, comment, { kind: 'Decision' }), 403)
  await edit(w.asha, comment, { kind: 'Decision' })
  await expectRefused(edit(w.asha, comment, { kind: 'Question' }), 417, 'who the question is for')
  expect((await one(w.ravi, w.racks, 'We buy two'))!.kind).toBe('Decision')
})

test('a reply stays a plain comment, and a note may become a decision', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const reply = await say(w.asha, w.racks, 'From Monday', { reply_to: await say(w.asha, w.racks, 'We buy two') })
  await expectRefused(edit(w.asha, reply, { kind: 'Decision' }), 417)
  const note = await say(w.asha, w.racks, 'Ask for a discount', { kind: 'Note' })
  await edit(w.asha, note, { kind: 'Decision' })
  expect((await one(w.ravi, w.racks, 'Ask for a discount'))!.kind).toBe('Decision')
})

test('a comment becomes a question for someone, who is told, and a reply never does (#1936)', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const comment = await say(w.asha, w.racks, 'Who pays?')
  const reply = await say(w.asha, w.racks, 'I ask', { reply_to: comment })
  await expectRefused(edit(w.asha, reply, { kind: 'Question', asked_of: w.ravi.user }), 417, 'plain comment')
  await edit(w.asha, comment, { kind: 'Question', asked_of: w.ravi.user, needed_by: '2099-01-05' })
  expect(await one(w.ravi, w.racks, 'Who pays?')).toMatchObject({ kind: 'Question', question: { state: 'Open', needed_by: '2099-01-05', with: { row_id: w.ravi.user } } })
  expect([await waiting(w.ravi), await toldOf(w.ravi)]).toEqual([1, ['Asha Rao has a question for you']])
  await answer(w.ravi, w.racks, comment, 'We do')
  expect((await one(w.asha, w.racks, 'Who pays?'))!.question!.state).toBe('Answered')
})

test('a question asked another way is reminded of again, and both lists hear of it at once (#1936)', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const { remindUnansweredQuestions } = await import('../src/conversation')
  const question = await ask(w.asha, w.racks, w.ravi, 'Which?', { needed_by: yesterday() })
  expect([await remindUnansweredQuestions(), await remindUnansweredQuestions()]).toEqual([1, 0])
  const heard = async (move: () => Promise<unknown>) => {
    const people = new Set<string>(), stop = onEvent((e) => { if (e.channel.startsWith('user:') && e.event === 'conversation') people.add(e.channel.slice(5)) })
    try { await move() } finally { stop() }
    return [...people].sort()
  }
  expect(await heard(() => edit(w.asha, question, { asked_of: w.dev.user }))).toEqual([w.ravi.user!, w.dev.user!].sort())
  expect(await remindUnansweredQuestions()).toBe(1)
  expect((await toldOf(w.dev)).filter((told) => told.includes('still waits'))).toHaveLength(1)
  expect(await heard(() => w.asha.delete(`/api/table/Comment/${question}`))).toEqual([w.dev.user!])
  expect(await waiting(w.dev)).toBe(0)
  // It had been edited: that history went with it.
  expect(await sql`select 1 from version where ref_table = 'Comment' and ref_name = ${question}`).toHaveLength(0)
})

test('the answer to a question marked as answered stays, unless there is another (#1936)', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const question = await ask(w.asha, w.racks, w.ravi, 'Which?'), only = await answer(w.ravi, w.racks, question, 'This')
  await close(w.asha, question)
  await expectRefused(w.ravi.delete(`/api/table/Comment/${only}`), 417, 'marked as answered')
  const other = await ask(w.asha, w.racks, w.ravi, 'When?'), first = await answer(w.ravi, w.racks, other, 'Now')
  await say(w.asha, w.racks, 'More?', { reply_to: other, reply_as: 'Ask Again' })
  await answer(w.ravi, w.racks, other, 'Today')
  await close(w.asha, other)
  await w.ravi.delete(`/api/table/Comment/${first}`)
  expect(await one(w.asha, w.racks, 'Now')).toBeUndefined()
})

test('nobody loses a reply through a new id, or by retiring what may not be deleted (#1936)', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const question = await ask(w.asha, w.racks, w.ravi, 'Which?'), only = await answer(w.ravi, w.racks, question, 'This')
  await expectRefused(w.asha.post(`/api/table/Comment/${question}:rename`, { new_name: 'mine-now' }), 417, 'keeps its id')
  await expectRefused(w.asha.post(`/api/table/Comment/${question}:retire`, { reason: 'Gone' }), 417, 'has 1 reply')
  await close(w.asha, question)
  await expectRefused(w.ravi.post(`/api/table/Comment/${only}:retire`, { reason: 'Gone' }), 417, 'marked as answered')
  expect((await one(w.asha, w.racks, 'This'))!.reply_to).toBe(question)
})

test('being named on a comment is not having written it (#1936)', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await sql`delete from permission where ref_table = 'Comment' and operation not in ('read', 'create')`
  const id = await say(w.asha, w.racks, 'Wrong order')
  const [create] = await sql`update permission set scope_mode = 'creator' where ref_table = 'Comment' and operation = 'create' returning row_id`
  // As a site does that adds a person to its comments.
  const [asked] = await sql`update column_def set column_type = 'Reference', reference_table = 'Person' where parent = 'Comment' and column_name = 'asked_of' returning row_id`
  await sql`insert into featherbase.permission_column (row_id, parent, parenttype, parentfield, target_column) values ('named-1936', ${create!.row_id}, 'Permission', 'person_columns', ${asked!.row_id})`
  await sql`update comment set asked_of = ${w.ravi.user!} where row_id = ${id}`
  await expectRefused(w.ravi.delete(`/api/table/Comment/${id}`), 403)
  await expectRefused(edit(w.ravi, id, { content: 'Mine' }), 403)
  await w.asha.delete(`/api/table/Comment/${id}`)
})

test('only a question is passed on or closed', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const comment = await say(w.asha, w.racks, 'We buy two')
  await expectRefused(close(w.asha, comment), 417)
  await expectRefused(passOn(w.asha, comment, w.ravi), 417)
})

test('a request whose body is not JSON, or not an object, is refused as one that says nothing', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  for (const body of ['{ "mode":', '"Muted"']) {
    const res = await w.asha.fetch(`/api/conversation/${encodeURIComponent(w.racks.table)}/${w.racks.row_id}/follow`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    expect([res.status, await res.text()]).toEqual([417, expect.stringContaining('Choose one of')])
  }
})

test('ten people at most are offered to ask', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  for (let n = 1; n <= 11; n++) await createUser({ email: `crowd-${n}@example.test`, fullName: `Crowd Member ${n}`, roles: ['Conv Commenter', 'Conv Reader'] })
  const { people } = await admin.get<{ people: { label: string }[] }>(`/api/conversation/${encodeURIComponent(w.racks.table)}/${w.racks.row_id}/people?q=Crowd`)
  expect(people).toHaveLength(10)
})

describe('being told', () => {
  test('one notice a person: the question first, then the mention, then following', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await say(w.ravi, w.racks, 'Hello')
    await ask(w.asha, w.racks, w.ravi, 'Which, @ravi-1654?')
    await say(w.asha, w.racks, 'See this @ravi-1654')
    expect(await toldOf(w.ravi)).toEqual(['Asha Rao has a question for you', 'Asha Rao mentioned you in a comment'])
    expect(await toldOf(w.asha)).toEqual([])
  })

  test('a question needs a day that has not passed: today will do', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const needed = (needed_by: string) => say(w.asha, w.racks, 'Which?', { kind: 'Question', asked_of: w.ravi.user, needed_by })
    await expectRefused(needed(yesterday()), 417, 'That day has passed. Choose today or a later day.')
    expect(await seen(w.asha, w.racks)).toEqual([])
    await needed(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()))
    expect(await seen(w.asha, w.racks)).toMatchObject([{ question: { overdue: false } }])
  })

  test('a reminder skips whoever can no longer open the record', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await ask(w.asha, w.racks, w.ravi, 'Which?', { needed_by: '2026-01-01' })
    await loseAccess(w.ravi)
    const { remindUnansweredQuestions } = await import('../src/conversation')
    expect(await remindUnansweredQuestions()).toBe(1)
    expect((await toldOf(w.ravi)).filter((s) => s.includes('waits'))).toEqual([])
    expect((await toldOf(w.asha))).toHaveLength(1)
  })

  test('an answer does not reach an asker who can no longer open the record', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const question = await ask(w.asha, w.racks, w.ravi, 'Which?')
    await loseAccess(w.asha)
    await answer(w.ravi, w.racks, question, 'This')
    expect(await toldOf(w.asha)).toEqual([])
  })

  test('following needs the record, and a known choice', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await expectRefused(follow(w.meena, w.racks, 'Following'), 403)
    await expectRefused(follow(w.asha, w.racks, 'Loud'), 417)
  })
})

test('the lists page, and refuse an unknown one', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  for (const n of [1, 2, 3]) await say(w.asha, w.racks, `100% note_${n}`, { kind: 'Note' })
  expect((await collected(w.asha, 'notes', { limit: '2', start: '2' })).items).toHaveLength(1)
  expect((await collected(w.asha, 'notes', { q: '0% note_3' })).total).toBe(1)
  expect((await collected(w.asha, 'notes', { q: '%%' })).total).toBe(0)
  await expectRefused(collected(w.asha, 'everything'), 417)
})

test('a record shared with someone counts among those they can open', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await ask(w.asha, w.racks, w.ravi, 'Which?')
  await loseAccess(w.ravi)
  expect(await waiting(w.ravi)).toBe(0)
  await admin.post('/api/save_row', { table: 'Share', row: { share_table: w.racks.table, share_name: w.racks.row_id, person: w.ravi.user, read: true } })
  expect(await waiting(w.ravi)).toBe(1)
})

test('renaming a record keeps its conversation and who follows it', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await follow(w.asha, w.racks, 'Muted')
  const { repointRowActivity } = await import('../src/document-activity')
  await sql`insert into conversation_follow (ref_table, ref_name, person, mode) values (${w.racks.table}, 'left-behind', ${w.asha.user!}, 'Following')`
  await repointRowActivity(sql, w.racks.table, w.racks.row_id, 'left-behind')
  expect((await sql`select ref_name, mode from conversation_follow where person = ${w.asha.user!}`).map((r) => ({ ...r }))).toEqual([{ ref_name: 'left-behind', mode: 'Muted' }])
})

// A record kept in a connected database has no row here to scope a list by, so where someone's rows are narrowed
// these lists open each record instead.
describe('on a record kept in a connected database', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'fb-conv-'))
  afterAll(() => { invalidateSources(); rmSync(dir, { recursive: true, force: true }) })

  test('a question reaches someone who may open that record, and no longer once they may not', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    writeFileSync(path.join(dir, 'conv_branch.csv'), 'code,city\nB1,Lakeside\nB2,Hill Road\n')
    invalidateSources()
    await admin.post('/api/table/Data%20Source', { row_id: 'conv-fixture', engine: 'csv-folder', root_path: dir, access: 'read_only' })
    const { created } = await admin.post<{ created: { name: string }[] }>('/api/table/Data%20Source/conv-fixture:reflect', { tables: ['conv_branch.csv'] })
    const table = created[0]!.name
    await grantRole(admin, { role: 'Conv Reader', table, can_read: true })
    const rows = (await admin.get<{ data: { row_id: string }[] }>(`/api/table/${encodeURIComponent(table)}`)).data.map((r) => r.row_id)
    const [first, second] = rows as [string, string]
    await ask(w.asha, { table, row_id: first }, w.ravi, 'Open on Sunday?')
    await ask(w.asha, { table, row_id: second }, w.ravi, 'Who has the key?')
    expect(await waiting(w.ravi)).toBe(2)
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: w.ravi.user, allow_table: table, for_value: first } })
    expect((await collected(w.ravi, 'to_me')).items.map((q) => q.content)).toEqual(['Open on Sunday?'])
    expect(await waiting(w.ravi)).toBe(1)
    // Of everyone's decisions there too, only the one on the record they may open.
    await say(w.asha, { table, row_id: first }, 'Opens at 10:00', { kind: 'Decision' })
    await say(w.asha, { table, row_id: second }, 'Closed on Sunday', { kind: 'Decision' })
    expect((await collected(w.ravi, 'decisions', { reach: 'all' })).items.map((d) => d.content)).toEqual(['Opens at 10:00'])
  })
})

// The number beside Questions And Notes is counted again on this event, so it must reach whoever's number moved.
test('the person asked and the asker hear that a question moved, whoever moved it, and nobody else does', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
  const heard = async (move: () => Promise<unknown>) => {
    const people = new Set<string>()
    const stop = onEvent((e) => { if (e.channel.startsWith('user:') && ['conversation', 'notification'].includes(e.event)) people.add(e.channel.slice(5)) })
    try { await move() } finally { stop() }
    return [...people].sort()
  }
  const both = [w.asha.user!, w.ravi.user!].sort()
  let given!: string
  // Dev answers a question that was with Ravi.
  expect(await heard(async () => { given = await answer(w.dev, w.racks, question, 'The second one') })).toEqual(both)
  expect(await waiting(w.ravi)).toBe(0)
  // Dev takes the answer back, so the question waits for Ravi again.
  expect(await heard(async () => { expect((await w.dev.fetch(`/api/table/Comment/${given}`, { method: 'DELETE' })).ok).toBe(true) })).toEqual(both)
  expect(await waiting(w.ravi)).toBe(1)
})

// #1936, after an independent check: nothing about a comment changes unseen (owner, 01-Jan-2027).
describe('a comment changed or deleted leaves a mark', () => {
  const lines = async (who: Parameters<typeof activity>[0], record: Parameters<typeof activity>[1]) =>
    (await activity(who, record)).versions.flatMap((v) => { const { comment } = v.data as { comment?: Record<string, unknown> }; return comment ? [{ by: (v as { created_by?: string }).created_by, ...comment }] : [] })

  test('an edited comment says when, and the record’s history keeps the words it had', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const decision = await say(w.asha, w.racks, 'Cheaper racks from A', { kind: 'Decision' })
    expect((await one(w.ravi, w.racks, 'Cheaper racks from A') as { edited_at?: string }).edited_at).toBeUndefined()
    await edit(w.asha, decision, { content: 'Dearer racks from B' })
    const now = await one(w.ravi, w.racks, 'Dearer racks from B') as { edited_at?: string }
    expect(Number.isFinite(Date.parse(String(now.edited_at)))).toBe(true)
    expect(await lines(w.ravi, w.racks)).toEqual([{ by: w.asha.user, action: 'edited', id: decision, kind: 'Decision', was: 'Cheaper racks from A', now: 'Dearer racks from B' }])
    // What it is, changed without its words, is said too.
    await edit(w.asha, decision, { kind: 'Note' })
    expect((await lines(w.ravi, w.racks)).at(-1)).toEqual({ by: w.asha.user, action: 'edited', id: decision, kind: 'Note', was_kind: 'Decision' })
  })

  test('one edited and then deleted takes the words it had out of the history too', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const decision = await say(w.asha, w.racks, 'Pay half in advance', { kind: 'Decision' })
    await edit(w.asha, decision, { content: 'Pay a third in advance' })
    await w.asha.delete(`/api/table/Comment/${decision}`)
    // The lines stay: that it was edited, and that it was deleted. Neither wording does, for a person or an assistant.
    expect(await lines(w.ravi, w.racks)).toEqual([{ by: w.asha.user, action: 'edited', id: decision, kind: 'Decision' }, { by: w.asha.user, action: 'deleted', kind: 'Decision' }])
    expect(JSON.stringify(await activity(w.ravi, w.racks))).not.toMatch(/half in advance|third in advance/)
    expect(JSON.stringify(await sql`select data from version where ref_table = ${w.racks.table} and ref_name = ${w.racks.row_id}`)).not.toMatch(/half in advance|third in advance/)
  })

  test('what is said of its comments does not hold a record back from being deleted', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const note = await say(w.asha, w.racks, 'Wrong order')
    await edit(w.asha, note, { content: 'Wrong order, sorry' })
    await w.asha.delete(`/api/table/Comment/${note}`)
    // As before there were such lines: with its comment gone, the record is deleted like one nobody commented on.
    await admin.delete(`/api/table/${encodeURIComponent(w.racks.table)}/${w.racks.row_id}`)
    expect(await sql`select count(*)::int as n from version where ref_table = ${w.racks.table} and ref_name = ${w.racks.row_id}`).toEqual([{ n: 0 }])
  })

  test('a deleted comment leaves a line in the record’s history, without its words', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const note = await say(w.asha, w.racks, 'The supplier rang about the racks', { kind: 'Note' })
    await w.asha.delete(`/api/table/Comment/${note}`)
    const all = await activity(w.ravi, w.racks)
    expect(await lines(w.ravi, w.racks)).toEqual([{ by: w.asha.user, action: 'deleted', kind: 'Note' }])
    expect(JSON.stringify(all)).not.toContain('supplier rang')
  })

  test('a question taken back tells the person asked, and their notice of it goes: deleted, made a note, or asked of another', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    const gone = 'Asha Rao no longer needs an answer from you.'
    const deleted = await ask(w.asha, w.racks, w.ravi, 'Which racks?')
    expect(await toldOf(w.ravi)).toEqual(['Asha Rao has a question for you'])
    await w.asha.delete(`/api/table/Comment/${deleted}`)
    expect(await toldOf(w.ravi)).toEqual([gone])
    const noted = await ask(w.asha, w.lakeside, w.dev, 'Which shelf?')
    await edit(w.asha, noted, { kind: 'Note', asked_of: null, needed_by: null })
    expect(await toldOf(w.dev)).toEqual([gone])
    const moved = await ask(w.asha, w.lakeside, w.dev, 'Which aisle?')
    await edit(w.asha, moved, { asked_of: w.ravi.user })
    expect(await toldOf(w.dev)).toEqual([gone, gone])
    expect(await toldOf(w.ravi)).toEqual(['Asha Rao has a question for you', gone])
    // Two questions of one person on one record: taking one back leaves the notice of the other.
    const kept = await ask(w.asha, w.racks, w.ravi, 'Which colour?')
    const taken = await ask(w.asha, w.racks, w.ravi, 'Which height?')
    const before = (await toldOf(w.ravi)).filter((subject) => subject.endsWith('has a question for you')).length
    await w.asha.delete(`/api/table/Comment/${taken}`)
    expect((await toldOf(w.ravi)).filter((subject) => subject.endsWith('has a question for you'))).toHaveLength(before - 1)
    expect((await sql`select question_state from comment where row_id = ${kept}`)[0]).toMatchObject({ question_state: 'Open' })
    // One they have read already stays read, and they are still told.
    const read = await ask(w.asha, w.racks, w.dev, 'Which bay?')
    await sql`update notification_log set read = true where for_user = ${w.dev.user!} and subject like '%has a question for you'`
    await w.asha.delete(`/api/table/Comment/${read}`)
    expect(await toldOf(w.dev)).toEqual(['Asha Rao has a question for you', gone, gone, gone])
  })
})
