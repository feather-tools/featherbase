// #1673, #1800: a person's own choices, as a page keeps them with useSavedChoice, against the in-process server. What
// the server refuses, and View as, are in apps/server/test/scenarios/personal-preferences.test.ts.
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'
import { clearSession, signOut } from '../../src/lib/api'
import { answered, gate, installApps, interceptChoices, leaveApps, openPage, pick, shown } from '../saved-choice-page'

const scenario = scenarioFor(test, 'personal-preferences')

let passThrough = () => {}
beforeEach(() => sessionStorage.clear())
afterEach(async () => { passThrough(); passThrough = () => {}; await leaveApps() })

const person = (createUser: CreateUserFn, name: string) => createUser({ email: `${name}@example.test`, roles: [] })
const choices = async (as: TestClient, app = 'other') => (await as.get<{ choices: Record<string, unknown> }>(`/api/app_choices/${app}`)).choices
const keep = (as: TestClient, value: unknown, app = 'other') => as.put(`/api/app_choices/${app}/layout`, { value })

scenario('A choice follows the person to another device', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  const bala = await person(createUser, 'bala')
  await step('the apps "other" and "planner" are installed', () => installApps(admin, 'other', 'planner'))
  await step('Asha saves the choice "layout" as "Tiles" on a page of "other"', async () => {
    openPage('other', asha)
    pick('Tiles')
    await waitFor(async () => expect(await choices(asha)).toEqual({ layout: 'Tiles' }))
  })
  const elsewhere = async (app: string, as: TestClient) => { openPage(app, as, { device: true }); await answered(); return shown().textContent }
  await step('a page of "other" on another device reads "Tiles" for Asha', async () => expect(await elsewhere('other', asha)).toBe('Tiles'))
  await step('it reads nothing for Bala', async () => expect(await elsewhere('other', bala)).toBe('List'))
  await step('a page of "planner" reads nothing for Asha under the same name', async () => expect(await elsewhere('planner', asha)).toBe('List'))
})

scenario('The choice is there before the answer', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  await step('Asha chose "Tiles" for "layout" on a page of "other"', async () => {
    openPage('other', asha)
    pick('Tiles')
    await waitFor(async () => expect(await choices(asha)).toEqual({ layout: 'Tiles' }))
  })
  const slow = gate()
  await step('she opens the page again in a new tab, and the answer is slow', () => {
    sessionStorage.clear()
    passThrough = interceptChoices(async (_method, _body, through) => { await slow.opened; return through() })
    openPage('other', asha)
  })
  await step('the page shows "Tiles" from its first drawing', () => expect(shown()).toHaveTextContent('Tiles'))
  slow.open()
})

scenario('A browser that has not seen the choice', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  await step('Asha chose "Tiles" for "layout" on a page of "other"', () => keep(asha, 'Tiles'))
  const slow = gate()
  await step('she opens the page in another browser, and the answer is slow', () => {
    passThrough = interceptChoices(async (_method, _body, through) => { await slow.opened; return through() })
    openPage('other', asha, { device: true })
  })
  await step('the page shows its start value "List"', () => {
    expect(shown()).toHaveTextContent('List')
    expect(shown()).toHaveAttribute('aria-busy', 'true')
  })
  await step('it shows "Tiles" once the answer has come', async () => {
    slow.open()
    await answered()
    expect(shown()).toHaveTextContent('Tiles')
  })
})

scenario('A choice that arrives late does not change the page under the person', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  await step('Asha chose "Tiles" for "layout" on a page of "other"', () => keep(asha, 'Tiles'))
  const slow = gate()
  let given = 0
  await step('she opens the page in another browser, the answer is slow, and she clicks on the page', () => {
    passThrough = interceptChoices(async (_method, _body, through) => { await slow.opened; const answer = await through(); given++; return answer })
    openPage('other', asha, { device: true })
    act(() => document.body.click())
  })
  await step('the page still shows its start value "List" once the answer has come', async () => {
    slow.open()
    await waitFor(() => expect(localStorage.getItem(`featherbase:seen:${asha.user}:choices:other`) ?? '').toContain('Tiles'))
    expect(given).toBe(1)
    expect(shown()).toHaveTextContent('List')
  })
  await step('the next page of "other" shows "Tiles"', () => { openPage('other', asha); expect(shown()).toHaveTextContent('Tiles') })
})

scenario('Signing out forgets the choices', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  const bala = await person(createUser, 'bala')
  await installApps(admin, 'other')
  const remembered = (as: TestClient) => Object.keys({ ...localStorage, ...sessionStorage }).some((key) => key.startsWith('featherbase:') && key.includes(as.user!))
  await step('Asha and Bala are both signed in on a browser that has shown their choices', async () => {
    for (const as of [bala, asha]) { await keep(as, 'Tiles'); openPage('other', as); await answered() }
    expect([remembered(asha), remembered(bala)]).toEqual([true, true])
  })
  await step('Asha signs out and the browser continues as Bala', async () => {
    const real = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => (String(input) === '/api/accounts/sign_out'
      ? Response.json({ token: bala.token, user: { row_id: bala.user } }) : real(input, init))) as typeof fetch
    try { expect(await signOut()).toMatchObject({ ok: true, next: { row_id: bala.user } }) } finally { globalThis.fetch = real }
  })
  await step('nothing of Asha\'s choices is left in the browser', () => expect(remembered(asha)).toBe(false))
  await step('Bala\'s are still there', () => expect(remembered(bala)).toBe(true))
  await step('when Bala signs out too, nothing of his is left either', () => { clearSession(); expect(remembered(bala)).toBe(false) })
})

