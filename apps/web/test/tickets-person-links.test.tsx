// #1301: the people on a ticket are links for a viewer who may open them and plain text for one who
// may not (#1230), and finding out never costs that viewer a refused request. Tickets' own page in jsdom
// against the in-process server.
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, vi } from 'vitest'
import { pinning, Tickets } from 'server/test/tickets-world'
import { grantRole } from 'server/test/fixtures'
import { test as base, expect } from './pg-test'
import { openTickets, selectTicket, ticketOpens } from './tickets-page'

const test = base.extend(pinning)
afterEach(() => vi.restoreAllMocks())

/** Every request the page makes that the server refuses (4xx or 5xx), from now on. */
function recordFailures(): string[] {
  const failures: string[] = []
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const response = await real(input, init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url
    if (response.status >= 400) failures.push(`${response.status} ${url}`)
    return response
  })
  return failures
}

async function open(t: Tickets, actor: string) {
  const { session } = await openTickets(t.people[actor]!)
  await ticketOpens(selectTicket(session, t.ticket.row_id))
}

/** 'Reader': support staff who may also read Person. */
async function personReader(t: Tickets, admin: Tickets['admin']) {
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Person Reader' } })
  await grantRole(admin, { role: 'Person Reader', table: 'Person', can_read: true })
  await t.person('Reader', ['Tickets Support', 'Person Reader'])
  await t.configure({ support_users: ['Support', 'Verifier', 'Bala', 'Karthik', 'Shiva', 'Fulfiller', 'Reader'].map((name) => t.ids[name]) })
}

/** How the ticket draws its requester: 'link' or 'text'. */
const requester = (t: Tickets) =>
  document.querySelector(`[data-table="Person"][data-row="${t.ids.Anjali}"]`)?.getAttribute('data-record-link')

test('a requester who may not read Person opens their ticket with no failing request', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  const failures = recordFailures()
  await open(t, 'Anjali')
  await waitFor(() => expect(requester(t)).toBe('text'))
  // Long enough for a question about the people to have been answered.
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(failures).toEqual([])
})

test('the people on a ticket are plain text for a viewer who may not read Person', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await open(t, 'Anjali')
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(requester(t)).toBe('text')
})

test('the people on a ticket are links for a viewer granted read on Person', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await personReader(t, admin)
  await open(t, 'Reader')
  await waitFor(() => expect(requester(t)).toBe('link'))
})

test('the people on a ticket are links for a System Manager', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await open(t, 'Administrator')
  await waitFor(() => expect(requester(t)).toBe('link'))
})

/** A ticket assigned to Bala by Support, who also wrote a note on it: what its Activity tab says of each. */
async function noteAndEdit(t: Tickets) {
  await t.complaint()
  await t.action('edit', { assigned_to: t.ids.Bala }, 'Support')
  await t.action('note', { text: 'Rang the store.' }, 'Support')
}
/** How the Activity tab draws a person each time it names them: 'link' or 'text'. */
const inActivity = (t: Tickets, name: string) =>
  [...document.querySelectorAll(`.timeline [data-table="Person"][data-row="${t.ids[name]}"]`)].map((el) => el.getAttribute('data-record-link'))

test("whoever wrote a note or made an edit, and whom it assigned, are links in a ticket's Activity", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await noteAndEdit(t)
  await personReader(t, admin)
  await open(t, 'Reader')
  fireEvent.click(screen.getByRole('tab', { name: 'Activity' }))
  await waitFor(() => expect(inActivity(t, 'Support')).toEqual(['link', 'link']))
  expect(inActivity(t, 'Bala')).toEqual(['link'])
})

test("the people in a ticket's Activity are plain text for a viewer who may not read Person", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await noteAndEdit(t)
  const failures = recordFailures()
  await open(t, 'Support')
  fireEvent.click(screen.getByRole('tab', { name: 'Activity' }))
  // Long enough for a question about the people to have been answered.
  await new Promise((resolve) => setTimeout(resolve, 300))
  expect(inActivity(t, 'Support')).toEqual(['text', 'text'])
  expect(inActivity(t, 'Bala')).toEqual(['text'])
  expect(failures).toEqual([])
})

test('the people on a ticket are links again after one failed read of who the viewer is', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  const real = globalThis.fetch
  let failed = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
    input === '/api/whoami' && !failed++ ? new Response('{}', { status: 503 }) : real(input, init))
  await open(t, 'Administrator')
  await waitFor(() => expect(requester(t)).toBe('link'))
  expect(failed).toBeGreaterThan(0)
})
