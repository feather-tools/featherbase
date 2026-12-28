import { describe, expect } from 'vitest'
import { test } from './pg-test'
import type { TestClient } from 'feather-testing-postgres'
import { expectRefused, grantRole } from './fixtures'

// UI-017, #1656: a row's tags. Grouped by the question asked of the server, so that each promise has one place. That
// another row's spelling is kept, that a private row's tag is never offered, and that nothing is taken where tags are
// switched off, are scenarios of the spec: scenarios/assignments-tags-and-rules.test.ts.
const DT = 'Tag Srv DT'

// Each test builds its Table + document inside its own sandbox transaction.
async function setup(admin: TestClient, settings: Record<string, unknown> = {}) {
  await admin.post('/api/table_def', {
    name: DT,
    id_pattern: 'prompt',
    columns: [{ column_name: 'title', column_type: 'Data' }],
    ...settings,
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
const tagPath = `/api/tags/${encodeURIComponent(DT)}/t1`
/** What the row's history says of its tags, as this person reads it. */
const told = async (as: TestClient) => (await as.get<{ versions: { data: { tag?: { action: string; tag: string } } }[] }>(`/api/activity/${encodeURIComponent(DT)}/t1`))
  .versions.flatMap(({ data }) => (data.tag ? `${data.tag.action} ${data.tag.tag}` : []))
const tag = (as: TestClient, tag: string, row_id = 't1') => as.post('/api/tags', { table: DT, row_id, tag })

describe('What a row keeps', () => {
  test('adds, lists, and removes tags, and only on the row asked for', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t2: ['urgent'] })
    await otherTable(admin, 'urgent')
    await tag(admin, 'urgent')
    await tag(admin, ' finance ')
    expect(await admin.get(tagPath)).toEqual({ tags: ['finance', 'urgent'] })
    await admin.delete(`${tagPath}/urgent`)
    expect(await admin.get(tagPath)).toEqual({ tags: ['finance'] })
    expect(await admin.get(`/api/tags/${encodeURIComponent(DT)}/t2`)).toEqual({ tags: ['urgent'] })
    expect(await admin.get('/api/tags/Tag%20Srv%20Other/t1')).toEqual({ tags: ['urgent'] })
  })

  test('a row carries a tag once, however it is spelled, and any spelling takes it off', async ({ admin }) => {
    await setup(admin)
    for (const spelling of ['Urgent', 'urgent', 'URGENT']) expect(await tag(admin, spelling)).toEqual({ tag: 'Urgent' })
    expect(await admin.get(tagPath)).toEqual({ tags: ['Urgent'] })
    await admin.delete(`${tagPath}/urgent`)
    expect(await admin.get(tagPath)).toEqual({ tags: [] })
  })
})

// Whoever may open the row may see its tags, add one, take off one that someone else put there, and read in its history who
// did what; no one else may.
describe('Who may see and change them', () => {
  const ROLE = 'Tag Srv Person'
  const grant = (admin: TestClient, own: boolean) => grantRole(admin, { table: DT, role: ROLE, can_read: true, own_rows_only: own })
  const PEOPLE: [who: string, may: 'may' | 'may not', arrange: (admin: TestClient, person: string) => Promise<unknown>][] = [
    ['someone who may only read the Table', 'may', (admin) => grant(admin, false)],
    ['someone the row is shared with, who may not read the Table', 'may', (admin, person) =>
      admin.post('/api/save_row', { table: 'Share', row: { share_table: DT, share_name: 't1', person, read: true } })],
    ['someone who may read only the rows they made', 'may not', (admin) => grant(admin, true)],
    ['someone with no right to the Table', 'may not', async () => {}],
  ]
  test.for(PEOPLE)('%s: %s', async ([, may, arrange], { admin, createUser }) => {
    await setup(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: ROLE } })
    const person = await createUser({ roles: [ROLE] })
    await arrange(admin, person.user!)
    await tag(admin, 'urgent')
    if (may === 'may') {
      expect(await person.get(tagPath)).toEqual({ tags: ['urgent'] })
      await tag(person, 'mine')
      await person.delete(`${tagPath}/urgent`)
      expect(await admin.get(tagPath)).toEqual({ tags: ['mine'] })
      expect(await told(person)).toEqual(['added urgent', 'added mine', 'removed urgent'])
    } else {
      await expectRefused(person.get(tagPath), 403)
      await expectRefused(tag(person, 'mine'), 403)
      await expectRefused(person.delete(`${tagPath}/urgent`), 403)
      expect(await admin.get(tagPath)).toEqual({ tags: ['urgent'] })
      await expectRefused(told(person), 403)
    }
  })
})

describe('What its history keeps of them', () => {
  test('only what happened, once, also where the Table keeps no track of changes: not a tag it has already, nor one taken off that is not there', async ({ admin }) => {
    await setup(admin, { track_changes: false })
    for (const spelling of ['Urgent', 'urgent']) await tag(admin, spelling)
    for (const spelling of ['urgent', 'urgent', 'never']) await admin.delete(`${tagPath}/${spelling}`)
    expect(await told(admin)).toEqual(['added Urgent', 'removed Urgent'])
  })

  test('it does not hold back the deletion of the row, and a later row of that id has neither its tags nor their history', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t2: ['urgent'] })
    await tag(admin, 'urgent')
    await tag(admin, 'finance')
    await admin.delete(`${tagPath}/urgent`)
    await admin.delete(`/api/table/${encodeURIComponent(DT)}/t1`)
    await admin.post(`/api/table/${encodeURIComponent(DT)}`, { row_id: 't1', title: 'another' })
    expect(await admin.get(tagPath)).toEqual({ tags: [] })
    expect(await told(admin)).toEqual([])
    // Another row keeps its own.
    expect(await admin.get(`/api/tags/${encodeURIComponent(DT)}/t2`)).toEqual({ tags: ['urgent'] })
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
    await expectRefused(inUse(await createUser({ roles: [] })), 403)
  })

  test('a settings Table takes no tags and has none in use', async ({ admin }) => {
    expect(await inUse(admin, 'System Settings')).toEqual({ tags: [] })
    expect(await admin.get('/api/table/System%20Settings/System%20Settings:capabilities')).toMatchObject({ tag: false })
  })
})

describe('What is refused', () => {
  test('a tag on a row that does not exist', async ({ admin }) => {
    await setup(admin)
    await expectRefused(tag(admin, 'x', 'ghost'), 404)
  })

  test('a tag that is empty, too long to keep, or that no address could name to take it off', async ({ admin }) => {
    await setup(admin)
    await expectRefused(tag(admin, '  '), 417)
    await expectRefused(tag(admin, 'x'.repeat(141)), 417, 'A tag can be at most 140 characters long')
    await tag(admin, 'x'.repeat(140))
    for (const dots of ['.', '..']) await expectRefused(tag(admin, dots), 417, 'A tag cannot be')
  })
})
