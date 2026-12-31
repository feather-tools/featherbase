// app-navigation (#1954): a record opens on its app's own page, for a System Manager too, and the Admin's address of one
// goes on to it. Proved with the real Tickets, which has a page for its tickets.
// why pretend server: two app catalogs no app in this repository gives: one that has a page for a Person, and one without
// Tickets for someone who can use the Admin; one that is slow or never answers; and the hand-off to an Admin at another web address,
// which only a site with two addresses has. Everything else each test reads is the real server's.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { TestClient } from 'feather-testing-postgres'
import { afterEach, beforeEach, describe, expect, vi } from 'vitest'
import { STARRED_PATH, rowHref, tableHref } from 'shared'
import { sql } from 'server/src/db'
import { pageCalls, platformCallsForThisPage, platformCallsOf } from '@featherbase/ui-kit'
import { pinning, Tickets } from 'server/test/tickets-world'
import { makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { forgetAdminShown } from '../../src/lib/admin-shown'
import { api } from '../../src/lib/api'
import { pageLoad } from '../../src/lib/page-load'
import { test as base, renderApp } from '../pg-test'
import { openTickets, selectTicket, ticketOpens } from '../tickets-page'
import { barOver, closeBar, left } from '../app-with-bar'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(pinning)
const scenario = scenarioFor(test, 'app-navigation')
const ALARM = 'Freezer alarm'

let sentOn: ReturnType<typeof vi.fn<(path: string) => void>>
beforeEach(() => {
  vi.stubGlobal('scrollTo', () => {})
  sentOn = vi.fn()
  vi.spyOn(pageLoad, 'replace').mockImplementation(sentOn)
})
afterEach(() => { closeBar(); cleanup(); platformCallsForThisPage(platformCallsOf(api)); vi.unstubAllGlobals(); vi.restoreAllMocks() })

/** An address opened as a page load of its own: pasted, from an email, in a new tab. `how`: what the browser says of it. */
async function load(path: string, as: TestClient, how: 'navigate' | 'reload' | 'back_forward' = 'navigate') {
  cleanup()
  forgetAdminShown()
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: how, name: new URL(path, 'http://localhost').href } as never])
  await renderApp(path, as)
}
const adminForm = async (name: string | RegExp = ALARM) =>
  expect(await screen.findByRole('heading', { level: 1, name: new RegExp(typeof name === 'string' ? name : name.source) })).toBeInTheDocument()
const ticketPage = (t: Tickets) => `/tickets/?ticket=${t.ticket.row_id}`
const ticketInAdmin = (t: Tickets) => rowHref('tickets.ticket', t.ticket.row_id)
async function aTicket(admin: TestClient, createUser: ConstructorParameters<typeof Tickets>[1]) {
  const t = new Tickets(admin, createUser)
  await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
  return t
}
async function anErrand(admin: TestClient) {
  await makeTable(admin, { name: 'Own Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: 'Own Errand', row: { row_id: 'E-1', title: 'Call the electrician' } })
}

describe('links', () => {
  scenario('A System Manager finds a ticket by search', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step('the ticket "Freezer alarm"', async () => { t = await aTicket(admin, createUser) })
    await step(/searches the Admin/, async () => {
      await renderApp('/featherbase/admin', admin)
      fireEvent.click(await screen.findByTestId('command-field'))
      fireEvent.change(screen.getByPlaceholderText(/search/i), { target: { value: 'Freezer' } })
    })
    await step(/leads to its page in Tickets/, async () => {
      const found = await screen.findAllByTestId('awesomebar-doc')
      expect(found.map((a) => a.getAttribute('href'))).toContain(ticketPage(t))
      const went = vi.spyOn(pageLoad, 'assign').mockImplementation(() => {})
      fireEvent.click(found.find((a) => a.getAttribute('href') === ticketPage(t))!)
      expect(went).toHaveBeenCalledWith(ticketPage(t))
    })
  })

  scenario('A ticket last opened in the Admin', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/last opened the ticket/, async () => {
      t = await aTicket(admin, createUser)
      await admin.post('/api/events', { events: [{ kind: 'row', key: `row:tickets.ticket/${t.ticket.row_id}`, label: t.ticket.row_id, sub: 'tickets.ticket', path: ticketInAdmin(t), at: Date.now() - 60_000 }] })
    })
    await step(/away from any app/, async () => { await renderApp(STARRED_PATH, admin) })
    await step('it leads to its page in Tickets', async () => {
      const recents = within(await screen.findByTestId('sidebar-recents'))
      await waitFor(() => expect(recents.getByRole('link', { name: new RegExp(ALARM) })).toHaveAttribute('href', ticketPage(t)))
    })
  })

  test("a record of the platform's own that an app has a page for stays the Admin's for a System Manager", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (input === '/api/app_catalog'
      ? Response.json([{ name: 'staffroom', title: 'Staff Room', href: '/staffroom/', recordPages: { Person: '/staffroom/?person={row}' } }]) : real(input, init)))
    await admin.put('/api/stars', { table: 'Person', row_id: t.ids.Anjali! })
    await renderApp(STARRED_PATH, admin)
    const page = within(await screen.findByTestId('starred-page'))
    expect(await page.findByRole('link', { name: /Anjali/ })).toHaveAttribute('href', rowHref('Person', t.ids.Anjali!))
  })
})

