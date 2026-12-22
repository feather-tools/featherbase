// #1654: a record's comments and history are one conversation on a package's page and in the Admin. As in
// ui-kit-data.test.tsx (#1653): the package's page is the kit's Comments alone, the Admin is its real form.
import { join, resolve } from 'node:path'
import { act, cleanup, render, screen, within } from '@testing-library/react'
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
async function onThePage(as: TestClient, row: string) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><Comments table={TASK} row={row} /></PlatformProvider>)
  return screen.findByTestId('activity-timeline', {}, LONG)
}
async function inTheAdmin(as: TestClient, row: string) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(TASK)}/row/${row}`, as)
  await screen.findByTestId('form-view', {}, LONG)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  return screen.findByTestId('activity-timeline', {}, LONG)
}

scenario("A question asked on a package's page is answered in the Admin", async ({ admin, createUser }, step) => {
  let row = ''
  const ravi = await createUser({ email: 'ravi-panel@example.test', fullName: 'Ravi Nair', roles: ['System Manager'] })
  const question = (panel: HTMLElement) => within(panel).findAllByTestId('activity-comment', {}, LONG).then(([first]) => first!)
  await step('a Task of the app "other", whose Table offers discussion', async () => { row = (await task(admin)).row })
  await step('the user asks Ravi "Is it cold enough?" on the app\'s page', async () => {
    const write = within(await within(await onThePage(admin, row)).findByRole('region', { name: 'Write' }, LONG))
    await userEvent.click(write.getByRole('button', { name: 'Question' }))
    await userEvent.type(write.getByRole('combobox', { name: 'Who Is It For?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: /Ravi Nair/ }, LONG))
    await userEvent.type(write.getByTestId('comment-input'), 'Is it cold enough?')
    await userEvent.click(write.getByRole('button', { name: 'Ask' }))
    await screen.findByText('Is it cold enough?', { selector: '[data-testid="comment-content"]' }, LONG)
  })
  await step("the Admin's form for the Task shows the question, waiting for Ravi", async () => {
    const asked = await question(await inTheAdmin(ravi, row))
    expect(asked).toHaveTextContent(/Is it cold enough\?.*Waiting for an answer.*For Ravi Nair/)
  })
  await step('Ravi answers "Yes, since noon" in the Admin', async () => {
    const asked = within(await question(screen.getByTestId('activity-timeline')))
    await userEvent.click(await asked.findByRole('button', { name: 'Answer' }, LONG))
    await userEvent.type(asked.getByRole('textbox'), 'Yes, since noon')
    await userEvent.click(asked.getAllByRole('button', { name: 'Answer' }).at(-1)!)
    await asked.findByText('Yes, since noon', {}, LONG)
  })
  await step('the app\'s page shows the question as answered with "Yes, since noon"', async () =>
    expect(await question(await onThePage(admin, row))).toHaveTextContent(/Answered.*Yes, since noon/))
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
