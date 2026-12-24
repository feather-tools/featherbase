// #1800: useSavedChoice beyond its spec scenarios (test/scenarios/saved-choices.test.tsx).
import { act, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { platformCallsForThisPage, signPageCallsAs, useSavedChoice } from '@featherbase/ui-kit'
import { adminCalls } from '../src/lib/api'
import { test, expect } from './pg-test'
import { Layout, answered, gate, installApps, interceptChoices, leaveApps, openPage, pick, shown } from './saved-choice-page'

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

test('a choice the platform refuses stays on the screen and is not sent again', async ({ admin }) => {
  await installApps(admin, 'other')
  openPage('other', admin)
  await answered()
  let sent = 0
  passThrough = interceptChoices(async (_method, _body, through) => { sent++; return sent === 1 ? Response.json({ error: { type: 'ValidationError', message: 'full' } }, { status: 417 }) : through() })
  pick('Tiles')
  await waitFor(() => expect(sent).toBe(1))
  expect(shown()).toHaveTextContent('Tiles')
  pick('Table')
  await waitFor(async () => expect(await choices(admin)).toEqual({ layout: 'Table' }))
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
  const blocked = (key: string) => { if (key.startsWith('featherbase:tab:')) throw new DOMException('blocked', 'SecurityError') }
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
  remember(admin.user!, 'choices:other', { ...recall<object>(admin.user!, 'choices:other'), choices: { layout: 'Tiles' } })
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
