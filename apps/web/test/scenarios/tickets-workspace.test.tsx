// tickets-workspace (#941), each fenced scenario of
// openspec/specs/tickets-workspace/spec.md step by step: Tickets' own page
// rendered in jsdom against the real in-process server. Tickets gives the
// shared app navigation its views and types as rows (#1385), drawn beside it;
// the shared top bar is the platform's, drawn around the page when it is
// served, so it is not part of this page.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { pinning, Tickets, TicketTypes, type Ticket } from 'server/test/tickets-world'
import { test as base, expect, type Session } from '../pg-test'
import { openTicket, openTickets, page, selectTicket, sidebar, ticketOpens, ticketRows } from '../tickets-page'

const test = base.extend(pinning)
const scenario = scenarioFor(test, 'tickets-workspace')
// The shared sidebar, and the rows Tickets gives it drawn beside the page (tickets-page.ts).
const SIDEBAR = 'featherbase-sidebar, [data-testid=app-sidebar-rows]'
const BAR = 'featherbase-bar'
const NOBODY = 'nobody is named in the settings to handle tickets'
const NO_STAFF = { support_users: [], verification_admins: [], fulfillment_admins: [], approval_routes: {} }
const SETTINGS_LINK = /\/featherbase\/admin\/table\/app-setting/
type Titled = Ticket & { title: string }

/** A ticket Anjali raised, assigned by support when an assignee is named. */
async function ticket(t: Tickets, kind: string, title: string, details: Record<string, unknown>, assignee?: string): Promise<Titled> {
  await t.create(kind, details, title)
  if (assignee) await t.action('edit', { assigned_to: t.ids[assignee] }, 'Support')
  return { ...t.ticket, title }
}
const ACCESS = { email: 'anjali@example.com', scope: 'Gold sales, read only' }

/** A row of the shared navigation, by its name. */
const navRow = (name: RegExp) => [...sidebar().querySelectorAll(':scope > :is(button, a)')].find(el => name.test(el.textContent ?? '')) as HTMLElement | undefined
/** The text of the app's own page: the shared bar and navigation left out. */
function ownText() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: node => node.nodeType === 1
      ? ((node as Element).matches(`${BAR}, ${SIDEBAR}, script, style`) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)
      : NodeFilter.FILTER_ACCEPT,
  })
  const parts: string[] = []
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? '')
  return parts.join(' ').replace(/\s+/g, ' ')
}
async function expectQueue(shown: Titled, hidden: Titled) {
  await waitFor(() => {
    const titles = ticketRows().map((row) => row.textContent).join(' | ')
    expect(titles, `the list shows "${shown.title}"`).toContain(shown.title)
    expect(titles, `the list still shows "${hidden.title}"`).not.toContain(hidden.title)
  }, { timeout: 8000 })
}
/** The line that says nobody is set up to handle tickets. */
const notStaffed = () => page().queryByTestId('not-staffed')

