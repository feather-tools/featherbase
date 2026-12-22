// starred-records (#1683): the star on a package's own page, proved in the real Tickets page, and where a starred
// record opens for someone who can't use the Admin. The Admin's own screens are in starred-records.test.tsx.
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { STARRED_PATH } from 'shared'
import { pinning, Tickets } from 'server/test/tickets-world'
import { grantRole, makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test as base, renderApp } from '../pg-test'
import { openTickets, selectTicket, ticketOpens } from '../tickets-page'

configure({ asyncUtilTimeout: 10_000 })
const scenario = scenarioFor(base.extend(pinning), 'starred-records')
const ALARM = 'Freezer alarm'
const CALL = 'Call the electrician'

beforeEach(() => { vi.stubGlobal('scrollTo', () => {}) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const titles = async (t: Tickets) => (await t.people.Anjali!.get<{ stars: { title: string }[] }>('/api/stars')).stars.map((s) => s.title)

scenario('Star a ticket in Tickets', async ({ admin, createUser }, step) => {
  const t = new Tickets(admin, createUser)
  const list = () => within(document.querySelector<HTMLElement>('.ticket-list')!)
  let session!: Awaited<ReturnType<typeof openTickets>>['session']
  await step(/in the user's list in Tickets/, async () => {
    await t.create('freshness', { complaint: 'It rings all night' }, ALARM)
    session = (await openTickets(t.people.Anjali!)).session
  })
  await step('the user stars it there', async () => {
    const star = await list().findByRole('button', { name: `Star: ${ALARM}` })
    await waitFor(() => expect(star).toBeEnabled())
    fireEvent.click(star)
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
