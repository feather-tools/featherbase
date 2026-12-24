// #1861: a Table whose rows are private until shared (an access policy) keeps them from a System Manager too, holding
// its role or not, in everything an import can say of a stored row. Past imports themselves are past-imports.test.ts's.
import { expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../../src/db'
import { eventVisibleTo } from '../../src/realtime'
import { connectAgent, issueToken } from '../agent-driver'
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

// #1863: the log itself, by every way it is read.
const LOG = 'Import Log'
const COLUMNS = ['row_id', 'ref_table', 'inserted', 'touched']
/** The runs into the diaries that the log names to them: its list, its count, each entry opened, an agent, and the file-imports. */
async function logged(as: TestClient) {
  const about = [['ref_table', '=', DIARY]]
  const runs = (rows: { run_id: string }[]) => rows.map((r) => r.run_id).sort()
  const list = await as.get<{ total: number; data: { row_id: string; run_id: string }[] }>(
    `/api/table/${encodeURIComponent(LOG)}?${new URLSearchParams({ fields: JSON.stringify([...COLUMNS, 'run_id']), filters: JSON.stringify(about) })}`)
  const every = await sql`select row_id, run_id from featherbase.import_log where ref_table = ${DIARY}` as unknown as { row_id: string; run_id: string }[]
  const opens = []
  for (const entry of every) {
    const res = await as.fetch(`/api/table/${encodeURIComponent(LOG)}/${entry.row_id}`)
    expect([200, 403]).toContain(res.status)
    if (res.ok) opens.push(entry)
    expect([entry.run_id, await eventVisibleTo(as.user!, { channel: `list:${LOG}`, event: 'updated', payload: { table: LOG, row_id: entry.row_id } })]).toEqual([entry.run_id, res.ok])
  }
  const agent = await connectAgent(await issueToken(as))
  const told = await agent.ok<{ total: number; rows: { run_id: string }[] }>('query_rows', { table: LOG, filters: about, columns: ['run_id', 'touched'] })
  const { batches } = await as.get<{ batches: { inserted: number; targets: { table: string; run_id: string }[] }[] }>('/api/import/batches')
  const listed = runs(list.data)
  expect(list.total).toBe(listed.length)
  expect({ opened: runs(opens), agent: runs(told.rows), agentTotal: told.total, batches: runs(batches.flatMap((b) => b.targets.filter((t) => t.table === DIARY))) })
    .toEqual({ opened: listed, agent: listed, agentTotal: listed.length, batches: listed })
  return listed
}
const batch = (run_id: string) => ({ context: { run_id, batch_id: `file-${run_id}`, file_name: 'diary.csv', sheet_name: 'S' } })

test('the Import Log names an import of private rows only to whoever did it and who may see all it wrote', async ({ admin, createUser }) => {
  const { owner, manager, outside } = await diaries(admin, createUser)
  await grantRole(admin, { table: LOG, role: 'Diary Member', can_read: true })
  await sql`delete from featherbase.import_log`
  await bring(owner, DIARY, '', [{ title: 'Hers' }], batch('private'))
  await bring(owner, DIARY, '', [{ title: 'Everyone\'s', shared: true }], batch('open'))
  await bring(owner, DIARY, '', [{ title: 'Hers too' }, { title: 'For all', shared: true }], batch('mixed'))
  await bring(owner, DIARY, '', [{ title: 'Refused', shared: 'much' }], batch('refused'))
  await bring(manager, DIARY, '', [{ title: 'The manager\'s' }], batch('managers'))
  expect(await logged(owner)).toEqual(['mixed', 'open', 'private', 'refused'])
  expect(await logged(manager)).toEqual(['managers', 'open'])
  expect(await logged(outside)).toEqual([])
  expect(await logged(admin)).toEqual([])
  // Nor can one they aren't told of be removed.
  const [entry] = await sql`select row_id from featherbase.import_log where run_id = 'private'`
  await expectApiError(manager.delete(`/api/table/${encodeURIComponent(LOG)}/${entry!.row_id}`), { status: 403 })
  // It goes by the rows as they are now.
  const [hers] = await sql`select row_id, updated_at from featherbase.import_diary where title = 'Hers'`
  await patchDoc(owner, `/api/table/${encodeURIComponent(DIARY)}/${hers!.row_id}`, { shared: true, updated_at: hers!.updated_at })
  expect(await logged(manager)).toEqual(['managers', 'open', 'private'])
  await sql`delete from featherbase.import_diary where row_id = ${hers!.row_id}`
  expect(await logged(manager)).toEqual(['managers', 'open'])
  expect(await logged(owner)).toEqual(['mixed', 'open', 'private', 'refused'])
})

test('an import into a Table without an access policy stays in every System Manager\'s log', async ({ admin, createUser }) => {
  const { manager } = await diaries(admin, createUser)
  await makeTable(admin, { name: 'Import Shelf', columns: ['title'] })
  await bring(manager, 'Import Shelf', 'shelf', [{ title: 'Rice' }])
  const list = (as: TestClient) => as.get<{ data: { inserted: number }[] }>(`/api/table/${encodeURIComponent(LOG)}?${new URLSearchParams({ fields: JSON.stringify(COLUMNS), filters: JSON.stringify([['ref_table', '=', 'Import Shelf']]) })}`)
  expect((await list(admin)).data).toMatchObject([{ inserted: 1 }])
  // Past imports still say that someone brought rows in, and nothing of them.
  expect((await manager.get<{ runs: unknown[] }>(at(DIARY, 'import-runs'))).runs).toContainEqual(expect.objectContaining({ run_id: 'private', inserted: 0, others: true }))
})

test('deleting an import permanently answers the same of private rows as of a run that never was', async ({ admin, createUser }) => {
  const { owner, manager, outside } = await diaries(admin, createUser)
  await bring(owner, DIARY, 'mixed', [{ title: 'Hers too' }, { title: 'For all', shared: true }])
  const answer = async (who: TestClient, run: string, action: string) => {
    const res = action === 'purge'
      ? await who.fetch(at(DIARY, action), { method: 'POST', body: JSON.stringify({ run_id: run, links: 'clear', reason: 'Wrong file', confirm: true }) })
      : await who.fetch(`${at(DIARY, action)}?run_id=${run}`)
    return { status: res.status, said: (await res.text()).replaceAll(run, 'RUN') }
  }
  for (const who of [manager, outside]) for (const action of ['purge_run_remaining', 'purge_preview', 'purge']) {
    const never = await answer(who, 'never', action)
    expect(never.status).toBe(404)
    for (const run of ['private', 'mixed', 'open']) expect([action, run, await answer(who, run, action)]).toEqual([action, run, never])
  }
  expect(await sql`select 1 from featherbase.import_diary`).toHaveLength(4)
})
