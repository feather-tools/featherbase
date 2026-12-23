// #1768: Tickets says its page follows its address, so the platform moves it with no page load: from Recently Opened,
// the command bar or a link in the sidebar, even where the address also names a ticket. What the platform then does is
// history.pushState and `popstate` (src/lib/app-moves.ts); this checks that Tickets keeps its side.
import { act, waitFor, within } from '@testing-library/react'
import { readSidebarRows } from '@featherbase/ui-kit/sidebar'
import { pinning, Tickets } from 'server/test/tickets-world'
import { test as base, expect } from './pg-test'
import { openTickets, sidebar } from './tickets-page'

const test = base.extend(pinning)
const openView = () => within(sidebar()).getAllByRole('link').filter((row) => row.getAttribute('aria-current') === 'page').map((row) => row.textContent)
const moveTo = (address: string) => act(() => {
  window.history.pushState(null, '', address)
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
})

test('Tickets says it follows its address, and shows the view and the ticket an address names', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await openTickets(admin, '#view=mine')
  await waitFor(() => expect(readSidebarRows()).toMatchObject({ followsAddress: true }))
  expect(openView()).toEqual([expect.stringContaining('My Requests')])
  moveTo(`/tickets/?ticket=${t.ticket.row_id}#view=all`)
  await waitFor(() => expect(document.querySelector('.ticket-kicker')?.textContent).toContain(t.ticket.row_id))
  expect(openView()).toEqual([expect.stringContaining('All Tickets')])
})

test('an address that names no ticket keeps the open one, and is given its name', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await openTickets(admin, `?ticket=${t.ticket.row_id}#view=all`)
  await waitFor(() => expect(document.querySelector('.ticket-kicker')?.textContent).toContain(t.ticket.row_id))
  moveTo('/tickets/#view=all')
  await waitFor(() => expect(window.location.search).toBe(`?ticket=${t.ticket.row_id}`))
  expect(document.querySelector('.ticket-kicker')?.textContent).toContain(t.ticket.row_id)
})
