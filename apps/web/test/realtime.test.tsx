// RT-001/002/003: an open page hears about changes as they happen, with no
// reload. The server's fan-out to two live sockets, and who may subscribe to
// what, is apps/server/test/realtime.test.ts. Here the in-process server's
// real events reach the rendered page through realtime-bridge.ts; the change
// comes from another client of the same server, as a second session's would.
import { tableSlug } from 'shared'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { focusManager } from '@tanstack/react-query'
import { test, expect, renderApp } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'

type Admin = Parameters<typeof renderApp>[1]
const DT = 'Rt DT'
const enc = encodeURIComponent
const live = () => JSON.parse(document.documentElement.dataset.realtimeChannels ?? '[]') as string[]

let bridge: ReturnType<typeof bridgeRealtime> | undefined
afterEach(() => {
  // Signed out first: a socket closed while a token is stored schedules a
  // reconnect a second later, after jsdom is gone (#1135).
  localStorage.clear()
  bridge?.()
  bridge = undefined
  vi.unstubAllGlobals()
})

async function seed(admin: Admin) {
  await admin.post('/api/table_def', {
    name: DT, id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data', in_list_view: true }],
  })
  await admin.post('/api/table/Metadata%20Override', { row_id: `rt-${DT}-discussion`, table_name: DT, property: 'enable_discussion', value: 'true' })
}

test('RT-001: a row created elsewhere appears in an open list with no reload', async ({ admin }) => {
  await seed(admin)
  bridge = bridgeRealtime()
  await renderApp(`/featherbase/admin/table/${enc(tableSlug(DT))}`, admin)
  await screen.findByTestId('list-total', {}, { timeout: 8000 })
  await waitFor(() => expect(live()).toContain(`list:${DT}`))

  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-live', title: 'rt-live' })
  await waitFor(() => expect(screen.getByTestId('list-rows')).toHaveTextContent('rt-live'), { timeout: 8000 })
})

test('RT-001: a lost connection clears the live subscriptions, and reconnecting restores them without a reload', async ({ admin }) => {
  await seed(admin)
  bridge = bridgeRealtime()
  await renderApp(`/featherbase/admin/table/${enc(tableSlug(DT))}`, admin)
  await screen.findByTestId('list-total', {}, { timeout: 8000 })
  await waitFor(() => expect(live()).toContain(`list:${DT}`))

  bridge.cut()
  expect(live()).toEqual([])
  await waitFor(() => expect(live()).toContain(`list:${DT}`), { timeout: 5000 })
  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-after-reconnect', title: 'rt-after-reconnect' })
  await waitFor(() => expect(screen.getByTestId('list-rows')).toHaveTextContent('rt-after-reconnect'), { timeout: 8000 })
})

test('RT-001: the home feed shows a newly recorded row visit with no reload', async ({ admin }) => {
  await seed(admin)
  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-visited', title: 'rt-visited' })
  bridge = bridgeRealtime()
  await renderApp('/featherbase/admin', admin)
  const feed = await screen.findByTestId('activity-feed', {}, { timeout: 8000 })
  await waitFor(() => expect(live()).toContain(`user:${admin.user}`))
  await waitFor(() => expect(feed).not.toHaveTextContent('Loading…'))
  expect(feed).not.toHaveTextContent('rt-visited')

  await admin.post('/api/events', {
    events: [{ kind: 'row', key: `row:${DT}/rt-visited`, label: 'rt-visited', sub: DT, path: `/featherbase/admin/table/${enc(tableSlug(DT))}/row/rt-visited` }],
  })
  await waitFor(() => expect(screen.getByTestId('activity-feed')).toHaveTextContent('rt-visited'), { timeout: 8000 })
})

