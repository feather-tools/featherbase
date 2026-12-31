// #1955: a comment an agent writes or changes says so, as its other changes do. agent-access's fenced scenarios about
// what the server decides; the one a person reads on screen is in apps/web/test/scenarios/agent-access.test.tsx.
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { expectRefused, expectStatus, grantRole, makeTable, patchDoc, tableRef } from '../fixtures'
import { scenarioFor } from '../scenario'
import { actAsWorld, removeActAsApps, start } from '../act-as-app'
import { connectAgent, issueToken, type Agent } from '../agent-driver'
import { connectByAddress } from '../agent-oauth-driver'
import { answer, close, passOn, say, seen, type Shaped } from '../conversation-world'
import { sandboxRequest } from '../pg-test-shared'
import { sql } from '../../src/db'

const scenario = scenarioFor(test, 'agent-access')

const LABEL = 'Claude on my laptop'
const COMMENT = tableRef('Comment')
type Saved = { row_id: string; updated_at: string }

/** "Acme Traders", and a user who reads customers and writes comments, with an agent of their own. */
async function world(admin: TestClient, createUser: (opts?: { roles?: string[]; fullName?: string }) => Promise<TestClient>) {
  await makeTable(admin, { name: 'Customer', module: 'Custom', columns: ['customer_name'] })
  await grantRole(admin, { role: 'Customer Clerk', table: 'Customer', can_read: true })
  await grantRole(admin, { role: 'Customer Clerk', table: 'Comment', can_read: true, can_create: true, can_write: true })
  const acme = (await admin.post<Saved>(tableRef('Customer').url, { customer_name: 'Acme Traders' })).row_id
  const user = await createUser({ roles: ['Customer Clerk'], fullName: 'Meena Iyer' })
  const priya = await createUser({ roles: ['Customer Clerk'], fullName: 'Priya Raman' })
  const agent = await connectAgent(await issueToken(user, LABEL))
  const on = { ref_table: 'Customer', ref_name: acme }
  return {
    acme, user, priya, agent,
    byHand: (content: string) => user.post<Saved>(COMMENT.url, { ...on, content }),
    byAgent: (content: string) => agent.ok<Saved>('comment_on_row', { table: 'Customer', id: acme, text: content }),
    /** Anything else a comment can be: the agent adds it as a row. */
    agentAdds: (content: string, more: Record<string, unknown>) => agent.ok<Saved>('create_row', { table: 'Comment', values: { ...on, content, ...more } }),
    agentEdits: ({ row_id, updated_at }: Saved, content: string) => agent.ok<Saved>('update_row', { table: 'Comment', id: row_id, values: { content }, updated_at }),
    handEdits: ({ row_id, updated_at }: Saved, content: string) => patchDoc<Saved>(user, COMMENT.rowUrl(row_id), { content, updated_at }),
  }
}
const context = async (agent: Agent, acme: string) => (await agent.ok<{ comments: Shaped[] }>('get_row_context', { table: 'Customer', id: acme })).comments
const marks = (comments: Shaped[]) => Object.fromEntries(comments.map((c) => [c.content, c.agent?.token_label ?? 'by hand']))

