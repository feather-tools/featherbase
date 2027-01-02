// tickets-workspace (#1954): a link opens the ticket it names, or says it isn't here; never another ticket.
import { act, configure, screen, waitFor, within } from '@testing-library/react'
import { expect, vi } from 'vitest'
import { sql } from 'server/src/db'
import { scenarioFor } from 'server/test/scenario'
import { pinning, Tickets } from 'server/test/tickets-world'
import { test as base } from '../pg-test'
import { openTickets } from '../tickets-page'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(pinning)
const scenario = scenarioFor(test, 'tickets-workspace')
const OTHER = 'The other ticket', ASKED = 'The asked ticket'

const article = () => within(document.querySelector<HTMLElement>('article.detail')!)
const queued = () => waitFor(() => expect(document.querySelector('.ticket-list')).toHaveTextContent(OTHER))
/** Every ticket the page has shown at any moment, by the number over its title. */
function shownTickets() {
  const seen = new Set<string>()
  const look = () => { const kicker = document.querySelector('.ticket-kicker')?.textContent; if (kicker) seen.add(kicker.split(' · ')[0]!) }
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
    await queued()
    expect(await article().findByRole('heading', { name: "This Ticket Isn't Here" })).toBeInTheDocument()
    expect(article().getByText(`${asked} doesn't exist, is no longer in use, or isn't open to you.`)).toBeInTheDocument()
    await settle()
    shown.stop()
    expect([...shown.seen]).toEqual([])
    expect(screen.queryByRole('alert')).toBeNull()
  })
  await step('the address still names it', () => expect(window.location.search).toBe(`?ticket=${asked}`))
  await step('the user goes back to the list', async () => { act(() => article().getByRole('button', { name: 'Back To The List' }).click()) })
  await step(/first ticket is open/, async () => {
    const first = document.querySelector('.ticket-list .ticket-title')!.textContent!
    await waitFor(() => expect(article().getByRole('heading', { name: first })).toBeInTheDocument())
    expect(window.location.search).toBe(`?ticket=${first === OTHER ? w.other : w.asked}`)
  })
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
    // The address also names a list the ticket isn't in: it is opened all the same.
    await openTickets(w.t.people.Support!, `?ticket=${w.asked}#view=all&type=access`)
    await queued()
    await settle()
  })
  await step(/says it is loading/, () => {
    expect(article().getByRole('status')).toHaveTextContent('Loading ticket…')
    expect(window.location.search).toBe(`?ticket=${w.asked}`)
  })
  await step(/opens once it is read/, async () => {
    answer()
    await waitFor(() => expect(article().getByRole('heading', { name: ASKED })).toBeInTheDocument())
    shown.stop()
    expect([...shown.seen]).toEqual([w.asked])
  })
}, 60_000)

test('choosing a list after following a link opens what is in it', async ({ admin, createUser }) => {
  const { t, asked, other } = await world(admin as never, createUser as never)
  await openTickets(t.people.Support!, `?ticket=${asked}#view=all`)
  await waitFor(() => expect(article().getByRole('heading', { name: ASKED })).toBeInTheDocument())
  act(() => { window.history.pushState(null, '', `/tickets/?ticket=${asked}#view=all&type=access`); window.dispatchEvent(new PopStateEvent('popstate')); window.dispatchEvent(new HashChangeEvent('hashchange')) })
  await waitFor(() => expect(article().getByRole('heading', { name: OTHER })).toBeInTheDocument())
  expect(window.location.search).toBe(`?ticket=${other}`)
})