test('RT-002: a save elsewhere shows a refresh banner on the open row, and Refresh pulls the new value', async ({ admin }) => {
  await seed(admin)
  const row = await admin.post<{ row_id: string; updated_at: string }>(`/api/table/${enc(DT)}`, { row_id: 'rt-doc', title: 'before' })
  bridge = bridgeRealtime()
  await renderApp(`/featherbase/admin/table/${enc(tableSlug(DT))}/row/rt-doc`, admin)
  await waitFor(() => expect(document.querySelector('[data-field=title]')).toHaveValue('before'), { timeout: 8000 })
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-doc`))
  expect(screen.queryByTestId('stale-banner')).not.toBeInTheDocument()

  await admin.post('/api/save_row', { table: DT, row: { ...row, title: 'after' } })
  expect(await screen.findByTestId('stale-banner', {}, { timeout: 8000 })).toBeInTheDocument()
  fireEvent.click(screen.getByTestId('stale-refresh'))
  await waitFor(() => expect(document.querySelector('[data-field=title]')).toHaveValue('after'))
})

test('RT-002: the page that saved shows no refresh banner for its own save', async ({ admin }) => {
  await seed(admin)
  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-own', title: 'before' })
  const events: string[] = []
  bridge = bridgeRealtime()
  const { onEvent } = await import('server/src/realtime')
  const unlisten = onEvent((e) => { if (e.channel === `row:${DT}:rt-own`) events.push(e.event) })
  try {
    const user = userEvent.setup()
    await renderApp(`/featherbase/admin/table/${enc(tableSlug(DT))}/row/rt-own`, admin)
    const title = await waitFor(() => {
      const el = document.querySelector<HTMLInputElement>('[data-field=title]')
      expect(el).toHaveValue('before')
      return el!
    }, { timeout: 8000 })
    await waitFor(() => expect(live()).toContain(`row:${DT}:rt-own`))
    await user.clear(title)
    await user.type(title, 'after')
    await user.click(screen.getByTestId('form-save'))
    expect(await screen.findByTestId('form-banner')).toHaveTextContent('Saved')
    // The update did go out on the row's channel; the page ignores its own.
    await waitFor(() => expect(events).toContain('updated'))
    // long enough for the row's re-read after its event to have landed (#1671)
    await new Promise((done) => setTimeout(done, 1000))
    expect(screen.queryByTestId('stale-banner')).not.toBeInTheDocument()
  } finally {
    unlisten()
  }
})

/** The row's form open, its title box once it holds `title`. */
async function openRow(admin: Admin, rowId: string, title: string) {
  await renderApp(`/featherbase/admin/table/${enc(tableSlug(DT))}/row/${rowId}`, admin)
  return waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('[data-field=title]')
    expect(el).toHaveValue(title)
    return el!
  }, { timeout: 8000 })
}

// #1671: the page told its own save from another's by muting the row for 2 seconds, so a colleague's change in them
// was missed. It compares the row's stamp now.
test("a colleague's change made just after the page's own save is told", async ({ admin }) => {
  await seed(admin)
  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-close', title: 'before' })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  const title = await openRow(admin, 'rt-close', 'before')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-close`))
  await user.clear(title)
  await user.type(title, 'mine')
  await user.click(screen.getByTestId('form-save'))
  expect(await screen.findByTestId('form-banner')).toHaveTextContent('Saved')
  const saved = await admin.get<Record<string, unknown>>(`/api/table/${enc(DT)}/rt-close`)
  await admin.post('/api/save_row', { table: DT, row: { ...saved, title: 'theirs' } })
  expect(await screen.findByTestId('stale-banner', {}, { timeout: 8000 })).toHaveTextContent('This record was changed in another session.')
  expect(title).toHaveValue('mine')
})

test('Refresh with unsaved edits asks first, and keeping them keeps what was typed', async ({ admin }) => {
  await seed(admin)
  const row = await admin.post<Record<string, unknown>>(`/api/table/${enc(DT)}`, { row_id: 'rt-ask', title: 'before' })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  const title = await openRow(admin, 'rt-ask', 'before')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-ask`))
  await user.clear(title)
  await user.type(title, 'mine')
  await admin.post('/api/save_row', { table: DT, row: { ...row, title: 'theirs' } })
  await user.click(await screen.findByTestId('stale-refresh', {}, { timeout: 8000 }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Refresh and lose your changes?')
  await user.click(screen.getByRole('button', { name: 'Keep editing' }))
  expect(title).toHaveValue('mine')
  await user.click(screen.getByTestId('stale-refresh'))
  await user.click(screen.getByRole('button', { name: 'Refresh and lose changes' }))
  await waitFor(() => expect(document.querySelector('[data-field=title]')).toHaveValue('theirs'))
  await waitFor(() => expect(screen.queryByTestId('stale-banner')).not.toBeInTheDocument())
})

test('Refresh that could not read the row says so, and the notice waits for one that can', async ({ admin }) => {
  await seed(admin)
  const row = await admin.post<Record<string, unknown>>(`/api/table/${enc(DT)}`, { row_id: 'rt-down', title: 'before' })
  bridge = bridgeRealtime()
  await openRow(admin, 'rt-down', 'before')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-down`))
  await admin.post('/api/save_row', { table: DT, row: { ...row, title: 'theirs' } })
  const refresh = await screen.findByTestId('stale-refresh', {}, { timeout: 8000 })
  const real = globalThis.fetch
  let asked = 0
  const down = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (String(input).endsWith('/rt-down') && (!init?.method || init.method === 'GET') && ++asked
    ? Response.json({ error: { type: 'InternalError', message: 'not now' } }, { status: 500 }) : real(input, init)))
  await userEvent.click(refresh)
  const again = await screen.findByRole('button', { name: /try again/i }, { timeout: 15_000 })
  expect(asked).toBeGreaterThan(0)
  down.mockRestore()
  await userEvent.click(again)
  await userEvent.click(await screen.findByTestId('stale-refresh'))
  await waitFor(() => expect(document.querySelector('[data-field=title]')).toHaveValue('theirs'))
})

