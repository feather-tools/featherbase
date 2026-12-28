import { describe, expect } from 'vitest'
import { test } from './pg-test'
import type { TestClient } from 'feather-testing-postgres'
import { onEvent } from '../src/realtime'
import { sql } from '../src/db'
import { tableRelation } from '../src/table-engine'
import { createUserWithRole, expectRefused, grantRole } from './fixtures'

// UI-017, #1656: a row's tags. Grouped by the question asked of the server, so that each promise has one place. That
// another row's spelling is kept, that a private row's tag is never offered, and that nothing is taken where tags are
// switched off, are scenarios of the spec: scenarios/assignments-tags-and-rules.test.ts.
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
const tagPath = `/api/tags/${encodeURIComponent(DT)}/t1`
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

// Whoever may open the row may see its tags, add one, and take off one that someone else put there; no one else may.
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
    } else {
      await expectRefused(person.get(tagPath), 403)
      await expectRefused(tag(person, 'mine'), 403)
      await expectRefused(person.delete(`${tagPath}/urgent`), 403)
      expect(await admin.get(tagPath)).toEqual({ tags: ['urgent'] })
    }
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

  test('more tags than are sent at once: the answer says so, and a word finds one left out, only on rows the person may read', async ({ admin, createUser }) => {
    await setup(admin)
    await tagged(admin, { t2: ['rare secret'], t3: ['rare 2998'] })
    const reader = await createUserWithRole(admin, createUser, { table: DT, role: 'Tag Own Reader', can_read: true, own_rows_only: true })
    await sql`insert into tag_link (ref_table, ref_name, tag, tag_key) select ${DT}, 't1', 'a ' || n, 'a' || n from generate_series(1, 500) n`
    await sql`update ${sql(await tableRelation(DT))} set created_by = ${reader.user!} where row_id in ('t1', 't3')`
    const first = await inUse(reader)
    expect(first).toMatchObject({ more: true })
    expect(first.tags).toHaveLength(500)
    const find = (word: string, more = '') => reader.get(`/api/tags/${encodeURIComponent(DT)}?find=${encodeURIComponent(word)}${more}`)
    // Any spelling, a part of it, and under a list's filters too.
    for (const word of ['Rare-2998', '2998', 'rare']) expect(await find(word)).toEqual({ tags: [{ tag: 'rare 2998', count: 1 }] })
    expect(await find('rare', `&filters=${encodeURIComponent('[["row_id","=","t1"]]')}`)).toEqual({ tags: [] })
    // The word itself comes first, however many have it inside.
    expect(((await find('a 5')) as { tags: { tag: string }[] }).tags[0]).toEqual({ tag: 'a 5', count: 1 })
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

// #1867. Both tags at once, and what someone who may not read a row learns, are scenarios of the spec.
describe('Finding rows by tag', () => {
  type Listed = { data: { row_id: string }[]; total: number; tags?: Record<string, string[]> }
  const at = (table = DT) => `/api/table/${encodeURIComponent(table)}`
  const query = (filters: unknown[], more = '') => `filters=${encodeURIComponent(JSON.stringify(filters))}${more}`
  const list = (as: TestClient, filters: unknown[], more = '', table = DT) => as.get<Listed>(`${at(table)}?order_by=row_id&${query(filters, more)}`)
  const ids = (listed: Listed) => listed.data.map((r) => r.row_id)

  test('only this Table\'s rows that carry it now, and it narrows with the other filters', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: ['urgent'], t3: ['later'], t4: [] })
    // The other Table's t1 carries "elsewhere"; this one's does not.
    await otherTable(admin, 'elsewhere')
    expect(ids(await list(admin, [['row_id', 'tagged', 'urgent']]))).toEqual(['t1', 't2'])
    expect(ids(await list(admin, [['row_id', 'tagged', 'urgent'], ['row_id', '!=', 't1']]))).toEqual(['t2'])
    expect(ids(await list(admin, [['row_id', 'tagged', 'elsewhere']]))).toEqual([])
    await admin.delete(`${tagPath}/urgent`)
    expect(ids(await list(admin, [['row_id', 'tagged', 'urgent']]))).toEqual(['t2'])
  })

  test('a list asked for them has its rows\' tags, as each record shows them; one not asked has none', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent', 'Customer visit'], t2: [], t3: ['later'] })
    await otherTable(admin, 'elsewhere')
    const { data, tags } = await list(admin, [['row_id', '!=', 't3']], '&with_tags=true')
    expect(data).toEqual([{ row_id: 't1' }, { row_id: 't2' }])
    expect(tags).toEqual({ t1: (await admin.get<{ tags: string[] }>(tagPath)).tags })
    expect(tags!.t1).toHaveLength(2)
    expect(await list(admin, [])).not.toHaveProperty('tags')
  })

  test('the tags offered are those of the rows the list holds, retired ones only where it shows them', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent', 'visit'], t2: ['urgent', 'gone'], t3: ['visit', 'later'] })
    await admin.post(`${at()}/t2:retire`, { reason: 'Done with' })
    const offered = (filters: unknown[], more = '') => admin.get(`/api/tags/${encodeURIComponent(DT)}?${query(filters, more)}`)
    const URGENT = [['row_id', 'tagged', 'urgent']]
    expect(await offered(URGENT)).toEqual({ tags: [{ tag: 'urgent', count: 1 }, { tag: 'visit', count: 1 }] })
    expect(await offered(URGENT, '&with_retired=true')).toEqual({ tags: [{ tag: 'urgent', count: 2 }, { tag: 'gone', count: 1 }, { tag: 'visit', count: 1 }] })
  })

  test('a list says there are tags whatever it is narrowed to, for its own rows and those it shows', async ({ admin }) => {
    await setup(admin)
    await otherTable(admin, 'elsewhere')
    const tagsAre = async (more = '', filters: unknown[] = [], table = DT) => (await list(admin, filters, `&with_tags=true${more}`, table) as Listed & { tagged: boolean }).tagged
    expect(await tagsAre()).toBe(false)
    await tagged(admin, { t2: ['gone'], t3: [] })
    expect(await tagsAre('', [['row_id', '=', 't3']])).toBe(true)
    await admin.post('/api/table_def', { name: 'Tag Srv View', kind: 'view', view_of: DT, view_filters: [['row_id', '=', 't3']] })
    expect(await tagsAre('', [], 'Tag Srv View')).toBe(false)
    await admin.post(`${at()}/t2:retire`, { reason: 'Done with' })
    expect(await tagsAre()).toBe(false)
    expect(await tagsAre('&with_retired=true', [['row_id', '=', 't3']])).toBe(true)
  })

  test('a view\'s list has its rows\' tags, finds by them, and is offered no others', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: ['urgent', 'later'] })
    await admin.post('/api/table_def', { name: 'Tag Srv View', kind: 'view', view_of: DT, view_filters: [['row_id', '=', 't1']] })
    expect(await list(admin, [['row_id', 'tagged', 'urgent']], '&with_tags=true', 'Tag Srv View')).toMatchObject({ total: 1, tags: { t1: ['urgent'] } })
    expect(await admin.get(`/api/tags/Tag%20Srv%20View?${query([])}`)).toEqual({ tags: [{ tag: 'urgent', count: 1 }] })
  })

  test('a tag filter on another column, or with no tag, is refused', async ({ admin }) => {
    await setup(admin)
    for (const filter of [['title', 'tagged', 'urgent'], ['row_id', 'tagged', ' '], ['row_id', 'tagged', ['urgent']]])
      await expectRefused(list(admin, [filter]), 417, 'A tag filter')
  })
})

// #1672, #1867: who hears a list's event that names no row is checked in realtime.test.ts.
test('adding a tag, and taking one off, is told to the row\'s own pages, and to its Table\'s lists without naming the row', async ({ admin }) => {
  await setup(admin)
  const told: unknown[] = []
  const stop = onEvent(({ channel, payload }) => { if (channel.includes(DT)) told.push([channel, payload]) })
  try {
    await tag(admin, 'urgent')
    expect(told).toEqual([[`list:${DT}`, { table: DT }], [`row:${DT}:t1`, { table: DT, row_id: 't1' }]])
    await admin.delete(`${tagPath}/urgent`)
    expect(told).toHaveLength(4)
  } finally { stop() }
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