describe("the Admin's address, from outside", () => {
  scenario('A pasted Admin address', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step('the ticket "Freezer alarm"', async () => { t = await aTicket(admin, createUser) })
    for (const who of [admin, t.people.Support!]) {
      sentOn.mockClear()
      if (who === admin) await step(/opens its Admin address/, () => load(`${ticketInAdmin(t)}#comment-C-1`, who))
      else await load(`${ticketInAdmin(t)}#comment-C-1`, who)
      await waitFor(() => expect(sentOn.mock.calls).toEqual([[`${ticketPage(t)}#comment-C-1`]]))
      expect(screen.queryByTestId('form-view')).toBeNull()
      sessionStorage.clear()
    }
    await step(/they are on its page in Tickets/, () => expect(sentOn).toHaveBeenCalledTimes(1))
  })

  scenario("The Admin's page shows where there is no app's page to open", async ({ admin, createUser }, step, { case: which }) => {
    let address = '', name = ALARM
    await step(/^a record in /, async () => {
      if (which!.startsWith('a Table')) {
        await anErrand(admin)
        return void (address = rowHref('Own Errand', 'E-1'), name = 'Call the electrician')
      }
      const t = await aTicket(admin, createUser)
      address = ticketInAdmin(t)
      // The catalog names only the apps the person may open.
      const real = globalThis.fetch
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (input === '/api/app_catalog' ? Response.json([]) : real(input, init)))
    })
    await step(/opens its Admin address/, () => load(address, admin))
    await step(/shows, with no error/, async () => {
      await adminForm(name)
      expect(sentOn).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).toBeNull()
    })
  })

  test("a page of the app closed by the person's jobs is no place to send someone who can use the Admin (#1772)", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    await admin.put('/api/stars', { table: 'tickets.ticket', row_id: t.ticket.row_id })
    // Tickets closes no page of its own, so the catalog says this one is closed to whoever asks.
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const answer = await real(input, init)
      if (input !== '/api/app_catalog') return answer
      const apps = await answer.json() as { name: string }[]
      return Response.json(apps.map((app) => (app.name === 'tickets' ? { ...app, closedPages: [{ address: ticketPage(t), title: 'Ticket', needs: ['Answer Tickets'] }] } : app)))
    })
    await load(ticketInAdmin(t), admin)
    await adminForm()
    expect(sentOn).not.toHaveBeenCalled()
    expect(screen.queryByTestId('open-in-app')).toBeNull()
    await load(STARRED_PATH, admin)
    expect(await within(await screen.findByTestId('starred-page')).findByRole('link', { name: new RegExp(ALARM) })).toHaveAttribute('href', ticketInAdmin(t))
    // Without the Admin there is only the app, which names the job that opens the page.
    await load(ticketInAdmin(t), t.people.Anjali!)
    await waitFor(() => expect(sentOn.mock.calls).toEqual([[ticketPage(t)]]))
  })

  test("a record of an app that is switched off stays in the Admin, which says why it can't be shown", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    await admin.post('/api/set_app_enabled', { name: 'tickets', enabled: false })
    await load(ticketInAdmin(t), admin)
    await screen.findByTestId('sidebar-top')
    await waitFor(() => expect(document.querySelector('main')).toHaveTextContent("App tickets is disabled or unavailable"))
    expect(sentOn).not.toHaveBeenCalled()
  })

  scenario("The app's page sends the person back at once", async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/leads straight back/, async () => { t = await aTicket(admin, createUser) })
    await step('someone opens that address', async () => {
      await load(ticketInAdmin(t), admin)
      await waitFor(() => expect(sentOn).toHaveBeenCalledTimes(1))
      sentOn.mockClear()
      await load(ticketInAdmin(t), admin)
    })
    await step(/sent nowhere again/, async () => {
      await adminForm()
      expect(sentOn).not.toHaveBeenCalled()
    })
  })

  scenario('A record the app would not show', async ({ admin, createUser }, step, { record }) => {
    let address = ''
    await step(/the Admin's address of/, async () => {
      const t = await aTicket(admin, createUser)
      address = ticketInAdmin(t)
      if (record!.includes('retired')) await sql`update tickets.ticket set retired_at = now(), retired_reason = 'Raised twice' where row_id = ${t.ticket.row_id}`
      else address = rowHref('tickets.ticket', 'FT-99999')
    })
    await step(/opens it from outside/, () => load(address, admin))
    await step(/they stay in the Admin/, async () => {
      await waitFor(() => expect(document.querySelector('main')).toHaveTextContent(record!.includes('retired') ? /Retired.*Raised twice/ : /No Ticket has the ID “FT-99999”/))
      expect(sentOn).not.toHaveBeenCalled()
    })
  })

  scenario('The same link twice, without the Admin', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/address of their ticket/, async () => {
      t = await aTicket(admin, createUser)
      expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
    })
    await step(/open it twice/, async () => {
      for (const times of [1, 2]) {
        await load(ticketInAdmin(t), t.people.Anjali!)
        await waitFor(() => expect(sentOn).toHaveBeenCalledTimes(times))
      }
    })
    await step(/both times/, () => expect(sentOn.mock.calls).toEqual([[ticketPage(t)], [ticketPage(t)]]))
  })

  test("a page that keeps leading someone without the Admin back is given up in the end", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    for (let i = 0; i < 8; i++) {
      await load(ticketInAdmin(t), t.people.Anjali!)
      await act(() => new Promise((done) => setTimeout(done, 300)))
    }
    expect(sentOn).toHaveBeenCalledTimes(5)
  })

  test('someone without the Admin who comes back to a link now and then is never given up', async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    const now = Date.now.bind(Date)
    let later = 0
    vi.spyOn(Date, 'now').mockImplementation(() => now() + later)
    for (let times = 1; times <= 7; times++, later += 3_000) {
      await load(ticketInAdmin(t), t.people.Anjali!)
      await waitFor(() => expect(sentOn).toHaveBeenCalledTimes(times))
    }
  }, 30_000)

  test('someone who lands in an app waits for a slow server, and goes on', async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (input === '/api/app_catalog') await new Promise((done) => setTimeout(done, 4_000))
      return real(input, init)
    })
    forgetAdminShown()
    await renderApp(ticketInAdmin(t), t.people.Anjali!, { user: { row_id: t.people.Anjali!.user!, landing: '/tickets/' } as never })
    await waitFor(() => expect(sentOn.mock.calls).toEqual([[ticketPage(t)]]), { timeout: 8_000 })
  }, 30_000)

  scenario('The server does not answer', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/never says which apps/, async () => {
      t = await aTicket(admin, createUser)
      const real = globalThis.fetch
      vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => (input === '/api/app_catalog' ? new Promise(() => {}) : real(input, init)))
    })
    await step(/opens the Admin's address/, () => load(ticketInAdmin(t), admin))
    await step(/the Admin's page for it shows/, async () => {
      await adminForm()
      expect(sentOn).not.toHaveBeenCalled()
    })
  })

  test('an address that names a tab of the form stays', async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    const path = { steps: [{ screen: 'row', table: 'tickets.ticket', row: t.ticket.row_id, view: 'links' }], at: 0 }
    await load(`${ticketInAdmin(t)}?path=${encodeURIComponent(JSON.stringify(path))}`, admin)
    await adminForm()
    expect(sentOn).not.toHaveBeenCalled()
  })

  test("a record opened to the whole page from its list's pane goes on when its address is copied", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    const path = { steps: [{ screen: 'list', table: 'tickets.ticket', pane: { table: 'tickets.ticket', row: t.ticket.row_id } }, { screen: 'row', table: 'tickets.ticket', row: t.ticket.row_id }], at: 1 }
    await load(`${ticketInAdmin(t)}?path=${encodeURIComponent(JSON.stringify(path))}`, admin)
    await waitFor(() => expect(sentOn.mock.calls).toEqual([[ticketPage(t)]]))
  })
})

