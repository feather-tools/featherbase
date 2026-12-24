// #1800: useSavedChoice beyond its spec scenarios (test/scenarios/saved-choices.test.tsx).
import { act, screen, waitFor } from '@testing-library/react'
import type { TestClient } from 'feather-testing-postgres'
import { afterEach, beforeEach, vi } from 'vitest'
import { platformCallsForThisPage, signPageCallsAs, useSavedChoice } from '@featherbase/ui-kit'
import { adminCalls } from '../src/lib/api'
import { test, expect } from './pg-test'
import { LAYOUTS, Layout, answered, gate, installApps, interceptChoices, leaveApps, openPage, pick, shown } from './saved-choice-page'

let passThrough = () => {}
beforeEach(() => sessionStorage.clear())
afterEach(async () => { passThrough(); passThrough = () => {}; await leaveApps() })

const choices = async (as: { get: <T>(path: string) => Promise<T> }, app = 'other') => (await as.get<{ choices: Record<string, unknown> }>(`/api/app_choices/${app}`)).choices

test('two places on a page that use one name change together', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin, { page: <><Layout label="Above" /><Layout label="Below" /></> })
  pick('Tiles', 'Above')
  expect([shown('Above').textContent, shown('Below').textContent]).toEqual(['Tiles', 'Tiles'])
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
})

test('a change made from the one before counts quick presses, and a reset is the start value again', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  act(() => { const press = screen.getByText('Switch'); press.click(); press.click(); press.click() })
  expect(shown()).toHaveTextContent('Tiles')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
  pick('Reset')
  expect(shown()).toHaveTextContent('List')
  await waitFor(async () => expect(await choices(admin)).toEqual({}))
})

test('a choice for each record is that record\'s alone', async ({ admin }) => {
  await installApps(admin, 'other')
  const page = <><Layout per="a" label="A" /><Layout per="b" label="B" /></>
  openPage('other', admin, { page })
  await waitFor(() => expect(shown('A')).toHaveAttribute('aria-busy', 'false'))
  pick('Tiles', 'A')
  pick('Table', 'B')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: { per: [['b', 'Table'], ['a', 'Tiles']] } }))
  openPage('other', admin, { device: true, page })
  await waitFor(() => expect([shown('A').textContent, shown('B').textContent]).toEqual(['Tiles', 'Table']))
})

test('a choice picked before the kept one arrives stays', async ({ admin }) => {
  await installApps(admin, 'other')
  await admin.put('/api/app_choices/other/layout', { value: 'Table' })
  const slow = gate()
  passThrough = interceptChoices(async (method, _body, through) => { if (method === 'GET') await slow.opened; return through() })
  openPage('other', admin)
  pick('Tiles')
  slow.open()
  await answered()
  expect(shown()).toHaveTextContent('Tiles')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
  expect(shown()).toHaveTextContent('Tiles')
})

/** A page whose person's choices take their time, in a browser that has not seen them. */
async function slowPage(admin: TestClient, device = true) {
  await admin.put('/api/app_choices/other/layout', { value: 'Table' })
  const slow = gate()
  passThrough = interceptChoices(async (method, _body, through) => { if (method === 'GET') await slow.opened; return through() })
  const view = openPage('other', admin, { device })
  /** The answer comes, and is kept for the next page. */
  const answer = async () => { slow.open(); await waitFor(() => expect(JSON.stringify(localStorage)).toContain('Table')); await act(async () => {}) }
  return { view, answer }
}

for (const [name, begin] of [
  ['a click', () => document.body.click()],
  ['a key', () => void document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))],
] as const) test(`after ${name} a late answer changes nothing that is shown, and does not say the choices are in`, async ({ admin }) => {
  await installApps(admin, 'other')
  const { answer } = await slowPage(admin)
  act(begin)
  await answer()
  expect(shown()).toHaveTextContent('List')
  // What a page does once the choices are in, such as opening the first row, it does not do under the person either.
  expect(shown()).toHaveAttribute('aria-busy', 'true')
  pick('Switch')
  expect(shown()).toHaveTextContent('Tiles')
  expect(shown()).toHaveAttribute('aria-busy', 'false')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
})

