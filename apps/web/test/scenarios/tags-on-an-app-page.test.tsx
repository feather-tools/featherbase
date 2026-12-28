// #1656: a visit's tags on the page of test-apps/visits (./visits-page), for a person who may read the visit and not
// change it. The Admin half is the real Admin form. Both against the in-process server.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, vi } from 'vitest'
import { tableSlug } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { renderApp, test } from '../pg-test'
import { LONG, onThePage, theApp } from './visits-page'

const scenario = scenarioFor(test, 'trusted-runtime-packages')

const panel = () => screen.findByTestId('tags-panel', {}, LONG)
const shows = async (...tags: string[]) => {
  const at = await panel()
  await waitFor(() => expect(within(at).queryAllByTestId('tag-chip').map((chip) => chip.firstChild?.textContent)).toEqual(tags), LONG)
}

scenario("Someone who may only read a visit tags it on the app's page", async ({ admin, createUser }, step) => {
  let reader: TestClient
  await step('a visit of the app "visits", tagged "gate"', async () => {
    await theApp(admin)
    await admin.post('/api/tags', { table: 'visits.visit', row_id: 'VIS-1', tag: 'gate' })
  })
  await step('a person who may read the visit but not change it', async () => {
    reader = await createUser({ email: 'reader@example.test', roles: [] })
    expect(await reader.get('/api/table/visits.visit/VIS-1:capabilities')).toMatchObject({ write: false, tag: true })
  })
  await step('the person tags the visit "urgent" on the app\'s page', async () => {
    await onThePage(reader)
    await shows('gate')
    await userEvent.type(await within(await panel()).findByTestId('tag-input', {}, LONG), 'urgent{Enter}')
  })
  await step('the app\'s page shows "gate" and "urgent"', () => shows('gate', 'urgent'))
  await step('the person removes "gate" there', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await userEvent.click(within(await panel()).getByRole('button', { name: 'Remove gate' }))
    await shows('urgent')
  })
  await step('the Admin\'s form for the visit shows only "urgent"', async () => {
    cleanup()
    await renderApp(`/featherbase/admin/table/${tableSlug('visits.visit')}/row/VIS-1`, admin as Parameters<typeof renderApp>[1])
    await screen.findByTestId('form-view', {}, LONG)
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
    await shows('urgent')
  })
}, 90_000)