describe('the Admin on purpose', () => {
  scenario("A row of the Admin's own list", async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/is on the Admin's list of tickets/, async () => {
      t = await aTicket(admin, createUser)
      await load(tableHref('tickets.ticket'), admin)
    })
    await step(/they click the ticket/, async () => {
      const row = await waitFor(() => {
        const link = [...document.querySelectorAll<HTMLAnchorElement>('main a')].find((a) => a.getAttribute('href')?.startsWith(ticketInAdmin(t)))
        expect(link).toBeTruthy()
        return link!
      })
      fireEvent.click(row)
    })
    await step('its page in the Admin shows', async () => {
      await adminForm()
      expect(sentOn).not.toHaveBeenCalled()
    })
    await step(/load the page again/, async () => {
      for (const how of ['reload', 'back_forward'] as const) {
        await load(ticketInAdmin(t), admin, how)
        await adminForm()
      }
      expect(sentOn).not.toHaveBeenCalled()
    })
  })

  test("a link on the Admin's pages opened in a new tab says so in its address; a pasted one doesn't", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    await load('/featherbase/admin/all-tables', admin)
    await screen.findByTestId('sidebar-top')
    const went: string[] = []
    for (const rel of ['', 'noreferrer']) {
      const link = Object.assign(document.createElement('a'), { href: ticketInAdmin(t), rel })
      document.body.append(link)
      // The browser reads the link's address once the click has been heard.
      window.addEventListener('click', (event) => { event.preventDefault(); went.push(link.getAttribute('href')!) }, { once: true })
      fireEvent.click(link, { metaKey: true })
      await waitFor(() => expect(link).toHaveAttribute('href', ticketInAdmin(t)))
      link.remove()
    }
    expect(went).toEqual([`${ticketInAdmin(t)}?in_admin=1`, ticketInAdmin(t)])
  })

  scenario('Open in Featherbase from a ticket', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/is on the page of the ticket/, async () => {
      t = await aTicket(admin, createUser)
      platformCallsForThisPage(pageCalls)
      const { session } = await openTickets(admin)
      barOver({ name: 'tickets', title: 'Tickets' }, admin)
      await ticketOpens(selectTicket(session, t.ticket.row_id))
    })
    let address = ''
    await step('they choose Open in Featherbase', async () => {
      const link = await screen.findByRole('link', { name: 'Open in Featherbase' })
      await act(async () => { fireEvent.click(link) })
      await waitFor(() => expect(left).toHaveLength(1))
      address = left[0]!
    })
    await step(/shows, and stays/, async () => {
      closeBar()
      platformCallsForThisPage(platformCallsOf(api))
      await load(address, admin)
      await adminForm()
      expect(sentOn).not.toHaveBeenCalled()
    })
  }, 60_000)

  test("on an app's own web address, Open in Featherbase in a new tab leads to the record through the hand-off", async ({ admin, createUser }) => {
    const t = await aTicket(admin, createUser)
    const real = globalThis.fetch
    const asked = vi.fn()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (input === '/api/brand') return Response.json({ app_name: 'Featherbase', opens: 'tickets' })
      if (input !== '/api/open_admin') return real(input, init)
      asked(JSON.parse(String(init!.body)))
      return Response.json({ handoff: 'https://admin.example/api/handoff/start?ticket=T' })
    })
    const tab = { opener: window, location: { href: 'about:blank' }, close: vi.fn() }
    vi.spyOn(window, 'open').mockReturnValue(tab as never)
    platformCallsForThisPage(pageCalls)
    const { session } = await openTickets(admin)
    barOver({ name: 'tickets', title: 'Tickets' }, admin)
    await ticketOpens(selectTicket(session, t.ticket.row_id))
    const link = await screen.findByRole('link', { name: 'Open in Featherbase' })
    await act(() => new Promise((done) => setTimeout(done, 300))) // the bar has read which app this address opens
    for (const [how, init] of [['click', { metaKey: true }], ['auxclick', { button: 1 }]] as const) {
      asked.mockClear()
      tab.location.href = 'about:blank'
      const event = new MouseEvent(how, { bubbles: true, cancelable: true, composed: true, ...init })
      act(() => { link.dispatchEvent(event) })
      await waitFor(() => expect(tab.location.href).toBe('https://admin.example/api/handoff/start?ticket=T'))
      expect([event.defaultPrevented, tab.opener, asked.mock.calls.at(-1)]).toEqual([true, null, [{ next: `${ticketInAdmin(t)}?in_admin=1` }]])
    }
    expect(left).toEqual([])
  }, 60_000)

  scenario('Open in Featherbase is not offered without the Admin', async ({ admin, createUser }, step) => {
    let t!: Tickets
    await step(/is on the page of their ticket/, async () => {
      t = new Tickets(admin, createUser)
      await t.setup()
      await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
      expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
      platformCallsForThisPage(pageCalls)
      const { session } = await openTickets(t.people.Anjali!)
      await ticketOpens(selectTicket(session, t.ticket.row_id))
    })
    await step(/is not offered/, async () => {
      await waitFor(() => expect(screen.getAllByRole('button', { name: `Star: ${ALARM}` })[0]).toBeEnabled())
      expect(screen.queryByRole('link', { name: 'Open in Featherbase' })).toBeNull()
    })
  })
})
