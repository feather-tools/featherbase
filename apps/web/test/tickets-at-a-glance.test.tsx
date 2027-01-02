// #1233: Tickets' list and open ticket read at a glance. Tickets' own page in jsdom against the in-process server.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe } from 'vitest'
import { pinning, TicketCoveredRows, Tickets } from 'server/test/tickets-world'
import { test as base, expect } from './pg-test'
import { chooseMore, openTicket, openTickets, page, selectTicket, sidebar, ticketOpens, ticketRows } from './tickets-page'

const test = base.extend(pinning)
const ticket = () => within(openTicket()!)
async function open(t: Tickets, actor: string) {
  const { session } = await openTickets(t.people[actor]!)
  await ticketOpens(selectTicket(session, t.ticket.row_id))
}

describe('the open ticket reads at a glance (#1233)', () => {
  test('the next step is a button, the other steps are under the status, and Cancel stands apart', async ({ admin, createUser }) => {
    const t = new Tickets(admin, createUser)
    await t.complaint()
    await open(t, 'Support')
    expect(ticket().getByTestId('next')).toHaveTextContent('Start')
    expect(ticket().getByTestId('cancel')).toHaveTextContent('Cancel Ticket')
    fireEvent.click(ticket().getByTestId('status'))
    const steps = await screen.findAllByRole('menuitem')
    expect(steps.map((step) => step.textContent)).toEqual(['Start', 'Put On Hold', 'Resolve', 'Cancel Ticket'])
  })

  test('a ticket covering records says how many to fix', async ({ admin, createUser }) => {
    const x = new TicketCoveredRows(new Tickets(admin, createUser))
    await x.world()
    await open(x.t, 'Anjali')
    expect(await ticket().findByRole('region', { name: 'Records To Fix' })).toHaveTextContent('3, 1 fixed')
  })

  test('each history that is empty says so plainly (#1252)', async ({ admin, createUser }) => {
    const t = new Tickets(admin, createUser)
    await t.complaint()
    await open(t, 'Support')
    expect(ticket().getByTestId('support-only')).toHaveTextContent('nothing recorded')
  })
})

describe('the list reads at a glance (#1233)', () => {
  test('each line says the number, the subject, the type, who has it and its status', async ({ admin, createUser }) => {
    const t = new Tickets(admin, createUser)
    await t.complaint()
    await t.action('edit', { assigned_to: t.ids.Bala }, 'Support')
    await open(t, 'Support')
    // The whole width of the page: what a list says beside an open ticket is shorter.
    fireEvent.click(ticket().getByTestId('close'))
    await waitFor(() => expect(openTicket()).toBeNull())
    const line = ticketRows().find((row) => row.textContent?.includes(t.ticket.row_id))!
    for (const words of ['Invoices cleared two days ago', 'Stale Or Missing Data', 'Bala', 'Assigned']) expect(line).toHaveTextContent(words)
  })

  test('an empty list speaks to whoever is looking at it', async ({ admin, createUser }) => {
    const t = new Tickets(admin, createUser)
    await t.complaint()
    await openTickets(t.people.Support!, '?mine')
    expect(page().getByRole('heading', { name: 'Nothing to do' })).toBeInTheDocument()
    expect(page().getByText('Tickets assigned to you appear here until they are done.')).toBeInTheDocument()
    expect(within(sidebar()).getByRole('link', { name: /^My Tickets/ })).toHaveAttribute('aria-current', 'page')
    await openTickets(t.people.Support!, '?raised')
    expect(page().getByRole('heading', { name: 'You have not raised a ticket yet' })).toBeInTheDocument()
  })
})

describe('editing what was asked (#1233)', () => {
  test('Cancel closes the form and drops what was typed', async ({ admin, createUser }) => {
    const t = new Tickets(admin, createUser)
    await t.complaint()
    await open(t, 'Support')
    await chooseMore('Edit Request')
    const box = () => within(ticket().getByTestId('edit-request')).getAllByRole('textbox')[0] as HTMLInputElement
    const before = (await waitFor(box)).value
    fireEvent.change(box(), { target: { value: 'Typed then abandoned' } })
    fireEvent.click(within(ticket().getByTestId('edit-request')).getByRole('button', { name: 'Cancel' }))
    expect(ticket().queryByTestId('edit-request')).toBeNull()
    await chooseMore('Edit Request')
    expect((await waitFor(box)).value).toBe(before)
  })
})
