// #1861: a Table whose rows are private until shared (an access policy) keeps them from a System Manager too, holding
// its role or not, in everything an import can say of a stored row. Past imports themselves are past-imports.test.ts's.
import { expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { test } from '../pg-test'
import { expectApiError, grantRole, makeTable, patchDoc } from '../fixtures'

const DIARY = 'Import Diary', PAGE = 'Import Diary Page'
const at = (table: string, action: string) => `/api/table/${encodeURIComponent(table)}:${action}`
const bring = (as: TestClient, table: string, run_id: string, rows: Record<string, unknown>[], more = {}) =>
  as.post<{ inserted: number; updated?: number; failed: unknown[] }>(at(table, 'import'), { rows, context: { run_id, file_name: 'diary.csv', sheet_name: 'S' }, ...more })
const opened = (as: TestClient, run: string) => as.get<{ run: Record<string, unknown>; rows: unknown[] }>(`${at(DIARY, 'import-run')}?run_id=${run}`)
const analysed = (as: TestClient, rows: Record<string, unknown>[]) =>
  as.post<{ key_candidates: { column: string; matched: number }[]; rows_there?: number }>(at(DIARY, 'import'), { analyze_keys: true, count_rows_there: true, columns: ['title'], rows })

async function diaries(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: DIARY, access_policy: { version: 1, roles: ['Diary Member'], shared_column: 'shared' }, columns: ['title', 'shared:Check'] })
  await makeTable(admin, { name: PAGE, access_policy: { version: 1, roles: ['Diary Member'], inherit_column: 'diary' },
    columns: ['body', { column_name: 'diary', column_type: 'Reference', reference_table: DIARY, reqd: true }] })
  await grantRole(admin, { table: [DIARY, PAGE], role: 'Diary Member', can_read: true, can_create: true, can_write: true, can_delete: true })
  const owner = await createUser({ roles: ['Diary Member'] })
  const manager = await createUser({ roles: ['System Manager', 'Diary Member'] })
  const outside = await createUser({ roles: ['System Manager'] })
  await bring(owner, DIARY, 'private', [{ title: 'Mine' }])
  await bring(owner, DIARY, 'open', [{ title: 'Ours', shared: true }])
  return { owner, manager, outside }
}

test('an import of private rows tells a System Manager nothing of them, and is not theirs to undo', async ({ admin, createUser }) => {
  const { manager, outside } = await diaries(admin, createUser)
  const [{ row_id }] = await sql`select row_id from featherbase.import_diary where title = 'Mine'` as unknown as [{ row_id: string }]
  expect(await opened(manager, 'private')).toMatchObject({ run: { inserted: 0, added_there: 0, others: true }, rows: [] })
  expect(await opened(manager, 'open')).toMatchObject({ run: { inserted: 1, others: false }, rows: [{ now: 'there' }] })
  for (const [who, dry_run] of [[manager, true], [manager, false], [outside, true], [outside, false]] as const) {
    const refusal = await who.fetch(at(DIARY, 'import-revert'), { method: 'POST', body: JSON.stringify({ run_id: 'private', dry_run }) })
    expect(refusal.status).toBe(403)
    expect(await refusal.text()).not.toContain(row_id)
  }
  await expectApiError(manager.post(at(DIARY, 'import-revert'), { run_id: 'private' }), { status: 403, message: /wrote rows you may not change back/ })
  await expectApiError(outside.get(`${at(DIARY, 'import-run')}?run_id=private`), { status: 403 })
  expect(await sql`select 1 from featherbase.import_diary where title = 'Mine'`).toHaveLength(1)
})

test('neither the count nor a match says that a private row is there', async ({ admin, createUser }) => {
  const { owner, manager, outside } = await diaries(admin, createUser)
  expect((await analysed(owner, [{ title: 'Mine' }])).rows_there).toBe(1)
  expect(await analysed(manager, [{ title: 'Mine' }])).toEqual(await analysed(manager, [{ title: 'Nobody has this' }]))
  expect(await analysed(manager, [{ title: 'Ours' }])).toMatchObject({ key_candidates: [{ matched: 1 }], rows_there: 1 })
  // Without the role they read no row, shared ones included.
  const none = await analysed(outside, [{ title: 'Nobody has this' }])
  expect(none.rows_there).toBe(0)
  for (const title of ['Mine', 'Ours']) expect(await analysed(outside, [{ title }])).toEqual(none)
  // Matched on its title, the private row is one that isn't there.
  expect(await bring(manager, DIARY, 'match', [{ title: 'Mine' }], { key_column: 'title', dry_run: true })).toMatchObject({ inserted: 1, updated: 0 })
})

test("a file is not compared with rows of one's own import that are private to someone else since", async ({ admin, createUser }) => {
  const { owner, manager, outside } = await diaries(admin, createUser)
  const [ours] = await sql`select row_id, updated_at from featherbase.import_diary where title = 'Ours'`
  await bring(manager, PAGE, 'pages', [{ body: 'First', diary: ours!.row_id }])
  const compared = () => manager.post<{ brought: unknown }>(at(PAGE, 'import-before'), { run_ids: ['pages'], columns: ['body'], rows: [{ body: 'First' }], within_ms: 2000 })
  expect((await compared()).brought).not.toBeNull()
  await patchDoc(owner, `/api/table/${encodeURIComponent(DIARY)}/${ours!.row_id}`, { shared: false, updated_at: ours!.updated_at })
  expect((await compared()).brought).toBeNull()
  await expectApiError(outside.post(at(PAGE, 'import-before'), { run_ids: ['pages'], columns: ['body'], rows: [{ body: 'First' }], within_ms: 2000 }), { status: 403 })
})