test('RT-003: an @mention shows the mentioned person an unread count with no reload', async ({ admin, createUser }) => {
  await seed(admin)
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Rt Admin Reader' } })
  await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'Rt Admin Reader', operation: 'read' } })
  const other = await createUser({ email: 'rt-user@x.com', roles: ['Rt Admin Reader'] })
  const person = await admin.get<Record<string, unknown>>(`/api/table/Person/${other.user}`)
  await admin.post('/api/save_row', { table: 'Person', row: { ...person, username: 'rt.user' } })
  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-mention', title: 'discuss' })

  bridge = bridgeRealtime()
  await renderApp('/featherbase/admin', other)
  await screen.findByTestId('session-user', {}, { timeout: 8000 })
  await waitFor(() => expect(live()).toContain(`user:${other.user}`))
  expect(screen.queryByTestId('unread-count')).not.toBeInTheDocument()

  await admin.post('/api/save_row', { table: 'Comment', row: { ref_table: DT, ref_name: 'rt-mention', content: 'ping @rt.user ' } })
  const badge = await screen.findByTestId('unread-count', {}, { timeout: 8000 })
  expect(badge.textContent).toMatch(/[1-9]/)
})

// #1671 review: the form's own query read the row again when the window came back into focus, and took someone else's
// version over what was typed, without a question.
test("coming back to the window keeps what was typed and the notice, over someone else's change", async ({ admin }) => {
  await seed(admin)
  const row = await admin.post<Record<string, unknown>>(`/api/table/${enc(DT)}`, { row_id: 'rt-focus', title: 'before' })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  const title = await openRow(admin, 'rt-focus', 'before')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-focus`))
  await user.clear(title)
  await user.type(title, 'mine')
  await admin.post('/api/save_row', { table: DT, row: { ...row, title: 'theirs' } })
  await screen.findByTestId('stale-banner', {}, { timeout: 8000 })
  focusManager.setFocused(false)
  focusManager.setFocused(true)
  window.dispatchEvent(new Event('focus'))
  await new Promise((done) => setTimeout(done, 1000))
  expect(document.querySelector('[data-field=title]')).toHaveValue('mine')
  expect(screen.getByTestId('stale-banner')).toBeInTheDocument()
  focusManager.setFocused(undefined)
})

// #1671 review, round 2: opening the Links tab drew new readers of the row, which read it again and put someone else's
// version over what was typed. The form holds its own copy now, and takes a newer one only for its own change or Refresh.
test("opening another tab keeps what was typed and the notice, over someone else's change", async ({ admin }) => {
  await seed(admin)
  const row = await admin.post<Record<string, unknown>>(`/api/table/${enc(DT)}`, { row_id: 'rt-links', title: 'before' })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  const title = await openRow(admin, 'rt-links', 'before')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-links`))
  await user.clear(title)
  await user.type(title, 'mine')
  await admin.post('/api/save_row', { table: DT, row: { ...row, title: 'theirs' } })
  await screen.findByTestId('stale-banner', {}, { timeout: 8000 })
  await user.click(screen.getByRole('tab', { name: 'Links' }))
  await new Promise((done) => setTimeout(done, 1000))
  await user.click(screen.getByRole('tab', { name: 'Form' }))
  expect(document.querySelector('[data-field=title]')).toHaveValue('mine')
  expect(screen.getByTestId('stale-banner')).toBeInTheDocument()
})

