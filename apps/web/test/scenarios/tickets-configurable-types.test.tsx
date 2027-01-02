// tickets-configurable-types (#912), the fenced scenarios a person reads on
// Tickets' own page, step by step, rendered in jsdom against the real
// in-process server; the rest are in apps/server/test/scenarios/.
import { fireEvent, screen, within } from '@testing-library/react'
import { describe } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { pinning, Tickets, TicketTypes } from 'server/test/tickets-world'
import { test as base, expect, type Session } from '../pg-test'
import { openTickets, selectTicket, sidebar, ticketOpens } from '../tickets-page'

const test = base.extend(pinning)
const scenario = scenarioFor(test, 'tickets-configurable-types')

/** Starts a new ticket and picks its type, offered by its key. */
function openNewTicket(session: Session, key: string): Session {
  return session
    .step('say what is needed', async () => {
      fireEvent.change(screen.getByTestId('raise-box'), { target: { value: 'Plant address is wrong' } })
      fireEvent.keyDown(screen.getByTestId('raise-box'), { key: 'Enter' })
    })
    .until('the new ticket is open', () => screen.queryByTestId('new-ticket'))
    // The type is chosen by its key, the option's value: selectOption picks by the option's text.
    .step('choose the type', ({ user }) => user.selectOptions(within(screen.getByTestId('new-ticket')).getByTestId('type-select'), key))
}

describe('tickets-configurable-types', () => {
  scenario('The configured type is offered in the sidebar and the form', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    const x = new TicketTypes(t)
    let session!: Session
    await step('a System Manager has configured a "Data Quality Issue" type with a required Urgency of Now or Later', () => x.configure())
    await step('Anjali opens Tickets', async () => {
      expect((await t.call('Anjali', '/api/app_reads/tickets/session', { payload: {} })).status).toBe(200)
      ;({ session } = await openTickets(t.people.Anjali))
    })
    await step('that type is listed under Request types and offered in the new-ticket form', async () => {
      await session.within('[data-testid=app-sidebar-rows]', (nav) => nav.assertText('Data Quality Issue'))
      // A row, by role: the DSL has no verb for "this link is offered".
      expect(within(sidebar()).getByRole('link', { name: /Data Quality Issue/ })).toBeInTheDocument()
      await openNewTicket(session, x.key).within('[data-testid=new-ticket]', (form) => form.assertText('Urgency'))
      expect(screen.getByTestId('field-urgency')).toBeRequired()
    })
  })

  scenario('Dates on the ticket page read day, month name and year', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    const x = new TicketTypes(t)
    let session!: Session
    await step('Anjali submitted a Data Quality Issue raised on "2026-11-04"', () => x.submit({ urgency: 'Now', raised_on: '2026-11-04' }))
    await step("Anjali opens that ticket's page", async () => {
      ;({ session } = await openTickets(t.people.Anjali))
      await ticketOpens(selectTicket(session, t.ticket.row_id))
    })
    await step('its raised-on date reads "04-Nov-2026" and no date on the page is written with slashes', async () => {
      await session.within('main', (page) => page.assertText('04-Nov-2026'))
      // No date with slashes anywhere: a pattern, which the DSL's text verbs don't take.
      expect(screen.getByRole('main').textContent ?? '').not.toMatch(/\d{1,2}\/\d{1,2}\/\d{4}/)
    })
  })

  scenario('An issue is raised for someone who never used Tickets', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    const x = new TicketTypes(t)
    await step('a person who never used Tickets, whose record Anjali may not open', async () => {
      await x.configure()
      await x.outsider()
    })
    await step('Anjali raises a Data Quality Issue for that person', () => x.submit({ urgency: 'Now', raised_for: x.outsiderId }, 'Anjali'))
    await step("the ticket shows that person's name, and Anjali's form finds them by name", async () => {
      expect((await t.read('detail', { row_id: t.ticket.row_id }, 'Anjali')).names[x.outsiderId]).toBe(x.outsiderName)
      const { session } = await openTickets(t.people.Anjali)
      await openNewTicket(session, x.key)
        .step('search for that person', async ({ user }) => { await user.type(screen.getByTestId('field-raised_for'), x.outsiderName) })
      // An option, by role: the name must be offered as a choice, not only written somewhere.
      expect(await within(await screen.findByTestId('link-options-raised_for')).findByRole('button', { name: new RegExp(x.outsiderName) })).toBeInTheDocument()
    })
    await step('the same issue is refused once that person is switched off', async () => {
      const now = await admin.get<{ updated_at: string }>(`/api/table/Person/${x.outsiderId}`)
      await admin.post('/api/save_row', { table: 'Person', row: { row_id: x.outsiderId, updated_at: now.updated_at, enabled: false } })
      await x.submit({ urgency: 'Now', raised_for: x.outsiderId }, 'Anjali', true)
      expect(t.last.status).toBe(417)
    })
  })
})
