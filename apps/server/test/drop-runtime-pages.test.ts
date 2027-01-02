// #2041: no page is saved on a site at run time any more, and the Table that held them goes.
import { expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { test } from './pg-test'
import { sql } from '../src/db'
import { grantRole, makePerson } from './fixtures'

const MIGRATION = new URL('../migrations/0247_drop_page.sql', import.meta.url)

const storageLeft = async () => (await sql<{ page: string | null; aside: string | null }[]>`
  select to_regclass('featherbase.page')::text as page, to_regclass('featherbase.page_json_set_aside')::text as aside`)[0]
const definitionsLeft = async () => [
  ...await sql`select name as what from table_def where name = 'Page'`,
  ...await sql`select column_name as what from column_def where parent = 'Page'`,
].map((row) => row.what)

test('a migrated database has no Page Table', async () => {
  expect(await storageLeft()).toEqual({ page: null, aside: null })
  expect(await definitionsLeft()).toEqual([])
})

test('what points at the Page Table and its rows goes with it, and nothing of another Table\'s does', async ({ admin }) => {
  // A database that still has it: a Table of its name holding one page, and the same kept of the Person Table beside it.
  await admin.post('/api/table_def', { name: 'Page', columns: [{ column_name: 'title', column_type: 'Data' }] })
  await sql`create table featherbase.page_json_set_aside (row_id text primary key)`
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Drp Reader' } })
  const person = await makePerson({ full_name: 'Drp Meena', email: 'drp-meena@example.test' })
  const grants: string[] = []
  for (const [table, row] of [['Page', 'leave-policy'], ['Person', person]] as const) {
    grants.push(...await grantRole(admin, { table, role: 'Drp Reader', can_read: true }))
    await sql`insert into file ${sql({ row_id: `drp-file-${table}`, file_name: 'notes.txt', ref_table: table, ref_name: row })}`
    await sql`insert into share ${sql({ row_id: `drp-share-${table}`, person, share_table: table, share_name: row })}`
    await sql`insert into starred_record ${sql({ person, ref_table: table, ref_name: row, place: 1 })}`
    await sql`insert into table_view_default ${sql({ row_id: `drp-default-${table}`, ref_table: table, settings: sql.json({}), created_by: 'Administrator' } as never)}`
    await sql`insert into user_settings ${sql({ user: person, table_name: table, settings: sql.json({}) } as never)}`
    await sql`insert into saved_view ${sql({ row_id: `drp-view-${table}`, ref_table: table, label: 'Mine' })}`
    await sql`insert into glossary_link ${sql({ row_id: `drp-word-${table}`, link_table: table })}`
    await sql`insert into version ${sql({ row_id: `drp-version-${table}`, ref_table: table, ref_name: row })}`
  }
  const opened = [
    ['page:page/leave-policy', '/featherbase/admin/page/leave-policy'],
    ['list:Page?', '/featherbase/admin/table/page'],
    ['row:Page/leave-policy', '/featherbase/admin/table/page/row/leave-policy'],
    ['page:glossary', '/featherbase/admin/glossary'],
    ['list:Page Count?', '/featherbase/admin/table/page-count'],
  ]
  for (const [i, [ref_key, path]] of opened.entries())
    await sql`insert into user_event ${sql({ row_id: `drp-event-${i}`, kind: ref_key!.split(':')[0]!, ref_key: ref_key!, label: 'Drp', path: path! })}`

  await sql`insert into installed_app ${sql({ name: 'drpapp', perms: sql.json(grants) } as never)}`

  await sql.unsafe(readFileSync(MIGRATION, 'utf8'))

  expect(await storageLeft()).toEqual({ page: null, aside: null })
  expect(await definitionsLeft()).toEqual([])
  const left = {
    permission: await sql`select ref_table as t from permission where role = 'Drp Reader'`,
    file: await sql`select ref_table as t from file where row_id like 'drp-file-%'`,
    share: await sql`select share_table as t from share where row_id like 'drp-share-%'`,
    star: await sql`select ref_table as t from starred_record where person = ${person}`,
    default: await sql`select ref_table as t from table_view_default where ref_table in ('Page', 'Person')`,
    view: await sql`select ref_table as t from saved_view where row_id like 'drp-view-%'`,
    word: await sql`select link_table as t from glossary_link where row_id like 'drp-word-%'`,
    choice: await sql`select table_name as t from user_settings where "user" = ${person}`,
  }
  for (const [kind, rows] of Object.entries(left)) expect(rows.map((row) => row.t), kind).toEqual(['Person'])
  // The app that made both grants keeps a record of the one still there.
  expect((await sql`select perms from installed_app where name = 'drpapp'`)[0].perms).toEqual([grants[1]])
  // Recently Opened has no link to a page, or to the Table's own list and rows.
  expect((await sql`select ref_key from user_event where row_id like 'drp-event-%' order by row_id`).map((row) => row.ref_key)).toEqual(['page:glossary', 'list:Page Count?'])
  // History keeps the name.
  expect(await sql`select 1 from version where row_id like 'drp-version-%'`).toHaveLength(2)
})
