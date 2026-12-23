import { expect } from 'vitest'
import { test } from './pg-test'
import { scenarioFor } from './scenario'
import { sql } from '../src/db'
import { activity, conversationWorld, one, ORDER, say } from './conversation-world'
import type { TestClient } from 'feather-testing-postgres'

// #1654: who the people in a record's history, and in the @ list, are to this reader.
const scenario = scenarioFor(test, 'comments-and-history')
type World = Awaited<ReturnType<typeof conversationWorld>>

scenario('A change that names a person', async ({ admin, createUser }, step) => {
  let w!: World
  const names = async (who: TestClient) => {
    const { people, versions } = await activity(who, w.racks)
    const [, from, to] = versions.at(-1)!.data.changed.find(([, , value]) => value === w.dev.user)!
    return [from, to].map((id) => people[String(id)])
  }
  await step('the order "Racks" changed from Ravi to Dev', async () => {
    w = await conversationWorld(admin, createUser)
    for (const person of [w.ravi, w.dev]) {
      const row = await admin.get<Record<string, unknown>>(`/api/table/${encodeURIComponent(ORDER)}/${w.racks.row_id}`)
      await admin.post('/api/save_row', { table: ORDER, row: { row_id: row.row_id, updated_at: row.updated_at, title: person.user } })
    }
  })
  let read!: Awaited<ReturnType<typeof names>>
  await step("Asha, who may not open people's records, reads its history", async () => { read = await names(w.asha) })
  await step('the change names neither Ravi nor Dev', () => expect(read).toEqual([{ can_open: false, name: 'Someone' }, { can_open: false, name: 'Someone' }]))
  await step('a System Manager reads both names', async () =>
    expect(await names(admin)).toMatchObject([{ can_open: true, name: 'Ravi Nair' }, { can_open: true, name: 'Dev Pillai' }]))
})

test('the @ list gives what to write for each person, and how many share a name', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await createUser({ email: 'dev-2-1654@example.test', fullName: 'Dev  Pillai', roles: [] })
  const find = async (q: string) => (await admin.get<{ people: { label: string; mention: string; sharing: number }[] }>(
    `/api/conversation/${encodeURIComponent(ORDER)}/${w.racks.row_id}/people?for=mention&q=${q}`)).people
  expect(await find('ravi')).toMatchObject([{ mention: 'ravi-1654', sharing: 1 }])
  expect((await find('dev')).map((p) => p.sharing)).toEqual([2, 2])
  // Someone who left is not offered: a mention of their name would reach their namesake.
  await sql`update person set enabled = false where row_id = ${w.dev.user!}`
  expect((await find('dev')).map((p) => p.sharing)).toEqual([1])
})

test("a hidden column's change says the record was edited, not what it held", async ({ admin, createUser }) => {
  const { racks } = await conversationWorld(admin, createUser)
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, column_name: 'title', property: 'hidden', value: 'true' } })
  const row = await admin.get<Record<string, unknown>>(`/api/table/${encodeURIComponent(ORDER)}/${racks.row_id}`)
  await admin.post('/api/save_row', { table: ORDER, row: { row_id: row.row_id, updated_at: row.updated_at, title: 'Kept inside' } })
  const answer = await activity(admin, racks)
  expect(answer.versions).toHaveLength(1)
  expect(JSON.stringify(answer)).not.toContain('Kept inside')
})

test('an @ says whom it names only to a reader who may open them', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const words = 'For @ravi-1654, @[Dev Pillai] and @ghost. Not a@ravi-1654'
  await say(w.asha, w.racks, words)
  expect(await one(w.asha, w.racks, words)).toMatchObject({ mentions: [] })
  expect(await one(admin, w.racks, words)).toMatchObject({ mentions: [
    { text: '@ravi-1654', row_id: w.ravi.user, name: 'Ravi Nair' }, { text: '@[Dev Pillai]', row_id: w.dev.user, name: 'Dev Pillai' }] })
})
