// tickets-workspace (#1954): a link opens the ticket it names, or says it isn't here; never another ticket.
import { act, configure, screen, waitFor, within } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { sql } from 'server/src/db'
import { scenarioFor } from 'server/test/scenario'
import { pinning, Tickets } from 'server/test/tickets-world'
import { test as base } from '../pg-test'
import { openNumber, openTicket, openTickets, page, titleInList } from '../tickets-page'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(pinning)
const scenario = scenarioFor(test, 'tickets-workspace')
const OTHER = 'The other ticket', ASKED = 'The asked ticket'

const gone = () => page().queryByText('This ticket is not here')
/** Every ticket the page has shown open at any moment, by its number. */
function shownTickets() {
  const seen = new Set<string>()
  const look = () => { const number = openNumber(); if (number) seen.add(number) }
  const watch = new MutationObserver(look)
  watch.observe(document.body, { childList: true, subtree: true, characterData: true })
  return { seen, stop: () => { look(); watch.disconnect() } }
}
const settle = () => act(() => new Promise((done) => setTimeout(done, 500)))

/** A stale report's ticket, and an access request the queue shows first. */
async function world(admin: never, createUser: never) {
  const t = new Tickets(admin, createUser)
  await t.create('freshness', { complaint: ASKED }, ASKED)
  const asked = t.ticket.row_id
  await t.create('access', {}, OTHER)
  return { t, asked, other: t.ticket.row_id }
}

scenario("A ticket that isn't here", async ({ admin, createUser }, step, { another }) => {
  let w!: Awaited<ReturnType<typeof world>>, asked = ''
  await step(/a link to/, async () => {
    w = await world(admin as never, createUser as never)
    asked = another!.includes('not exist') ? 'FT-99999' : w.asked
    if (another!.includes('retired')) await sql`update tickets.ticket set retired_at = now(), retired_reason = 'Raised twice' where row_id = ${asked}`
    if (another!.includes('not read')) await admin.post('/api/save_row', { table: 'Data Scope', row: { person: w.t.people.Anjali!.user, allow_table: 'tickets.ticket', for_value: w.other } })
  })
  let shown!: ReturnType<typeof shownTickets>
  await step('the user opens the link', async () => {
    shown = shownTickets()
    await openTickets(w.t.people.Anjali!, `?ticket=${asked}`)
  })
  await step(/shows no other/, async () => {
    expect(gone()).toBeInTheDocument()
    await settle()
    shown.stop()
    expect([...shown.seen]).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })
  await step('the address still names it', () => expect(window.location.search).toBe(`?ticket=${asked}`))
  await step('the user goes back to the list', async () => {
    const back = page().getByRole('link', { name: 'Go to All Tickets' }).getAttribute('href')!
    await openTickets(w.t.people.Anjali!, back)
  })
  await step(/tickets are listed/, () => { expect(gone()).toBeNull(); expect(titleInList(w.other)).toBeInTheDocument() })
}, 60_000)

scenario('A ticket that is slow to come', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof world>>, answer!: () => void
  await step(/a link to an older one/, async () => { w = await world(admin as never, createUser as never) })
  const shown = shownTickets()
  await step(/slow to be read/, async () => {
    const real = globalThis.fetch, slow = new Promise<void>((done) => { answer = done })
    // why pretend server: the ticket's answer must come after the queue's.
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (input === '/api/app_reads/tickets/detail') await slow
      return real(input, init)
    })
    void openTickets(w.t.people.Support!, `?ticket=${w.asked}`)
    await waitFor(() => expect(openNumber()).toBe(w.asked))
    await settle()
  })
  await step(/says it is loading/, () => {
    expect(openTicket()).toHaveTextContent('Loading…')
    expect(window.location.search).toContain(`ticket=${w.asked}`)
  })
  await step(/opens once it is read/, async () => {
    answer()
    await waitFor(() => expect(within(openTicket()!).getByTestId('message')).toHaveTextContent(ASKED))
    shown.stop()
    expect([...shown.seen]).toEqual([w.asked])
  })
}, 60_000)

test('choosing a list after following a link opens what is in it', async ({ admin, createUser }) => {
  const { t, asked, other } = await world(admin as never, createUser as never)
  await openTickets(t.people.Support!, `?ticket=${asked}`)
  await waitFor(() => expect(openNumber()).toBe(asked))
  act(() => { window.history.pushState(null, '', '/tickets/?type=access'); window.dispatchEvent(new PopStateEvent('popstate')) })
  await waitFor(() => expect(openNumber()).toBe(other))
})
