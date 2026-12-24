// record-sharing (#1661): sharing is the same on an app's page and in the Admin, on the same record. The app's page is
// the kit's Share button mounted alone, as a page of test-apps/other mounts it; the Admin is the real Admin's form.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { PlatformProvider, ShareButton, SharedWithYou, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { sql } from 'server/src/db'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'record-sharing')
const LONG = { timeout: 15_000 }
const ROW = 'TASK-COLD'

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

scenario("A task shared on its app's page", async ({ admin, createUser }, step) => {
  type User = typeof admin
  let suresh!: User
  const opens = async () => (await suresh.fetch(`/api/table/other.task/${ROW}`)).status
  const onThePage = async (as: User) => {
    cleanup()
    localStorage.setItem('fc_token', as.token!)
    signPageCallsAs({})
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={pageCalls}><ShareButton table="other.task" row={ROW} /><SharedWithYou table="other.task" row={ROW} /></PlatformProvider>)
  }
  const panel = async () => {
    await userEvent.click(await screen.findByTestId('share-button', {}, LONG))
    return screen.findByRole('dialog', { name: 'Share this record' }, LONG)
  }

  await step('a task of the app "other", which Suresh cannot open', async () => {
    expect(await discoverPackages([join(resolve('../..'), 'test-apps/other')])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    await admin.post('/api/save_row', { table: 'other.task', row: { row_id: ROW, quantity: 3 } })
    // The app lets everyone read its tasks; here they are for the few who are given them.
    await sql`delete from permission where ref_table = 'other.task' and role = 'All'`
    suresh = await createUser({ fullName: 'Suresh Example', roles: [] })
    expect(await opens()).toBe(403)
  })
  await step("the user shares it with Suresh on the app's page", async () => {
    await onThePage(admin)
    const box = await panel()
    expect(box).toHaveTextContent('Nobody yet.')
    await userEvent.type(within(box).getByLabelText('Person'), 'Suresh Ex')
    await userEvent.click(await within(box).findByRole('button', { name: /Suresh Example/ }, LONG))
    expect(within(box).getByRole('button', { name: 'View Only' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(within(box).getByTestId('share-give'))
    await within(box).findByText(/Shared with Suresh Example\./, {}, LONG)
    // The box comes back empty and is not focused: focusing it would open the list of people over who has it.
    expect(await within(box).findByLabelText('Person', {}, LONG)).not.toHaveFocus()
    expect(await opens()).toBe(200)
    // Suresh reads who shared it, and is offered no Share button.
    await onThePage(suresh)
    expect(await screen.findByTestId('shared-with-you', {}, LONG)).toHaveTextContent(/shared this with you on .+\. You can view it, not change it\./)
    expect(screen.queryByTestId('share-button')).toBeNull()
  })
  await step("the Admin's page of the task shows it is shared with Suresh", async () => {
    cleanup()
    await renderApp(`/featherbase/admin/table/${tableSlug('other.task')}/row/${ROW}`, admin)
    await screen.findByTestId('form-view', {}, LONG)
    expect(await screen.findByTestId('share-button', {}, LONG)).toHaveTextContent('Share · 1')
    expect(within(await panel()).getByTestId('share-row')).toHaveTextContent('Suresh Example')
  })
  await step('the user takes it back in the Admin', async () => {
    // Its history is on the screen meanwhile, and says so without being opened again.
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
    await screen.findByText(/shared this with/, {}, LONG)
    await panel()
    await userEvent.click(screen.getByRole('button', { name: 'Take Back: Suresh Example' }))
    await screen.findByText('Suresh Example can no longer open this record through sharing.', {}, LONG)
    expect(await opens()).toBe(403)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.getByTestId('activity-timeline')).toHaveTextContent(/shared this with Suresh Example, to view.*took this back from Suresh Example/), LONG)
  })
  await step("the app's page shows it is shared with nobody", async () => {
    await onThePage(admin)
    expect(await panel()).toHaveTextContent('Nobody yet.')
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByTestId('share-panel')).toBeNull())
    expect(screen.getByTestId('share-button')).toHaveFocus()
  })
}, 90_000)
