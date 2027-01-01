// The rules of record-sharing (#1661) beside its scenarios (scenarios/record-sharing.test.ts).
import { describe, expect, onTestFinished } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import type { RecordShares } from 'shared'
import { sql } from '../src/db'
import { deleteStored } from '../src/storage'
import { changeShare, giveShare, recordShares, takeBackShare } from '../src/shares'
import { NOT_WHILE_ACTING, runViewingAs } from '../src/view-as-context'
import { test } from './pg-test'
import { expectRefused, grantRole, makeTable, tableRef } from './fixtures'

const NOTE = tableRef('Shr Note')
type Who = TestClient & { user: string }
type CreateUser = (spec: { roles?: string[]; fullName?: string }) => Promise<TestClient>

async function world(admin: TestClient, createUser: CreateUser) {
  await makeTable(admin, { name: NOTE.name, id_pattern: 'prompt', title_column: 'title', columns: ['title', 'body'] })
  await admin.post(NOTE.url, { row_id: 'N-1', title: 'First', body: 'x' })
  await grantRole(admin, { table: NOTE.name, role: 'Note Editor', can_read: true, can_write: true })
  await grantRole(admin, { table: NOTE.name, role: 'Note Viewer', can_read: true })
  await grantRole(admin, { table: 'Person', role: 'Note People', can_read: true })
  const person = (fullName: string, ...roles: string[]) => createUser({ fullName, roles: [...roles, 'Note People'] }) as Promise<Who>
  return { person, editor: await person('Editor', 'Note Editor'), viewer: await person('Viewer', 'Note Viewer'), guest: await person('Visitor'), other: await person('Other') }
}
const give = (as: TestClient, person: string, more: object = {}) =>
  as.post<{ id: string }>('/api/shares', { table: NOTE.name, row_id: 'N-1', person, may: 'view', ...more })
