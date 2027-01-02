// app-navigation (#1744): opening a record keeps the person in the app, on Tickets' own page with the platform's bar
// over it, against the in-process server.
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, vi } from 'vitest'
import { inAdmin, openRecordIn, rowHref, withOpenRecord } from 'shared'
import { sql } from 'server/src/db'
import { scenarioFor } from 'server/test/scenario'
import { ADMINISTRATOR, pinning, Tickets } from 'server/test/tickets-world'
import { grantRole, makeTable } from 'server/test/fixtures'
import { test as base } from '../pg-test'
import { forgetOpens } from '@featherbase/ui-kit'
import { chooseMore, openTicket, openTickets, ticketOpens } from '../tickets-page'
import { barOver, closeBar, left, noRecordOpen, onTheWholePage, paneRoot, recordOpen } from '../app-with-bar'

const test = base.extend(pinning)
const scenario = scenarioFor(test, 'app-navigation')
const APP = { name: 'tickets', title: 'Tickets' }

afterEach(() => { closeBar(); vi.restoreAllMocks(); forgetOpens(); window.history.replaceState(null, '', '/') })

/** The requester's name as the open ticket draws it. */
const requester = (t: Tickets) => openTicket()?.querySelector<HTMLElement>(`[data-table="Person"][data-row="${t.ids.Anjali}"]`) ?? null
const link = (t: Tickets) => waitFor(() => { expect(requester(t)).toHaveAttribute('data-record-link', 'link'); return requester(t)! })
async function open(t: Tickets, actor: string, address = `?ticket=${t.ticket.row_id}`) {
  const { session } = await openTickets(t.people[actor]!, address)
  barOver(APP, t.people[actor]!)
  await ticketOpens(session)
}
async function openHerRecord(t: Tickets) {
  await open(t, ADMINISTRATOR)
  fireEvent.click(await link(t))
  return recordOpen('Anjali')
}
/** Tickets is still the page, showing the ticket. */
function stillInTickets() {
  expect(window.location.pathname).toBe('/tickets/')
  expect(left).toEqual([])
  expect(openTicket()).toBeInTheDocument()
}
const back = () => act(async () => { window.history.back(); await new Promise((r) => setTimeout(r, 50)) })

scenario('Open a person from a ticket', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step('Anjali has raised a ticket, and a System Manager is reading it in Tickets', async () => { await t.complaint(); await open(t, ADMINISTRATOR) })
  const before = window.location.search
  await step("the System Manager opens Anjali's name", async () => { fireEvent.click(await link(t)) })
  await step("Anjali's record is shown", async () => {
    const record = await recordOpen('Anjali')
    expect(await record.findByText('anjali@people.example.test')).toBeInTheDocument()
  })
  await step('the System Manager is still in Tickets, with the ticket as it was', () => {
    stillInTickets()
    expect(window.location.search.startsWith(before)).toBe(true)
  })
}, 60_000)

scenario('Close the record', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step("a System Manager has opened Anjali's record from her ticket in Tickets", async () => { await t.complaint(); record = await openHerRecord(t) })
  await step('they close the record', () => userEvent.click(record.getByRole('button', { name: 'Close' })))
  await step('only the ticket is shown', async () => { await noRecordOpen(); stillInTickets(); expect(openRecordIn(window.location.search)).toBeNull() })
  await step("the keyboard is back on Anjali's name", () => waitFor(() => {
    // Her name stands in the ticket's history too, which may come after it was opened.
    expect(openTicket()).toContainElement(document.activeElement as HTMLElement)
    expect(document.activeElement).toHaveAttribute('data-row', t.ids.Anjali)
  }))
}, 60_000)

scenario("Someone who can't use the Admin opens a person from a ticket", async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step("Anjali has raised a ticket, everyone may read people, and Anjali can't use the Admin", async () => {
    await t.complaint()
    await grantRole(admin, { role: 'All', table: 'Person', can_read: true })
    expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step('Anjali opens her own name from the ticket in Tickets', async () => { await open(t, 'Anjali'); fireEvent.click(await link(t)) })
  await step('her record is shown, still in Tickets', async () => {
    const record = await recordOpen('Anjali')
    expect(await record.findByText('anjali@people.example.test')).toBeInTheDocument()
    stillInTickets()
  })
  await step('nothing there leads to the Admin', () => {
    expect(paneRoot().queryByText('Open In The Admin')).toBeNull()
    expect(paneRoot().queryAllByRole('link').filter((a) => a.getAttribute('href')!.includes('/admin/'))).toEqual([])
  })
}, 60_000)

scenario('Someone who may not read people sees a name as plain text', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step('Anjali has raised a ticket, and may not read people', async () => {
    await t.complaint()
    const me = await t.people.Anjali!.get<{ capabilities: { tables: string[] } }>('/api/whoami')
    expect(me.capabilities.tables).not.toContain('Person')
  })
  await step('Anjali opens the ticket in Tickets', () => open(t, 'Anjali'))
  await step("the requester's name is plain text", async () => {
    await waitFor(() => expect(requester(t)).toBeInTheDocument())
    // Long enough for the question about what Anjali may read to have been answered.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(requester(t)).toHaveAttribute('data-record-link', 'text')
  })
}, 60_000)