describe('agent-access: comments', () => {
  scenario('Another agent reads who wrote what', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof world>>, read!: Shaped[]
    await step('an agent has asked, noted, decided and replied on "Acme Traders"', async () => {
      w = await world(admin, createUser)
      const { row_id } = await w.agentAdds('Is Friday fine?', { kind: 'Question', asked_of: w.priya.user })
      await w.agentAdds('They open at nine', { kind: 'Note' })
      await w.agentAdds('We deliver on Friday', { kind: 'Decision' })
      await w.agentAdds('I meant this Friday', { reply_to: row_id })
      await w.byAgent('Called, deliver on Friday')
    })
    await step('the user has commented "Friday is fine" themselves', () => w.byHand('Friday is fine'))
    await step('another agent asks what surrounds "Acme Traders"', async () => { read = await context(await connectAgent(await issueToken(w.priya, 'Priya\'s agent')), w.acme) })
    await step('everything the first agent wrote is marked with its label', () => expect(marks(read)).toMatchObject({
      'Is Friday fine?': LABEL, 'They open at nine': LABEL, 'We deliver on Friday': LABEL, 'I meant this Friday': LABEL, 'Called, deliver on Friday': LABEL,
    }))
    await step('"Friday is fine" is not marked', () => {
      expect(marks(read)['Friday is fine']).toBe('by hand')
      expect(read.every((c) => c.edited === undefined)).toBe(true)
    })
  })

  scenario('The mark cannot be forged', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof world>>, mine!: Saved, theirs!: Saved
    const agentMark = { token_id: 'tok_made_up', token_label: 'Made up' }
    const entry = (id: string) => ({ ref_table: 'Comment', ref_name: id, data: { created: true, agent: agentMark } })
    await step('a comment the user wrote and a comment their agent wrote', async () => {
      w = await world(admin, createUser)
      ;[mine, theirs] = [await w.byHand('Friday is fine'), await w.byAgent('Called, deliver on Friday')]
    })
    await step('the user saves the first saying an agent wrote it, and the second saying none did', async () => {
      await expectRefused(patchDoc(w.user, COMMENT.rowUrl(mine.row_id), { agent: agentMark, updated_at: mine.updated_at }), 417, 'Unknown fields')
      await expectRefused(patchDoc(w.user, COMMENT.rowUrl(theirs.row_id), { agent: null, updated_at: theirs.updated_at }), 417, 'Unknown fields')
      await expectRefused(w.user.post(COMMENT.url, { ref_table: 'Customer', ref_name: w.acme, content: 'New', agent: agentMark }), 417, 'Unknown fields')
      // Nor in the history the mark is read from, by anybody.
      await expectRefused(admin.post(tableRef('Version').url, entry(mine.row_id)), 403, 'written only by the platform')
      const [entryKept] = await sql`select row_id from version where ref_table = 'Comment' and ref_name = ${theirs.row_id}`
      await expectStatus(await admin.fetch(tableRef('Version').rowUrl(String(entryKept!.row_id)), { method: 'DELETE' }), 403)
    })
    await step('their agent tries the same', async () => {
      for (const [comment, agent] of [[mine, agentMark], [theirs, null]] as const)
        expect((await w.agent.call('update_row', { table: 'Comment', id: comment.row_id, values: { agent }, updated_at: comment.updated_at })).isError).toBe(true)
      expect((await w.agent.call('create_row', { table: 'Version', values: entry(mine.row_id) })).isError).toBe(true)
    })
    await step('the first is still not marked as written through an agent', async () => expect(marks(await context(w.agent, w.acme))['Friday is fine']).toBe('by hand'))
    await step('the second still is', async () => expect(marks(await context(w.agent, w.acme))['Called, deliver on Friday']).toBe(LABEL))
  })
})