describe('tickets-workspace', () => {
  scenario('Moving between views in the shared navigation', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    let session!: Session
    let mine: Titled, theirs: Titled
    await step('the user is support staff with tickets assigned to them', async () => {
      await t.choose('Support')
      mine = await ticket(t, 'access', 'Assigned access', ACCESS, 'Support')
      theirs = await ticket(t, 'report', 'Colleague report', { format: 'Excel' }, 'Bala')
    })
    await step('the user opens Tickets', async () => {
      ;({ session } = await openTickets(t.people.Support!))
    })
    await step("Tickets' views are listed in the shared app navigation", async () => {
      expect(sidebar(), 'the page draws the shared app navigation').toBeTruthy()
      for (const view of [/^\s*All Tickets/, /^\s*My Tickets/, /^\s*Raised By Me/])
        await waitFor(() => expect(navRow(view), `the shared navigation lists ${view}`).toBeTruthy())
    })
    await step('Tickets shows no navigation or account controls of its own', () => {
      const own = [...document.querySelectorAll('nav, [role=navigation], aside')].filter(el => !el.closest(`${BAR}, ${SIDEBAR}`))
      expect(own.map(el => el.outerHTML.slice(0, 80)), 'Tickets draws navigation of its own').toEqual([])
      expect(ownText(), 'Tickets draws account controls of its own').not.toMatch(/Signed in|Sign out|Support workspace|Requester workspace/)
    })
    await step('the user chooses the view of tickets assigned to them', () => { void session; fireEvent.click(navRow(/^My Tickets/)!) })
    await step('the queue shows only the tickets assigned to the user', () => expectQueue(mine, theirs))
  })

  scenario('Narrowing the queue to one ticket type', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    let access: Titled, dataQuality: Titled
    await step('the queue holds an access request and a data quality issue', async () => {
      await t.choose('Support')
      access = await ticket(t, 'access', 'Access in queue', ACCESS)
      const types = new TicketTypes(t)
      await types.configure()
      const title = 'Data quality in queue'
      await t.action('create', { title, original: title, kind: types.key, details: { urgency: 'Now' } }, 'Anjali')
      dataQuality = { ...t.ticket, title }
    })
    await step('the user chooses the access request type in the shared app navigation', async () => {
      await openTickets(t.people.Support!)
      fireEvent.click(await waitFor(() => { const row = navRow(/^Access/); expect(row, 'the shared navigation lists the access type').toBeTruthy(); return row! }))
    })
    await step('the queue shows the access request and not the data quality issue', () => expectQueue(access, dataQuality))
  })

  scenario('The ticket and its actions are at the top', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    let selected: Titled
    await step('the user is support staff and a new access ticket waits in the queue', async () => {
      await t.choose('Support')
      selected = await ticket(t, 'access', 'New access', ACCESS)
    })
    await step('the user opens Tickets and selects that ticket', async () => {
      const { session } = await openTickets(t.people.Support!)
      await ticketOpens(selectTicket(session, selected.row_id))
    })
    await step("the ticket's title, state and assignee are shown at the top of the page", () => {
      const open = within(openTicket()!)
      expect(open.getByTestId('title')).toHaveTextContent(selected.title)
      expect(open.getByTestId('status')).toHaveTextContent(new RegExp(selected.ticket_state, 'i'))
      expect(open.getByTestId('assign')).toBeInTheDocument()
      // No introductory text sits above the work: the first heading is the list's own.
      expect(within(screen.getByRole('main')).getAllByRole('heading')[0]).toHaveTextContent('All Tickets')
    })
    await step('the actions the user can take on it now are offered beside them', async () => {
      fireEvent.click(within(within(openTicket()!).getByTestId('actions')).getByTestId('more'))
      expect(await screen.findByRole('menuitem', { name: 'Take It' })).toBeEnabled()
    })
  })

  scenario('A change to the request is half written', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser), scope = () => within(screen.getByTestId('edit-request')).getByTestId<HTMLInputElement>('field-scope')
    let changed: Titled, other: Titled, session!: Session
    await step('Support has begun to change the scope of an access request to "Gold and silver sales"', async () => {
      await t.choose('Support')
      changed = await ticket(t, 'access', 'New access', ACCESS)
      other = await ticket(t, 'access', 'Another access', ACCESS)
      ;({ session } = await openTickets(t.people.Support!))
      await ticketOpens(selectTicket(session, changed.row_id))
      fireEvent.click(within(within(openTicket()!).getByTestId('actions')).getByTestId('more'))
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Edit Request' }))
      fireEvent.change(scope(), { target: { value: 'Gold and silver sales' } })
    })
    await step('Support opens another ticket, and then comes back', async () => {
      await ticketOpens(selectTicket(session, other.row_id))
      await waitFor(() => expect(screen.queryByTestId('edit-request')).toBeNull())
      await ticketOpens(selectTicket(session, changed.row_id))
    })
    await step('the change is still being written, and its scope reads "Gold and silver sales"', async () => {
      await screen.findByTestId('edit-request')
      expect(scope().value).toBe('Gold and silver sales')
    })
  })

  scenario('A reason half written never cancels another ticket', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser), cancel = async () => fireEvent.click(await within(openTicket()!).findByTestId('cancel'))
    let first: Titled, other: Titled, session!: Session
    await step('Support is about to cancel the ticket "New access", with the reason "Raised twice" half written', async () => {
      await t.choose('Support')
      first = await ticket(t, 'generic', 'New access', {})
      other = await ticket(t, 'generic', 'Another access', {})
      ;({ session } = await openTickets(t.people.Support!))
      await ticketOpens(selectTicket(session, first.row_id))
      await cancel()
      fireEvent.change(await screen.findByTestId('field-reason'), { target: { value: 'Raised twice' } })
    })
    await step('Support opens the ticket "Another access"', () => ticketOpens(selectTicket(session, other.row_id)))
    await step('nothing is about to be cancelled there', () => waitFor(() => expect(screen.queryByTestId('asks')).toBeNull()))
    await step('the reason is back when Support is about to cancel "New access" again', async () => {
      await ticketOpens(selectTicket(session, first.row_id))
      await cancel()
      expect(await screen.findByTestId('field-reason')).toHaveValue('Raised twice')
    })
  })

  scenario('The people who set up Tickets are told that nobody handles them', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    await step(NOBODY, async () => { await t.setup(); await t.configure(NO_STAFF) })
    await step('a System Manager opens Tickets', () => openTickets(admin as TestClient))
    await step('they are told that no ticket can be assigned yet, and led to the settings', () => {
      expect(notStaffed()).toHaveTextContent('Nobody is set up to handle tickets yet')
      expect(within(notStaffed()!).getByRole('link')).toHaveAttribute('href', expect.stringMatching(SETTINGS_LINK))
    })
  })

  scenario('Someone who cannot change the settings is not led to them', async ({ admin, createUser }, step) => {
    const t = new Tickets(admin, createUser)
    await step(NOBODY, async () => { await t.setup(); await t.configure(NO_STAFF) })
    await step('Anjali opens Tickets', () => openTickets(t.people.Anjali!))
    await step('nothing leads her to the settings', () => {
      expect(notStaffed()).toBeNull()
      expect([...document.querySelectorAll('#root a')].map((a) => a.getAttribute('href') ?? '').filter((href) => SETTINGS_LINK.test(href))).toEqual([])
    })
  })
})