test('a late answer does show in what came onto the page after the click, and in what is left and opened again', async ({ admin }) => {
  await installApps(admin, 'other')
  await admin.put('/api/app_choices/other/thing', { value: 'North' })
  const { view, answer } = await slowPage(admin)
  act(() => document.body.click())
  view.rerender(<><Layout /><Simple start="South" /></>)
  await answer()
  await waitFor(() => expect(screen.getByTestId('thing')).toHaveTextContent('North'))
  expect(shown()).toHaveTextContent('List')
  view.rerender(<p>Another page of the app</p>)
  await act(() => new Promise((done) => { setTimeout(done, 5) }))
  view.rerender(<Layout />)
  expect(shown()).toHaveTextContent('Table')
})

test('what this browser last had stays too, once the person has begun', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  pick('Tiles')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
  const { answer } = await slowPage(admin, false)
  expect(shown()).toHaveTextContent('Tiles')
  act(() => document.body.click())
  await answer()
  expect(shown()).toHaveTextContent('Tiles')
  openPage('other', admin)
  expect(shown()).toHaveTextContent('Table')
})

test('a page left while a choice is still being saved saves it on the next one, which never shows the one before', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  const lost = gate()
  const seen: string[] = []
  let calls = 0
  passThrough = interceptChoices(async (method, _body, through) => {
    seen.push(method)
    if (++calls === 1) { await lost.opened; throw new TypeError('the page has gone') }
    return through()
  })
  pick('Tiles')
  await waitFor(() => expect(seen).toEqual(['PUT']))
  openPage('other', admin)
  expect(shown()).toHaveTextContent('Tiles')
  await waitFor(() => expect(seen).toEqual(['PUT', 'PUT', 'GET']))
  lost.open()
  expect(await choices(admin)).toEqual({ layout: 'Tiles' })
  expect(shown()).toHaveTextContent('Tiles')
})

test('a choice the platform refuses stays on the screen, is not sent again, and is named in the console once', async ({ admin }) => {
  await installApps(admin, 'other')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  try {
    openPage('other', admin)
    await answered()
    let sent = 0
    passThrough = interceptChoices(async (_method, _body, through) => { sent++; return sent < 3 ? Response.json({ error: { type: 'ValidationError', message: 'A choice may hold 8 KB' } }, { status: 417 }) : through() })
    for (const [at, layout] of (['Tiles', 'List'] as const).entries()) {
      pick(layout)
      await waitFor(() => expect(sent).toBe(at + 1))
      expect(shown()).toHaveTextContent(layout)
    }
    window.dispatchEvent(new Event('online'))
    await new Promise((done) => setTimeout(done, 50))
    expect(sent).toBe(2)
    expect(warn.mock.calls).toEqual([['The choice "layout" was not saved: A choice may hold 8 KB']])
    pick('Table')
    await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Table' }))
  } finally { warn.mockRestore() }
})

/** Names of what is sent, in order; `answer` says what becomes of each. */
function sends(answer: (value: unknown, through: () => Promise<Response>) => Promise<Response> = (_value, through) => through()) {
  const sent: unknown[] = []
  passThrough = interceptChoices((method, { value }, through) => { if (method !== 'PUT') return through(); sent.push(value); return answer(value, through) })
  return sent
}

test('a choice being dragged is sent once, when it comes to rest', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  const sent = sends()
  for (const layout of ['Table', 'Tiles', 'List', 'Table', 'Tiles', 'List', 'Table', 'Tiles']) {
    pick(layout)
    await new Promise((done) => setTimeout(done, 60))
  }
  expect(sent).toEqual([])
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
  expect(sent).toEqual(['Tiles'])
})

const hide = (state: 'hidden' | 'visible') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  document.dispatchEvent(new Event('visibilitychange'))
}
test.for(['hidden', 'left'])('a page %s sends what is waiting at once, so that it outlives the page', async (how, { admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  const real = globalThis.fetch
  const sent: unknown[] = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'PUT') sent.push([JSON.parse(String(init.body)), init.keepalive])
    return real(input, init)
  }) as typeof fetch
  passThrough = () => { globalThis.fetch = real }
  try {
    pick('Tiles')
    expect(sent).toEqual([])
    if (how === 'hidden') hide('hidden')
    window.dispatchEvent(new Event('pagehide'))
    await Promise.resolve()
    await new Promise((done) => setTimeout(done, 20))
    expect(sent).toEqual([[{ value: 'Tiles' }, true]])
  } finally { hide('visible') }
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
  await new Promise((done) => setTimeout(done, 400))
  expect(sent).toHaveLength(1)
})

