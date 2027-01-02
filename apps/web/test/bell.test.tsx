// The bell on screen (#1669): the card, the panel beside the page, and what a row does, grouped by what the person is
// doing. What a notice says, whom it is for and what marks it are the server's (its notices.test.ts, notices-read.test.ts
// and scenarios/the-bell.test.ts); that the list stays from one app to another in a real browser is tours/bell.tour.ts.
// Against the in-process server, except the last group: a server that must be slow, or fail, at one exact moment.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { afterAll, afterEach, beforeEach, describe, vi } from 'vitest'
import { ACCOUNT_CONNECTED_APPS_PATH, ACCOUNT_SIGN_IN_METHODS_PATH, SIDEBAR_ROWS_GLOBAL, rowHref, withOpenRecord } from 'shared'
import { thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { actAsWorld, removeActAsApps, start } from 'server/test/act-as-app'
import { approve, runDailyJobs, shiftsWorld, unread as unreadOf } from 'server/test/bell-world'
import { ask, conversationWorld, loseAccess } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { sql } from 'server/src/db'
import { mountBar } from '../src/bar/mount'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { api, setSession } from '../src/lib/api'
import { pageLoad } from '../src/lib/page-load'
import { setViewedPerson } from '../src/lib/viewing-as'
import { byTestId, expect, renderSession, test, type Session } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)

const scenario = scenarioFor(test, 'notifications-email-and-webhooks')
const WAIT = { timeout: 10_000 }
let bridge: ReturnType<typeof bridgeRealtime> | undefined
let bar: { unmount: () => void } | undefined
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); bridge = bridgeRealtime() })
afterEach(() => {
  leave()
  thisPageIsTheAdmin()
  localStorage.clear()
  sessionStorage.clear()
  bridge?.()
  vi.restoreAllMocks()
  setViewedPerson(null)
  window.history.replaceState(null, '', '/')
})
afterAll(removeActAsApps)
/** The page goes, as a full page load takes it: what the tab remembers stays. */
function leave() {
  fireEvent(window, new Event('pagehide'))
  cleanup()
  act(() => bar?.unmount())
  bar = undefined
  document.body.replaceChildren()
  delete (window as unknown as Record<string, unknown>)[SIDEBAR_ROWS_GLOBAL]
}

