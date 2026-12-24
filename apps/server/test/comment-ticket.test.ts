// #1654: a comment that turned out to be real work becomes a ticket, through Tickets' own action.
import { expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { discoverPackages } from '../src/runtime-packages'
import { READER, collected, conversationWorld, one, say } from './conversation-world'
import { grantRole } from './fixtures'
import { test as pgTest } from './pg-test'
import { scenarioFor } from './scenario'
import { pinned, pinning, TICKETS_DIRECTORY } from './tickets-world'

const test = pgTest.extend<{ admin: TestClient; createUser: CreateUserFn }>(pinning)
const scenario = scenarioFor(test, 'comments-and-history')
type World = Awaited<ReturnType<typeof conversationWorld>>
type Shown = { may: string[]; became?: { row_id: string; name: string; status: string }[] }
const WORDS = 'The light is out. It needs an electrician.'
const shown = async (w: World, who: TestClient, words = WORDS) => (await one(who, w.lakeside, words)) as unknown as Shown

scenario('A comment is real work', async ({ admin, createUser }, step) => {
  let w!: World, comment!: string, ticket!: string
  await step(`Tickets is installed, and Asha commented "${WORDS}" on the store "Lakeside"`, async () => {
    await discoverPackages([TICKETS_DIRECTORY])
    await admin.post('/api/install_app', { name: 'tickets' })
    w = await conversationWorld(admin, createUser)
    comment = await say(w.asha, w.lakeside, WORDS)
  })
  await step('Ravi makes the ticket "The light is out" from the comment', async () => {
    expect((await shown(w, w.ravi)).may).toContain('make_ticket')
    const make = () => w.ravi.post<{ row_id: string }>(`/api/comments/${comment}/ticket`, { title: 'The light is out' })
    ticket = (await make()).row_id
    // Pressed twice, it is still one ticket.
    expect((await make()).row_id).toBe(ticket)
  })
  await step(`the ticket is Ravi's, asks for "${WORDS}", and links back to the comment`, async () => {
    const [made] = await sql`select t.owner, r.original, r.details_json from tickets.ticket t join tickets.request r on r.row_id = t.row_id where t.row_id = ${ticket}`
    expect(made).toMatchObject({ owner: w.ravi.user, original: WORDS })
    expect(JSON.parse(String(made!.details_json)).open.href).toMatch(new RegExp(`/${w.lakeside.row_id}#comment-${comment}$`))
  })
  await step('the comment shows the ticket "The light is out", as New, to Asha', async () => {
    expect((await shown(w, w.asha)).became).toEqual([{ table: 'tickets.ticket', row_id: ticket, name: 'The light is out', status: 'New' }])
  })
})

scenario("Tickets isn't installed", async ({ admin, createUser }, step) => {
  let w!: World, comment!: string
  await step('Tickets is not installed, and Asha commented "The light is out" on the store "Lakeside"', async () => {
    w = await conversationWorld(admin, createUser)
    comment = await say(w.asha, w.lakeside, 'The light is out')
  })
  let read!: Shown
  await step('Ravi reads the comment', async () => { read = await shown(w, w.ravi, 'The light is out') })
  await step('Ravi is not offered to make a ticket, and asking for one anyway is refused', async () => {
    expect(read.may).not.toContain('make_ticket')
    await expect(w.ravi.post(`/api/comments/${comment}/ticket`, { title: 'The light is out' })).rejects.toThrow("You can't make a ticket here")
  })
})

test('a comment on a record someone cannot open makes no ticket for them', async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const comment = await say(w.asha, w.lakeside, WORDS)
  await expect(w.meena.post(`/api/comments/${comment}/ticket`, { title: 'The light is out' })).rejects.toThrow()
  expect(await sql`select 1 from tickets.ticket`).toHaveLength(0)
})

