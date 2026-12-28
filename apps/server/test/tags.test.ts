import { describe, expect } from 'vitest'
import { test } from './pg-test'
import type { TestClient } from 'feather-testing-postgres'
import { expectApiError, expectStatus, grantRole } from './fixtures'

// UI-017, #1656: a row's tags. Grouped by the question asked of the server, so that each promise has one place. One
// tag in two spellings, and that a private row's tag is never offered, are scenarios of the spec:
// scenarios/assignments-tags-and-rules.test.ts.
const DT = 'Tag Srv DT'

// Each test builds its Table + document inside its own sandbox transaction.
async function setup(admin: TestClient) {
  await admin.post('/api/table_def', {
    name: DT,
    id_pattern: 'prompt',
    columns: [{ column_name: 'title', column_type: 'Data' }],
  })
  await admin.post(`/api/table/${encodeURIComponent(DT)}`, { row_id: 't1', title: 'x' })
}

const mayTag = async (admin: TestClient) => (await admin.get<{ tag: boolean }>(`/api/table/${encodeURIComponent(DT)}/t1:capabilities`)).tag
const inUse = (user: TestClient, table = DT) => user.get<{ tags: { tag: string; count: number }[] }>(`/api/tags/${encodeURIComponent(table)}`)
const tagged = async (admin: TestClient, rows: Record<string, string[]>) => {
  for (const [row_id, tags] of Object.entries(rows)) {
    if (row_id !== 't1') await admin.post(`/api/table/${encodeURIComponent(DT)}`, { row_id, title: 'x' })
    for (const tag of tags) await admin.post('/api/tags', { table: DT, row_id, tag })
  }
}
/** Another Table's row, with an id this one has too. */
async function otherTable(admin: TestClient, tag: string) {
  await admin.post('/api/table_def', { name: 'Tag Srv Other', id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] })
  await admin.post('/api/table/Tag%20Srv%20Other', { row_id: 't1', title: 'x' })
  await admin.post('/api/tags', { table: 'Tag Srv Other', row_id: 't1', tag })
}
async function world(admin: TestClient) {
  await setup(admin)
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Tag Srv Reader' } })
  await grantRole(admin, { table: DT, role: 'Tag Srv Reader', can_read: true })
}
const tagPath = `/api/tags/${encodeURIComponent(DT)}/t1`

describe('What a row keeps', () => {
  test('adds, lists, and removes tags, and only on the row asked for', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t2: ['urgent'] })
    await otherTable(admin, 'urgent')
    for (const tag of ['urgent', ' finance ']) {
      const res = await admin.fetch('/api/tags', {
        method: 'POST',
        body: JSON.stringify({ table: DT, row_id: 't1', tag }),
      })
      await expectStatus(res, 201)
    }
    const listed = await admin.get<{ tags: string[] }>(`/api/tags/${encodeURIComponent(DT)}/t1`)
    expect(listed.tags).toEqual(['finance', 'urgent']) // sorted

    const del = await admin.fetch(`/api/tags/${encodeURIComponent(DT)}/t1/urgent`, {
      method: 'DELETE',
    })
    await expectStatus(del, 200)
    const final = await admin.get<{ tags: string[] }>(`/api/tags/${encodeURIComponent(DT)}/t1`)
    expect(final.tags).toEqual(['finance'])
    expect(await admin.get(`/api/tags/${encodeURIComponent(DT)}/t2`)).toEqual({ tags: ['urgent'] })
    expect(await admin.get('/api/tags/Tag%20Srv%20Other/t1')).toEqual({ tags: ['urgent'] })
  })

  test('a row carries a tag once, however it is spelled, and any spelling takes it off', async ({ admin }) => {
    await setup(admin)
    const at = `/api/tags/${encodeURIComponent(DT)}/t1`
    for (const tag of ['Urgent', 'urgent', 'URGENT']) expect(await admin.post('/api/tags', { table: DT, row_id: 't1', tag })).toEqual({ tag: 'Urgent' })
    expect(await admin.get(at)).toEqual({ tags: ['Urgent'] })
    await admin.delete(`${at}/urgent`)
    expect(await admin.get(at)).toEqual({ tags: [] })
  })

  test('a tag keeps the spelling already in use on the Table, however the next person types it', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['Follow up'], t2: [] })
    expect(await admin.post('/api/tags', { table: DT, row_id: 't2', tag: 'follow-UP' })).toEqual({ tag: 'Follow up' })
    expect(await admin.get(`/api/tags/${encodeURIComponent(DT)}/t2`)).toEqual({ tags: ['Follow up'] })
    expect(await inUse(admin)).toEqual({ tags: [{ tag: 'Follow up', count: 2 }] })
  })
})

