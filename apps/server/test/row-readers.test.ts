// What an app's action may do with who reads and who made a row of its Tables: ctx.documents.setReaders, isReader (#925)
// and handOver (#963), and which people it may name at all (ctx.people.enabled). Proved with Repairs, whose private
// report is read by the person who made it, by the repairs team, and by whoever is given the repair.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { enabledPeople } from '../src/people-directory'
import { callerDocuments } from '../src/runtime-actions'
import { expectRefused, makeTable, searchHits } from './fixtures'
import { REPAIRS } from './made-up-app'
import { test as pgTest } from './pg-test'
import { TEAM, Repairs } from './repairs-world'

const test = pgTest.extend(REPAIRS.pinning)
const REQUEST = 'repairs.request'
const DETAILS = 'It rings all night, code 4471'
const shares = async (w: Repairs) =>
  (await sql`select person from share where share_table = ${REQUEST} and share_name = ${w.repair.row_id} order by person`).map((r) => String(r.person))
const elsewhere = async (admin: TestClient) => {
  await makeTable(admin, { name: 'Example Elsewhere', columns: ['label'] })
  return String((await admin.post<{ row_id: string }>('/api/save_row', { table: 'Example Elsewhere', row: { label: 'x' } })).row_id)
}
async function world(admin: TestClient, createUser: ConstructorParameters<typeof Repairs>[1]) {
  const w = new Repairs(admin, createUser)
  await w.report('Freezer alarm', DETAILS)
  await w.person('Next')
  await w.person('Left')
  await sql`update person set enabled = false where row_id = ${w.ids.Left!}`
  return { w, docs: (name: string, tables = [REQUEST]) => callerDocuments('repairs', tables, w.ids[name]!).documents }
}

describe('a private row and its readers', () => {
  test('whoever is given it reads it, stops when it is given to someone else, and nobody else ever finds it', async ({ admin, createUser }) => {
    const { w } = await world(admin, createUser)
    await w.assign('Bala')
    expect((await w.open('Bala')).details).toBe(DETAILS)
    await w.assign('Next')
    expect((await w.open('Next')).details).toBe(DETAILS)
    expect((await w.open('Bala')).details).toBeUndefined()
    expect((await w.open('Anjali')).details).toBe(DETAILS)
    // Not through the app, the row, a list, its activity or the search.
    const colleague = w.people.Colleague!
    expect(JSON.stringify(await w.open('Colleague'))).not.toContain('4471')
    await expectRefused(colleague.get(`/api/table/${REQUEST}/${w.repair.row_id}`), 403)
    expect((await colleague.get<{ data: unknown[] }>(`/api/table/${REQUEST}?fields=["row_id","details"]&limit_page_length=500`)).data).toEqual([])
    expect([403, 404]).toContain((await colleague.fetch(`/api/activity/${REQUEST}/${w.repair.row_id}`)).status)
    expect(JSON.stringify(await searchHits(colleague, '4471'))).not.toContain(DETAILS)
  })

  test('setReaders is for rows of declared Tables the caller reads, keeps only enabled people, and leaves other shares', async ({ admin, createUser }) => {
    const { w, docs } = await world(admin, createUser)
    const id = w.repair.row_id
    // Someone who cannot read the row cannot name its readers.
    await expect(docs('Colleague').setReaders(REQUEST, id, [w.ids.Colleague!])).rejects.toMatchObject({ type: 'PermissionError' })
    // #1523: a declared Table the app does not own is judged by the caller's own access, not refused for its owner.
    const other = await elsewhere(admin)
    await expect(docs('Farida', ['Example Elsewhere']).setReaders('Example Elsewhere', other, [w.ids.Next!])).rejects.toMatchObject({ type: 'PermissionError' })
    await expect(docs('Farida').setReaders(REQUEST, id, [''])).rejects.toThrow(/Person IDs/)
    // A share a person gave is not the app's to take away, and makes its holder a reader too (#1661).
    await sql`insert into share (row_id, share_table, share_name, person, read, write) values ('shr-925', ${REQUEST}, ${id}, ${w.ids.Colleague!}, true, true)`
    await docs('Farida').setReaders(REQUEST, id, [w.ids.Next!, w.ids.Next!, w.ids.Left!, 'psn_nope'])
    expect(await shares(w)).toEqual([w.ids.Colleague!, w.ids.Next!].sort())
    const logged = () => sql`select operation from activity_log where operation like ${`row_readers_set ${REQUEST} ${id}%`}`
    expect((await logged())[0].operation).toMatch(/\+1 -0$/)
    expect(await docs('Next').isReader(REQUEST, id)).toBe(true)
    expect(await docs('Colleague').isReader(REQUEST, id)).toBe(true)
    expect(await docs('Anjali').isReader(REQUEST, id)).toBe(false)
    await docs('Farida').setReaders(REQUEST, id, [])
    expect(await shares(w)).toEqual([w.ids.Colleague!])
    // Setting the same readers again changes and records nothing.
    await docs('Farida').setReaders(REQUEST, id, [])
    expect(await logged()).toHaveLength(2)
  })

  test('isReader answers false once the row no longer reads for that person', async ({ admin, createUser }) => {
    const { w, docs } = await world(admin, createUser)
    await w.assign('Bala')
    expect(await docs('Bala').isReader(REQUEST, w.repair.row_id)).toBe(true)
    await sql`delete from repairs.request where row_id = ${w.repair.row_id}`
    expect(await docs('Bala').isReader(REQUEST, w.repair.row_id)).toBe(false)
  })
})