test("from a package's own record, the ticket links back to the package's page", async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const first = (await w.ravi.post<{ row_id: string }>(`/api/comments/${await say(w.asha, w.lakeside, WORDS)}/ticket`, { title: 'The light is out' })).row_id
  const comment = await say(w.ravi, { table: 'tickets.ticket', row_id: first }, 'The fan is out too')
  const second = (await w.ravi.post<{ row_id: string }>(`/api/comments/${comment}/ticket`, { title: 'The fan is out' })).row_id
  const [made] = await sql`select details_json from tickets.request where row_id = ${second}`
  expect(JSON.parse(String(made!.details_json)).open.href).toBe(`/tickets/?ticket=${first}#comment-${comment}`)
})

pgTest("from another package's page, which names only its own version, a comment that became a ticket is still read, with its ticket", async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const comment = await say(w.asha, w.lakeside, WORDS)
  await pinned(w.ravi).post(`/api/comments/${comment}/ticket`, { title: 'The light is out' })
  expect((await shown(w, w.asha)).became).toEqual([expect.objectContaining({ name: 'The light is out', status: 'New' })])
})

test('someone who may raise tickets but not comment makes none from a comment', async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  await grantRole(admin, { role: 'Conv Looker', table: 'Comment', can_read: true })
  const looker = await createUser({ email: 'leela-1654@example.test', fullName: 'Leela Das', roles: ['Conv Looker', READER] })
  const comment = await say(w.asha, w.lakeside, WORDS)
  expect((await shown(w, looker)).may).not.toContain('make_ticket')
  await expect(looker.post(`/api/comments/${comment}/ticket`, { title: 'The light is out' })).rejects.toThrow("You can't make a ticket here")
  expect(await sql`select 1 from tickets.ticket`).toHaveLength(0)
})

test('while a package is off, the decisions on its records are left out and the others are still listed', async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const ticket = (await w.ravi.post<{ row_id: string }>(`/api/comments/${await say(w.asha, w.lakeside, WORDS)}/ticket`, { title: 'The light is out' })).row_id
  await say(w.ravi, { table: 'tickets.ticket', row_id: ticket }, 'Call the electrician', { kind: 'Decision' })
  await say(w.ravi, w.lakeside, 'Closed at 20:00', { kind: 'Decision' })
  const found = async () => { const list = await collected(admin, 'decisions', { reach: 'all' }); return [list.items.map((d) => d.content).sort(), list.total, list.counts.decisions] }
  expect(await found()).toEqual([['Call the electrician', 'Closed at 20:00'], 2, 2])
  await sql`update installed_app set enabled = false where name = 'tickets'`
  expect(await found()).toEqual([['Closed at 20:00'], 1, 1])
})

test('a note on a record whose package is off is left out of the list until it is on again', async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const ticket = (await w.ravi.post<{ row_id: string }>(`/api/comments/${await say(w.asha, w.lakeside, WORDS)}/ticket`, { title: 'The light is out' })).row_id
  await say(w.ravi, { table: 'tickets.ticket', row_id: ticket }, 'Call after six', { kind: 'Note' })
  const notes = async () => (await collected(w.ravi, 'notes')).items.map((n) => n.content)
  expect(await notes()).toEqual(['Call after six'])
  await sql`update installed_app set enabled = false where name = 'tickets'`
  expect(await notes()).toEqual([])
  await sql`update installed_app set enabled = true where name = 'tickets'`
  expect(await notes()).toEqual(['Call after six'])
})

test('a ticket made from a comment is not shown to someone who may not open it', async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const { row_id } = await w.ravi.post<{ row_id: string }>(`/api/comments/${await say(w.asha, w.lakeside, WORDS)}/ticket`, { title: 'The light is out' })
  await sql`delete from has_role where parent = ${w.asha.user!} and role <> 'Conv Commenter' and role <> ${READER}`
  await sql`delete from permission where ref_table = 'tickets.ticket' and role = 'All'`
  expect((await shown(w, w.asha)).became ?? []).toEqual([])
  expect(await sql`select ticket from comment_ticket`).toEqual([{ ticket: row_id }])
})
