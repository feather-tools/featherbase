// tickets-raiser (#963, #1193, #1961), the fenced scenarios of
// openspec/specs/tickets-raiser/spec.md that Tickets' actions and reads
// prove, step by step. The history support reads on Tickets' page is in
// apps/web/test/scenarios/.
import { describe, expect } from 'vitest'
import { test as pgTest } from '../pg-test'
import { scenarioFor } from '../scenario'
import { pinning, Tickets, TicketTransitions } from '../tickets-world'
import { sql } from '../../src/db'

const test = pgTest.extend(pinning)
const scenario = scenarioFor(test, 'tickets-raiser')
const RAISED = 'Anjali raised a Data Quality Issue for SAP, assigned to Bala'
const REASON = 'Anjali only keyed it in'
const CHANGES = `changes the raiser to Colleague because "${REASON}"`
const CHANGED = `a System Manager ${CHANGES}`

/** The change of raiser was refused, and Anjali is still the raiser. */
async function refused(t: Tickets) {
  expect([403, 417], JSON.stringify(t.last.body)).toContain(t.last.status)
  expect((await t.open('Support')).ticket.owner).toBe(t.ids.Anjali)
}

describe('tickets-raiser', () => {
  scenario('The new raiser reads a private ticket, and so does whoever typed it in', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step('the Data Quality Issue type is private', () => { x.private = true })
    await step(RAISED, () => x.raise())
    await step(`Bala ${CHANGES}`, () => t.changeRaiser('Bala', 'Colleague', REASON))
    await step("Colleague reads the ticket's details, and Anjali, who typed it in, still does", async () => {
      expect((await t.open('Colleague')).details, 'the new raiser reads the details').toBeTruthy()
      expect((await t.open('Anjali')).details, 'whoever typed it in reads the details').toBeTruthy()
    })
    await step('the ticket is still assigned to Bala and in "Raised"', async () => {
      const { ticket } = await t.open('Support')
      expect(ticket.assigned_to).toBe(t.ids.Bala)
      expect(ticket.ticket_state).toBe('Raised')
    })
  })

  scenario('A replaced raiser who did not type it in stops reading it', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step('the Data Quality Issue type is private', () => { x.private = true })
    await step("Support raised a Data Quality Issue for SAP on Anjali's behalf, assigned to Bala", async () => {
      await x.raiseFor('Support', 'Anjali')
      expect((await t.open('Anjali')).details).toBeTruthy()
    })
    await step('Bala changes the raiser to Colleague because "Colleague asked, not Anjali"', () => t.changeRaiser('Bala', 'Colleague', 'Colleague asked, not Anjali'))
    await step("Colleague reads the ticket's details, and Anjali no longer does", async () => {
      expect((await t.open('Colleague')).details).toBeTruthy()
      expect((await t.open('Anjali')).details).toBeUndefined()
    })
  })

  scenario("The raiser's step moves to the new raiser", async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step(RAISED, () => x.raise())
    await step('Bala asks "Which plant?" and the ticket waits for its raiser', () => x.take('Bala', 'Ask a question', { question: 'Which plant?' }))
    await step(`Anjali ${CHANGES}`, () => t.changeRaiser('Anjali', 'Colleague', REASON))
    await step('Colleague may answer it, and Anjali may not', async () => {
      expect(await x.offered('Colleague')).toEqual(['Answer'])
      expect(await x.offered('Anjali')).toEqual([])
    })
  })

  scenario('Anyone corrects a ticket whose details everyone reads', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step(RAISED, () => x.raise())
    await step(`Colleague ${CHANGES}`, () => t.changeRaiser('Colleague', 'Colleague', REASON))
    await step('Colleague is the raiser', async () => expect((await t.open('Support')).ticket.owner).toBe(t.ids.Colleague))
  })

  scenario('Someone who sees only the title is refused', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step('the Data Quality Issue type is private', () => { x.private = true })
    await step(RAISED, () => x.raise())
    await step(`Colleague ${CHANGES}`, () => t.changeRaiser('Colleague', 'Colleague', REASON))
    await step('the change of raiser is refused and Anjali is still the raiser', () => refused(t))
    await step("Colleague still cannot read the ticket's details", async () => expect((await t.open('Colleague')).details).toBeUndefined())
  })

  scenario('A direct save is refused', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step(RAISED, () => x.raise())
    await step('a System Manager saves the ticket directly with Colleague as its raiser', async () => {
      await t.person('Manager', ['System Manager'])
      t.last = await t.call('Manager', '/api/save_row', { table: 'tickets.ticket', row: { ...t.revision(), owner: t.ids.Colleague } })
    })
    await step('the change of raiser is refused and Anjali is still the raiser', () => refused(t))
  })

  scenario('No reason is refused', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step(RAISED, () => x.raise())
    await step('a System Manager changes the raiser to Colleague without a reason', () => t.changeRaiser('Manager', 'Colleague', ''))
    await step('the change of raiser is refused and Anjali is still the raiser', () => refused(t))
  })

  scenario('A person who has left is refused', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step(RAISED, () => x.raise())
    await step('Colleague has been disabled', async () => {
      const person = await admin.get<{ updated_at: string }>(`/api/table/Person/${t.ids.Colleague}`)
      await admin.post('/api/save_row', { table: 'Person', row: { row_id: t.ids.Colleague, updated_at: person.updated_at, enabled: false } })
    })
    await step(CHANGED, () => t.changeRaiser('Manager', 'Colleague', REASON))
    await step('the change of raiser is refused and Anjali is still the raiser', () => refused(t))
  })

  // #1193: an agent names the raiser when it raises the ticket.
  const AGENT_RAISES = "an agent holding System Manager raises a Data Quality Issue for SAP on Anjali's behalf"
  /** The create was refused, and there are as many tickets as before. */
  async function noneCreated(t: Tickets, before: number) {
    expect([403, 417], JSON.stringify(t.last.body)).toContain(t.last.status)
    expect(await t.ticketCount()).toBe(before)
  }

  scenario('A colleague types in a private ticket for Anjali', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step('the Data Quality Issue type is private', () => { x.private = true })
    await step("Colleague raises a Data Quality Issue for SAP on Anjali's behalf", () => x.raiseFor('Colleague', 'Anjali'))
    await step("Anjali is the raiser, finds it in her own list and reads the ticket's details", async () => {
      const { tickets } = await t.read('queue', {}, 'Anjali')
      expect(tickets.filter((row: { owner: string }) => row.owner === t.ids.Anjali).map((row: { row_id: string }) => row.row_id)).toEqual([t.ticket.row_id])
      expect((await t.open('Anjali')).details).toMatchObject({ current_value: '78/499/1' })
    })
    await step("Colleague still reads the ticket's details", async () => expect((await t.open('Colleague')).details).toMatchObject({ current_value: '78/499/1' }))
    await step('both read in its history that Colleague raised it for Anjali', async () => {
      for (const reader of ['Anjali', 'Colleague']) {
        const [event, ...rest] = (await t.open(reader)).moveHistory
        expect([rest, event.operation, event.by, JSON.parse(event.text)]).toEqual([[], 'raise_on_behalf', t.ids.Colleague, { raiser: t.ids.Anjali }])
      }
    })
  })

  scenario('An agent raises a private ticket for Anjali', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step('the Data Quality Issue type is private', () => { x.private = true })
    await step(AGENT_RAISES, () => x.raiseFor('Agent', 'Anjali'))
    await step("Anjali is the raiser and reads the ticket's details", async () => {
      expect(t.ticket.owner).toBe(t.ids.Anjali)
      expect((await t.open('Anjali')).details).toMatchObject({ current_value: '78/499/1' })
      expect((await t.read('queue', {}, 'Anjali')).tickets.map((row: { row_id: string }) => row.row_id)).toContain(t.ticket.row_id)
    })
    await step("the history says the agent raised it on Anjali's behalf", async () => {
      const detail = await t.open('Support')
      const event = detail.privateEvents.find((e: { operation: string }) => e.operation === 'raise_on_behalf')
      expect(event.by).toBe(t.ids.Agent)
      expect(JSON.parse(event.text)).toEqual({ raiser: t.ids.Anjali })
      expect(detail.names).toMatchObject({ [t.ids.Agent]: 'Automation (agent)', [t.ids.Anjali]: 'Anjali' })
    })
  })

  scenario("The raiser's step belongs to the named raiser", async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step("an agent holding System Manager raised a Data Quality Issue for SAP on Anjali's behalf, assigned to Bala", async () => {
      await x.raiseFor('Agent', 'Anjali')
      expect(t.ticket.assigned_to).toBe(t.ids.Bala)
    })
    await step('Bala asks "Which plant?" and the ticket waits for its raiser', () => x.take('Bala', 'Ask a question', { question: 'Which plant?' }))
    await step('Anjali may answer it, and the agent may not', async () => {
      expect(await x.offered('Anjali')).toEqual(['Answer'])
      expect(await x.offered('Agent')).toEqual([])
    })
  })

  scenario('A person who has left cannot be named', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    let before = 0
    await step('Colleague has been disabled', async () => {
      await x.configure()
      const person = await admin.get<{ updated_at: string }>(`/api/table/Person/${t.ids.Colleague}`)
      await admin.post('/api/save_row', { table: 'Person', row: { row_id: t.ids.Colleague, updated_at: person.updated_at, enabled: false } })
      before = await t.ticketCount()
    })
    await step("an agent holding System Manager raises a Data Quality Issue for SAP on Colleague's behalf", () => x.raiseFor('Agent', 'Colleague', true))
    await step('the ticket is refused and none is created', () => noneCreated(t, before))
  })

  // #1961: the raiser named by an email address.
  const MEENA = 'meena@example.test'
  const people = async () => Number((await sql`select count(*) as n from person`)[0]!.n)
  const meena = async () => (await sql`select row_id, full_name, email from person where email = ${MEENA}`)[0]!

  scenario('Somebody who is not in Featherbase yet', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    let before = 0
    await step(`nobody has the address "${MEENA}"`, async () => { await x.configure(); before = await people() })
    await step(`Colleague raises a Data Quality Issue for SAP for "${MEENA}", named "Meena"`, () => x.raiseForAddress('Colleague', MEENA, 'Meena'))
    await step('one person was added with that address and the name Meena, and holds no roles', async () => {
      expect(await people()).toBe(before + 1)
      const person = await meena()
      expect(person.full_name).toBe('Meena')
      expect(await sql`select role from has_role where parent = ${person.row_id}`).toEqual([])
    })
    await step("Meena is the ticket's raiser", async () => expect(t.ticket.owner).toBe((await meena()).row_id))
  })

  scenario('A known address in other capitals', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    let before = 0
    await step(/^Anjali's address is/, async () => {
      await x.configure()
      before = await people()
      expect((await sql`select email from person where row_id = ${t.ids.Anjali}`)[0]!.email).toBe('anjali@people.example.test')
    })
    await step('Colleague raises a Data Quality Issue for SAP for "Anjali@People.Example.Test", named "Someone Else"', () => x.raiseForAddress('Colleague', 'Anjali@People.Example.Test', 'Someone Else'))
    await step("Anjali is the ticket's raiser, under her own name, and nobody was added", async () => {
      expect(t.ticket.owner).toBe(t.ids.Anjali)
      expect((await t.open('Colleague')).names[t.ids.Anjali!]).toBe('Anjali')
      expect(await people()).toBe(before)
    })
  })

  scenario('The address of somebody who has left', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    let before = [0, 0]
    await step(/^Anjali's address is/, () => x.configure())
    await step('Anjali has been disabled', async () => {
      const person = await admin.get<{ updated_at: string }>(`/api/table/Person/${t.ids.Anjali}`)
      await admin.post('/api/save_row', { table: 'Person', row: { row_id: t.ids.Anjali, updated_at: person.updated_at, enabled: false } })
      before = [await t.ticketCount(), await people()]
    })
    await step('Colleague raises a Data Quality Issue for SAP for "anjali@people.example.test"', () => x.raiseForAddress('Colleague', 'anjali@people.example.test', undefined, true))
    await step('the ticket is refused, none is created and nobody was added', async () => {
      await noneCreated(t, before[0]!)
      expect(await people()).toBe(before[1])
    })
  })

  scenario('An administrator looks at somebody added', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    let activity: { versions: { author_name: string; data: { reason?: unknown } }[] }
    await step(`Colleague raised a Data Quality Issue for SAP for "${MEENA}", named "Meena"`, () => x.raiseForAddress('Colleague', MEENA, 'Meena'))
    await step("an administrator opens Meena's history", async () => { activity = await admin.get(`/api/activity/Person/${(await meena()).row_id}`) })
    await step('it says that Colleague added her, and names the ticket', () => {
      const entry = activity.versions.find(version => version.data.reason)
      expect([entry?.author_name, entry?.data.reason]).toEqual(['Colleague', { about: 'adding this person', why: 'They raised a ticket', ticket: t.ticket.row_id, ticket_opens: true }])
    })
  })
})