test('handOver is refused unless the caller is a System Manager', async ({ admin, createUser }) => {
  const { w, docs } = await world(admin, createUser)
  await w.person('Manager', ['System Manager', TEAM])
  const id = w.repair.row_id
  const creator = async () => (await sql`select created_by from repairs.request where row_id = ${id}`)[0].created_by
  await expect(docs('Farida').handOver(REQUEST, id, w.ids.Next!)).rejects.toMatchObject({ type: 'PermissionError' })
  expect(await creator()).toBe(w.ids.Anjali)
  const manager = () => docs('Manager', [REQUEST, 'Example Elsewhere'])
  await expect(manager().handOver(REQUEST, id, 'psn_nope')).rejects.toThrow(/enabled person/)
  // #1523: a declared Table the app does not own is handed over the same way.
  const other = await elsewhere(admin)
  await manager().handOver('Example Elsewhere', other, w.ids.Next!)
  expect(await admin.get(`/api/table/${encodeURIComponent('Example Elsewhere')}/${other}`)).toMatchObject({ created_by: w.ids.Next })
  await manager().handOver(REQUEST, id, w.ids.Next!)
  expect(await creator()).toBe(w.ids.Next)
  // The own-rows grant follows the row: its new holder reads it, and its first maker no longer does.
  expect(await w.people.Next!.get(`/api/table/${REQUEST}/${id}`)).toMatchObject({ details: DETAILS })
  await expectRefused(w.people.Anjali!.get(`/api/table/${REQUEST}/${id}`), 403)
})

test('people.enabled answers enabled people only', async ({ admin, createUser }) => {
  const { w } = await world(admin, createUser)
  const { Next, Left, Colleague } = w.ids as Record<string, string>
  expect(await enabledPeople([Next, Left, 'psn_nope', 'Administrator'], 'Administrator')).toEqual([Next])
  expect(await enabledPeople([], 'Administrator')).toEqual([])
  // #1771: the same for someone who may not read Person.
  expect(await enabledPeople([Next, Left], Colleague)).toEqual([Next])
})

test("an app's own rules hold for everyone, the Administrator too: no save, rename or delete goes round its actions", async ({ admin, createUser }) => {
  const { w } = await world(admin, createUser)
  await w.assign('Bala')
  const id = w.repair.row_id
  const [event] = await sql`select row_id, updated_at from repairs.event where repair = ${id}`
  for (const client of [w.people.Anjali!, w.people.Farida!, admin]) {
    await expectRefused(client.post('/api/save_row', { table: 'repairs.repair', row: { ...w.repair, repair_state: 'Done' } }), 417)
    await expectRefused(client.post('/api/save_row', { table: 'repairs.event', row: { repair: id, happened: 'Done', by: w.ids.Bala, at: '2026-11-03T09:00:00Z' } }), 417)
  }
  await expectRefused(admin.post(`/api/table/repairs.repair/${id}:rename`, { new_name: 'hijacked' }), 417)
  await expectRefused(admin.delete(`/api/table/repairs.event/${event.row_id}?updated_at=${encodeURIComponent(new Date(event.updated_at).toISOString())}`), 417)
  expect((await w.open('Anjali')).repair).toMatchObject({ row_id: id, repair_state: 'New' })
})
