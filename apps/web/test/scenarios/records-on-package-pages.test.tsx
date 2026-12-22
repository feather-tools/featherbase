// #1703: where a record shown on an app's page opens, on Tickets' own page against the in-process server.
import { waitFor } from '@testing-library/react'
import { expect } from 'vitest'
import { rowHref } from 'shared'
import { scenarioFor } from 'server/test/scenario'
import { ADMINISTRATOR, pinning, Tickets } from 'server/test/tickets-world'
import { grantRole } from 'server/test/fixtures'
import { test as base } from '../pg-test'
import { openTickets, ticketOpens } from '../tickets-page'

const test = base.extend(pinning)
const scenario = scenarioFor(test, 'app-navigation')

/** The requester's name as the open ticket draws it. */
const requester = (t: Tickets) => document.querySelector(`[data-table="Person"][data-row="${t.ids.Anjali}"]`)
async function open(t: Tickets, actor: string) {
  const { session } = await openTickets(t.people[actor]!, `?ticket=${t.ticket.row_id}`)
  await ticketOpens(session)
}

scenario("Someone who can't use the Admin sees a person's name as plain text", async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step("Anjali has raised a ticket, everyone may read people, and Anjali can't use the Admin", async () => {
    await t.complaint()
    await grantRole(admin, { role: 'All', table: 'Person', can_read: true })
    const me = await t.people.Anjali!.get<{ capabilities: { admin: boolean; tables: string[] } }>('/api/whoami')
    expect(me.capabilities.admin).toBe(false)
    expect(me.capabilities.tables).toContain('Person')
  })
  await step('Anjali opens the ticket in Tickets', () => open(t, 'Anjali'))
  await step("the requester's name is plain text", async () => {
    await waitFor(() => expect(requester(t)).toBeInTheDocument())
    // Long enough for the questions about the people and the viewer to have been answered.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(requester(t)).toHaveAttribute('data-record-link', 'text')
  })
}, 60_000)

scenario('Someone who can use the Admin opens a person from a ticket', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step('Anjali has raised a ticket', () => t.complaint())
  await step('a System Manager opens the ticket in Tickets', () => open(t, ADMINISTRATOR))
  await step("the requester's name opens their record in the Admin", () =>
    waitFor(() => expect(requester(t)).toHaveAttribute('href', rowHref('Person', t.ids.Anjali!))))
}, 60_000)
