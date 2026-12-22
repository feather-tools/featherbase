// #1653: one UI kit component on a package's page and in the Admin, on the same record. The package's page is the
// kit's Tags mounted alone, with no provider and nothing declared, as a page of test-apps/other mounts it; the Admin
// is the real Admin's form. Both against the in-process server.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { PlatformProvider, Tags, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'trusted-runtime-packages')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

scenario("A record's tags are the same on a package's page and in the Admin", async ({ admin }, step) => {
  let row = ''
  type Admin = typeof admin
  /** The app's page: the kit's Tags alone, signed in as the page's own client is (here, the tab's stored sign-in). */
  const onThePage = async (as: Admin) => {
    cleanup()
    localStorage.setItem('fc_token', as.token!)
    signPageCallsAs({})
    signPageCallsAs({ storedSignIn: true })
    // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
    render(<PlatformProvider calls={pageCalls}><Tags table="other.task" row={row} /></PlatformProvider>)
    return screen.findByTestId('tags-panel', {}, LONG)
  }
  const inTheAdmin = async (as: Admin) => {
    cleanup()
    await renderApp(`/featherbase/admin/table/${tableSlug('other.task')}/row/${row}`, as)
    await screen.findByTestId('form-view', {}, LONG)
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
    return screen.findByTestId('tags-panel', {}, LONG)
  }
  const tag = async (panel: HTMLElement, word: string) => {
    await userEvent.type(await within(panel).findByTestId('tag-input', {}, LONG), word)
    await userEvent.click(within(panel).getByTestId('tag-add'))
  }
  const chips = (panel: HTMLElement) => within(panel).queryAllByTestId('tag-chip').map((chip) => chip.firstChild?.textContent)

  await step('a Task of the app "other", whose Table offers tags', async () => {
    expect(await discoverPackages([OTHER])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'other.task', property: 'enable_tags', value: 'true' } })
    row = (await admin.post<{ row_id: string }>('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-COLD', quantity: 3 } })).row_id
  })
  await step('the Task is tagged "cold" on the app\'s page', async () => {
    const panel = await onThePage(admin)
    await waitFor(() => expect(panel).toHaveTextContent('No tags'), LONG)
    await tag(panel, 'cold')
    await waitFor(() => expect(chips(panel)).toEqual(['cold']), LONG)
  })
  await step('the Admin\'s form for the Task shows the tag "cold"', async () => {
    const panel = await inTheAdmin(admin)
    await waitFor(() => expect(chips(panel)).toEqual(['cold']), LONG)
  })
  await step('the Task is tagged "fragile" in the Admin', async () => {
    const panel = screen.getByTestId('tags-panel')
    await tag(panel, 'fragile')
    await waitFor(() => expect(chips(panel)).toEqual(['cold', 'fragile']), LONG)
  })
  await step('the app\'s page shows "cold" and "fragile"', async () => {
    const panel = await onThePage(admin)
    await waitFor(() => expect(chips(panel)).toEqual(['cold', 'fragile']), LONG)
  })
}, 90_000)
