import { describe, expect, vi } from 'vitest'
import { test } from './pg-test'
import { committedTest } from './pg-test-shared'
import type { TestClient } from 'feather-testing-postgres'
import { onEvent } from '../src/realtime'
import { sql } from '../src/db'
import { tableRelation } from '../src/table-engine'
import { dropTagsOfGoneRows } from '../migrations/0231_tag'
import { createUserWithRole, expectRefused, grantRole } from './fixtures'

// UI-017, #1656: a row's tags. Grouped by the question asked of the server, so that each promise has one place. That
// another row's spelling is kept, that a private row's tag is never offered, and that nothing is taken where tags are
// switched off, and that a rename follows, are scenarios of the spec: scenarios/assignments-tags-and-rules.test.ts.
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
const inUse = async (user: TestClient, table = DT, asked = '') => {
  const { tags, ...rest } = await user.get<{ more?: true; tags: { row_id: string; tag: string; note?: string; former?: string[]; count: number }[] }>(`/api/tags/${encodeURIComponent(table)}${asked}`)
  return { ...rest, tags: tags.map(({ row_id: _, ...shown }) => shown) }
}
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

interface TagRow { row_id: string; tag: string; ref_table: string; updated_at: string }
/** The tag's own record, on this Table unless another is named, as the Tags page opens it. */
async function record(as: TestClient, word: string, table = DT) {
  const { data } = await as.get<{ data: TagRow[] }>(`/api/table/Tag?filters=${encodeURIComponent(JSON.stringify([['tag', '=', word], ['ref_table', '=', table]]))}&fields=${encodeURIComponent('["row_id","tag","ref_table","updated_at"]')}`)
  return data[0]!
}
const change = async (as: TestClient, word: string, to: Partial<TagRow & { note: string }>) => {
  const { row_id, updated_at } = await record(as, word)
  return as.post('/api/save_row', { table: 'Tag', row: { row_id, updated_at, ...to } })
}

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

  test('the word the tag has now, whether an old word was typed or it was picked by its id', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'urgent')
    await change(admin, 'urgent', { tag: 'very urgent' })
    const { row_id } = await record(admin, 'very urgent')
    await tag(admin, 'urgent')
    await admin.delete(`${tagPath}/urgent`)
    await tag(admin, 'Urgent')
    await admin.delete(`${tagPath}/very urgent`)
    await admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'urgent', tag_id: row_id })
    expect(await told(admin)).toEqual(['added urgent', 'removed very urgent', 'added very urgent', 'removed very urgent', 'added very urgent'])
  })

  test('it does not hold back the deletion of the row as if it had never been, and a later row of that id has neither its tags nor their history', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t2: ['urgent'] })
    await tag(admin, 'urgent')
    await tag(admin, 'finance')
    await admin.delete(`${tagPath}/urgent`)
    // #1966: a plain Delete keeps the row and its id; a later row of the id follows one taken back as if it had never been.
    await admin.delete(`/api/table/${encodeURIComponent(DT)}/t1?as_if_never=1`)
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

  test('more tags than are sent at once: the answer says so, and a word finds one left out, only on rows the person may read', async ({ admin, createUser }) => {
    await setup(admin)
    await tagged(admin, { t2: ['rare secret'], t3: ['rare 2998'] })
    const reader = await createUserWithRole(admin, createUser, { table: DT, role: 'Tag Own Reader', can_read: true, own_rows_only: true })
    await sql`insert into tag (row_id, ref_table, tag, tag_key) select 'a' || n, ${DT}, 'a ' || n, 'a' || n from generate_series(1, 500) n`
    await sql`insert into tag_link (ref_table, ref_name, tag_id) select ${DT}, 't1', 'a' || n from generate_series(1, 500) n`
    await sql`update ${sql(await tableRelation(DT))} set created_by = ${reader.user!} where row_id in ('t1', 't3')`
    const first = await inUse(reader)
    expect(first).toMatchObject({ more: true })
    expect(first.tags).toHaveLength(500)
    const find = (word: string) => inUse(reader, DT, `?find=${encodeURIComponent(word)}`)
    // Any spelling, and a part of it.
    for (const word of ['Rare-2998', '2998', 'rare']) expect(await find(word)).toEqual({ tags: [{ tag: 'rare 2998', count: 1 }] })
    // The word itself comes first, however many have it inside.
    expect((await find('a 5')).tags[0]).toEqual({ tag: 'a 5', count: 1 })
  })

  test('typing the word of a tag that is only on rows the person may not read joins them to it', async ({ admin, createUser }) => {
    await setup(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Tag Own Reader' } })
    await grantRole(admin, { table: DT, role: 'Tag Own Reader', can_read: true, can_create: true, own_rows_only: true })
    await tag(admin, 'Resignation')
    const user = await createUser({ roles: ['Tag Own Reader'] })
    await user.post(`/api/table/${encodeURIComponent(DT)}`, { row_id: 't2', title: 'x' })
    expect(await inUse(user)).toEqual({ tags: [] })
    // One tag, renamed once, can't have a spelling of their own: they are told how it is spelled, and still only of their row.
    expect(await tag(user, 'resignation', 't2')).toEqual({ tag: 'Resignation' })
    expect(await inUse(user)).toEqual({ tags: [{ tag: 'Resignation', count: 1 }] })
  })

  test('a note is given with the tag, and a retired tag is offered no more but stays on its rows', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent', 'old'] })
    await change(admin, 'urgent', { note: 'Must be done today' })
    await admin.post(`/api/table/Tag/${(await record(admin, 'old')).row_id}:retire`, { reason: 'Nobody uses it' })
    expect(await inUse(admin)).toEqual({ tags: [{ tag: 'urgent', note: 'Must be done today', count: 1 }] })
    expect(await admin.get(tagPath)).toEqual({ tags: ['old', 'urgent'] })
  })

  test('someone who may not read the Table is refused', async ({ admin, createUser }) => {
    await setup(admin)
    await expectRefused(inUse(await createUser({ roles: [] })), 403)
  })

  test('a tag itself takes no tags', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'urgent')
    const { row_id } = await record(admin, 'urgent')
    expect(await admin.get(`/api/table/Tag/${row_id}:capabilities`)).toMatchObject({ tag: false })
    await expectRefused(admin.post('/api/tags', { table: 'Tag', row_id, tag: 'x' }), 417, 'takes no tags')
  })

  test('a settings Table takes no tags and has none in use', async ({ admin }) => {
    expect(await inUse(admin, 'System Settings')).toEqual({ tags: [] })
    expect(await admin.get('/api/table/System%20Settings/System%20Settings:capabilities')).toMatchObject({ tag: false })
  })
})

