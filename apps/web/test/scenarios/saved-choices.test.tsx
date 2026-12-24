// #1673, #1800: a person's own choices, as a page keeps them with useSavedChoice, against the in-process server. What
// the server refuses, and View as, are in apps/server/test/scenarios/personal-preferences.test.ts.
import { act, cleanup, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'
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
  await step('she opens the page again in the same tab, and the answer is slow', () => {
    passThrough = interceptChoices(async (_method, _body, through) => { await slow.opened; return through() })
    openPage('other', asha)
  })
  await step('the page shows "Tiles" from its first drawing', () => expect(shown()).toHaveTextContent('Tiles'))
  slow.open()
})

scenario('A tab that has not seen the choice', async ({ admin, createUser }, step) => {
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
  await step('once the connection is back, the next page she opens saves it', async () => {
    passThrough()
    openPage('other', asha)
    expect(shown()).toHaveTextContent('Tiles')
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
