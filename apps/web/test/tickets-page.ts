// Tickets' own page (example-apps/tickets/src/main.tsx) rendered in jsdom for
// one person, against the in-process server (#1070). The page mounts itself
// on #root when its module runs, so each open loads a fresh copy of the
// module: what one page learned (who is signed in) never leaks into the next.
import { resolve } from 'node:path'
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect } from 'vitest'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'
import type { TestClient } from 'feather-testing-postgres'
import { createSession, type Session } from 'feather-testing-postgres/session'
import { settleSandboxRequests } from 'server/test/pg-test-shared'
import { SESSION_TIMEOUT } from './pg-test'
import { unmountPages } from './page-roots'
import { AppSidebarRows } from './app-sidebar-rows'

// The web suite runs from apps/web.
const MAIN = resolve('../..', 'example-apps/tickets/src/main.tsx')
const SLOW = { timeout: 10_000 }
let copy = 0
// jsdom draws nothing, so it has no scrolling; a list scrolls its open row into view.
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = function () {}

/** Opens Tickets at /tickets/<query> as that person, waits until it has their
 *  tickets, and hands back a Session that drives the page. */
export async function openTickets(as: TestClient, query = ''): Promise<{ session: Session }> {
  await settleSandboxRequests()
  // #1703: a package's page, not the Admin.
  thisPageIsTheAdmin(false)
  localStorage.setItem('fc_token', as.token!)
  localStorage.setItem('fc_user', JSON.stringify({ row_id: as.user }))
  window.history.replaceState(null, '', `/tickets/${query}`)
  act(() => unmountPages())
  document.body.innerHTML = '<div id="root"></div><div data-testid="app-sidebar-rows"></div>'
  await import(/* @vite-ignore */ `${MAIN}?page=${++copy}`)
  // #1385 (slice 4): the rows Tickets gives the shared sidebar, drawn beside the page as links.
  act(() => createRoot(screen.getByTestId('app-sidebar-rows')).render(createElement(AppSidebarRows, { label: 'Ticket views' })))
  await waitFor(() => expect(page().queryByTestId('tickets-page') ?? openTicket() ?? page().queryByText('This ticket is not here')).toBeInTheDocument(), SLOW)
  // In an object: a Session is thenable, so an async function returning it bare would run it instead.
  return { session: createSession({ timeout: SESSION_TIMEOUT }) }
}

/** The app's own part of the page. */
export const page = () => within(screen.queryByTestId('tickets-app') ?? document.body)
/** The rows Tickets gives the shared sidebar, drawn as links (app-sidebar-rows.tsx). */
export const sidebar = () => screen.getByRole('navigation', { name: 'Ticket views' })

/** The list's rows, in its order. */
export const ticketRows = () => page().queryAllByTestId('row')
/** A ticket's title in the list. */
export const titleInList = (rowId: string) => ticketRows().flatMap((row) => [...row.querySelectorAll<HTMLElement>(`[data-table="tickets.ticket"][data-row="${rowId}"]`)])[0]
/** The open ticket: its panel beside the list, or the whole page. */
export const openTicket = () => page().queryByTestId('beside') ?? page().queryByTestId('full-page')
/** The number of the open ticket, once its panel shows one. */
export const openNumber = () => openTicket()?.querySelector('[data-testid=number]')?.textContent ?? undefined

/** Chooses a ticket in the list. */
export function selectTicket(session: Session, rowId: string): Session {
  return session
    .until(`the list shows ${rowId}`, () => titleInList(rowId))
    .step(`choose ${rowId}`, async () => { if (openNumber() !== rowId) act(() => { fireEvent.click(titleInList(rowId)!) }) })
    .until(`${rowId} is the open ticket`, () => openNumber() === rowId)
}
/** Waits until a ticket is open and everything the server says of it is there. */
export function ticketOpens(session: Session): Session {
  return session.until('the ticket is open', () => openTicket()?.querySelector('[data-testid=message], [data-testid=private], [data-testid=wording]'))
}
/** Chooses a line of the open ticket's "…" menu. */
export async function chooseMore(name: string) {
  fireEvent.click(await within(openTicket()!).findByTestId('more'))
  fireEvent.click(await screen.findByRole('menuitem', { name }, SLOW))
}
/** Opens a folded part of the open ticket, and gives it. */
export async function unfold(testid: string) {
  const fold = await within(openTicket()!).findByTestId(testid, {}, SLOW) as HTMLDetailsElement
  fold.open = true
  return within(fold)
}
