// An app's private and protected rows stay hidden (from import key analysis,
// from other members asking for an attached file's address, and from audit
// lists when the app is turned off), and an
// app's Table is stored only where the app mapped it. Proved with a made-up app
// registered in the test (these were Tasker's tests until Tasker left the
// repository to be rebuilt).
import { expect } from 'vitest'
import { test } from './pg-test'
import { installApp, registerApp, uninstallApp } from '../src/apps'
import { logAccess } from '../src/audit'
import { sql } from '../src/db'
import { invalidateMeta } from '../src/meta'
import { tableRelation } from '../src/table-engine'
import { deleteStored } from '../src/storage'
import { expectRefused } from './fixtures'

const APP = 'guarded'
const TABLE = `${APP}.note`
const MEMBER = 'Guarded Member'

async function withGuardedApp(run: () => Promise<void>) {
  registerApp({ name: APP, roles: [MEMBER], tables: [{
    name: TABLE, label: 'Note', module: APP, id_pattern: 'prompt',
    access_policy: { version: 1, roles: [MEMBER], shared_column: 'shared' },
    columns: [{ column_name: 'title', column_type: 'Data' }, { column_name: 'shared', column_type: 'Check' }],
  }], permissions: [{ table: TABLE, role: MEMBER, operations: { read: '*', update: '*', create: '*' } }] })
  await installApp(APP)
  try {
    await run()
  } finally {
    await sql`update installed_app set enabled = true where name = ${APP}`
    await uninstallApp(APP)
  }
}

test('audit lists hide protected references when their app is turned off', async ({ createUser }) => {
  await withGuardedApp(async () => {
    const owner = await createUser({ roles: [MEMBER, 'System Manager'] })
    const note = await owner.post<{ row_id: string }>('/api/save_row', { table: TABLE, row: { row_id: 'NOTE-1', title: 'Private audit context' } })
    await logAccess(owner.user!, 'print', { table: TABLE, row_id: note.row_id, method: 'pdf' })
    const query = new URLSearchParams({ fields: JSON.stringify(['reference_name']), filters: JSON.stringify([['ref_table', '=', TABLE]]) })
    const path = `/api/table/Access%20Log?${query}`
    expect(await owner.get(path)).toMatchObject({ total: 1, data: [{ reference_name: note.row_id }] })
    // A registered app has no package to switch off through the API; the flag is what reads check.
    await sql`update installed_app set enabled = false where name = ${APP}`
    expect(await owner.get(path)).toMatchObject({ total: 0, data: [] })
  })
})

test("import key analysis says of another member's private row what it says of a row that is not there", async ({ createUser }) => {
  await withGuardedApp(async () => {
    const author = await createUser({ roles: [MEMBER] })
    await author.post('/api/save_row', { table: TABLE, row: { row_id: 'NOTE-1', title: 'Private plan' } })
    const teammate = await createUser({ roles: [MEMBER] })
    const analyze = (title: string) => teammate.post<{ key_candidates: unknown[] }>(`/api/table/${encodeURIComponent(TABLE)}:import`, {
      analyze_keys: true, columns: ['title'], rows: [{ title }],
    })
    // #1667: leaving the column out only for the private row would tell that it is there.
    expect(await analyze('Private plan')).toEqual(await analyze('Nobody has this'))
    expect((await analyze('Private plan')).key_candidates).toEqual([{ column: 'title', matched: 0, complete: false, can_match: true }])
  })
})

test("a file on a member's private app row is given to them, and refused to another member", async ({ createUser }) => {
  await withGuardedApp(async () => {
    const author = await createUser({ roles: [MEMBER] })
    const teammate = await createUser({ roles: [MEMBER] })
    await author.post('/api/save_row', { table: TABLE, row: { row_id: 'NOTE-1', title: 'Private plan' } })
    const form = new FormData()
    form.set('file', new File(['jpeg bytes'], 'plan.jpg', { type: 'image/jpeg' }))
    form.set('is_private', '1')
    form.set('ref_table', TABLE)
    form.set('ref_name', 'NOTE-1')
    const response = await author.fetch('/api/upload_file', { method: 'POST', body: form })
    const file = await response.json() as { file_url: string }
    try {
      expect(response.status).toBe(201)
      const address = `/api/signed_url?file_url=${encodeURIComponent(file.file_url)}`
      // The row's own access decides; the address is the file's, opened with the member's session.
      expect(await author.get(address)).toEqual({ signed_url: file.file_url })
      await expectRefused(teammate.get(address), 403)
    } finally {
      if (file.file_url) await deleteStored(file.file_url)
    }
  })
})

test('an app Table without its storage mapping is refused instead of inferred', async () => {
  await withGuardedApp(async () => {
    const [mapping] = await sql`select owner_app, physical_schema, physical_relation from table_def where name = ${TABLE}`
    await sql`update table_def set owner_app = null, physical_schema = null, physical_relation = null where name = ${TABLE}`
    invalidateMeta(TABLE)
    await expect(tableRelation(TABLE)).rejects.toMatchObject({ type: 'ValidationError', message: `Table ${TABLE} has no app storage mapping` })
    // Put the mapping back so the app can be uninstalled.
    await sql`update table_def set ${sql(mapping)} where name = ${TABLE}`
    invalidateMeta(TABLE)
  })
})
