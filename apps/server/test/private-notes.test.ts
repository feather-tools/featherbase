import { afterEach, describe, expect } from 'vitest'
import { test } from './pg-test'
import { expectRefused, makeTable, grantRole, tableRef } from './fixtures'
import { sql } from '../src/db'
import { countDocs } from '../src/query'
import { evaluateWebhooks } from '../src/webhooks'
import { actAsWorld, removeActAsApps, start } from './act-as-app'
import { READER, activity, ask, collected, conversationWorld, say, seen, toldOf } from './conversation-world'
import type { TestClient } from 'feather-testing-postgres'

// #1654: a note kept "only me" is its writer's alone. Every way of reading a comment, or what hangs on one, is tried
// here by a System Manager, who may otherwise read everything, and by someone who can open the record.
afterEach(removeActAsApps)
const COMMENT = tableRef('Comment')
const SECRET = 'My own words 1654'
const rowsOf = async (who: TestClient, url: string) => (await who.get<{ data: Record<string, unknown>[] }>(url)).data

async function withNote(...[admin, createUser]: Parameters<typeof conversationWorld>) {
  const w = await conversationWorld(admin, createUser)
  const note = await say(w.asha, w.racks, SECRET, { kind: 'Note', only_me: true })
  return { ...w, note, others: [admin, w.ravi] }
}

describe('a note kept to its writer', () => {
  test('is in no list, count or collected page of anyone else', async ({ admin, createUser }) => {
    const { asha, note, others, ravi } = await withNote(admin, createUser)
    const list = COMMENT.listUrl({ fields: ['row_id', 'content'], filters: [['row_id', '=', note]] })
    expect(await rowsOf(asha, list)).toHaveLength(1)
    for (const other of others) expect(await rowsOf(other, list)).toEqual([])
    expect(await countDocs('Comment', [['row_id', '=', note]], 'Administrator')).toBe(0)
    expect(await countDocs('Comment', [['row_id', '=', note]], ravi.user!)).toBe(0)
    expect((await collected(admin, 'decisions', { reach: 'all' })).total).toBe(0)
    expect((await collected(asha, 'notes')).total).toBe(1)
  })

  test('cannot be opened, changed, deleted, replied to or have its history read by anyone else', async ({ admin, createUser }) => {
    const { asha, racks, note, others } = await withNote(admin, createUser)
    const mine = await asha.get<{ updated_at: string }>(COMMENT.rowUrl(note))
    await asha.post('/api/save_row', { table: 'Comment', row: { row_id: note, updated_at: mine.updated_at, content: `${SECRET}, changed` } })
    const { updated_at } = await asha.get<{ updated_at: string }>(COMMENT.rowUrl(note))
    for (const other of others) {
      await expectRefused(other.get(COMMENT.rowUrl(note)), 403)
      await expectRefused(other.get(`/api/activity/Comment/${note}`), 403)
      await expectRefused(other.post('/api/save_row', { table: 'Comment', row: { row_id: note, updated_at, content: 'mine now' } }), 403)
      await expectRefused(other.delete(COMMENT.rowUrl(note)), 403)
      await expectRefused(say(other, racks, 'x', { reply_to: note }), 417, 'not on this record')
      await expectRefused(say(other, { table: 'Comment', row_id: note }, 'x'), 403)
    }
    const versions = tableRef('Version').listUrl({ fields: ['data'], filters: [['ref_table', '=', 'Comment']] })
    expect(await sql`select 1 from version where ref_table = 'Comment' and ref_name = ${note}`).not.toHaveLength(0)
    expect(await rowsOf(admin, versions)).toEqual([])
    const feed = await admin.get('/api/activity_feed?scope=team&limit=200')
    expect(JSON.stringify(feed)).not.toContain(note)
  })

  test('keeps its thread as private, and tells nobody', async ({ admin, createUser }) => {
    const { asha, ravi, racks, note, others } = await withNote(admin, createUser)
    await say(ravi, racks, 'I follow this')
    await say(asha, racks, 'More, @ravi-1654', { reply_to: note })
    expect((await seen(asha, racks)).filter((c) => c.only_me)).toHaveLength(2)
    for (const other of others) expect((await seen(other, racks)).map((c) => c.content)).toEqual(['I follow this'])
    expect(await toldOf(ravi)).toEqual([])
  })

  test('hides what hangs on it', async ({ admin, createUser }) => {
    const { note } = await withNote(admin, createUser)
    await sql`insert into file (row_id, file_name, file_url, ref_table, ref_name, created_by, updated_by)
      values ('note-file', 'mine.txt', '/files/0123456789abcdef_mine.txt', 'Comment', ${note}, 'Administrator', 'Administrator')`
    expect(await rowsOf(admin, tableRef('File').listUrl({ filters: [['row_id', '=', 'note-file']] }))).toEqual([])
    await expectRefused(admin.get(tableRef('File').rowUrl('note-file')), 403)
  })

  test('leaves no words in the record of a permanent delete', async ({ admin, createUser }) => {
    const { asha, racks } = await withNote(admin, createUser)
    await say(asha, racks, 'For everyone')
    await admin.post(`${tableRef(racks.table).url}:purge`, { ids: [racks.row_id], reason: 'Made by mistake', confirm: true })
    const [log] = await sql`select snapshot::text as kept from access_log where operation = 'purge' and reference_name = ${racks.row_id}`
    expect(log!.kept).toContain('For everyone')
    expect(log!.kept).not.toContain(SECRET)
  })

  test('is never sent to a webhook', async ({ admin, createUser }) => {
    const { asha, racks } = await withNote(admin, createUser)
    await admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: 'Comment', webhook_event: 'after_insert', request_url: 'http://127.0.0.1:1/x', enabled: true } })
    await say(asha, racks, SECRET, { kind: 'Note', only_me: true })
    expect(await sql`select 1 from background_job where method = 'deliver_webhook'`).toHaveLength(0)
    await evaluateWebhooks('after_insert', 'Comment', { row_id: 'open', content: 'For everyone' })
    expect(await sql`select 1 from background_job where method = 'deliver_webhook'`).toHaveLength(1)
  })

  test('is not made by a tester acting as someone', async ({ admin, createUser }) => {
    const { priya, meena } = await actAsWorld(admin, createUser)
    await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
    await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
    await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true })
    const { row_id } = await meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })
    await start(priya, meena.user)
    await expectRefused(say(priya, { table: 'Shelf Count', row_id }, 'x', { kind: 'Note', only_me: true }), 403, 'acting as someone')
  })
})

// #1222: while viewing as someone, nothing is offered on any Table.
test('someone only viewing as a person is offered nothing, sees no private note and changes nothing', async ({ admin, createUser }) => {
  const { ravi, meena, arun } = await actAsWorld(admin, createUser)
  await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
  await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
  await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true })
  const record = { table: 'Shelf Count', row_id: (await meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
  await say(meena, record, SECRET, { kind: 'Note', only_me: true })
  await ask(arun, record, meena, 'Is it counted?')
  await start(ravi, meena.user)
  const shown = await activity(ravi, record)
  expect(shown.may_comment).toBe(false)
  expect(shown.comments.map((c) => [c.content, c.may])).toEqual([['Is it counted?', []]])
  await expectRefused(say(ravi, record, 'x'), 403)
})

test('someone who may read a record and not comment is told so', async ({ admin, createUser }) => {
  const { racks } = await conversationWorld(admin, createUser)
  const reader = await createUser({ email: 'only-reads-1654@example.test', roles: [READER] })
  expect((await activity(admin, racks)).may_comment).toBe(true)
  expect((await activity(reader, racks)).may_comment).toBe(false)
})