test('a choice saved as the page is hidden is not put back by an answer from before it', async ({ admin }) => {
  await installApps(admin, 'other')
  const slow = gate()
  const seen: string[] = []
  passThrough = interceptChoices(async (method, _body, through) => {
    const answer = await through()
    seen.push(method)
    if (method === 'GET') await slow.opened
    return answer
  })
  openPage('other', admin)
  await waitFor(() => expect(seen).toEqual(['GET']))
  pick('Tiles')
  try { hide('hidden'); await waitFor(() => expect(seen).toEqual(['GET', 'PUT'])) } finally { hide('visible') }
  slow.open()
  await answered()
  await new Promise((done) => setTimeout(done, 50))
  expect(shown()).toHaveTextContent('Tiles')
  openPage('other', admin)
  expect(shown()).toHaveTextContent('Tiles')
})

test('one choice that cannot be saved does not hold up the ones after it', async ({ admin }) => {
  await installApps(admin, 'other')
  const page = <><Layout per="a" label="A" /><Layout per="b" label="B" /></>
  openPage('other', admin, { page })
  await waitFor(() => expect(shown('A')).toHaveAttribute('aria-busy', 'false'))
  const sent = sends(async (value, through) => (value === 'Tiles' ? new Response('{}', { status: 500 }) : through()))
  pick('Tiles', 'A')
  pick('Table', 'B')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: { per: [['b', 'Table']] } }))
  expect(sent).toEqual(['Tiles', 'Table'])
  expect([shown('A').textContent, shown('B').textContent]).toEqual(['Tiles', 'Table'])
})

test('two tabs each keep what they have not saved yet', async ({ admin }) => {
  await installApps(admin, 'other')
  const page = <><Layout per="a" label="A" /><Layout per="b" label="B" /></>
  /** What a tab holds: its own store, while the browser's is shared. */
  const tab = () => Object.entries({ ...sessionStorage })
  passThrough = interceptChoices(async () => { throw new TypeError('Failed to fetch') })
  openPage('other', admin, { page })
  pick('Tiles', 'A')
  const first = tab()
  sessionStorage.clear()
  openPage('other', admin, { page })
  expect(shown('A')).toHaveTextContent('List')
  pick('Table', 'B')
  passThrough()
  openPage('other', admin, { page })
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: { per: [['b', 'Table']] } }))
  // The tab hears back after the server has saved, and only then does the browser know it for the next page.
  await waitFor(() => expect(JSON.stringify(localStorage)).toContain('Table'))
  sessionStorage.clear()
  for (const [key, value] of first) sessionStorage.setItem(key, value)
  openPage('other', admin, { page })
  expect([shown('A').textContent, shown('B').textContent]).toEqual(['Tiles', 'Table'])
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: { per: [['a', 'Tiles'], ['b', 'Table']] } }))
})

test('a value that is not in the list does not compile', () => {
  const Wrong = () => {
    const [layout, setLayout] = useSavedChoice('layout', 'List', { valid: LAYOUTS })
    // @ts-expect-error -- not one of the layouts
    const wrong = () => setLayout('Mosaic')
    // @ts-expect-error -- nor is a start value
    useSavedChoice('layout', 'Mosaic', { valid: LAYOUTS })
    // @ts-expect-error -- nor can it be read as one
    return <button onClick={wrong}>{layout === 'Mosaic'}</button>
  }
  expect(Wrong).toBeTypeOf('function')
})

test('with the choices unreadable the page shows its start value and still switches', async ({ admin }) => {
  await installApps(admin, 'other')
  passThrough = interceptChoices(async () => new Response('{}', { status: 503 }))
  openPage('other', admin)
  await answered()
  expect(shown()).toHaveTextContent('List')
  pick('Tiles')
  expect(shown()).toHaveTextContent('Tiles')
})

test('with the browser\'s storage blocked a choice still works, and follows the person', async ({ admin }) => {
  await installApps(admin, 'other')
  const real = [Storage.prototype.getItem, Storage.prototype.setItem] as const
  const blocked = (key: string) => { if (key.startsWith('featherbase:seen:')) throw new DOMException('blocked', 'SecurityError') }
  Storage.prototype.getItem = function (key) { blocked(key); return real[0].call(this, key) }
  Storage.prototype.setItem = function (key, value) { blocked(key); real[1].call(this, key, value) }
  try {
    openPage('other', admin)
    pick('Tiles')
    await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Tiles' }))
    openPage('other', admin)
    await waitFor(() => expect(shown()).toHaveTextContent('Tiles'))
  } finally { [Storage.prototype.getItem, Storage.prototype.setItem] = real }
})