// ---- the words of this page ----
const bell = (unread = 0) => (unread ? `Notifications, ${unread} unread` : 'Notifications')
const CARD = '[aria-label="Newest Notifications"]', PANEL = '[data-testid="bell-panel"]'
/** This is on the page: that many of it, or holding these words. */
const shows = (s: Session, selector: string, { text, count }: { text?: string; count?: number } = {}) => s.until(`${selector} shows ${text ?? count ?? ''}`, () => {
  const found = [...document.querySelectorAll(selector)]
  return count === undefined ? found.some((one) => one.textContent!.includes(text ?? '')) : found.length === count
})
const isAt = (s: Session, page: string) => s.until(`the page is ${page}`, () => document.title.startsWith(`${page} ·`))
const isGone = (s: Session, selector: string) => s.until(`${selector} is gone`, () => !document.querySelector(selector))
/** Each row as it reads, one line: who, the words, the second line, the link. */
const lines = (holder: ParentNode = document) => [...holder.querySelectorAll('[data-testid="notice"]')].map((row) =>
  [...row.querySelectorAll('[data-part]:not([data-part] [data-part])')].map((part) => part.textContent!.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | '))
const reads = (s: Session, ...expected: string[]) => s.until(`the list reads ${expected.join(' / ')}`, () => JSON.stringify(lines(document.querySelector(PANEL) ?? undefined)) === JSON.stringify(expected))
const rowOf = (words: string) => [...document.querySelectorAll<HTMLElement>('[data-testid="notice"]')].find((row) => row.textContent!.includes(words))!
const isUnread = (words: string) => within(rowOf(words)).queryByText('Unread') !== null

/** Ravi's notices, newest first, each a minute older than the one before; the first is a minute old. */
async function told(person: TestClient, notices: { words: string; more?: string; read?: boolean; daysAgo?: number; page?: string }[]) {
  await sql`insert into notification_log ${sql(notices.map(({ words, more, page, read = false, daysAgo = 0 }, i) => ({
    row_id: `told-${i}`, for_user: person.user, subject: words, body: more ?? null, page: page ?? null, read,
    created_at: new Date(Date.now() - daysAgo * 86_400_000 - i * 60_000 - 60_000) })) as never)}`
}
const someone = (createUser: CreateUserFn) => createUser({ email: 'ravi-bell@example.test', fullName: 'Ravi Nair', roles: [] })
/** Ravi on a page of the platform. */
const open = (as: TestClient, path = ACCOUNT_SIGN_IN_METHODS_PATH) => renderSession(path, as)

/** The app Shifts' page, as its served document mounts the bar and the sidebar. */
function openShifts(as: TestClient, search = '?view=swaps') {
  thisPageIsTheAdmin(false)
  window.history.replaceState(null, '', `/shifts/${search}`)
  setSession(as.token!, { row_id: as.user!, email: null, full_name: 'Ravi Nair' })
  const host = Object.assign(document.createElement('featherbase-bar'))
  Object.assign(host.dataset, { app: 'shifts', title: 'Shifts' })
  document.body.prepend(host)
  const left = vi.fn<(href: string) => void>()
  const sidebar = document.createElement('featherbase-sidebar')
  act(() => { document.body.append(sidebar); bar = mountBar(host, { leave: left }) })
  return { left, sidebar, inside: within(sidebar.shadowRoot as unknown as HTMLElement) }
}

describe('notifications-email-and-webhooks', () => {
  scenario('Ravi looks at his notices', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof conversationWorld>>, session!: Session
    await step(/^Asha asked Ravi "Which supplier\?" on the order "Racks", and Dev shared the order "Shelves" with him/, async () => {
      w = await conversationWorld(admin, createUser)
      await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
      const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: w.racks.table, row: { title: 'Shelves' } })
      await sql`insert into notification_log ${sql({ row_id: 'shared', for_user: w.ravi.user, kind: 'Shared', from_id: w.dev.user, subject: 'Shared', ref_table: w.racks.table, ref_name: row_id, created_at: new Date(Date.now() + 1000) } as never)}`
    })
    await step('Ravi opens his notices', async () => { ({ session } = await open(w.ravi)); await session.clickButton(bell(2)) })
    await step('he reads that Dev shared "Shelves" with him, and before it that Asha asked him a question on "Racks"', () =>
      reads(session, 'Dev Pillai | Shared Shelves with you', 'Asha Rao | Asked you a question on Racks'))
    await step('the bell still says 2', async () => {
      await shows(session, byTestId('unread-count'), { text: '2' })
      expect(await unreadOf(w.ravi)).toBe(2)
    })
  })
})

describe('Pointing at the bell', () => {
  test('passing over it opens nothing; resting on it shows the newest five, and marks none as read', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, Array.from({ length: 7 }, (_, i) => ({ words: `Number ${i + 1}`, more: 'Its second line', read: i === 1 })))
    const { session } = await open(ravi)
    const button = await screen.findByRole('button', { name: bell(6) }, WAIT)
    await userEvent.hover(button)
    await userEvent.unhover(button)
    await new Promise((done) => setTimeout(done, 500))
    await isGone(session, CARD)
    await userEvent.hover(button)
    await shows(session, `${CARD} [data-testid="notice"]`, { count: 5 })
    expect(lines(document.querySelector(CARD)!)).toEqual([1, 2, 3, 4, 5].map((n) => `Featherbase | Number ${n}`))
    expect(within(document.querySelector<HTMLElement>(CARD)!).getAllByRole('button', { name: /^Mark as read/ })).toHaveLength(4)
    await isGone(session, PANEL)
    expect(await unreadOf(ravi)).toBe(6)
  })

  test('it stays while the pointer moves into it, goes once the pointer leaves, and Show All keeps the whole list', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, Array.from({ length: 6 }, (_, i) => ({ words: `Number ${i + 1}` })))
    const { session } = await open(ravi)
    const button = await screen.findByRole('button', { name: bell(6) }, WAIT)
    await userEvent.hover(button)
    await shows(session, CARD)
    await userEvent.unhover(button)
    await userEvent.hover(await within(document.querySelector<HTMLElement>(CARD)!).findByText('Number 2'))
    await new Promise((done) => setTimeout(done, 500))
    await shows(session, CARD)
    await userEvent.unhover(within(document.querySelector<HTMLElement>(CARD)!).getByText('Number 2'))
    await isGone(session, CARD)
    await userEvent.hover(button)
    await session.clickButton('Show All')
    await isGone(shows(session, `${PANEL} [data-testid="notice"]`, { count: 6 }), CARD)
  })
})

