import { expect } from 'vitest'
import { test } from './pg-test'
import { scenarioFor } from './scenario'
import { sql } from '../src/db'
import { activity, conversationWorld, one, ORDER, say, toldOf } from './conversation-world'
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
  await step('the change names Ravi and Dev, and neither name is a link', () => expect(read).toEqual([{ can_open: false, name: 'Ravi Nair' }, { can_open: false, name: 'Dev Pillai' }]))
  await step('for a System Manager both names are links', async () =>
    expect(await names(admin)).toMatchObject([{ can_open: true, name: 'Ravi Nair' }, { can_open: true, name: 'Dev Pillai' }]))
})

interface Offered { row_id: string; label: string; mention: string; sharing: number }
const offeredTo = async (who: TestClient, record: World['racks'], q: string) => (await who.get<{ people: Offered[] }>(
  `/api/conversation/${encodeURIComponent(ORDER)}/${record.row_id}/people?for=mention&q=${q}`)).people

scenario('Choose one of two people with the same name', async ({ admin, createUser }, step) => {
  let w!: World, other!: TestClient, words!: string
  await step('two people called "Dev Pillai"', async () => {
    w = await conversationWorld(admin, createUser)
    other = await createUser({ email: 'dev-2-1654@example.test', fullName: 'Dev  Pillai', roles: ['Conv Commenter', 'Conv Reader'] })
  })
  await step('Asha, who may not read people\'s records, writing a comment on the order "Racks"', async () => {
    expect((await w.asha.fetch(`/api/table/Person/${other.user}`)).ok).toBe(false)
  })
  await step('she chooses one of them from the people offered after an @', async () => {
    const chosen = (await offeredTo(w.asha, w.racks, 'dev')).find((p) => p.row_id === other.user)!
    words = `Over to you @${chosen.mention} please`
    await say(w.asha, w.racks, words)
  })
  await step('that person is notified and the other is not', async () => {
    expect(await toldOf(other)).toEqual(['Asha Rao mentioned you in a comment on a record'])
    expect(await toldOf(w.dev)).toEqual([])
  })
  await step('the comment reads "@Dev Pillai"', async () => {
    const { mentions } = (await one(w.asha, w.racks, words)) as unknown as { mentions: { text: string; name: string }[] }
    expect(mentions).toEqual([{ text: '@[Dev  Pillai (dev-2-1654@example.test)]', row_id: other.user, name: 'Dev  Pillai', can_open: false }])
  })
})

test('the @ list gives what to write for each person, and how many share a name', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const find = (q: string) => offeredTo(admin, w.racks, q)
  expect(await find('ravi')).toEqual([{ row_id: w.ravi.user, label: 'Ravi Nair · ravi-1654@example.test', mention: '[Ravi Nair]', sharing: 1 }])
  // Somebody's namesake is told apart by their email address; one without an address can't be, and the box says so.
  const other = await createUser({ email: 'dev-2-1654@example.test', fullName: 'Dev  Pillai', roles: [] })
  await sql`update person set email = null where row_id = ${other.user!}`
  expect((await find('dev')).map((p) => [p.mention, p.sharing])).toEqual([['[Dev Pillai (dev-1654@example.test)]', 1], ['[Dev  Pillai]', 2]])
  // Nobody is offered by an address alone: a mention names a person.
  await sql`update person set full_name = null, email = 'dev-3-1654@example.test' where row_id = ${other.user!}`
  expect((await find('dev')).map((p) => p.row_id)).toEqual([w.dev.user])
  // Someone who left is not offered.
  await sql`update person set enabled = false where row_id = ${w.dev.user!}`
  expect(await find('dev')).toEqual([])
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

test('an @ by name says whom it names to every reader; one by username only to a reader who may open them', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const words = 'For @ravi-1654, @[Dev Pillai] and @ghost. Not a@ravi-1654'
  await say(w.asha, w.racks, words)
  expect(await one(w.asha, w.racks, words)).toMatchObject({ mentions: [
    { text: '@[Dev Pillai]', row_id: w.dev.user, name: 'Dev Pillai', can_open: false }] })
  expect(await one(admin, w.racks, words)).toMatchObject({ mentions: [
    { text: '@ravi-1654', row_id: w.ravi.user, name: 'Ravi Nair', can_open: true }, { text: '@[Dev Pillai]', row_id: w.dev.user, name: 'Dev Pillai', can_open: true }] })
})
