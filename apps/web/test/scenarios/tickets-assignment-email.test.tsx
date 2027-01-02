// tickets-assignment-email (#1001, #1069), the fenced scenarios on Tickets'
// ticket screen, step by step, rendered in jsdom against the real in-process
// server; what the Email Queue alone proves is in apps/server/test/scenarios/.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, vi } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { settleSandboxRequests } from 'server/test/pg-test-shared'
import { pinning, Tickets, TicketsAssignmentEmail } from 'server/test/tickets-world'
import { test as base, expect, type Session } from '../pg-test'
import { openNumber, openTicket, openTickets, ticketOpens } from '../tickets-page'

const test = base.extend(pinning)
const scenario = scenarioFor(test, 'tickets-assignment-email')
afterEach(() => { vi.unstubAllEnvs() })
const RAISED = 'Anjali has raised a ticket that support can assign'
const LISTED = 'Colleague is listed as someone tickets can be assigned to'
const assignee = () => within(openTicket()!).getByTestId('assign')

/** That person's ticket screen, open on this ticket. */
async function openOnScreen(x: TicketsAssignmentEmail, actor: string): Promise<{ session: Session }> {
  const { session } = await openTickets(x.t.people[actor]!, `?ticket=${x.t.ticket.row_id}`)
  await ticketOpens(session)
  expect(within(openTicket()!).getByTestId('title')).toHaveTextContent(x.title)
  return { session }
}
/** Support opens the ticket's people, and chooses one: by the person's number, as scenarios name people by their part. */
async function pick(x: TicketsAssignmentEmail, name: string | null) {
  await openOnScreen(x, 'Support')
  fireEvent.click(assignee())
  const words = name ? (await x.t.read('session', {}, 'Support')).people.find((p: { row_id: string }) => p.row_id === x.t.ids[name]).full_name : 'Nobody'
  fireEvent.click(await waitFor(() => { const all = screen.getAllByTestId('person-option').filter((o) => o.textContent?.startsWith(words)); expect(all).toHaveLength(1); return all[0]! }))
}
const question = () => screen.queryByTestId('asks')
/** What the screen asks, and yes to it. */
const yes = async () => fireEvent.click(await screen.findByTestId('asks-done'))
async function mail(x: TicketsAssignmentEmail) {
  await settleSandboxRequests()
  return x.t.mail()
}

describe('tickets-assignment-email', () => {
  scenario('Assigning on the ticket screen', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, async () => {
      // The queue lists tickets by id: an earlier one comes first, so only the link can choose Anjali's.
      await x.t.setup()
      await x.t.action('create', { title: 'An earlier ticket', original: 'An earlier ticket', kind: 'generic', details: {} }, 'Bala')
      await x.raise()
    })
    await step(LISTED, () => x.assignable('Colleague'))
    await step('support assigns the ticket to Colleague on the ticket screen', async () => {
      await pick(x, 'Colleague')
      await yes()
      await waitFor(async () => expect((await mail(x)).length).toBeGreaterThan(0), { timeout: 8000 })
    })
    await step('Colleague is emailed once about the ticket', async () => {
      await settleSandboxRequests()
      expect(await x.t.mailTo('Colleague')).toHaveLength(1)
    })
    await step('the link in the email opens that ticket for Colleague', async () => {
      const [{ body }] = await x.t.mailTo('Colleague')
      const link = new URL(/Open it here: (\S+)/.exec(body)![1]!)
      expect(link.pathname).toBe('/tickets/')
      expect((await x.t.read('queue', {}, 'Colleague')).tickets[0].row_id).not.toBe(x.t.ticket.row_id)
      await ticketOpens((await openTickets(x.t.people.Colleague!, link.search)).session)
      // It isn't the first ticket in the list: the link chose it.
      expect(openNumber()).toBe(x.t.ticket.row_id)
    })
  })

  scenario('Taking back an assignment', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step(LISTED, () => x.assignable('Colleague'))
    await step('support assigns the ticket to Colleague on the ticket screen', async () => {
      await pick(x, 'Colleague')
      await yes()
      await waitFor(() => expect(assignee()).not.toHaveTextContent(/^Assign$/))
    })
    await step('support takes it back', async () => { fireEvent.click(await screen.findByTestId('undo')) })
    await step('the ticket is with nobody again', async () => {
      await waitFor(() => expect(assignee()).toHaveTextContent(/^Assign$/))
      expect((await x.t.open('Support')).ticket.assigned_to ?? null).toBeNull()
    })
  })

  scenario('Picking a person asks before anything is saved', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step(LISTED, () => x.assignable('Colleague'))
    // The site has a mail server. Nothing here connects to it.
    vi.stubEnv('SMTP_HOST', 'mail.example.test')
    await step('support picks Colleague as the assignee on the ticket screen', () => pick(x, 'Colleague'))
    await step('the ticket screen asks "Assign to Colleague and email them?"', async () => {
      // The scenario names people by their part; the screen shows their name.
      const { people } = await x.t.read('session', {}, 'Support')
      expect(await screen.findByTestId('asks')).toHaveTextContent(`Assign to ${people.find((p: { row_id: string }) => p.row_id === x.t.ids.Colleague).full_name} and email them?`)
    })
    await step('nobody is emailed about the ticket', async () => expect(await mail(x)).toEqual([]))
  })

  scenario('Cancelling keeps the ticket as it was', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step(LISTED, () => x.assignable('Colleague'))
    await step('support picks Colleague as the assignee on the ticket screen', () => pick(x, 'Colleague'))
    await step('support closes the question', async () => {
      fireEvent.click(within(await screen.findByTestId('asks')).getByRole('button', { name: 'Close' }))
      await waitFor(() => expect(question()).toBeNull())
    })
    await step('the ticket is still with nobody, and nobody is emailed', async () => {
      expect(assignee()).toHaveTextContent(/^Assign$/)
      expect((await x.t.open('Support')).ticket.assigned_to ?? null).toBeNull()
      expect(await mail(x)).toEqual([])
    })
  })

  scenario('Removing the assignee asks with Remove', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step('Anjali has raised a ticket that support has assigned to Colleague', async () => {
      await x.raise()
      await x.assignable('Colleague')
      await x.t.action('edit', { assigned_to: x.t.ids.Colleague }, 'Support')
    })
    await step('support picks Nobody on the ticket screen', () => pick(x, null))
    await step('the ticket screen asks "Remove the assignee?"', async () => expect(await screen.findByTestId('asks')).toHaveTextContent('Remove the assignee?'))
    await step('when support removes the assignee, the ticket is with nobody, and nobody else is emailed', async () => {
      await yes()
      await waitFor(() => expect(assignee()).toHaveTextContent(/^Assign$/))
      expect(await mail(x)).toHaveLength(1)
    })
  })

  scenario('The requester sees the assignee as text', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step('Anjali opens her ticket on the ticket screen', () => openOnScreen(x, 'Anjali'))
    await step('Anjali sees that nobody has the ticket, with no way to assign it', () => {
      expect(assignee()).toHaveTextContent('Nobody Yet')
      expect(assignee().closest('button')).toBeNull()
      expect(assignee().querySelector('button')).toBeNull()
    })
  })
})