// #1867. Two tags at once, and what someone who may not read a row learns, are scenarios of the spec.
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
    expect(ids(await list(admin, [['row_id', 'tagged', ['urgent']]]))).toEqual(['t1', 't2'])
    expect(ids(await list(admin, [['row_id', 'tagged', ['urgent']], ['row_id', '!=', 't1']]))).toEqual(['t2'])
    expect(ids(await list(admin, [['row_id', 'tagged', ['elsewhere']]]))).toEqual([])
    await admin.delete(`${tagPath}/urgent`)
    expect(ids(await list(admin, [['row_id', 'tagged', ['urgent']]]))).toEqual(['t2'])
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

  /** The Tags list of Quick Filter: each tag and its number. */
  const counted = async (as: TestClient, filters: unknown[], pick: string[] = [], more = '', table = DT) => {
    const lists = [{ path: [{ tags: true }], ...(pick.length ? { pick: ['row_id', 'tagged', pick] } : {}) }]
    const answer = await as.get<{ lists: { values: { value: string; count: number }[] }[] }>(`${at(table)}:narrow?${query(filters, more)}&lists=${encodeURIComponent(JSON.stringify(lists))}`)
    return Object.fromEntries(answer.lists[0]!.values.map((v) => [v.value, v.count]))
  }

  test('Quick Filter counts every tag of this Table\'s rows, whatever tags are picked; one the other filters rule out at 0, and retired rows only where the list shows them', async ({ admin }) => {
    await setup(admin)
    await otherTable(admin, 'elsewhere')
    expect(await counted(admin, [])).toEqual({})
    await tagged(admin, { t1: ['urgent', 'visit'], t2: ['urgent', 'gone'], t3: ['visit', 'later'] })
    await admin.post(`${at()}/t2:retire`, { reason: 'Done with' })
    expect(await counted(admin, [], ['urgent'])).toEqual({ urgent: 1, visit: 2, later: 1 })
    expect(await counted(admin, [], [], '&with_retired=true')).toEqual({ urgent: 2, visit: 2, gone: 1, later: 1 })
    // Another list's pick rules out, and the list itself says what it holds.
    const lists = [{ path: [{ tags: true }] }, { path: [], pick: ['row_id', 'in', ['t3']] }]
    const { lists: [tags] } = await admin.get<{ lists: { values: unknown[] }[] }>(`${at()}:narrow?lists=${encodeURIComponent(JSON.stringify(lists))}`)
    expect(tags!.values).toEqual([{ value: 'later', count: 1 }, { value: 'visit', count: 1 }, { value: 'urgent', count: 0 }])
  })

  test('a view\'s list has its rows\' tags, finds by them, and counts no others', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: ['urgent', 'later'] })
    await admin.post('/api/table_def', { name: 'Tag Srv View', kind: 'view', view_of: DT, view_filters: [['row_id', '=', 't1']] })
    expect(await list(admin, [['row_id', 'tagged', ['urgent']]], '&with_tags=true', 'Tag Srv View')).toMatchObject({ total: 1, tags: { t1: ['urgent'] } })
    expect(await counted(admin, [], [], '', 'Tag Srv View')).toEqual({ urgent: 1 })
  })

  test('a retired tag still finds the rows that carry it, and is counted with them', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: [] })
    const { row_id } = await record(admin, 'urgent')
    await admin.post(`/api/table/Tag/${row_id}:retire`, { reason: 'Not used' })
    expect(ids(await list(admin, [['row_id', 'tagged', ['urgent']]]))).toEqual(['t1'])
    expect(await counted(admin, [])).toEqual({ urgent: 1 })
  })

  test('a renamed tag\'s word is told also where the other filters leave no row, and one spelled another way as it is spelled', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent', 'Follow up'], t2: [] })
    await change(admin, 'urgent', { tag: 'today' })
    expect(await list(admin, [['row_id', 'tagged', ['urgent', 'follow-up']], ['row_id', '=', 't2']], '&with_tags=true'))
      .toMatchObject({ total: 0, tag_words: { urgent: 'today', 'follow-up': 'Follow up' } })
  })

  test('a tag filter on another column, or with no tag, is refused', async ({ admin }) => {
    await setup(admin)
    for (const filter of [['title', 'tagged', ['urgent']], ['row_id', 'tagged', [' ']], ['row_id', 'tagged', []], ['row_id', 'tagged', 'urgent']])
      await expectRefused(list(admin, [filter]), 417, 'A tag filter')
  })
})