test('another person signing in on the page never sees the one before\'s choice, and a waiting save is not made as them', async ({ admin, createUser }) => {
  const bala = await createUser({ email: 'bala@example.test', roles: [] })
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  const slow = gate()
  const saved: unknown[] = []
  passThrough = interceptChoices(async (method, { value }, through) => { if (method === 'PUT') { saved.push(value); await slow.opened } return through() })
  pick('Table')
  await waitFor(() => expect(saved).toEqual(['Table']))
  pick('Tiles')
  openPage('other', bala)
  expect(shown()).toHaveTextContent('List')
  slow.open()
  await answered()
  expect(shown()).toHaveTextContent('List')
  expect(await choices(bala)).toEqual({})
  expect(saved).toEqual(['Table'])
})

test('a page the browser brings back from before shows what has been chosen since', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  const { recall, remember } = await import('@featherbase/ui-kit/tab-memory')
  // The page after it, a copy of the kit of its own, chose Tiles.
  await admin.put('/api/app_choices/other/layout', { value: 'Tiles' })
  expect(recall(admin.user!, 'choices:other', 'browser')).toEqual({})
  remember(admin.user!, 'choices:other', { layout: 'Tiles' }, 'browser')
  act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
  expect(shown()).toHaveTextContent('Tiles')
  await waitFor(() => expect(shown()).toHaveAttribute('aria-busy', 'false'))
})

function Simple({ start, valid }: { start: unknown; valid?: (value: unknown) => boolean }) {
  const [value] = useSavedChoice('thing', start, { valid })
  return <p data-testid="thing">{JSON.stringify(value)}</p>
}

test('with nothing said about what is valid, a kept value must be of the start value\'s kind', async ({ admin }) => {
  await installApps(admin, 'other')
  const drawn = async (kept: unknown, start: unknown, valid?: (value: unknown) => boolean) => {
    await admin.put('/api/app_choices/other/thing', { value: kept })
    openPage('other', admin, { device: true, page: <><Layout /><Simple start={start} valid={valid} /></> })
    await answered()
    return JSON.parse(screen.getByTestId('thing').textContent!) as unknown
  }
  expect(await drawn('yes', false)).toBe(false)
  expect(await drawn(true, false)).toBe(true)
  expect(await drawn({ a: 1 }, [])).toEqual([])
  expect(await drawn(['a'], [])).toEqual(['a'])
  expect(await drawn('North', null)).toBe('North')
  expect(await drawn(['a'], [], (value) => (value as unknown[]).length > 1)).toEqual([])
})

test('the start value and what is valid may arrive after the page', async ({ admin }) => {
  await installApps(admin, 'other')
  await admin.put('/api/app_choices/other/thing', { value: 'North' })
  const view = openPage('other', admin, { page: <><Layout /><Simple start={null} valid={() => false} /></> })
  await answered()
  view.rerender(<><Layout /><Simple start="South" valid={() => false} /></>)
  expect(screen.getByTestId('thing')).toHaveTextContent('"South"')
  view.rerender(<><Layout /><Simple start="South" valid={(value) => value === 'North'} /></>)
  expect(screen.getByTestId('thing')).toHaveTextContent('"North"')
})

test('a page asks for its app\'s choices once, however many it keeps', async ({ admin }) => {
  await installApps(admin, 'other')
  let asked = 0
  passThrough = interceptChoices(async (method, _body, through) => { if (method === 'GET') asked++; return through() })
  openPage('other', admin, { page: <><Layout label="Above" /><Layout label="Below" per="x" /><Simple start={1} /></> })
  await waitFor(() => expect(shown('Above')).toHaveAttribute('aria-busy', 'false'))
  expect(asked).toBe(1)
})

test('on a page of neither the platform nor an app a choice is ordinary state', async () => {
  signPageCallsAs({})
  const { pageCalls } = await import('@featherbase/ui-kit')
  platformCallsForThisPage(pageCalls)
  const { render } = await import('@testing-library/react')
  let calls = 0
  passThrough = interceptChoices(async () => { calls++; return Response.json({}) })
  render(<Layout />)
  pick('Tiles')
  expect(shown()).toHaveTextContent('Tiles')
  expect(calls).toBe(0)
  platformCallsForThisPage(adminCalls)
})
