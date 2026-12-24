import { afterEach, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { test } from './pg-test'
import { expectRefused, makeTable, grantRole, tableRef } from './fixtures'
import { sql } from '../src/db'
import { actAsWorld, removeActAsApps, start } from './act-as-app'
import { activity, ask, collected, conversationWorld, say, seen, toldOf } from './conversation-world'
import type { TestClient } from 'feather-testing-postgres'

// #1796: a note is read like any other comment, by whoever can open its record. It could once be its writer's alone;
// the upgrade makes those ordinary notes too.
afterEach(removeActAsApps)
const MIGRATION = new URL('../migrations/0223_no_private_notes.sql', import.meta.url)
const upgrade = () => sql.unsafe(readFileSync(MIGRATION, 'utf8'))
const COMMENT = tableRef('Comment')
const WORDS = 'Ask for the yearly price 1796'
const rowsOf = async (who: TestClient, url: string) => (await who.get<{ data: Record<string, unknown>[] }>(url)).data

test('a comment that asks to be private is refused, not published', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  for (const only_me of [true, false])
    await expectRefused(say(w.asha, w.racks, WORDS, { kind: 'Note', only_me }), 417, 'Unknown fields: only_me')
  expect(await sql`select 1 from comment`).toHaveLength(0)
})

test('the upgrade makes a private note ordinary, with its thread, files and edits, and tells nobody', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await say(w.ravi, w.racks, 'I follow this')
  const note = await say(w.asha, w.racks, WORDS, { kind: 'Note' })
  const { updated_at } = await w.asha.get<{ updated_at: string }>(COMMENT.rowUrl(note))
  await w.asha.post('/api/save_row', { table: 'Comment', row: { row_id: note, updated_at, content: `${WORDS}, @ravi-1654` } })
  const reply = await say(w.asha, w.racks, 'They agreed', { reply_to: note })
  await sql`insert into file (row_id, file_name, file_url, ref_table, ref_name, created_by, updated_by)
    values ('note-file', 'price.txt', '/files/0123456789abcdef_price.txt', 'Comment', ${note}, ${w.asha.user!}, ${w.asha.user!})`
  // As a database from before the upgrade has it.
  await sql`alter table comment add column only_me boolean not null default false`
  await sql`insert into column_def (row_id, parent, position, column_name, label, column_type, parenttype, parentfield) values ('only-me-1796', 'Comment', 99, 'only_me', 'Only me', 'Check', 'Table', 'columns')`
  await sql.unsafe(`drop policy fc_select on featherbase.comment; create policy fc_select on featherbase.comment for select
    using (featherbase.fc_has_read('Comment'::text) and (not only_me or created_by = featherbase.fc_session_user()))`)
  await sql`update comment set only_me = true where row_id in (${note}, ${reply})`
  const before = await sql`select row_id, created_by, created_at, updated_by, updated_at from comment order by row_id`
  const told = await sql`select count(*)::int as n from notification_log`

  await upgrade()

  for (const other of [admin, w.ravi]) {
    expect((await seen(other, w.racks)).map((c) => c.content)).toEqual(['I follow this', `${WORDS}, @ravi-1654`, 'They agreed'])
    expect(JSON.stringify((await activity(other, { table: 'Comment', row_id: note })).versions)).toContain(WORDS)
    expect(await rowsOf(other, COMMENT.listUrl({ fields: ['row_id'], filters: [['row_id', 'in', [note, reply]]] }))).toHaveLength(2)
  }
  expect(await rowsOf(admin, tableRef('File').listUrl({ filters: [['row_id', '=', 'note-file']] }))).toHaveLength(1)
  // Only for whoever can open the record: Meena can't.
  await expectRefused(w.meena.get(COMMENT.rowUrl(note)), 403)
  expect(await sql`select row_id, created_by, created_at, updated_by, updated_at from comment order by row_id`).toEqual(before)
  expect(await sql`select count(*)::int as n from notification_log`).toEqual(told)
  expect(await sql`select 1 from information_schema.columns where table_schema = 'featherbase' and table_name = 'comment' and column_name = 'only_me'`).toHaveLength(0)
  expect(await sql`select 1 from column_def where parent = 'Comment' and column_name = 'only_me'`).toHaveLength(0)
  expect(await sql`select qual from pg_policies where schemaname = 'featherbase' and tablename = 'comment' and policyname = 'fc_select'`).toEqual([{ qual: "featherbase.fc_has_read('Comment'::text)" }])
})

test('a note is in the lists its writer and its record have, and its words in the record of a permanent delete', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await say(w.asha, w.racks, WORDS, { kind: 'Note' })
  expect((await collected(w.asha, 'notes')).total).toBe(1)
  expect((await collected(w.ravi, 'notes')).total).toBe(0)
  await admin.post(`${tableRef(w.racks.table).url}:purge`, { ids: [w.racks.row_id], reason: 'Made by mistake', confirm: true })
  const [log] = await sql`select snapshot::text as kept from access_log where operation = 'purge' and reference_name = ${w.racks.row_id}`
  expect(log!.kept).toContain(WORDS)
})

test('a webhook hears of a note as of any comment', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await admin.post('/api/save_row', { table: 'Webhook', row: { webhook_table: 'Comment', webhook_event: 'after_insert', request_url: 'http://127.0.0.1:1/x', enabled: true } })
  await say(w.asha, w.racks, WORDS, { kind: 'Note' })
  expect(await sql`select 1 from background_job where method = 'deliver_webhook'`).toHaveLength(1)
})

// #1222: while viewing as someone, nothing is offered on any Table.
test('someone only viewing as a person reads what they read, is offered nothing and changes nothing', async ({ admin, createUser }) => {
  const { ravi, meena, arun } = await actAsWorld(admin, createUser)
  await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
  await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
  await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true })
  const record = { table: 'Shelf Count', row_id: (await meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
  await say(meena, record, WORDS, { kind: 'Note' })
  await ask(arun, record, meena, 'Is it counted?')
  const told = await toldOf(meena)
  await start(ravi, meena.user)
  const shown = await activity(ravi, record)
  expect(shown.comments.map((c) => [c.content, c.may]).sort()).toEqual([[WORDS, []], ['Is it counted?', []]].sort())
  await expectRefused(say(ravi, record, 'x'), 403)
  expect(await toldOf(meena)).toEqual(told)
})