describe('Who may see and change them', () => {
  test('a tag one reader adds is seen, and can be removed, by another reader', async ({ admin, createUser }) => {
    await world(admin)
    const first = await createUser({ roles: ['Tag Srv Reader'] })
    const second = await createUser({ roles: ['Tag Srv Reader'] })
    await expectStatus(await first.fetch('/api/tags', { method: 'POST', body: JSON.stringify({ table: DT, row_id: 't1', tag: 'urgent' }) }), 201)
    expect((await second.get<{ tags: string[] }>(tagPath)).tags).toEqual(['urgent'])
    await expectStatus(await second.fetch(`${tagPath}/urgent`, { method: 'DELETE' }), 200)
    expect((await first.get<{ tags: string[] }>(tagPath)).tags).toEqual([])
  })

  test('someone the row is only shared with tags it, though they may not read the Table', async ({ admin, createUser }) => {
    await setup(admin)
    const guest = await createUser({ roles: [] })
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: DT, share_name: 't1', person: guest.user, read: true } })
    expect(await guest.post('/api/tags', { table: DT, row_id: 't1', tag: 'urgent' })).toEqual({ tag: 'urgent' })
    expect((await guest.get<{ tags: string[] }>(tagPath)).tags).toEqual(['urgent'])
  })

  test('someone who cannot read the row can neither see nor change its tags', async ({ admin, createUser }) => {
    await world(admin)
    await tagged(admin, { t1: ['urgent'] })
    const outsider = await createUser({ roles: [] })
    await expectStatus(await outsider.fetch(tagPath), 403)
    await expectStatus(await outsider.fetch(`${tagPath}/urgent`, { method: 'DELETE' }), 403)
    await expectStatus(await outsider.fetch('/api/tags', { method: 'POST', body: JSON.stringify({ table: DT, row_id: 't1', tag: 'x' }) }), 403)
    expect(await admin.get(tagPath)).toEqual({ tags: ['urgent'] })
  })
})

describe('Whether tags are offered, and which', () => {
  test('a Table offers tags until an administrator switches them off', async ({ admin }) => {
    await setup(admin)
    expect(await mayTag(admin)).toBe(true)
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: DT, property: 'enable_tags', value: 'false' } })
    expect(await mayTag(admin)).toBe(false)
  })

  test('the most used first, each with how many rows of this Table carry it; a retired row counts no more', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['Email', 'Hosting'], t2: ['Email'], t3: ['Email', 'Access'] })
    await otherTable(admin, 'Elsewhere')
    expect(await inUse(admin)).toEqual({ tags: [{ tag: 'Email', count: 3 }, { tag: 'Access', count: 1 }, { tag: 'Hosting', count: 1 }] })
    await admin.post(`/api/table/${encodeURIComponent(DT)}/t3:retire`, { reason: 'Done with' })
    expect(await inUse(admin)).toEqual({ tags: [{ tag: 'Email', count: 2 }, { tag: 'Hosting', count: 1 }] })
  })

  test('a spelling only on rows the person may not read is not told: theirs is kept, and is the same tag to whoever reads both', async ({ admin, createUser }) => {
    await setup(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Tag Own Reader' } })
    await grantRole(admin, { table: DT, role: 'Tag Own Reader', can_read: true, can_create: true, own_rows_only: true })
    await admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'Resignation' })
    const user = await createUser({ roles: ['Tag Own Reader'] })
    await user.post(`/api/table/${encodeURIComponent(DT)}`, { row_id: 't2', title: 'x' })
    expect(await user.post('/api/tags', { table: DT, row_id: 't2', tag: 'resignation' })).toEqual({ tag: 'resignation' })
    expect((await inUse(admin)).tags).toMatchObject([{ count: 2 }])
  })

  test('someone who may not read the Table is refused', async ({ admin, createUser }) => {
    await setup(admin)
    await expectApiError(inUse(await createUser({ roles: [] })), { status: 403 })
  })

  test('a settings Table takes no tags and has none in use', async ({ admin }) => {
    expect(await inUse(admin, 'System Settings')).toEqual({ tags: [] })
    expect(await admin.get('/api/table/System%20Settings/System%20Settings:capabilities')).toMatchObject({ tag: false })
  })
})

describe('What is refused', () => {
  test('where tags are switched off, the server takes none on and none off, not only the screen', async ({ admin }) => {
    await setup(admin)
    await admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'gate' })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: DT, property: 'enable_tags', value: 'false' } })
    const refused = { status: 403, message: expect.stringContaining('switched off') }
    await expectApiError(admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'urgent' }), refused)
    await expectApiError(admin.fetch(`${tagPath}/gate`, { method: 'DELETE' }), refused)
    expect(await admin.get(tagPath)).toEqual({ tags: ['gate'] })
  })

  test('rejects tagging a document that does not exist (404)', async ({ admin }) => {
    await setup(admin)
    const res = await admin.fetch('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ table: DT, row_id: 'ghost', tag: 'x' }),
    })
    await expectStatus(res, 404)
  })

  test('requires a non-empty tag', async ({ admin }) => {
    await setup(admin)
    const res = await admin.fetch('/api/tags', {
      method: 'POST',
      body: JSON.stringify({ table: DT, row_id: 't1', tag: '  ' }),
    })
    await expectStatus(res, 417)
  })

  test('a tag too long to keep is refused in words', async ({ admin }) => {
    await setup(admin)
    await expectApiError(admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'x'.repeat(141) }),
      { status: 417, message: expect.stringContaining('A tag can be at most 140 characters long') })
    await admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'x'.repeat(140) })
  })

  test('a tag that no address can name could never be taken off, so it is refused', async ({ admin }) => {
    await setup(admin)
    for (const tag of ['.', '..'])
      await expectApiError(admin.post('/api/tags', { table: DT, row_id: 't1', tag }), { status: 417, message: expect.stringContaining('A tag cannot be') })
  })
})