// #1672, #1867: who hears a list's event that names no row is checked in realtime.test.ts.
test('a rename is told once to the Table\'s lists, and to each of its rows\' pages', async ({ admin }) => {
  await setup(admin)
  await tagged(admin, { t1: ['urgent'], t2: ['urgent'] })
  const told: string[] = []
  const stop = onEvent(({ channel }) => { if (channel.includes(DT)) told.push(channel) })
  try { await change(admin, 'urgent', { tag: 'today' }) } finally { stop() }
  expect(told.sort()).toEqual([`list:${DT}`, `row:${DT}:t1`, `row:${DT}:t2`])
})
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

// #1656. That a rename shows on every record of the Table, and not on another Table's, is a scenario of the spec.
describe('Changing a tag itself', () => {
  const KEEPER = 'Tag Keeper'
  const PEOPLE: [who: string, may: boolean, arrange: (admin: TestClient) => Promise<unknown>][] = [
    ['someone who may tag and change the rows', false, async () => {}],
    ['someone given the right to change tags', true, (admin) => grantRole(admin, { table: 'Tag', role: KEEPER, can_read: true, can_write: true })],
  ]
  test.for(PEOPLE)('%s: %s', async ([, may, arrange], { admin, createUser }) => {
    await setup(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: KEEPER } })
    await grantRole(admin, { table: DT, role: KEEPER, can_read: true, can_write: true })
    await arrange(admin)
    const person = await createUser({ roles: [KEEPER] })
    await tag(person, 'urgent')
    const { row_id, updated_at } = await record(admin, 'urgent')
    if (!may) await expectRefused(person.get('/api/table/Tag'), 403)
    const asked = person.post('/api/save_row', { table: 'Tag', row: { row_id, updated_at, tag: 'very urgent' } })
    if (may) await asked
    else await expectRefused(asked, 403)
    expect(await admin.get(tagPath)).toEqual({ tags: [may ? 'very urgent' : 'urgent'] })
  })

  test('its history says who changed the word, and from what', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'urgent')
    await change(admin, 'urgent', { tag: 'very urgent' })
    const [last] = await sql`select created_by, data->'changed' as changed from version
      where ref_table = 'Tag' and ref_name = ${(await record(admin, 'very urgent')).row_id} and data->'changed' is not null order by created_at desc limit 1`
    expect(last).toMatchObject({ created_by: 'Administrator', changed: expect.arrayContaining([['tag', 'urgent', 'very urgent']]) })
  })

  test('only its capitals or spaces may change, and it can be renamed back', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'followup')
    for (const word of ['Follow up', 'chase', 'followup']) {
      await change(admin, (await admin.get<{ tags: string[] }>(tagPath)).tags[0]!, { tag: word })
      expect(await admin.get(tagPath)).toEqual({ tags: [word] })
    }
  })

  test('taking one off answers with the tag itself, by which it is put back whatever it is called by then', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: ['soon'] })
    const { row_id } = await record(admin, 'urgent')
    expect(await admin.delete(`${tagPath}/urgent`)).toEqual({ ok: true, row_id })
    await change(admin, 'urgent', { tag: 'today' })
    // Its old word is another's by now.
    await change(admin, 'soon', { tag: 'urgent' })
    expect(await admin.post('/api/tags', { table: DT, row_id: 't1', tag: 'urgent', tag_id: row_id })).toEqual({ tag: 'today' })
    expect(await admin.get(tagPath)).toEqual({ tags: ['today'] })
  })

  test('its old word, typed or taken off, is still that tag, and is told with it to whoever is offered it', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['Urgent'], t2: [] })
    await change(admin, 'Urgent', { tag: 'very urgent' })
    await change(admin, 'very urgent', { tag: 'today' })
    for (const word of ['urgent', 'Very-urgent']) {
      expect(await tag(admin, word, 't2')).toEqual({ tag: 'today' })
      await admin.delete(`/api/tags/${encodeURIComponent(DT)}/t2/${word}`)
      expect(await admin.get(`/api/tags/${encodeURIComponent(DT)}/t2`)).toEqual({ tags: [] })
    }
    expect(await inUse(admin)).toEqual({ tags: [{ tag: 'today', former: ['urgent', 'veryurgent'], count: 1 }] })
  })

  test('renamed back, it goes by both words still', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'urgent')
    await change(admin, 'urgent', { tag: 'very urgent' })
    await change(admin, 'very urgent', { tag: 'urgent' })
    expect(await tag(admin, 'very urgent')).toEqual({ tag: 'urgent' })
    expect(await inUse(admin)).toEqual({ tags: [{ tag: 'urgent', former: ['veryurgent'], count: 1 }] })
  })

  test('an old word given to another tag, by a rename or a new one, is that one\'s from then on', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent', 'soon'], t2: [] })
    await otherTable(admin, 'urgent')
    const { row_id, updated_at } = await record(admin, 'urgent', 'Tag Srv Other')
    await admin.post('/api/save_row', { table: 'Tag', row: { row_id, updated_at, tag: 'chase' } })
    await change(admin, 'urgent', { tag: 'very urgent' })
    await change(admin, 'soon', { tag: 'urgent' })
    const soon = await record(admin, 'urgent')
    await tag(admin, 'urgent', 't2')
    expect(await sql`select tag_id from tag_link where ref_table = ${DT} and ref_name = 't2'`).toEqual([{ tag_id: soon.row_id }])
    // "soon" is free on the Tags page too.
    await admin.post('/api/save_row', { table: 'Tag', row: { tag: 'soon', ref_table: DT } })
    expect(await tag(admin, 'soon', 't2')).toEqual({ tag: 'soon' })
    expect((await inUse(admin)).tags.map((t) => [t.tag, t.former])).toEqual([['urgent', undefined], ['soon', undefined], ['very urgent', undefined]])
    // Nothing changed for the other Table.
    expect(await inUse(admin, 'Tag Srv Other')).toEqual({ tags: [{ tag: 'chase', former: ['urgent'], count: 1 }] })
  })

  test('its old words are never offered to someone who may read none of its rows', async ({ admin, createUser }) => {
    await setup(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Tag Own Reader' } })
    await grantRole(admin, { table: DT, role: 'Tag Own Reader', can_read: true, can_create: true, own_rows_only: true })
    await tag(admin, 'resignation')
    await change(admin, 'resignation', { tag: 'leaving' })
    const user = await createUser({ roles: ['Tag Own Reader'] })
    await user.post(`/api/table/${encodeURIComponent(DT)}`, { row_id: 't2', title: 'x' })
    expect(await inUse(user)).toEqual({ tags: [] })
  })

  test('a word its Table has already, one that no tag may be, and another Table are refused', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent', 'very urgent'] })
    await otherTable(admin, 'chase')
    await expectRefused(change(admin, 'urgent', { tag: 'Very-Urgent' }), 417, 'already has the tag "very urgent"')
    await expectRefused(change(admin, 'urgent', { tag: '..' }), 417, 'A tag cannot be')
    await expectRefused(change(admin, 'urgent', { ref_table: 'Tag Srv Other' }), 417, 'stays with its Table')
    // The other Table's word is free here.
    await change(admin, 'urgent', { tag: 'chase' })
  })

  test('one that is on a record is not deleted, and says on how many; one on none is', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: ['urgent'] })
    const { row_id } = await record(admin, 'urgent')
    await expectRefused(admin.delete(`/api/table/Tag/${row_id}`), 417, '"urgent" is on 2 records')
    for (const row of ['t1', 't2']) await admin.delete(`/api/tags/${encodeURIComponent(DT)}/${row}/urgent`)
    await admin.delete(`/api/table/Tag/${row_id}`)
    expect(await record(admin, 'urgent')).toBeUndefined()
  })

  test('one picked from a list read before the rename is still that tag', async ({ admin }) => {
    await setup(admin)
    await tagged(admin, { t1: ['urgent'], t2: [] })
    const { row_id } = await record(admin, 'urgent')
    await change(admin, 'urgent', { tag: 'very urgent' })
    expect(await admin.post('/api/tags', { table: DT, row_id: 't2', tag: 'urgent', tag_id: row_id })).toEqual({ tag: 'very urgent' })
    // Another Table's tag is not taken by its id.
    await otherTable(admin, 'chase')
    const { row_id: other } = await record(admin, 'chase', 'Tag Srv Other')
    await admin.post('/api/tags', { table: DT, row_id: 't2', tag: 'mine', tag_id: other })
    expect(await admin.get(`/api/tags/${encodeURIComponent(DT)}/t2`)).toEqual({ tags: ['mine', 'very urgent'] })
  })

  // #1966: a plain Delete keeps the row, its id and its tags; this is a row taken back as if it had never been.
  test('a row deleted as if never holds its tags no more, and neither does a later row of its id', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'urgent')
    const row = () => admin.delete(`/api/table/${encodeURIComponent(DT)}/t1?as_if_never=1`)
    await row()
    await admin.post(`/api/table/${encodeURIComponent(DT)}`, { row_id: 't1', title: 'x' })
    expect(await admin.get(tagPath)).toEqual({ tags: [] })
    await admin.delete(`/api/table/Tag/${(await record(admin, 'urgent')).row_id}`)
  })

  // The migration's own step, for links left by rows deleted before (0231).
  test('links left by rows that are gone go, and those of a row that is there, or an outside source\'s, stay', async ({ admin }) => {
    await setup(admin)
    await admin.post('/api/install_app', { manifest: { name: 'tagshelf', tables: [{ name: 'tagshelf.item', id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] }] } })
    await admin.post('/api/save_row', { table: 'tagshelf.item', row: { row_id: 'here', title: 'x' } })
    await otherTable(admin, 'chase')
    await sql`update table_def set data_source = 'outside' where name = 'Tag Srv Other'`
    await tag(admin, 'urgent')
    const { row_id } = await record(admin, 'urgent')
    for (const [table, row] of [[DT, 'gone'], ['tagshelf.item', 'here'], ['tagshelf.item', 'gone'], ['Table', DT], ['Table', 'gone'], ['Tag Srv Other', 'any']])
      await sql`insert into tag_link ${sql({ ref_table: table!, ref_name: row!, tag_id: row_id })}`
    await dropTagsOfGoneRows()
    expect((await sql`select ref_table, ref_name from tag_link where tag_id = ${row_id}`).map((l) => `${l.ref_table} ${l.ref_name}`).sort())
      .toEqual([`Table ${DT}`, `${DT} t1`, 'Tag Srv Other any', 'tagshelf.item here'])
  })

  // Committed: in the sandbox one request waits for the other. The first is held open until the second waits on it.
  committedTest('a new word two people add at the same moment is one tag', async ({ admin }) => {
    await setup(admin)
    let second!: Promise<unknown>
    await sql.begin(async (first) => {
      await first`insert into featherbase.tag (row_id, ref_table, tag, tag_key) values ('first', ${DT}, 'Night shift', 'nightshift')`
      second = tag(admin, 'night-shift')
      second.catch(() => {})
      await vi.waitFor(async () => expect((await sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock' and query ilike '%insert into%tag%'`).length).toBe(1), 5000)
    })
    expect(await second).toEqual({ tag: 'Night shift' })
  })

  test('an uninstalled app takes the tags of its Tables along', async ({ admin }) => {
    const manifest = { name: 'tagshelf', tables: [{ name: 'Tag Shelf', id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] }] }
    await admin.post('/api/install_app', { manifest })
    await admin.post('/api/save_row', { table: 'Tag Shelf', row: { row_id: 's1', title: 'x' } })
    await admin.post('/api/tags', { table: 'Tag Shelf', row_id: 's1', tag: 'low' })
    await admin.post('/api/uninstall_app', { name: 'tagshelf' })
    expect(await sql`select 1 from tag where ref_table = 'Tag Shelf'`).toEqual([])
  })

  test('a deleted Table takes its tags along, and another keeps its own', async ({ admin }) => {
    await setup(admin)
    await tag(admin, 'urgent')
    await otherTable(admin, 'urgent')
    await admin.delete(`/api/table_def/${encodeURIComponent(DT)}`)
    expect(await sql`select t.ref_table from tag_link l join tag t on t.row_id = l.tag_id where t.tag = 'urgent'`).toEqual([{ ref_table: 'Tag Srv Other' }])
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