scenario('A choice changed without a pause is saved once it rests', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  const saved: unknown[] = []
  await step('a page of "other" shows Asha\'s choice "layout"', async () => {
    openPage('other', asha)
    await answered()
    passThrough = interceptChoices(async (_method, { value }, through) => { saved.push(value); return through() })
  })
  await step('it changes many times within a second and comes to rest at "Tiles"', async () => {
    for (const layout of ['Table', 'List', 'Table', 'List', 'Table', 'Tiles']) { pick(layout); await new Promise((done) => setTimeout(done, 60)) }
    expect(shown()).toHaveTextContent('Tiles')
  })
  await step('it is saved once, as "Tiles"', async () => {
    await waitFor(async () => expect(await choices(asha)).toEqual({ layout: 'Tiles' }))
    expect(saved).toEqual(['Tiles'])
  })
})

scenario('Three quick changes', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  await step('a page of "other" shows Asha\'s choice "layout"', async () => { openPage('other', asha); await answered() })
  const slow = gate()
  const saved: unknown[] = []
  await step('she picks "Table", "Tiles" and "List" while the first is still being saved', async () => {
    passThrough = interceptChoices(async (_method, { value }, through) => { saved.push(value); if (saved.length === 1) await slow.opened; return through() })
    pick('Table')
    await waitFor(() => expect(saved).toEqual(['Table']))
    pick('Tiles')
    pick('List')
  })
  await step('the page shows "List"', () => expect(shown()).toHaveTextContent('List'))
  await step('another device reads "List"', async () => {
    slow.open()
    await waitFor(async () => expect(await choices(asha)).toEqual({ layout: 'List' }))
    // Nothing older is still on its way.
    expect(saved.at(-1)).toBe('List')
  })
})

scenario('A choice made while the connection is down', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  await step('a page of "other" shows Asha\'s choice "layout"', async () => { openPage('other', asha); await answered() })
  let tried = 0
  await step('she picks "Tiles" while the connection is down', async () => {
    passThrough = interceptChoices(async () => { tried++; throw new TypeError('Failed to fetch') })
    pick('Tiles')
    await waitFor(() => expect(tried).toBe(1))
  })
  await step('the page shows "Tiles"', () => expect(shown()).toHaveTextContent('Tiles'))
  await step('it is saved once the connection is back', async () => {
    passThrough()
    window.dispatchEvent(new Event('online'))
    await waitFor(async () => expect(await choices(asha)).toEqual({ layout: 'Tiles' }))
    expect(shown()).toHaveTextContent('Tiles')
  })
})

scenario('A layout that has been removed', async ({ admin, createUser }, step) => {
  const asha = await person(createUser, 'asha')
  await installApps(admin, 'other')
  await step('Asha\'s choice "layout" in "other" is "Mosaic", which the page no longer has', () => keep(asha, 'Mosaic'))
  await step('she opens the page', async () => { openPage('other', asha); await answered() })
  await step('it shows its start value "List"', () => expect(shown()).toHaveTextContent('List'))
})

scenario('A choice made in the Admin follows the person too', async ({ createUser }, step) => {
  const manager = (name: string) => createUser({ email: `${name}@example.test`, roles: ['System Manager'] })
  const asha = await manager('asha')
  const bala = await manager('bala')
  /** The table builder in a browser that has seen nothing. */
  const elsewhere = async (as: TestClient) => {
    cleanup()
    localStorage.clear()
    sessionStorage.clear()
    await renderApp('/featherbase/admin/new-table', as)
    await screen.findByTestId('dt-view-cards', {}, { timeout: 8000 })
  }
  const looks = () => ({
    cards: screen.getByTestId('dt-view-cards').getAttribute('aria-pressed') === 'true',
    collapsed: screen.getByTestId('admin-sidebar').hasAttribute('data-collapsed'),
  })
  await step('Asha collapsed the sidebar and chose the cards view of the table builder', async () => {
    await elsewhere(asha)
    act(() => { screen.getByTestId('sidebar-collapse').click(); screen.getByTestId('dt-view-cards').click() })
    await waitFor(async () => expect(await choices(asha, 'featherbase')).toEqual({ 'sidebar.collapsed': true, 'table-builder.view': 'cards' }))
  })
  await step('she signs in on another device', () => elsewhere(asha))
  await step('the sidebar is collapsed there', () => waitFor(() => expect(looks().collapsed).toBe(true)))
  await step('the table builder opens in the cards view', () => expect(looks().cards).toBe(true))
  await step('both are as they were at first for Bala', async () => {
    await elsewhere(bala)
    await waitFor(async () => expect(await choices(bala, 'featherbase')).toEqual({}))
    expect(looks()).toEqual({ cards: false, collapsed: false })
  })
})
