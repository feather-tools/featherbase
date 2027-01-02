// #2026: one opening of an app's page asks the server for each thing once. The page is mounted the way the served
// document mounts it: the platform's bar first, the shared sidebar beside the page, and then the app's own code, which
// reads through the UI kit's page client and the SDK. What is counted is every request that leaves the page.
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { SHORTCUT_SETTINGS } from 'shared'
import { discoverPackages } from 'server/src/runtime-packages'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { appClient, runningApp } from '@featherbase/sdk'
import { api, clearSession, setSession } from '../src/lib/api'
import { mountBar } from '../src/bar/mount'
import { FeatherbaseSidebar } from '../src/bar/sidebar'
import { test, expect, renderApp } from './pg-test'
import { appChoices } from './app-switcher'

if (!customElements.get('featherbase-sidebar')) customElements.define('featherbase-sidebar', FeatherbaseSidebar)

const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')
const ROSTER = resolve('../..', 'test-apps/fixtures/place-roster')
const STORES: [string, string][] = [['Hill Road', 'S102'], ['Lake View', 'S103'], ['Riverside', 'S101']]
const VERSIONS = '/api/runtime_app_versions'

let mounted: { unmount: () => void } | undefined
let counted: (() => void) | undefined

afterEach(() => {
  act(() => mounted?.unmount())
  mounted = undefined
  counted?.()
  counted = undefined
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
  signPageCallsAs({})
})

/** bar-proof installed, and a Bar Reader responsible for three stores. */
async function readerOf(admin: TestClient, createUser: CreateUserFn) {
  expect(await discoverPackages([BAR_PROOF, ROSTER])).toEqual([])
  await admin.post('/api/install_app', { name: 'barproof' })
  await admin.post('/api/install_app', { name: 'placeroster' })
  const reader = await createUser({ email: 'asks-once-reader@example.test', roles: ['Bar Reader'] })
  for (const [place, store] of STORES)
    await admin.post('/api/save_row', { table: 'placeroster.position', row: { row_id: `${reader.user}-${store}`, person: reader.user, place, store, section: 'all' } })
  return reader
}

/** The shared sidebar beside the app's own page column, where the platform draws the app's pickers. */
function addSidebar(host: HTMLElement) {
  act(() => { host.after(document.createElement('featherbase-sidebar'), document.createElement('main')) })
}

/** Every request from now on, as `METHOD path`, in the order it left. */
function countRequests(): string[] {
  const asked: string[] = []
  const real = globalThis.fetch
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    asked.push(`${init?.method ?? 'GET'} ${/^https?:\/\//.test(url) ? new URL(url).pathname + new URL(url).search : url}`)
    return real(input as RequestInfo, init)
  }) as typeof fetch
  counted = () => { globalThis.fetch = real }
  return asked
}
const times = (asked: string[], path: string) => asked.filter((request) => request === `GET ${path}` || request.startsWith(`GET ${path}?`)).length

/** bar-proof's page at `path` as the server serves it, signed in as `as`: the bar, the shared sidebar, then the app's
 *  own code, whose first calls go through the kit's page client and the SDK. */
async function openAppPage(as: TestClient, path: string, { sidebar = true } = {}) {
  window.history.replaceState(null, '', path)
  setSession(as.token!, { row_id: as.user!, email: null, full_name: null })
  const host = document.createElement('featherbase-bar')
  host.dataset.app = 'barproof'
  host.dataset.title = 'Bar proof'
  document.body.prepend(host)
  act(() => { mounted = mountBar(host, { leave: () => {} }) })
  if (sidebar) addSidebar(host)
  // The app's own code runs after the bar's: its client, a read through the kit, and another app it calls.
  appClient('barproof', '1.0.0', { storedSignIn: true })
  await pageCalls.get('/api/whoami')
  await runningApp('placeroster')
  return host
}

/** The page has drawn what it asks for, and nothing more is on its way. `pickers`: its person has stores to pick from. */
async function drawn(host: HTMLElement, { pickers = true } = {}) {
  await waitFor(() => {
    const drawnPickers = document.querySelector('[data-featherbase-pickers]')?.shadowRoot?.querySelector<HTMLElement>('[data-testid=page-pickers]')
    if (pickers) {
      expect(drawnPickers, "the app's pickers").toBeTruthy()
      expect(within(drawnPickers!).getByRole('combobox', { name: 'Store' })).toHaveTextContent('Hill Road')
    }
    expect(host.shadowRoot!.querySelector('[data-testid=shortcut-teaching]'), 'the shortcut teaching').not.toBeNull()
  })
  await new Promise((done) => setTimeout(done, 300))
}

test("one opening of an app's page asks for the bar's pickers once", async ({ admin, createUser }) => {
  const reader = await readerOf(admin, createUser)
  const asked = countRequests()
  await drawn(await openAppPage(reader, '/barproof/?tab=2'))
  expect(times(asked, '/api/app_bar/barproof')).toBe(1)
})

test("one opening of an app's page asks which app versions run once, for the bar, the kit and the SDK together", async ({ admin, createUser }) => {
  const reader = await readerOf(admin, createUser)
  const asked = countRequests()
  await drawn(await openAppPage(reader, '/barproof/'))
  expect(times(asked, VERSIONS)).toBe(1)
})