// #1671 review, round 3: pressing Save while someone else's version was already read again took that version over what
// was typed, and then the save was refused.
test("a save refused over someone else's change keeps what was typed, though the page has read theirs", async ({ admin }) => {
  await seed(admin)
  const row = await admin.post<Record<string, unknown>>(`/api/table/${enc(DT)}`, { row_id: 'rt-refused', title: 'before' })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  const title = await openRow(admin, 'rt-refused', 'before')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-refused`))
  await user.clear(title)
  await user.type(title, 'mine')
  await admin.post('/api/save_row', { table: DT, row: { ...row, title: 'theirs' } })
  await screen.findByTestId('stale-banner', {}, { timeout: 8000 })
  await user.click(screen.getByRole('tab', { name: 'Links' }))
  await new Promise((done) => setTimeout(done, 1000))
  await user.click(screen.getByRole('tab', { name: 'Form' }))
  await user.click(screen.getByTestId('form-save'))
  // the save goes out and is refused: the notice hides meanwhile
  await new Promise((done) => setTimeout(done, 1000))
  expect(document.querySelector('[data-field=title]')).toHaveValue('mine')
  await user.click(await screen.findByTestId('stale-refresh'))
  expect(screen.getByRole('dialog')).toHaveTextContent('Refresh and lose your changes?')
  expect(await admin.get(`/api/table/${enc(DT)}/rt-refused`)).toMatchObject({ title: 'theirs' })
})

/** No notice shows, once the row's re-read after its event has had time to land. */
async function noNotice() {
  await new Promise((done) => setTimeout(done, 1000))
  expect(screen.queryByTestId('stale-banner')).not.toBeInTheDocument()
}

test("the page's own submit shows the record as it is now, with no notice", async ({ admin }) => {
  await admin.post('/api/table_def', { name: 'Rt Order', id_pattern: 'prompt', is_submittable: true, columns: [{ column_name: 'title', column_type: 'Data' }] })
  await admin.post('/api/table/Rt%20Order', { row_id: 'rt-order', title: 'Two chairs' })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  await renderApp(`/featherbase/admin/table/${enc(tableSlug('Rt Order'))}/row/rt-order`, admin)
  await waitFor(() => expect(live()).toContain('row:Rt Order:rt-order'), { timeout: 8000 })
  await user.click(await screen.findByTestId('form-submit'))
  await waitFor(() => expect(screen.getByTestId('status-badge')).toHaveTextContent('Submitted'))
  await noNotice()
})

// #1966: Retire is only on the platform's own records now (a letterhead here), and asks nothing.
test("the page's own retire and reactivate of one of the platform's own records show it as it is now, with no notice", async ({ admin }) => {
  await admin.post('/api/save_row', { table: 'Letter Head', row: { row_id: 'Rt Head', header_html: '<p>Head</p>' } })
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  await renderApp(`/featherbase/admin/table/${enc(tableSlug('Letter Head'))}/row/${enc('Rt Head')}`, admin)
  await waitFor(() => expect(live()).toContain('row:Letter Head:Rt Head'), { timeout: 8000 })
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId('form-retire'))
  expect(screen.queryByTestId('retire-row-dialog')).not.toBeInTheDocument()
  expect(await screen.findByTestId('retired-notice')).toBeInTheDocument()
  await noNotice()
  await user.click(screen.getByRole('button', { name: 'Record actions' }))
  await user.click(await screen.findByTestId('form-reactivate'))
  await waitFor(() => expect(screen.queryByTestId('retired-notice')).toBeNull())
  await noNotice()
}, 30_000)

test("the page's own Restore of a deleted record shows it as it is now, with no notice", async ({ admin }) => {
  await seed(admin)
  await admin.post(`/api/table/${enc(DT)}`, { row_id: 'rt-shed', title: 'Shed' })
  await admin.delete(`/api/table/${enc(DT)}/rt-shed`)
  bridge = bridgeRealtime()
  const user = userEvent.setup()
  await openRow(admin, 'rt-shed', 'Shed')
  await waitFor(() => expect(live()).toContain(`row:${DT}:rt-shed`))
  expect(await screen.findByTestId('retired-badge')).toHaveTextContent('Deleted')
  await user.click(await screen.findByRole('button', { name: 'Record actions' }))
  const restore = await screen.findByTestId('form-reactivate')
  expect(restore).toHaveTextContent('Restore')
  await user.click(restore)
  await waitFor(() => expect(screen.queryByTestId('retired-notice')).toBeNull())
  await noNotice()
}, 30_000)