scenario('A link from a colleague to a record the person may not read', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step('Anjali may not read people', () => t.complaint())
  await step("Anjali follows a colleague's link to a person's record in Tickets", () =>
    open(t, 'Anjali', withOpenRecord(`?ticket=${t.ticket.row_id}`, { table: 'Person', row: t.ids.Bala! })))
  await step("she is told she can't see the record, and not whose it is", async () => {
    const record = await recordOpen('Not Available')
    expect(record.getByText("You can't see this record, or it is no longer there.")).toBeInTheDocument()
    expect(document.querySelector('featherbase-record')!.shadowRoot!.querySelector('aside')).not.toHaveTextContent(/Bala|psn_/)
  })
}, 60_000)

scenario("From one person's record to another and back", async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step("Anjali's record says Bala's replaced it, and a System Manager has opened it from her ticket in Tickets", async () => {
    await t.complaint()
    await sql`update person set replaced_by = ${t.ids.Bala!}, enabled = false where row_id = ${t.ids.Anjali!}`
    record = await openHerRecord(t)
  })
  await step("they open Bala's record from Anjali's", async () => { fireEvent.click(await record.findByRole('link', { name: /^Bala/ })) })
  await step("Bala's record is shown, still in Tickets", async () => { record = await recordOpen('Bala'); stillInTickets() })
  await step('they go back', async () => { await userEvent.click(await record.findByRole('button', { name: 'Anjali' })) })
  await step("Anjali's record is shown", async () => { await recordOpen('Anjali'); stillInTickets() })
  await step('they go back with the browser', back)
  await step('only the ticket is shown', async () => { await noRecordOpen(); stillInTickets() })
}, 60_000)

scenario('Read a person on the whole page', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step("a System Manager has opened Anjali's record from her ticket in Tickets", async () => { await t.complaint(); record = await openHerRecord(t) })
  const ticket = openTicket()
  await step('they give the record the whole page', async () => { await userEvent.click(await record.findByRole('button', { name: 'Full Page' })) })
  await step("Anjali's record has the page, still in Tickets", async () => {
    await waitFor(() => expect(onTheWholePage()).toBe(true))
    record = await recordOpen('Anjali')
    stillInTickets()
  })
  await step('they go back', () => userEvent.click(record.getByRole('button', { name: 'Back To Tickets' })))
  await step('the ticket is shown as it was', async () => {
    await noRecordOpen()
    expect(onTheWholePage()).toBe(false)
    stillInTickets()
    expect(openTicket()).toBe(ticket)
  })
}, 60_000)

scenario('Load the page again', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step("a System Manager has opened Anjali's record from her ticket in Tickets", async () => { await t.complaint(); await openHerRecord(t) })
  await step('they load the page again', async () => {
    const at = window.location.search
    closeBar()
    await open(t, ADMINISTRATOR, at)
  })
  await step("Anjali's record is still open beside her ticket", async () => { await recordOpen('Anjali'); stillInTickets() })
}, 60_000)

/** A made-up Table of stores, which no app has a page for. */
async function stores(t: Tickets, admin: Tickets['admin'], role: string, write: boolean) {
  await t.setup()
  await makeTable(admin, { name: 'Store', id_pattern: 'prompt', title_column: 'store_name', columns: ['store_name', 'phone'] })
  await grantRole(admin, { table: 'Store', role, can_read: true, can_write: write })
  await admin.post('/api/save_row', { table: 'Store', row: { row_id: 'LKS', store_name: 'Lakeside', phone: '214' } })
}
const phone = async (admin: Tickets['admin']) => (await admin.get<{ phone: string }>('/api/table/Store/LKS')).phone
async function openLakeside(t: Tickets, actor: string) {
  await openTickets(t.people[actor]!, withOpenRecord('', { table: 'Store', row: 'LKS' }))
  barOver(APP, t.people[actor]!)
  const record = await recordOpen(/^Lakeside/)
  await record.findByText('214')
  return record
}