describe('The panel', () => {
  test('by keyboard it opens with the focus in it, and Escape closes it and gives the bell its focus back', async ({ createUser }) => {
    const { session } = await open(await someone(createUser))
    const button = await screen.findByRole('button', { name: bell() }, WAIT)
    act(() => button.focus())
    await new Promise((done) => setTimeout(done, 300))
    await isGone(session, CARD)
    await session.pressKey('Enter')
    await session.within(PANEL, (panel) => panel.assertText('Nothing Yet').assertText('When someone asks you something, hands you work or answers you, it shows here.'))
    expect(document.querySelector(PANEL)!.contains(document.activeElement)).toBe(true)
    await isGone(session.pressKey('Escape'), PANEL)
    expect(button).toHaveFocus()
  })

  test('Back To names an Admin page by its heading: a record by its Table and its name', async ({ admin, createUser }) => {
    const { racks } = await conversationWorld(admin, createUser)
    for (const [path, name] of [['/featherbase/admin/waiting-for-access', 'Waiting for access'], [rowHref(racks.table, racks.row_id), 'Conv Order: Racks']] as const) {
      const { session } = await renderSession(path, admin)
      await shows(session.until('the page has its heading', () => document.querySelector('main h1')?.textContent?.includes(name) === true).clickButton(bell()), PANEL, { text: `Back To ${name}` })
      leave()
      sessionStorage.clear()
    }
  })

  test('Back To leads to the page it was opened on, whatever was opened since; the cross only closes', async ({ createUser }) => {
    const { session } = await open(await someone(createUser))
    await isAt(shows(session, byTestId('sign-in-methods')).clickButton(bell()).clickLink('Connected Apps'), 'Connected Apps')
    await isAt(session.clickButton('Back To Sign-In Methods'), 'Sign-In Methods')
    await isGone(session, PANEL)
    await isAt(session.clickButton(bell()).clickLink('Connected Apps'), 'Connected Apps').clickButton('Close Notifications')
    await isGone(session, PANEL)
    await isAt(session, 'Connected Apps')
  })

  test('it is by day, newest first, and Show Earlier adds the older ones', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, Array.from({ length: 53 }, (_, i) => ({ words: `Number ${i + 1}`, daysAgo: i < 2 ? 0 : i < 4 ? 1 : 40 })))
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(53)), `${PANEL} [data-testid="notice"]`, { count: 50 })
    const days = within(document.querySelector<HTMLElement>(PANEL)!).getAllByRole('heading', { level: 3 }).map((day) => day.textContent)
    expect(days).toEqual([expect.stringMatching(/^Today, /), expect.stringMatching(/^Yesterday, /), expect.stringMatching(/^\w+day, \d\d-\w{3}/)])
    await shows(shows(session.clickButton('Show Earlier'), `${PANEL} [data-testid="notice"]`, { count: 53 }), PANEL, { text: 'Number 53' })
    expect(screen.queryByRole('button', { name: 'Show Earlier' })).toBeNull()
  })

  test("it is still open on the next page a full page load brings, at once, and still knows the way back", async ({ admin, createUser }) => {
    const { ravi } = await shiftsWorld(admin, createUser)
    await runDailyJobs()
    const before = openShifts(ravi).inside
    await userEvent.click(await before.findByRole('button', { name: bell(1) }, WAIT))
    await before.findByRole('button', { name: 'Back To Swaps' }, WAIT)
    await before.findByText('Nothing running since 9:00 am', {}, WAIT)
    leave()
    // The server says nothing on the next page: what is there comes from the tab's memory.
    vi.spyOn(api, 'get').mockImplementation(() => new Promise(() => {}))
    const { inside, sidebar, left } = openShifts(ravi, '?day=today')
    expect(await inside.findByRole('region', { name: 'Notifications' })).toHaveTextContent('Nothing running since 9:00 am')
    expect(inside.getByRole('button', { name: bell(1) })).toHaveAttribute('aria-expanded', 'true')
    // The app's page gives it room.
    expect(sidebar).toHaveAttribute('data-panel')
    await userEvent.click(inside.getByRole('button', { name: 'Back To Swaps' }))
    expect(left).toHaveBeenCalledWith('/shifts/?view=swaps')
    expect(inside.queryByRole('region', { name: 'Notifications' })).toBeNull()
    expect(sidebar).not.toHaveAttribute('data-panel')
  })
})

