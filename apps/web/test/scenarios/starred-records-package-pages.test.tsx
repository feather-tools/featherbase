// starred-records (#1683): the star on an app's own page, proved in the real Tickets page, and where a starred
// record opens for someone who can't use the Admin. The Admin's own screens are in starred-records.test.tsx.
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { STARRED_PATH } from 'shared'
import { pinning, Tickets } from 'server/test/tickets-world'
import { grantRole, makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { api } from '../../src/lib/api'
import { onPlatformChange, STARS_TOPIC, pageCalls, platformCallsForThisPage, platformCallsOf } from '@featherbase/ui-kit'
import tickets from '../../../../example-apps/tickets/featherbase.json'
import { test as base, renderApp } from '../pg-test'
import { openTickets, selectTicket, ticketOpens } from '../tickets-page'
import { barOver, closeBar, left, recordOpen } from '../app-with-bar'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(pinning)
const scenario = scenarioFor(test, 'starred-records')
const ALARM = 'Freezer alarm'
const CALL = 'Call the electrician'

beforeEach(() => { vi.stubGlobal('scrollTo', () => {}) })
// This process also loads the Admin's client, which would be the default: Tickets gets its own page's, as in a browser.
const asAPackagePage = () => platformCallsForThisPage(pageCalls)
afterEach(() => { closeBar(); cleanup(); platformCallsForThisPage(platformCallsOf(api)); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const titles = async (t: Tickets) => (await t.people.Anjali!.get<{ stars: { title: string }[] }>('/api/stars')).stars.map((s) => s.title)

scenario('Star a ticket in Tickets', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  const list = () => within(document.querySelector<HTMLElement>('.ticket-list')!)
  let session!: Awaited<ReturnType<typeof openTickets>>['session']
  await step(/in the user's list in Tickets/, async () => {
    await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
    asAPackagePage()
    session = (await openTickets(t.people.Anjali!)).session
  })
  await step('the user stars it there', async () => {
    const star = await list().findByRole('button', { name: `Star: ${ALARM}` })
    await waitFor(() => expect(star).toBeEnabled())
    const sent = vi.spyOn(globalThis, 'fetch')
    fireEvent.click(star)
    // It goes out as the tab's own sign-in, from the version of Tickets this page was built for.
    await waitFor(() => expect(sent.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]?.headers).toMatchObject({
      Authorization: `Bearer ${t.people.Anjali!.token}`, 'X-Featherbase-App-Version': expect.stringContaining(`tickets@${tickets.version}`) }))
  })
  await step(/both show it as starred/, async () => {
    await waitFor(() => expect(list().getByRole('button', { name: `Star: ${ALARM}` })).toHaveAttribute('aria-pressed', 'true'))
    await ticketOpens(selectTicket(session, t.ticket.row_id))
    const page = within(document.querySelector<HTMLElement>('.ticket-header')!)
    await waitFor(() => expect(page.getByRole('button', { name: `Star: ${ALARM}` })).toHaveAttribute('aria-pressed', 'true'))
  })
  await step(/among the user's starred records/, async () => { await waitFor(async () => expect(await titles(t)).toEqual([ALARM])) })
})

scenario('Someone without the Admin opens a starred ticket', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step("the user can't use the Admin", async () => {
    await t.setup()
    expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step(/has starred the ticket/, async () => {
    await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
    await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
    await grantRole(admin, { table: 'Star Errand', role: 'All', can_read: true })
    await t.people.Anjali!.put('/api/stars', { table: 'tickets.ticket', row_id: t.ticket.row_id })
    await t.people.Anjali!.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  })
  await step('the user opens their starred records', async () => { await renderApp(STARRED_PATH, t.people.Anjali!) })
  await step('"Freezer alarm" leads to its page in Tickets', async () => {
    const page = within(await screen.findByTestId('starred-page'))
    expect(await page.findByRole('link', { name: ALARM })).toHaveAttribute('href', `/tickets/?ticket=${t.ticket.row_id}`)
  })
  await step(/is plain text/, async () => {
    const page = within(await screen.findByTestId('starred-page'))
    expect(await page.findByText(CALL)).toBeInTheDocument()
    expect(page.queryByRole('link', { name: CALL })).toBeNull()
  })
})

scenario('A System Manager opens a starred ticket', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step(/has starred the ticket/, async () => {
    await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
    await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
    await admin.put('/api/stars', { table: 'tickets.ticket', row_id: t.ticket.row_id })
    await admin.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  })
  await step('they open their starred records', async () => { await renderApp(STARRED_PATH, admin) })
  const page = async () => within(await screen.findByTestId('starred-page'))
  await step('"Freezer alarm" leads to its page in Tickets', async () => {
    const link = await (await page()).findByRole('link', { name: ALARM })
    await waitFor(() => expect(link).toHaveAttribute('href', `/tickets/?ticket=${t.ticket.row_id}`))
  })
  await step(/leads to its page in the Admin/, async () =>
    expect((await page()).getByRole('link', { name: CALL })).toHaveAttribute('href', expect.stringContaining('/admin/table/')))
})

scenario('Open a starred errand while in an app', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  await step("the user can't use the Admin", async () => {
    await t.setup()
    expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step(/has starred the errand/, async () => {
    await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
    await grantRole(admin, { table: 'Star Errand', role: 'All', can_read: true })
    await t.people.Anjali!.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  })
  await step('the user opens it from the sidebar of an app', async () => {
    await openTickets(t.people.Anjali!)
    const { sidebar } = barOver({ name: 'tickets', title: 'Tickets' }, t.people.Anjali!)
    const unfold = await sidebar.findByRole('button', { name: /starred records$/ })
    if (unfold.getAttribute('aria-expanded') !== 'true') fireEvent.click(unfold)
    fireEvent.click(await sidebar.findByRole('link', { name: CALL }))
  })
  await step('the errand is shown, still in that app', async () => {
    await recordOpen(new RegExp(`^${CALL}`))
    expect(window.location.pathname).toBe('/tickets/')
    expect(left).toEqual([])
  })
}, 60_000)

test('a row shared with someone does not send their starred ticket to the Admin', async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
  await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
  await grantRole(admin, { table: 'Star Errand', role: 'All', can_read: true })
  await admin.post('/api/save_row', { table: 'Share', row: { share_table: 'Star Errand', share_name: 'E-1', person: t.people.Anjali!.user, read: true } })
  // Any shared row lets a person into the Admin; Tickets shares rows itself, as a ticket moves.
  expect(await t.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: true, manage: false } })
  await t.people.Anjali!.put('/api/stars', { table: 'tickets.ticket', row_id: t.ticket.row_id })
  await t.people.Anjali!.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  await renderApp(STARRED_PATH, t.people.Anjali!)
  const page = within(await screen.findByTestId('starred-page'))
  await waitFor(() => expect(page.getByRole('link', { name: ALARM })).toHaveAttribute('href', `/tickets/?ticket=${t.ticket.row_id}`))
  expect(page.getByRole('link', { name: CALL })).toHaveAttribute('href', expect.stringContaining('/admin/table/'))
})

test("a ticket changed in Tickets has the page's sidebar read its stars again", async ({ admin, createUser }) => {
  const t = new Tickets(admin, createUser)
  await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
  asAPackagePage()
  const { session } = await openTickets(t.people.Anjali!)
  await ticketOpens(selectTicket(session, t.ticket.row_id))
  const heard: string[] = []
  const stop = onPlatformChange((topics) => heard.push(...topics))
  fireEvent.click(await screen.findByRole('button', { name: /^Change status/ }))
  fireEvent.click(await screen.findByRole('menuitem', { name: /^Start/ }))
  await waitFor(() => expect(heard).toContain(STARS_TOPIC))
  stop()
})
