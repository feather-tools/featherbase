// #1768: Tickets says its page follows its address, so the platform moves it with no page load: from Recently Opened,
// the command bar or a link in the sidebar, even where the address also names a ticket. What the platform then does is
// history.pushState and `popstate` (src/lib/app-moves.ts); this checks that Tickets keeps its side.
import { act, waitFor, within } from '@testing-library/react'
import { readSidebarRows } from '@featherbase/ui-kit/sidebar'
import { pinning, Tickets } from 'server/test/tickets-world'
import { test as base, expect } from './pg-test'
import { openNumber, openTickets, sidebar } from './tickets-page'

const test = base.extend(pinning)
const openView = () => within(sidebar()).getAllByRole('link').filter((row) => row.getAttribute('aria-current') === 'page').map((row) => row.textContent)
const moveTo = (address: string) => act(() => {
  window.history.pushState(null, '', address)
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
})

test('Tickets says it follows its address, and shows the view and the ticket an address names', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await openTickets(admin, '?raised')
  await waitFor(() => expect(readSidebarRows()).toMatchObject({ followsAddress: true }))
  expect(openView()).toEqual([expect.stringContaining('Raised By Me')])
  moveTo(`/tickets/?all&ticket=${t.ticket.row_id}`)
  await waitFor(() => expect(openNumber()).toBe(t.ticket.row_id))
  expect(openView()).toEqual([expect.stringContaining('All Tickets')])
})

test('a link from before the one page still finds its list', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  await openTickets(admin, '#view=mine')
  await waitFor(() => expect(openView()).toEqual([expect.stringContaining('Raised By Me')]))
})