describe('A notice', () => {
  test("an app's own words, then what they are about: a page the app's sidebar names, plain text once it opens no more", async ({ admin, createUser }) => {
    const { ravi } = await shiftsWorld(admin, createUser)
    await runDailyJobs()
    const { session } = await open(ravi)
    await reads(session.clickButton(bell(1)), 'Shifts | Nothing running since 9:00 am | Start something, or log the time. | My Day')
    expect(screen.getByRole('link', { name: 'My Day' })).toHaveAttribute('href', '/shifts/?day=today')
    leave()
    await admin.post('/api/set_app_enabled', { name: 'shifts', enabled: false })
    await reads((await open(ravi)).session, 'Shifts | Nothing running since 9:00 am | Start something, or log the time. | My Day')
    await waitFor(() => expect(screen.queryByRole('link', { name: 'My Day' })).toBeNull(), WAIT)
  })

  test('a question is marked as one and names its record as a link; closed to the reader, it has neither', async ({ admin, createUser }) => {
    const w = await conversationWorld(admin, createUser)
    await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    const { session } = await open(w.ravi)
    await reads(session.clickButton(bell(1)), 'Asha Rao | Asked you a question on Racks')
    const record = within(rowOf('Racks')).getByRole('link', { name: 'Racks' })
    expect([record.dataset.recordLink, record.dataset.table, record.dataset.row]).toEqual(['link', w.racks.table, w.racks.row_id])
    expect(within(rowOf('Racks')).getByText('Question')).toBeInTheDocument()
    leave()
    await loseAccess(w.ravi)
    await reads((await open(w.ravi)).session, 'Asha Rao | Asked you a question on a record. You can no longer open it.')
    expect(rowOf('a record').querySelector('[data-about] a')).toBeNull()
  })

  test('one a tester made while acting as someone says both; a person the reader may open is a link to them', async ({ admin, createUser }) => {
    const { asha, dev, racks } = await conversationWorld(admin, createUser)
    await sql`insert into notification_log ${sql({ row_id: 'acted', for_user: admin.user, kind: 'Mentioned', from_id: asha.user, acted_by: dev.user, subject: 'Mentioned', ref_table: racks.table, ref_name: racks.row_id } as never)}`
    const { session } = await open(admin)
    await reads(session.clickButton(bell(1)), 'Dev Pillai, acting as Asha Rao | Mentioned you in a comment on Racks')
    for (const [name, who] of [['Asha Rao', asha], ['Dev Pillai', dev]] as const) expect(within(rowOf('Racks')).getByRole('link', { name })).toHaveAttribute('data-row', who.user)
  })

  test('in a narrow window the list lies over the page, and goes once something is opened', async ({ createUser }) => {
    vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
      matches: query === '(width < 64rem)', media: query, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }) as MediaQueryList)
    const ravi = await someone(createUser)
    await told(ravi, [{ words: 'Starred is new', page: '/featherbase/starred' }])
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(1)), PANEL, { text: 'Starred is new' })
    await isGone(isAt(session.within(PANEL, (panel) => panel.clickLink('Featherbase')), 'Starred'), PANEL)
  })

  test('pressing anywhere on it opens what it is about and marks it as read, and only it', async ({ admin, createUser }) => {
    const { asha, ravi, swap } = await shiftsWorld(admin, createUser)
    await runDailyJobs()
    await approve(asha, { swap, email: false })
    const assign = vi.spyOn(pageLoad, 'assign').mockImplementation(() => {})
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(2)), PANEL, { text: 'Approved your swap' })
    const row = rowOf('Nothing running')
    await userEvent.click(within(row).getByText('Nothing running since 9:00 am'))
    expect(assign).toHaveBeenCalledWith('/shifts/?day=today')
    await shows(session, byTestId('unread-count'), { text: '1' })
    expect(isUnread('Nothing running')).toBe(false)
    expect(isUnread('Approved your swap')).toBe(true)
    await shows(session, PANEL)
  })

  test("on an app's page a record opens inside that app, from the card too, and the list stays", async ({ admin, createUser }) => {
    const { asha, ravi, swap } = await shiftsWorld(admin, createUser)
    await approve(asha, { swap, email: false })
    const { inside } = openShifts(ravi)
    await userEvent.hover(await inside.findByRole('button', { name: bell(1) }, WAIT))
    const card = await inside.findByRole('region', { name: 'Newest Notifications' }, WAIT)
    const record = await within(card).findByRole('link', { name: 'Friday, 10 am to 12 noon' }, WAIT)
    expect(record).toHaveAttribute('href', withOpenRecord('/shifts/?view=swaps', { table: 'shifts.swap', row: swap }))
    await userEvent.click(within(card).getByText(/^Approved your swap/))
    await waitFor(() => expect(window.location.search).toContain(encodeURIComponent(swap)), WAIT)
    const panel = await inside.findByRole('region', { name: 'Notifications' })
    expect(inside.queryByRole('region', { name: 'Newest Notifications' })).toBeNull()
    await waitFor(() => expect(within(panel).queryByText('Unread')).toBeNull(), WAIT)
    // It was opened on the page a sidebar row names.
    expect(within(panel).getByRole('button', { name: 'Back To Swaps' })).toBeInTheDocument()
  })
})

