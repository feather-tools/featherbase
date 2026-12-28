// #1656: the everyday journey of tagging, on the page of test-apps/visits (./visits-page), against the in-process server.
// Each rule and exception has its own test: the screen's in ../tags.test.tsx, the server's in its tags.test.ts.
import { screen, waitFor, within } from '@testing-library/react'
import { addTag, openTags } from '../tag-line'
import userEvent from '@testing-library/user-event'
import { expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test } from '../pg-test'
import { LONG, onThePage, theApp } from './visits-page'

const scenario = scenarioFor(test, 'trusted-runtime-packages')

const panel = () => screen.findByTestId('tags-panel', {}, LONG)
const inUse = () => screen.getByRole('listbox', { name: 'Tags in use' })
const shows = async (...tags: string[]) => {
  const at = await panel()
  await waitFor(() => expect(within(at).queryAllByTestId('tag-chip').map((chip) => chip.firstChild?.textContent)).toEqual(tags), LONG)
}

scenario('Meena tags her visits as she goes through them', async ({ admin, createUser }, step) => {
  let meena: TestClient
  const opens = async (visit: string) => { await onThePage(meena, visit); return panel() }
  await step('Meena has three visits, none of them tagged', async () => {
    await theApp(admin)
    for (const [row_id, title] of [['VIS-2', 'Repair the lift'], ['VIS-3', 'Paint the fence']])
      await admin.post('/api/save_row', { table: 'visits.visit', row: { row_id, title } })
    meena = await createUser({ email: 'meena@example.test', roles: ['Visit Planner'] })
  })
  await step('she opens the first and adds "customer visit" and "urgent"', async () => {
    const first = await opens('VIS-1')
    await addTag(first, 'customer visit')
    await addTag(first, 'urgent')
    await shows('customer visit', 'urgent')
  })
  await step('she opens the second and presses "+ Tag"', async () => { await openTags(await opens('VIS-2')) })
  await step('both are offered', () =>
    waitFor(() => expect(within(inUse()).getAllByRole('option').map((option) => option.querySelector('[data-chip]')?.textContent)).toEqual(['customer visit', 'urgent']), LONG))
  await step('she picks "urgent"', async () => {
    await userEvent.click(within(inUse()).getByRole('option', { name: /urgent/ }))
    await shows('urgent')
  })
  await step('she opens the third and adds a new one, "waiting for parts"', async () => {
    await addTag(await opens('VIS-3'), 'waiting for parts')
    await shows('waiting for parts')
  })
  await step('she goes back to the first, which still has its two tags, and removes "urgent"', async () => {
    const first = await opens('VIS-1')
    await shows('customer visit', 'urgent')
    await userEvent.click(await within(first).findByRole('button', { name: 'Remove urgent' }))
  })
  await step('the first has only "customer visit", and the second is still "urgent"', async () => {
    await shows('customer visit')
    await opens('VIS-1')
    await shows('customer visit')
    await opens('VIS-2')
    await shows('urgent')
  })
}, 90_000)