test("one opening of an app's page asks for the app catalog once, for the sidebar the app's own code adds later too", async ({ admin, createUser }) => {
  const reader = await readerOf(admin, createUser)
  const asked = countRequests()
  const host = await openAppPage(reader, '/barproof/', { sidebar: false })
  // The bar has its answer before the app draws its sidebar, whose sections are read from the same catalog.
  await waitFor(() => expect(within(host.shadowRoot!.querySelector<HTMLElement>('[data-testid=bar-theme-root]')!).getByTestId('top-bar-name')).toHaveTextContent('Bar proof'))
  await new Promise((done) => setTimeout(done, 300))
  expect(times(asked, '/api/app_catalog')).toBe(1)
  addSidebar(host)
  await drawn(host)
  expect(times(asked, '/api/app_catalog')).toBe(1)
})

// A part that reads the catalog without the shared keep-for time asks again as it is drawn, whatever the others do, and
// which parts a page draws depends on the person (their recently opened pages, say): so it is every reader's to name.
test('every part of the frame that reads the app catalog keeps an answer as long as the others do', () => {
  const sources = (readdirSync('src', { recursive: true }) as string[]).filter((file) => /\.tsx?$/.test(file) && !/\.(test|stories)\./.test(file))
  const without = sources.flatMap((file) => {
    const lines = readFileSync(join('src', file), 'utf8').split('\n')
    return lines.flatMap((line, at) => (line.includes("queryKey: ['app-catalog']") && !line.includes('invalidateQueries') && !lines.slice(at, at + 5).join('\n').includes('staleTime: CATALOG_ASKED_LATELY') ? [`${file}:${at + 1}`] : []))
  })
  expect(without).toEqual([])
})

test("one opening of an app's page asks for the person's shortcut learning once", async ({ admin, createUser }) => {
  const reader = await readerOf(admin, createUser)
  const asked = countRequests()
  await drawn(await openAppPage(reader, '/barproof/'))
  expect(times(asked, `/api/user_settings/${SHORTCUT_SETTINGS}`)).toBe(1)
})

test("nothing of what the page asked once is kept for the next person: after signing out and in, in place, it is asked again", async ({ admin, createUser }) => {
  const reader = await readerOf(admin, createUser)
  const asked = countRequests()
  await drawn(await openAppPage(reader, '/barproof/'))
  expect(times(asked, VERSIONS)).toBe(1)
  // The versions are nowhere a later load of the page could read them.
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }])).not.toContain('barproof@')
  act(() => mounted?.unmount())
  mounted = undefined
  document.body.replaceChildren()
  clearSession()
  // The next person has no stores, so no pickers: the bar still asks what theirs are.
  await drawn(await openAppPage(admin, '/barproof/'), { pickers: false })
  expect(times(asked, VERSIONS)).toBe(2)
  expect(times(asked, '/api/app_bar/barproof')).toBe(2)
  expect(times(asked, '/api/app_catalog')).toBe(2)
  expect(times(asked, `/api/user_settings/${SHORTCUT_SETTINGS}`)).toBe(2)
})

// The catalog is kept for half a minute, and it says which apps a person can open: so the person who signs in on the same
// page within that half minute must be shown their own, never the one before's.
test("in the Admin, somebody who signs in straight after another is shown their own apps, asked for afresh", async ({ admin, createUser }) => {
  await readerOf(admin, createUser)
  const next = await createUser({ email: 'asks-once-next@example.test' })
  await admin.post('/api/set_password', { user: next.user, password: 'asks-once-next-pw-1' })
  const asked = countRequests()
  await renderApp('/featherbase/no-such-page', admin)
  await waitFor(async () => expect(await appChoices(screen)).toContain('Bar proof'))
  const before = times(asked, '/api/app_catalog')
  await userEvent.click(await screen.findByTestId('session-user'))
  await userEvent.click(await screen.findByTestId('logout'))
  const email = await waitFor(() => {
    const field = document.querySelector<HTMLInputElement>('input[name=email]')
    if (!field) throw new Error('no sign-in form yet')
    return field
  })
  await userEvent.type(email, 'asks-once-next@example.test')
  await userEvent.type(document.querySelector<HTMLInputElement>('input[name=password]')!, 'asks-once-next-pw-1')
  await userEvent.click(document.querySelector<HTMLButtonElement>('button[type=submit]')!)
  await screen.findByTestId('no-access')
  await waitFor(() => expect(times(asked, '/api/app_catalog')).toBeGreaterThan(before))
  expect(await appChoices(screen)).not.toContain('Bar proof')
})

// why pretend server: no app the tests install declares a picker whose options depend on the address, and the count is
// of what the bar sends, which the server's answer here only has to name.
test("the bar's first ask carries the page's address, so pickers that depend on it are asked for once", async ({ admin, createUser }) => {
  const reader = await readerOf(admin, createUser)
  const asked: string[] = []
  const get = api.get
  vi.spyOn(api, 'get').mockImplementation((path: string) => {
    if (!path.startsWith('/api/app_bar/')) return get(path) as never
    asked.push(path)
    return Promise.resolve({ controls: [{ picker: 'Store', sets: 'store', dependsOn: ['area'], options: [{ value: 'S1', label: 'Hill Road' }, { value: 'S2', label: 'South Two' }] }] }) as never
  })
  await drawn(await openAppPage(reader, '/barproof/?area=south&store=S1'))
  expect(asked).toEqual(['/api/app_bar/barproof?area=south&store=S1'])
})
