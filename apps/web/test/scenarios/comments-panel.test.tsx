// #1654: a record's comments and history are one conversation on an app's page and in the Admin. As in
// ui-kit-data.test.tsx (#1653): the app's page is the kit's Comments alone, the Admin is its real form.
import { join, resolve } from 'node:path'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { Comments, PlatformProvider, pageCalls, rowCapabilitiesPath, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import type { TestClient } from 'feather-testing-postgres'
import { test, expect, renderApp } from '../pg-test'
import { commentBox } from '../comment-box'

const scenario = scenarioFor(test, 'comments-and-history')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }
const TASK = 'other.task'

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

const discussion = (admin: TestClient, value: string, row: object = {}) =>
  admin.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: 'Metadata Override', row: { table_name: TASK, property: 'enable_discussion', value, ...row } })
async function task(admin: TestClient) {
  expect(await discoverPackages([OTHER])).toEqual([])
  await admin.post('/api/install_app', { name: 'other' })
  const override = await discussion(admin, 'true')
  const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { row_id: 'TASK-COLD', quantity: 3 } })
  return { row: row_id, override }
}
async function onThePage(as: TestClient, row: string, table = TASK) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><Comments table={table} row={row} /></PlatformProvider>)
  return screen.findByTestId('activity-timeline', {}, LONG)
}
async function inTheAdmin(as: TestClient, row: string) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(TASK)}/row/${row}`, as)
  await screen.findByTestId('form-view', {}, LONG)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  return screen.findByTestId('activity-timeline', {}, LONG)
}

scenario("A question asked on an app's page is answered in the Admin", async ({ admin, createUser }, step) => {
  let row = ''
  const ravi = await createUser({ email: 'ravi-panel@example.test', fullName: 'Ravi Nair', roles: ['System Manager'] })
  const question = (panel: HTMLElement) => within(panel).findAllByTestId('activity-comment', {}, LONG).then(([first]) => first!)
  await step('a Task of the app "other", whose Table offers discussion', async () => { row = (await task(admin)).row })
  await step('the user asks Ravi "Is it cold enough?" on the app\'s page', async () => {
    const write = within(await within(await onThePage(admin, row)).findByRole('region', { name: 'Write' }, LONG))
    await userEvent.click(write.getByRole('button', { name: 'Question' }))
    await userEvent.type(write.getByRole('combobox', { name: 'Who Is It For?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: /Ravi Nair/ }, LONG))
    await userEvent.type(await commentBox(), 'Is it cold enough?')
    await userEvent.click(write.getByRole('button', { name: 'Ask Question' }))
    await screen.findByText('Is it cold enough?', { selector: '[data-testid="comment-content"]' }, LONG)
  })
  await step("the Admin's form for the Task shows the question, waiting for Ravi", async () => {
    const asked = await question(await inTheAdmin(ravi, row))
    await waitFor(() => expect(asked).toHaveTextContent(/for Ravi Nair.*Waiting for you.*Is it cold enough\?/), LONG)
  })
  await step('Ravi answers "Yes, since noon" in the Admin', async () => {
    const asked = within(await question(screen.getByTestId('activity-timeline')))
    await userEvent.click(await asked.findByRole('button', { name: 'Reply' }, LONG))
    await userEvent.type(asked.getByRole('textbox'), 'Yes, since noon')
    await userEvent.click(asked.getAllByRole('button', { name: 'Reply' }).at(-1)!)
    await asked.findByText('Yes, since noon', {}, LONG)
  })
  await step('the app\'s page shows the question as answered with "Yes, since noon"', async () =>
    expect(await question(await onThePage(admin, row))).toHaveTextContent(/Replied.*Yes, since noon/))
}, 90_000)

scenario('Discussion is switched off', async ({ admin }, step) => {
  let made!: Awaited<ReturnType<typeof task>>
  await step('a comment "Moved to shelf 4" on a Task of the app "other"', async () => {
    made = await task(admin)
    await admin.post('/api/save_row', { table: 'Comment', row: { ref_table: TASK, ref_name: made.row, content: 'Moved to shelf 4' } })
  })
  await step("the Table's discussion is switched off", () => discussion(admin, 'false', { row_id: made.override.row_id, updated_at: made.override.updated_at }))
  let panel!: HTMLElement
  await step('the app\'s page still shows "Moved to shelf 4"', async () => {
    panel = await onThePage(admin, made.row)
    await within(panel).findByText('Moved to shelf 4', {}, LONG)
  })
  await step('it offers no way to write or reply', async () => {
    // asked after the panel asked them, so the panel has its answers too
    for (const path of [`/api/table/${TASK}:meta`, rowCapabilitiesPath(TASK, made.row)]) await act(() => pageCalls.get(path))
    expect(within(panel).queryByRole('region', { name: 'Write' })).toBeNull()
    expect(within(panel).queryByRole('button', { name: 'Reply' })).toBeNull()
  })
}, 90_000)

scenario('A change to a long description', async ({ admin }, step) => {
  const STORE = 'Long Change Store'
  const description = ['Opens at nine.', 'Closes at eight.', 'The lift is at the back.', 'Deliveries come on Mondays.', 'Parking is behind the shop.', 'Ask for the keys at the desk.', 'Ring twice.'].join('\n')
  let row = ''
  await step('a store\'s short description changed to one of seven lines, and then its city from "Kochi" to "Kollam"', async () => {
    await admin.post('/api/table_def', { name: STORE, columns: [{ column_name: 'description', label: 'Description', column_type: 'Text' }, { column_name: 'city', label: 'City', column_type: 'Data' }] })
    let saved = await admin.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: STORE, row: { description: 'A small shop.', city: 'Kochi' } })
    row = saved.row_id
    for (const change of [{ description }, { city: 'Kollam' }]) saved = await admin.post('/api/save_row', { table: STORE, row: { row_id: row, updated_at: saved.updated_at, ...change } })
  })
  let changes!: HTMLElement[]
  await step('the user reads its history', async () => {
    changes = await within(await onThePage(admin, row, STORE)).findAllByTestId('activity-version', {}, LONG)
    expect(changes).toHaveLength(2)
  })
  const text = () => within(changes[1]!).getByText(/Opens at nine/)
  await step('the long description is folded to five lines and offers to show more', async () => {
    expect(changes[1]).toHaveTextContent(/description\s*From\s*A small shop\.\s*To\s*Opens at nine/i)
    expect(text()).toHaveClass('line-clamp-5')
    expect(within(changes[1]!).getByRole('button', { name: 'Show more' })).toHaveAttribute('aria-expanded', 'false')
  })
  await step('showing more opens all of it, and it can be folded again', async () => {
    await userEvent.click(within(changes[1]!).getByRole('button', { name: 'Show more' }))
    expect(text()).not.toHaveClass('line-clamp-5')
    expect(text().textContent).toBe(description)
    await userEvent.click(within(changes[1]!).getByRole('button', { name: 'Show less' }))
    expect(text()).toHaveClass('line-clamp-5')
  })
  await step('the change of city reads "Kochi → Kollam", with nothing to open', async () => {
    expect(changes[0]).toHaveTextContent(/city\s*Kochi → Kollam/i)
    expect(within(changes[0]!).queryByRole('button')).toBeNull()
  })
}, 90_000)