describe('Marking as read', () => {
  test('the tick marks one and opens nothing; Mark All As Read says how many, and Undo brings back exactly those', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, [{ words: 'The first' }, { words: 'The second' }, { words: 'The third' }, { words: 'The fourth', read: true }])
    const { session } = await open(ravi)
    await isAt(shows(session.clickButton(bell(3)).clickButton('Mark as read: The first'), byTestId('unread-count'), { text: '2' }), 'Sign-In Methods')
    expect(['The first', 'The second', 'The third', 'The fourth'].map(isUnread)).toEqual([false, true, true, false])
    expect(screen.queryByRole('button', { name: 'Mark as read: The first' })).toBeNull()
    await session.clickButton('Mark All As Read').assertText('2 marked as read')
    await isGone(session, byTestId('unread-count'))
    expect(await unreadOf(ravi)).toBe(0)
    expect(screen.queryByRole('button', { name: 'Mark All As Read' })).toBeNull()
    await shows(session.clickButton('Undo'), byTestId('unread-count'), { text: '2' })
    await session.until('the two are unread again', () => ['The first', 'The second', 'The third', 'The fourth'].map(isUnread).join() === 'false,true,true,false')
    await session.refuteText('marked as read')
  })

  test('a tick by keyboard keeps the keyboard in the list, on the next one', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, [{ words: 'The first' }, { words: 'The second' }])
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(2)), PANEL, { text: 'The second' })
    act(() => screen.getByRole('button', { name: 'Mark as read: The first' }).focus())
    await session.pressKey('Enter').until('the next tick has the focus', () => document.activeElement?.getAttribute('aria-label') === 'Mark as read: The second')
    await session.pressKey('Enter').until('the panel has the focus', () => document.activeElement === document.querySelector(PANEL))
  })

  test('a tester viewing as Meena reads her number and list, with nothing to mark; opening marks nothing', async ({ admin, createUser }) => {
    const { ravi: tester, meena } = await actAsWorld(admin, createUser)
    await told(meena, [{ words: 'Starred is new', page: '/featherbase/starred' }])
    expect((await start(tester, meena.user)).status).toBe(200)
    setViewedPerson({ row_id: meena.user!, full_name: 'Meena Leader' })
    const put = vi.spyOn(api, 'put')
    const { session } = await open(tester, ACCOUNT_CONNECTED_APPS_PATH)
    await shows(session.clickButton(bell(1)), PANEL, { text: 'Starred is new' })
    expect(screen.queryByRole('button', { name: /^Mark (as|All)/ })).toBeNull()
    await isAt(session.within(PANEL, (panel) => panel.clickLink('Featherbase')), 'Starred')
    expect(put.mock.calls.filter(([path]) => String(path).startsWith('/api/notices'))).toEqual([])
    expect(isUnread('Starred is new')).toBe(true)
  })
})