scenario("Correct a store's phone number", async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step('the store "Lakeside" is open in an app, and the user may change stores', async () => {
    await stores(t, admin, 'Tickets Support', true)
    record = await openLakeside(t, 'Support')
  })
  await step('they correct its phone number and save', async () => {
    await userEvent.click(await record.findByRole('button', { name: 'Edit' }))
    const box = await record.findByRole('textbox', { name: /phone/i })
    fireEvent.change(box, { target: { value: '220' } })
    // Leaving with it unsaved asks first.
    await userEvent.click(record.getByRole('button', { name: 'Close' }))
    await userEvent.click(await paneRoot().findByRole('button', { name: 'Stay' }))
    expect(box).toHaveValue('220')
    await userEvent.click(record.getByRole('button', { name: 'Save' }))
  })
  await step('the store has the new number', async () => {
    await waitFor(async () => expect(await phone(admin)).toBe('220'))
    expect(await record.findByText('220')).toBeInTheDocument()
  })
}, 60_000)

scenario('Someone who may only read the store', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  let record!: Awaited<ReturnType<typeof recordOpen>>
  await step('the store "Lakeside" is open in an app, and the user may only read stores', async () => {
    await stores(t, admin, 'All', false)
    record = await openLakeside(t, 'Anjali')
  })
  await step('they look for a way to change it', () => new Promise((resolve) => setTimeout(resolve, 500)))
  await step('there is none', () => {
    expect(record.queryByRole('button', { name: 'Edit' })).toBeNull()
    expect(record.queryAllByRole('textbox')).toEqual([])
  })
}, 60_000)

scenario('Open a record from the search', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  let page!: ReturnType<typeof barOver>
  await step('a System Manager is in Tickets', async () => {
    await stores(t, admin, 'All', false)
    await openTickets(admin)
    page = barOver(APP, admin)
  })
  await step('they search for "Lakeside" and choose the store', async () => {
    fireEvent.click(await page.sidebar.findByTestId('command-field'))
    fireEvent.change(await page.bar.findByLabelText('Search or type a command'), { target: { value: 'Lakeside' } })
    fireEvent.click(await page.bar.findByTestId('awesomebar-doc', {}, { timeout: 15_000 }))
  })
  await step("the store's record is shown, still in Tickets", async () => {
    await recordOpen(/^Lakeside/)
    expect(window.location.pathname).toBe('/tickets/')
    expect(left).toEqual([])
  })
}, 60_000)

test("Tickets' address names the open ticket, so loading the page again finds it", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  const { session } = await openTickets(t.people.Anjali!, '')
  await ticketOpens(session)
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('ticket')).toBe(t.ticket.row_id))
}, 60_000)

test("opening a sub-ticket puts its own id in Tickets' address", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint('Freezer alarm')
  const parent = t.ticket.row_id
  await t.action('create', { title: 'Order the part', original: 'Order the part', kind: 'freshness', details: {}, parent_ticket: parent }, 'Anjali')
  await open(t, 'Anjali', `?ticket=${parent}`)
  fireEvent.click(within(await within(openTicket()!).findByTestId('sub-tickets')).getByRole('link', { name: /Order the part/ }))
  await waitFor(() => expect(within(openTicket()!).getByTestId('title')).toHaveTextContent('Order the part'))
  expect(new URLSearchParams(window.location.search).get('ticket')).toBe(t.ticket.row_id)
}, 60_000)

test("going back to another of Tickets' lists shows that list", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  const { session } = await openTickets(t.people.Support!, `?all&ticket=${t.ticket.row_id}`)
  await ticketOpens(session)
  const heading = () => within(screen.getByRole('main')).getAllByRole('heading')[0]!.textContent
  expect(heading()).toContain('All Tickets')
  act(() => { window.history.pushState(null, '', '/tickets/?raised'); window.dispatchEvent(new PopStateEvent('popstate')) })
  await waitFor(() => expect(heading()).toContain('Raised By Me'))
  await back()
  await waitFor(() => expect(heading()).toContain('All Tickets'))
}, 60_000)

test("opening a person from a ticket's Share box puts the box away", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  // The kit asks which Tables the person may read with the browser's cookie, which this in-process server isn't sent.
  const bridge = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => (input === '/api/navigable_tables' ? admin.fetch(input) : bridge(input, init)))
  forgetOpens()
  await open(t, ADMINISTRATOR)
  // "…" offers Share once the platform has said that they may.
  await waitFor(() => expect(openTicket()!.querySelector('[data-testid=share-button]')).not.toBeNull())
  await chooseMore('Share')
  fireEvent.click(await within(await screen.findByTestId('share-panel')).findByRole('link', { name: /^Anjali/ }))
  await recordOpen('Anjali')
  expect(screen.queryByTestId('share-panel')).toBeNull()
}, 60_000)

test('a record opened in the app is offered in the Admin only to someone who can use it', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.complaint()
  const record = await openHerRecord(t)
  expect(await record.findByRole('link', { name: 'Open In The Admin' })).toHaveAttribute('href', inAdmin(rowHref('Person', t.ids.Anjali!)))
}, 60_000)