const shares = (as: TestClient) => as.get<RecordShares>(`/api/shares/${encodeURIComponent(NOTE.name)}/N-1`)
const opens = (as: TestClient) => as.fetch(NOTE.rowUrl('N-1')).then((res) => res.status === 200)
const patch = (as: TestClient, id: string, body: object) =>
  as.fetch(`/api/shares/${id}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

describe('record sharing: giving', () => {
  test('one share a person: not oneself, not twice, not a day that has passed, not someone who isn’t there', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    await expectRefused(give(editor, editor.user), 417)
    await expectRefused(give(editor, 'psn_nobody'), 417)
    for (const day of ['2020-01-01', '2026-02-30', 'soon']) await expectRefused(give(editor, guest.user, { ends_on: day }), 417)
    expect(await opens(guest)).toBe(false)
    await give(editor, guest.user)
    await expectRefused(give(editor, guest.user, { may: 'edit' }), 417)
    expect(await sql`select write from share where person = ${guest.user}`).toEqual([{ write: false }])
  })

  test('what a share gives is never given on, on its own or on top of a role', async ({ admin, createUser }) => {
    const { editor, viewer, guest, other } = await world(admin, createUser)
    await give(editor, guest.user, { may: 'edit' })
    await expectRefused(give(guest, other.user), 403)
    // A viewer given more by a share gives only what their role gives them.
    await give(editor, viewer.user, { may: 'edit' })
    expect((await shares(viewer)).may_give).toBe('view')
    await expectRefused(give(viewer, other.user, { may: 'edit' }), 403)
    await give(viewer, other.user)
    expect(await opens(other)).toBe(true)
  })

  test('someone who can’t open the record learns nothing of it, nor of its shares', async ({ admin, createUser }) => {
    const { editor, guest, other } = await world(admin, createUser)
    const { id } = await give(editor, guest.user)
    await expectRefused(shares(other), 403)
    await expectRefused(give(other, other.user), 403)
    await expectRefused(other.delete(`/api/shares/${id}`), 404)
    // The person it was shared with sees only that, not who else has it, and can't lengthen or widen it.
    expect(await shares(guest)).toMatchObject({ may_give: null, shares: [], already: [], mine: { may: 'view' } })
    expect((await patch(guest, id, { may: 'edit' })).status).toBe(404)
    await expectRefused(guest.delete(`/api/shares/${id}`), 404)
  })

  test('a share tells its person how the record is laid out, so its page can be drawn, and only while it lasts', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    const layout = () => guest.fetch(`${NOTE.url}:meta`)
    expect((await layout()).status).toBe(403)
    const { id } = await give(editor, guest.user)
    const meta = await (await layout()).json() as { readable_columns: string[]; creatable_columns: string[] }
    expect(meta.readable_columns).toEqual(expect.arrayContaining(['title', 'body']))
    expect(meta.creatable_columns).toEqual([])
    await editor.delete(`/api/shares/${id}`)
    expect((await layout()).status).toBe(403)
  })

  test('someone it was shared with reads its title and can star it, until the share is taken back', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    await admin.post(NOTE.url, { row_id: 'N-2', title: 'Second' })
    const titles = async () => (await guest.post<{ titles: { row_id: string; title: string }[] }>('/api/row_titles',
      { rows: ['N-1', 'N-2'].map((row_id) => ({ table: NOTE.name, row_id })) })).titles.map((t) => [t.row_id, t.title])
    const { id } = await give(editor, guest.user)
    expect(await titles()).toEqual([['N-1', 'First']])
    expect((await guest.fetch('/api/stars', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: NOTE.name, row_id: 'N-1' }) })).status).toBe(200)
    expect(JSON.stringify(await guest.get('/api/stars'))).toContain('First')
    await editor.delete(`/api/shares/${id}`)
    expect(await titles()).toEqual([])
    expect(JSON.stringify(await guest.get('/api/stars'))).not.toContain('First')
  })

  // #1966: a plain Delete keeps the record and its shares. This is the rule for one taken back as if it had never been.
  test('sharing holds a record back from being deleted as if it had never been only while someone still has it', async ({ admin, createUser }) => {
    const { editor, viewer, guest, other } = await world(admin, createUser)
    const { id } = await give(viewer, guest.user)
    const ended = await give(editor, other.user, { ends_on: '2099-01-01' })
    await sql`update share set ends_on = '2020-01-01' where row_id = ${ended.id}`
    await expectRefused(admin.delete(`${NOTE.rowUrl('N-1')}?as_if_never=1`), 417)
    await viewer.delete(`/api/shares/${id}`)
    await admin.delete(`${NOTE.rowUrl('N-1')}?as_if_never=1`)
    // A later record of the same id starts with no share and no history of one.
    expect(await sql`select row_id from share where share_table = ${NOTE.name}`).toEqual([])
    expect(await sql`select row_id from version where ref_table = ${NOTE.name}`).toEqual([])
  })

  test('someone who has it only through a share isn’t told by its history who else has it', async ({ admin, createUser }) => {
    const { editor, viewer, guest, other } = await world(admin, createUser)
    await give(editor, guest.user)
    await give(editor, other.user)
    const told = async (as: TestClient) => JSON.stringify(await as.get(`/api/activity/${encodeURIComponent(NOTE.name)}/N-1`)).includes(other.user)
    expect([await told(viewer), await told(guest)]).toEqual([true, false])
    // Nor by the history's own Table, listed or one entry at a time.
    await grantRole(admin, { table: 'Version', role: 'Note People', can_read: true })
    const versions = tableRef('Version')
    const listed = async (as: TestClient) => JSON.stringify(await as.get(versions.listUrl({ filters: [['ref_table', '=', NOTE.name]], fields: ['row_id', 'data'] }))).includes(other.user)
    expect([await listed(viewer), await listed(guest)]).toEqual([true, false])
    const [entry] = await sql`select row_id from version where ref_table = ${NOTE.name} and data->'sharing'->>'person' = ${other.user}`
    expect((await viewer.fetch(versions.rowUrl(String(entry!.row_id)))).status).toBe(200)
    await expectRefused(guest.get(versions.rowUrl(String(entry!.row_id))), 403)
  })

  test('its files and who it is assigned to open with a share, and close with it', async ({ admin, createUser }) => {
    const { editor, viewer, guest } = await world(admin, createUser)
    await admin.post('/api/save_row', { table: 'ToDo', row: { ref_table: NOTE.name, reference_name: 'N-1', allocated_to: viewer.user, description: 'Read it', todo_status: 'Open' } })
    const form = new FormData()
    for (const [key, value] of Object.entries({ ref_table: NOTE.name, ref_name: 'N-1', is_private: '1' })) form.append(key, value)
    form.append('file', new File(['terms'], 'terms.txt', { type: 'text/plain' }))
    const { file_url } = (await (await admin.fetch('/api/upload_file', { method: 'POST', body: form })).json()) as { file_url: string }
    onTestFinished(() => deleteStored(file_url).catch(() => {}))
    const paths = [...['files', 'assignments'].map((part) => `/api/${part}/${encodeURIComponent(NOTE.name)}/N-1`), file_url]
    const answers = () => Promise.all(paths.map(async (path) => (await guest.fetch(path)).status))
    expect(await answers()).toEqual([403, 403, 403])
    const { id } = await give(editor, guest.user)
    expect(await answers()).toEqual([200, 200, 200])
    expect((await guest.get<{ files: { file_name: string }[] }>(paths[0]!)).files.map((f) => f.file_name)).toEqual(['terms.txt'])
    expect((await guest.get<{ assignees: { name: string }[] }>(paths[1]!)).assignees.map((a) => a.name)).toEqual(['Viewer'])
    await sql`update share set ends_on = '2020-01-01' where row_id = ${id}`
    expect(await answers()).toEqual([403, 403, 403])
    await sql`update share set ends_on = null where row_id = ${id}`
    expect(await answers()).toEqual([200, 200, 200])
    await editor.delete(`/api/shares/${id}`)
    expect(await answers()).toEqual([403, 403, 403])
  })

  test('nobody is given what they already have', async ({ admin, createUser }) => {
    const { editor, viewer } = await world(admin, createUser)
    await expectRefused(give(editor, viewer.user), 417)
    // To edit is more than they have.
    await give(editor, viewer.user, { may: 'edit' })
    expect(await sql`select count(*)::int as n from share`).toEqual([{ n: 1 }])
  })

  test('a record whose readers its app names is shared only for viewing, and whoever edits it still takes any share back', async ({ admin, createUser }) => {
    const { editor, viewer, guest, other } = await world(admin, createUser)
    await sql`insert into share (row_id, share_table, share_name, person, read, write, set_by_app) values ('by-app', ${NOTE.name}, 'N-1', ${other.user}, true, false, true)`
    expect((await shares(editor)).may_give).toBe('view')
    await expectRefused(give(editor, guest.user, { may: 'edit' }), 403)
    const { id } = await give(viewer, guest.user)
    await editor.delete(`/api/shares/${id}`)
    expect(await opens(guest)).toBe(false)
  })

  test('access data and settings are never shared', async ({ admin, createUser }) => {
    const { guest } = await world(admin, createUser)
    for (const [table, row_id] of [['Role', 'Note Viewer'], ['Table', NOTE.name]] as const) {
      const [before] = await sql`select count(*)::int as n from share`
      const res = await admin.fetch('/api/shares', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table, row_id, person: guest.user, may: 'view' }) })
      expect([table, res.ok]).toEqual([table, false])
      expect(await sql`select count(*)::int as n from share`).toEqual([before])
    }
  })

  test('writing the Share Table directly is still a System Manager’s', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    await expectRefused(editor.post('/api/save_row', { table: 'Share', row: { share_table: NOTE.name, share_name: 'N-1', person: guest.user, read: true } }), 403)
  })
})

describe('record sharing: changing and ending', () => {
  test('its history is dated when each thing happened, as every other change is', async ({ admin, createUser }) => {
    const { viewer, guest } = await world(admin, createUser)
    const { id } = await give(viewer, guest.user)
    await viewer.delete(`/api/shares/${id}`)
    // The test is one transaction, in which now() stands still at its start, before the record was made.
    const { created, versions } = await admin.get<{ created: { created_at: string }; versions: { created_at: string; data: { sharing?: { action: string } } }[] }>(`/api/activity/${encodeURIComponent(NOTE.name)}/N-1`)
    const shared = versions.filter((v) => v.data.sharing)
    expect(shared.map((v) => v.data.sharing!.action)).toEqual(['shared', 'stopped'])
    const times = [created.created_at, ...shared.map((v) => v.created_at)].map(Date.parse)
    expect(times[1]).toBeGreaterThan(times[0]!)
    expect(times[2]).toBeGreaterThan(times[1]!)
  })

  test('an ended share can be given again, and an editor changes any', async ({ admin, createUser }) => {
    const { editor, viewer, guest } = await world(admin, createUser)
    const { id } = await give(viewer, guest.user)
    expect((await patch(editor, id, { may: 'edit', ends_on: '2999-01-01' })).status).toBe(200)
    expect((await shares(guest)).mine).toMatchObject({ may: 'edit', ends_on: '2999-01-01' })
    // The viewer gave it, but may not give editing: they may take it back, not change it to stay.
    expect((await patch(viewer, id, { ends_on: null })).status).toBe(403)
    await sql`update share set ends_on = '2020-01-01' where row_id = ${id}`
    expect(await opens(guest)).toBe(false)
    expect((await shares(editor)).shares).toEqual([])
    await give(editor, guest.user)
    expect(await opens(guest)).toBe(true)
    expect(await sql`select count(*)::int as n from share where person = ${guest.user}`).toEqual([{ n: 1 }])
  })

  test('whoever gave a share may take it back after they lose the record themselves', async ({ admin, createUser }) => {
    const { viewer, guest } = await world(admin, createUser)
    const { id } = await give(viewer, guest.user)
    await sql`delete from has_role where parent = ${viewer.user} and role = 'Note Viewer'`
    await viewer.delete(`/api/shares/${id}`)
    expect(await opens(guest)).toBe(false)
  })

  test('a star on a record that was shared never shows it once the share ends', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    const { id } = await give(editor, guest.user)
    await sql`insert into starred_record (person, ref_table, ref_name, place) values (${guest.user}, ${NOTE.name}, 'N-1', 1)`
    const starred = async () => JSON.stringify(await guest.get('/api/stars'))
    await editor.delete(`/api/shares/${id}`)
    expect(await starred()).not.toContain('N-1')
    expect(await starred()).not.toContain('First')
  })
})

describe('record sharing: what is left alone', () => {
  test('a person its app names is listed as having it already, and that share is not changed or taken back here', async ({ admin, createUser }) => {
    const { editor, viewer, other } = await world(admin, createUser)
    await sql`update featherbase.shr_note set created_by = ${viewer.user}`
    await sql`insert into share (row_id, share_table, share_name, person, read, write, set_by_app) values ('by-app', ${NOTE.name}, 'N-1', ${other.user}, true, false, true)`
    expect(await shares(editor)).toMatchObject({ shares: [], already: [{ person: viewer.user, name: 'Viewer', why: 'made it' }, { person: other.user, name: 'Other', why: 'named by its app' }] })
    expect((await patch(editor, 'by-app', { may: 'edit' })).status).toBe(404)
    await expectRefused(editor.delete('/api/shares/by-app'), 404)
    expect(await opens(other)).toBe(true)
  })

  test('a share that is not there is not found', async ({ admin, createUser }) => {
    const { editor } = await world(admin, createUser)
    await expectRefused(editor.delete('/api/shares/never-given'), 404)
  })

  test('saving a share as it already is adds nothing to its history', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    const { id } = await give(editor, guest.user, { may: 'edit' })
    const kept = () => sql`select write, ends_on::text as ends_on, updated_at from share where row_id = ${id}`
    const history = () => admin.get<{ versions: unknown[] }>(`/api/activity/${encodeURIComponent(NOTE.name)}/N-1`)
    const [before, said] = [await kept(), await history()]
    expect((await patch(editor, id, { may: 'edit', ends_on: null })).ok).toBe(true)
    expect([await kept(), await history()]).toEqual([before, said])
  })

  test('a body that is not JSON is refused, on giving and on changing', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    const { id } = await give(editor, guest.user)
    const broken = (method: string, path: string) => editor.fetch(path, { method, headers: { 'content-type': 'application/json' }, body: '{ "may":' })
    expect((await broken('POST', '/api/shares')).status).toBe(417)
    expect((await broken('PATCH', `/api/shares/${id}`)).status).toBe(417)
  })

  test('a record its Table keeps to certain people is not given to anyone else', async ({ admin, createUser }) => {
    const brief = await makeTable(admin, { name: 'Shr Private Brief', access_policy: { version: 1, roles: ['Brief Member'], shared_column: 'shared' }, columns: ['title', 'shared:Check'] })
    await grantRole(admin, { table: brief.name, role: 'Brief Member', can_read: true, can_create: true, can_write: true })
    await grantRole(admin, { table: 'Person', role: 'Brief Member', can_read: true })
    const owner = await createUser({ roles: ['Brief Member'] })
    const outsider = await createUser({ roles: [] })
    const { row_id } = await owner.post<{ row_id: string }>(brief.url, { title: 'Plan' })
    const refused = await owner.fetch('/api/shares', { method: 'POST', body: JSON.stringify({ table: brief.name, row_id, person: outsider.user, may: 'view' }) })
    expect(refused.status).toBe(417)
    expect(await refused.text()).toContain('its Table keeps its records to certain people')
    expect(await sql`select 1 from share where share_name = ${row_id}`).toHaveLength(0)
  })

  test('while viewing as someone, a share can be seen but not given, changed or taken back', async ({ admin, createUser }) => {
    const { editor, guest } = await world(admin, createUser)
    const { id } = await give(editor, guest.user)
    const viewing = <T>(act: () => Promise<T>) => runViewingAs({ tester: admin.user!, person: editor.user, name: 'Editor' }, act)
    expect(await viewing(() => recordShares(editor.user, { table: NOTE.name, row_id: 'N-1' }))).toMatchObject({ may_give: null, shares: [] })
    const refused = { type: 'PermissionError', message: NOT_WHILE_ACTING }
    await expect(viewing(async () => giveShare(editor.user, { table: NOTE.name, row_id: 'N-1', person: guest.user, may: 'view' }))).rejects.toMatchObject(refused)
    await expect(viewing(() => changeShare(editor.user, id, { may: 'edit' }))).rejects.toMatchObject(refused)
    await expect(viewing(() => takeBackShare(editor.user, id))).rejects.toMatchObject(refused)
    expect(await opens(guest)).toBe(true)
  })
})