describe('While it is open', () => {
  test('a notice that comes, or is marked in another tab, shows with no reload', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, [{ words: 'The first' }])
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(1)), PANEL, { text: 'The first' })
    await waitFor(() => expect(JSON.parse(document.documentElement.dataset.realtimeChannels ?? '[]')).toContain(`user:${ravi.user}`), WAIT)
    await ravi.put('/api/notices/read', { ids: ['told-0'], read: true })
    await isGone(session, byTestId('unread-count'))
    await session.until('its dot is gone', () => !isUnread('The first'))
    await sql`insert into notification_log ${sql({ row_id: 'later', for_user: ravi.user, subject: 'The second' } as never)}`
    await ravi.put('/api/notices/read', { ids: ['told-0'], read: false })
    await reads(shows(session, byTestId('unread-count'), { text: '2' }), 'Featherbase | The second', 'Featherbase | The first')
  })
})

// why pretend server: the list must be late, or refused, at one exact moment.
describe('When it goes wrong', () => {
  const real = { get: api.get, put: api.put }
  const answers = (list: () => Promise<unknown>) => vi.spyOn(api, 'get').mockImplementation(((path: string) => (path.startsWith('/api/notices') ? list() : real.get(path))) as typeof api.get)

  test('a slow list says it is loading; one that fails says so, and Try Again reads it', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, [{ words: 'The first' }])
    let fail!: (why: Error) => void
    const get = answers(() => new Promise((_, no) => { fail = no }))
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(1)), `${PANEL} [role="status"]`, { text: 'Loading your notifications' })
    fail(new Error('Failed to fetch'))
    await shows(session, PANEL, { text: 'Your notifications could not be read.' })
    get.mockRestore()
    await shows(session.clickButton('Try Again'), PANEL, { text: 'The first' }).refuteText('could not be read')
  })

  test('Show Earlier that fails says so, keeps what is there, and Try Again adds them', async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, Array.from({ length: 53 }, (_, i) => ({ words: `Number ${i + 1}` })))
    const get = vi.spyOn(api, 'get').mockImplementation(((path: string) => (path === '/api/notices?limit=100' ? Promise.reject(new Error('Failed to fetch')) : real.get(path))) as typeof api.get)
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(53)), PANEL, { text: 'Number 50' })
    await shows(shows(session.clickButton('Show Earlier'), PANEL, { text: 'The rest could not be read.' }), PANEL, { text: 'Number 50' })
    get.mockRestore()
    await shows(session.clickButton('Try Again'), PANEL, { text: 'Number 53' }).refuteText('could not be read')
  })

  test("a refused tick comes back, with the platform's words", async ({ createUser }) => {
    const ravi = await someone(createUser)
    await told(ravi, [{ words: 'The first' }])
    vi.spyOn(api, 'put').mockImplementation(((path: string, body: unknown, options?: object) => (path === '/api/notices/read'
      ? Promise.reject(Object.assign(new Error('That notice is no longer there'), { status: 404 })) : real.put(path, body, options))) as typeof api.put)
    const { session } = await open(ravi)
    await shows(session.clickButton(bell(1)).clickButton('Mark as read: The first'), `${PANEL} [role="alert"]`, { text: 'That notice is no longer there' })
    await shows(shows(session, 'button[aria-label="Mark as read: The first"]'), byTestId('unread-count'), { text: '1' })
  })
})
