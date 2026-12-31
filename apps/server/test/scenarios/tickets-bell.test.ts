// tickets-assignment-email: what Tickets tells people in the bell (#1669).
import { describe, expect } from 'vitest'
import { listed } from '../bell-world'
import { test as pgTest } from '../pg-test'
import { scenarioFor } from '../scenario'
import { pinning, Tickets, TicketsAssignmentEmail } from '../tickets-world'
import { sql } from '../../src/db'

const test = pgTest.extend(pinning)
const scenario = scenarioFor(test, 'tickets-assignment-email')
const RAISED = 'Anjali has raised a ticket that support can assign'
const told = async () => (await sql`select for_user, from_id, subject, body from notification_log`).map((n) => ({ ...n }))

describe('tickets-assignment-email', () => {
  scenario('Colleague is assigned a ticket', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step("support assigns Anjali's ticket to Colleague", () => x.assign('Colleague'))
    await step('Colleague has one notice about the ticket, from support, that says nothing of its description', async () => {
      expect(await told()).toEqual([{ for_user: x.t.ids.Colleague, from_id: x.t.ids.Support, subject: 'Assigned a ticket to you', body: null }])
      expect((await listed(x.t.people.Colleague!))[0]).toMatch(new RegExp(`: Assigned a ticket to you \\| \\[${x.title}\\]$`))
    })
  })

  scenario("Anjali's ticket is closed", async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step("support resolves Anjali's ticket", () => x.t.action('resolve', { reason: 'It loads again', reference: 'REF-1' }, 'Support'))
    await step('Anjali has one notice, from support, that her ticket is resolved', async () =>
      expect(await told()).toEqual([{ for_user: x.t.ids.Anjali, from_id: x.t.ids.Support, subject: 'Resolved your ticket', body: null }]))
    await step('nobody is emailed about the ticket', async () => expect(await x.t.mail()).toEqual([]))
  })

  scenario('Anjali closes her own ticket', async ({ admin, createUser }, step) => {
    const x = new TicketsAssignmentEmail(new Tickets(admin, createUser))
    await step(RAISED, () => x.raise())
    await step('Anjali cancels her ticket', () => x.t.action('cancel', { reason: 'Raised twice' }, 'Anjali'))
    await step('nobody has a notice about the ticket', async () => expect(await told()).toEqual([]))
  })
})