describe('#1955 a comment changed later', () => {
  afterEach(removeActAsApps)
  const only = async (w: Awaited<ReturnType<typeof world>>) => (await context(w.agent, w.acme))[0]!

  test('its writer\'s own later change says nothing, by hand or by the same agent', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    await w.handEdits(await w.byHand('Friday'), 'Friday, please')
    await w.agentEdits(await w.byAgent('Called'), 'Called twice')
    const [mine, theirs] = await context(w.agent, w.acme)
    expect([mine!.agent, mine!.edited, theirs!.agent?.token_label, theirs!.edited]).toEqual([undefined, undefined, LABEL, undefined])
  })

  test('the latest change by the other hand is said, and stays when the writer changes it again', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const reworded = await w.agentEdits(await w.byHand('Friday'), 'Friday before noon')
    expect(await only(w)).toMatchObject({ edited: { agent: { token_label: LABEL } } })
    await w.handEdits(reworded, 'Friday before one')
    const now = await only(w)
    expect(now).toMatchObject({ content: 'Friday before one', edited: { agent: { token_label: LABEL } } })
    expect(now.agent).toBeUndefined()
  })

  test('another agent\'s change of an agent\'s comment names both, and a token renamed since keeps the name it had', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const written = await w.byAgent('Called')
    const phone = await connectAgent(await issueToken(w.user, 'Claude on my phone'))
    await phone.ok('update_row', { table: 'Comment', id: written.row_id, values: { content: 'Called twice' }, updated_at: written.updated_at })
    const { tokens } = await w.user.get<{ tokens: { id: string; label: string }[] }>('/api/access_tokens')
    await patchDoc(w.user, `/api/access_tokens/${tokens.find((t) => t.label === LABEL)!.id}`, { label: 'Renamed' })
    expect(await only(w)).toMatchObject({ agent: { token_label: LABEL }, edited: { agent: { token_label: 'Claude on my phone' } } })
  })

  test('an access token used without /mcp is no agent, as for any other change', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    await expectStatus(await sandboxRequest(COMMENT.url, {
      method: 'POST', headers: { authorization: `Bearer ${await issueToken(w.user, 'A script')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ ref_table: 'Customer', ref_name: w.acme, content: 'From a script' }),
    }), 201)
    expect((await only(w)).agent).toBeUndefined()
  })

  test('Questions And Notes marks the question and the reply under it', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const { row_id } = await w.agentAdds('Is Friday fine?', { kind: 'Question', asked_of: w.priya.user })
    await w.agentAdds('I meant this Friday', { reply_to: row_id })
    const { items } = await w.priya.get<{ items: (Shaped & { replies: Shaped[] })[] }>('/api/questions_and_notes?list=to_me')
    expect(marks([items[0]!, ...items[0]!.replies])).toEqual({ 'Is Friday fine?': LABEL, 'I meant this Friday': LABEL })
  })
  test('an assistant that signed in is the same one after its key renews', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const agent = await connectByAddress(w.user, { clientName: 'Claude Code' })
    const ok = async (name: string, args: Record<string, unknown>) => {
      const result = await agent.call(name, args)
      expect(result.isError, JSON.stringify(result.content)).toBeFalsy()
      return result.structuredContent as Saved
    }
    const written = await ok('comment_on_row', { table: 'Customer', id: w.acme, text: 'Called' })
    // The hour of its short key is over, so its next call renews.
    const before = agent.refreshToken
    await sql`update access_token set expires_at = now() - interval '1 minute' where agent_connection in (select id from agent_connection where person = ${w.user.user!})`
    await ok('update_row', { table: 'Comment', id: written.row_id, values: { content: 'Called twice' }, updated_at: written.updated_at })
    expect(agent.refreshToken).not.toBe(before)
    const keys = await sql`select distinct data->'agent'->>'token_id' as id from version where ref_table = 'Comment' and ref_name = ${written.row_id}`
    expect(keys).toHaveLength(2)
    const now = await only(w)
    expect(now).toMatchObject({ content: 'Called twice', agent: { token_label: 'Claude Code' } })
    expect(now.edited).toBeUndefined()
  })

  test('a token renamed since is the same assistant', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const written = await w.byAgent('Called')
    const { tokens } = await w.user.get<{ tokens: { id: string }[] }>('/api/access_tokens')
    await patchDoc(w.user, `/api/access_tokens/${tokens[0]!.id}`, { label: 'Renamed' })
    await w.agentEdits(written, 'Called twice')
    expect((await only(w)).edited).toBeUndefined()
  })

  test('only its words count: not what it is, a file on the record, an answer, passing it on or closing it', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const place = { table: 'Customer', row_id: w.acme }
    const mine = await w.byHand('Friday is fine')
    await w.agent.ok('update_row', { table: 'Comment', id: mine.row_id, values: { kind: 'Note' }, updated_at: mine.updated_at })
    const theirs = await w.byAgent('We deliver on Friday')
    await patchDoc(w.user, COMMENT.rowUrl(theirs.row_id), { kind: 'Decision', updated_at: theirs.updated_at })
    const file = new FormData()
    file.append('file', new File(['made up'], 'gate.txt', { type: 'text/plain' }))
    file.append('ref_table', 'Customer')
    file.append('ref_name', w.acme)
    const uploaded = await (await expectStatus(await admin.fetch('/api/upload_file', { method: 'POST', body: file }), 201)).json() as Saved
    await say(admin, place, 'The gate', { files: [uploaded.row_id] })
    await expectStatus(await admin.fetch(tableRef('File').rowUrl(uploaded.row_id), { method: 'DELETE' }), 200)
    const dev = await createUser({ roles: ['Customer Clerk'], fullName: 'Dev Pillai' })
    const { row_id: question } = await w.agentAdds('Is Friday fine?', { kind: 'Question', asked_of: w.priya.user })
    await passOn(w.priya, question, dev)
    await answer(dev, place, question, 'Yes')
    await close(w.user, question)
    const comments = await context(w.agent, w.acme)
    expect(comments.map((c) => [c.content, c.kind, c.question?.state])).toEqual([
      ['Friday is fine', 'Note', undefined], ['We deliver on Friday', 'Decision', undefined], ['The gate', 'Comment', undefined], ['Is Friday fine?', 'Question', 'Closed'], ['Yes', 'Comment', undefined]])
    expect(comments.filter((c) => c.edited)).toEqual([])
  })

  test('words put back as their writer left them are not edited', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const changed = await w.handEdits(await w.byAgent('Called'), 'Not called')
    expect((await only(w)).edited).toEqual({ by_hand: true })
    await w.handEdits(changed, 'Called')
    expect((await only(w)).edited).toBeUndefined()
  })

  test('nor are those an Act as undo puts back', async ({ admin, createUser }) => {
    const w = await actAsWorld(admin, createUser)
    await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
    await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
    await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true, can_write: true })
    const place = { table: 'Shelf Count', row_id: (await w.meena.post<Saved>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
    const agent = await connectAgent(await issueToken(w.meena, LABEL))
    const written = await agent.ok<Saved>('comment_on_row', { table: place.table, id: place.row_id, text: 'Counted' })
    await expectStatus(await start(w.priya, w.meena.user), 200)
    await patchDoc(w.priya, COMMENT.rowUrl(written.row_id), { content: 'Not counted', updated_at: written.updated_at })
    expect((await seen(w.meena, place))[0]).toMatchObject({ content: 'Not counted', edited: { by_hand: true } })
    const [session] = await sql`select act_session from view_as_session where ended_at is null`
    await w.priya.post(`/api/view_as/sessions/${session!.act_session}/undo`, {})
    const [back] = await seen(w.meena, place)
    expect(back).toMatchObject({ content: 'Counted', agent: { token_label: LABEL } })
    expect(back!.edited).toBeUndefined()
  })
})
