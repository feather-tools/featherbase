// #1961, on Tickets' own page: who a new ticket is raised by, a person or an address, and Change Raiser on the ticket.
// Who may, and what the server stores or refuses, are in apps/server/test/tickets-names-the-raiser.test.ts.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from 'server/src/db'
import { pinning, Tickets } from 'server/test/tickets-world'
import { test as base, type Session } from './pg-test'
import { openTickets, selectTicket, ticketOpens } from './tickets-page'

// jsdom scrolls nothing; choosing an action brings its form into view.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {}

const test = base.extend(pinning)
const MEENA = 'meena@example.test'
const NOT_YET = 'Not in Featherbase yet. They will be added.'

async function world(admin: TestClient, createUser: CreateUserFn) {
  const t = new Tickets(admin, createUser)
  await t.setup()
  await t.configure({ support_users: ['Support', 'Bala'].map(name => t.ids[name]) })
  return t
}
const box = (name: string) => screen.getByRole('combobox', { name }) as HTMLInputElement
/** The new-ticket form, open and filled in but for who raised it. */
async function form(t: Tickets) {
  const { session } = await openTickets(t.people.Anjali!)
  await session.clickButton('+ New ticket').fillIn('Subject', 'The lift is slow').fillIn('Original message', 'It stops twice on the way up')
  return { session }
}
/** Waits for the ticket to be on the page, and gives it as stored. */
async function created(session: Session) {
  await session.assertText('Ticket created and saved to the server.')
  await ticketOpens(session)
  const [ticket] = await sql`select row_id, owner, created_by from tickets.ticket where title = 'The lift is slow'`
  return ticket!
}
/** Picks from the open list, which takes a mouse press rather than a click. */
const choose = (session: Session, words: string) => session.step(`pick ${words}`, async () => {
  fireEvent.mouseDown(await waitFor(() => {
    const option = screen.getAllByTestId('link-option').find(each => each.textContent?.includes(words))
    expect(option).toBeDefined()
    return option!
  }))
})

describe('Raised By, on the new-ticket form', () => {
  test('it starts as you, and left alone the ticket is yours', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    const { session } = await form(t)
    await waitFor(() => expect(box('Raised By').value).toMatch(/^Anjali/))
    await session.clickButton('Create ticket')
    expect(await created(session)).toMatchObject({ owner: t.ids.Anjali })
    expect(document.querySelector('.ticket-facts')!.textContent).toContain('Raised ByAnjali')
  })

  test('a colleague is found by name and raises it, and the history says who typed it in', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    const { session } = await form(t)
    await session.fillIn('Raised By', 'Colle')
    await choose(session, 'Colleague').clickButton('Create ticket')
    expect(await created(session)).toMatchObject({ owner: t.ids.Colleague, created_by: t.ids.Anjali })
    await session.clickButton('Activity').assertText('Raised for Colleague by Anjali')
    expect(document.querySelector('.timeline')!.textContent).not.toContain('was added')
  })

  test('an address nobody has says they will be added before anything is saved, takes a name, and adds them with the ticket', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    const { session } = await form(t)
    await session.fillIn('Raised By', MEENA)
    await choose(session, `${MEENA} · ${NOT_YET}`)
    await session.assertText(NOT_YET)
    expect(box('Raised By').value).toBe(MEENA)
    expect(await sql`select 1 from person where email = ${MEENA}`).toHaveLength(0)
    await session.fillIn('Their Name (Optional)', 'Meena').clickButton('Create ticket')
    const ticket = await created(session)
    expect((await sql`select row_id, full_name from person where email = ${MEENA}`)[0]).toEqual({ row_id: ticket.owner, full_name: 'Meena' })
    expect(t.ids.Anjali).toBe(ticket.created_by)
    await session.clickButton('Activity').assertText('Raised for Meena by Anjali').assertText('Meena was added to Featherbase.')
  })

  test('an address typed and never picked is still who is meant: known, it is the person; Enter does not send the form', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    const { session } = await form(t)
    await session.fillIn('Raised By', 'COLLEAGUE@people.example.test').pressKey('Enter')
    await waitFor(() => expect(box('Raised By').value).toMatch(/^Colleague/))
    expect(screen.queryByLabelText('Their Name (Optional)')).toBeNull()
    expect(await sql`select 1 from tickets.ticket where title = 'The lift is slow'`).toHaveLength(0)
    await session.fillIn('Raised By', MEENA)
    await session.step('move on to the subject', async () => screen.getByLabelText('Subject').focus())
    await session.assertText(NOT_YET)
    expect(box('Raised By').value).toBe(MEENA)
    await session.clickButton('Create ticket')
    expect((await created(session)).owner).not.toBe(t.ids.Anjali)
  })

  test('the address of somebody who left is refused in the form, and what was written stays', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    await sql`update person set enabled = false where row_id = ${t.ids.Colleague}`
    const { session } = await form(t)
    await session.fillIn('Raised By', 'colleague@people.example.test')
    await choose(session, NOT_YET).clickButton('Create ticket')
    await session.assertText('That address cannot be named. Pick the person by name, or ask an administrator')
    expect((screen.getByLabelText('Subject') as HTMLInputElement).value).toBe('The lift is slow')
  })
})

describe('Change Raiser, on the ticket', () => {
  const actions = () => screen.queryByRole('group', { name: 'Actions on this ticket' })

  test('somebody who reads the details changes it with a reason, and the history reads as a sentence', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    await t.action('create', { title: 'The lift is slow', original: 'x' }, 'Anjali')
    const { session } = await openTickets(t.people.Anjali!)
    await ticketOpens(selectTicket(session, t.ticket.row_id)).clickButton('Change Raiser')
    const card = within(document.getElementById('action-change_raiser')!)
    expect((card.getByLabelText('Why it changes') as HTMLInputElement).required).toBe(true)
    await session.fillIn('New Raiser', 'Colle')
    await choose(session, 'Colleague')
    await session.fillIn('Why it changes', 'Colleague asked for it').within('#action-change_raiser', (form) => form.clickButton('Change Raiser'))
    await waitFor(() => expect(document.querySelector('.ticket-facts')!.textContent).toContain('Raised ByColleague'))
    await session.clickButton('Activity').assertText('Raiser changed from Anjali to Colleague').assertText('Colleague asked for it')
    // Whoever typed it in still reads it, so may still correct it.
    expect(within(actions()!).getByRole('button', { name: 'Change Raiser' })).toBeTruthy()
  })

  test('somebody who sees only the title has no button', async ({ admin, createUser }) => {
    const t = await world(admin, createUser)
    await t.action('create', { title: 'The lift is slow', original: 'x' }, 'Anjali')
    const { session } = await openTickets(t.people.Colleague!)
    await ticketOpens(selectTicket(session, t.ticket.row_id)).assertText('This ticket’s details are private.')
    expect(actions()).toBeNull()
  })
})
