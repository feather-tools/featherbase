// #1660: a record's retirement on an app's page and in the Admin, on the same record. The app's page is the
// kit's RecordRetirement mounted alone, with nothing declared, for a Task of the made-up app test-apps/other; the
// Admin is the real Admin's form. Both against the in-process server.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe } from 'vitest'
import { tableSlug } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { PlatformProvider, RecordRetirement, ToastProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'row-retirement')
const OTHER = join(resolve('../..'), 'test-apps/other')
const TASK = 'other.task'
const WAIT = { timeout: 15_000 }

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** The app, and one Task of it in use. */
async function aTask(admin: TestClient) {
  expect(await discoverPackages([OTHER])).toEqual([])
  await admin.post('/api/install_app', { name: 'other' })
  await admin.post('/api/save_row', { table: TASK, row: { row_id: 'TASK-COLD', quantity: 3 } })
}
/** The app's page: the kit's part alone, signed in as the page's own client is. */
function onThePage(as: TestClient) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><ToastProvider><RecordRetirement table={TASK} row="TASK-COLD" name="TASK-COLD" /></ToastProvider></PlatformProvider>)
}
async function inTheAdmin(as: TestClient) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(TASK)}/row/TASK-COLD`, as)
  await screen.findByTestId('form-view', {}, WAIT)
}
const recordAction = async (action: string) => {
  await userEvent.click(await screen.findByRole('button', { name: 'Record actions' }, WAIT))
  await userEvent.click(await screen.findByRole('button', { name: action }, WAIT))
}
/** Deleted, by whom; no reason was asked, so none is shown. */
async function showsDeleted() {
  expect(await screen.findByTestId('retired-badge', {}, WAIT)).toHaveTextContent('Deleted')
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent(/^Deleted .* by Administrator$/), WAIT)
  expect(screen.queryByTestId('retired-reason')).toBeNull()
}
/** The Admin's Activity for the Task: that it was deleted, then restored. */
async function historyShows(as: TestClient) {
  await inTheAdmin(as)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, WAIT))
  expect(await screen.findByText(/restored this/, {}, WAIT)).toBeInTheDocument()
  expect(screen.getByText(/(^|\s)deleted this/)).toBeInTheDocument()
  const { versions } = await as.get<{ versions: { data: { retirement?: object } }[] }>(`/api/activity/${TASK}/TASK-COLD`)
  expect(versions.flatMap((v) => (v.data?.retirement ? [v.data.retirement] : []))).toEqual([{ action: 'retired', reason: '', as: 'deleted' }, { action: 'reactivated', as: 'restored' }])
}

describe('row-retirement', () => {
  scenario('A task is retired on its app\'s page and reactivated in the Admin', async ({ admin }, step) => {
    await step('an app whose page shows whether a task is deleted', () => aTask(admin))
    await step('the user deletes the task on the app\'s page', async () => {
      onThePage(admin)
      // Nothing is asked, and Undo is offered.
      await userEvent.click(await screen.findByTestId('record-retire', {}, WAIT))
      expect(await screen.findByTestId('deleted-notice', {}, WAIT)).toHaveTextContent('“TASK-COLD” deleted')
    })
    await step('the app\'s page shows the task is deleted', () => showsDeleted())
    await step('the Admin\'s form for the task shows it is deleted', async () => {
      await inTheAdmin(admin)
      await showsDeleted()
    })
    await step('the user restores the task in the Admin', async () => {
      await recordAction('Restore')
      await waitFor(() => expect(screen.queryByTestId('retired-notice')).toBeNull(), WAIT)
    })
    await step('the app\'s page shows the task in use', async () => {
      onThePage(admin)
      expect(await screen.findByTestId('record-retire', {}, WAIT)).toHaveTextContent('Delete')
      expect(screen.queryByTestId('retired-badge')).toBeNull()
    })
    await step('the task\'s history shows that it was deleted, then restored', () => historyShows(admin))
  }, 90_000)

  scenario('A task is retired in the Admin and reactivated on its app\'s page', async ({ admin }, step) => {
    await step('an app whose page shows whether a task is deleted', () => aTask(admin))
    await step('the task is deleted in the Admin', async () => {
      await inTheAdmin(admin)
      await recordAction('Delete')
      expect(await screen.findByTestId('deleted-notice', {}, WAIT)).toHaveTextContent('deleted')
    })
    await step('the user restores the task on the app\'s page', async () => {
      onThePage(admin)
      await showsDeleted()
      await userEvent.click(await screen.findByTestId('record-reactivate', {}, WAIT))
      expect(await screen.findByTestId('record-retire', {}, WAIT)).toBeInTheDocument()
    })
    await step('the Admin\'s form for the task shows it in use', async () => {
      await inTheAdmin(admin)
      expect(screen.queryByTestId('retired-badge')).toBeNull()
    })
    await step('the task\'s history shows that it was deleted, then restored', () => historyShows(admin))
  }, 90_000)

  test('a reader sees who deleted the task, and the reason a tool gave, and is not offered to change it', async ({ admin, createUser }) => {
    await aTask(admin)
    await admin.post(`/api/table/${TASK}/TASK-COLD:retire`, { reason: 'Entered twice' })
    const meena = await createUser()
    onThePage(meena)
    expect((await screen.findByTestId('retired-reason', {}, WAIT)).textContent).toBe('Entered twice')
    await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent(/^Deleted .* by Administrator — Entered twice$/), WAIT)
    expect(screen.queryByRole('button')).toBeNull()
    expect((await meena.fetch(`/api/table/${TASK}/TASK-COLD:reactivate`, { method: 'POST', body: '{}' })).status).toBe(403)
  }, 60_000)
})
