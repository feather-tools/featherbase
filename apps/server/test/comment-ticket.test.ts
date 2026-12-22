// #1654: a comment that turned out to be real work becomes a ticket, through Tickets' own action.
import { expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { discoverPackages } from '../src/runtime-packages'
import { conversationWorld, one, say } from './conversation-world'
import { test as pgTest } from './pg-test'
import { scenarioFor } from './scenario'
import { pinning, TICKETS_DIRECTORY } from './tickets-world'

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
