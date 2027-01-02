// tickets-raiser (#963), the fenced scenario support reads on Tickets' own
// page, step by step, rendered in jsdom against the real in-process server;
// the rest are in apps/server/test/scenarios/.
import { describe } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { pinning, Tickets, TicketTransitions } from 'server/test/tickets-world'
import { test as base, expect } from '../pg-test'
import { openTickets, selectTicket, ticketOpens, unfold } from '../tickets-page'

const test = base.extend(pinning)
const scenario = scenarioFor(test, 'tickets-raiser')
const REASON = 'Anjali only keyed it in'

describe('tickets-raiser', () => {
  scenario('Support reads who changed the raiser and why', async ({ admin, createUser }, step) => {
    const x = new TicketTransitions(new Tickets(admin, createUser))
    const t = x.t
    await step('Anjali raised a Data Quality Issue for SAP, assigned to Bala', () => x.raise())
    await step(`a System Manager changes the raiser to Colleague because "${REASON}"`, () => t.changeRaiser('Manager', 'Colleague', REASON))
    await step("support opens the ticket's activity", async () => {
      const { session } = await openTickets(t.people.Support)
      await ticketOpens(selectTicket(session, t.ticket.row_id))
    })
    await step('the history names Anjali, Colleague and the System Manager, and gives the reason', async () => {
      const entry = (await (await unfold('support-only')).findAllByRole('listitem')).find((el) => el.textContent?.includes('changed who raised it'))
      const text = entry?.textContent ?? ''
      for (const expected of ['Anjali', 'Colleague', 'Manager', REASON]) expect(text).toContain(expected)
      for (const id of [t.ids.Anjali, t.ids.Colleague, t.ids.Manager]) expect(text, 'a raw id is shown').not.toContain(id)
    })
  })
})
