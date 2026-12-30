// #1657: a record's files on an app's page and in the Admin, on the same record. The app's page is the kit's
// Files mounted alone, with nothing declared, as a page of test-apps/other mounts it; the Admin is the real Admin's
// form. Both against the in-process server. Who may read them is proved on the server
// (apps/server/test/scenarios/files-and-sharing.test.ts).
import { join, resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { Files, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { deleteStored } from 'server/src/storage'
import { scenarioFor } from 'server/test/scenario'
import { pickedFile, useNodeMultipart } from '../node-multipart'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'files-and-sharing')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }
type Admin = Parameters<typeof renderApp>[1] & { token?: string | null }

/** Stored files are real files that outlive the rollback. */
const stored = new Set<string>()
afterEach(async () => {
  cleanup()
  for (const url of stored) await deleteStored(url)
  stored.clear()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** A Task of the app "other", whose Table offers files. */
async function aTask(admin: Admin): Promise<string> {
  expect(await discoverPackages([OTHER])).toEqual([])
  await admin!.post('/api/install_app', { name: 'other' })
  await admin!.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'other.task', property: 'enable_files', value: 'true' } })
  await useNodeMultipart()
  return (await admin!.post<{ row_id: string }>('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-1', quantity: 3 } })).row_id
}
/** The app's page: the kit's Files alone, signed in as the page's own client is (here, the tab's stored sign-in). */
async function onThePage(as: Admin, row: string) {
  cleanup()
  localStorage.setItem('fc_token', as!.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><Files table="other.task" row={row} /></PlatformProvider>)
  return screen.findByTestId('attachments-panel', {}, LONG)
}
async function inTheAdmin(as: Admin, row: string) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug('other.task')}/row/${row}`, as)
  await screen.findByTestId('form-view', {}, LONG)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  return screen.findByTestId('attachments-panel', {}, LONG)
}
const add = async (panel: HTMLElement, file: File) =>
  fireEvent.change(await within(panel).findByTestId('attach-file-input', {}, LONG), { target: { files: [file] } })
const lists = (panel: HTMLElement, names: string[]) => waitFor(() => {
  const links = within(panel).queryAllByRole('link')
  expect(links.map((link) => link.textContent)).toEqual(names)
  for (const link of links) stored.add(link.getAttribute('href')!)
}, LONG)

scenario("A file added on an app's page and one added in the Admin", async ({ admin }, step) => {
  let row = ''
  await step('a Task of the app "other", whose Table offers files', async () => { row = await aTask(admin) })
  await step('"photo.png" is added to the Task on the app\'s page', async () => {
    const panel = await onThePage(admin, row)
    await waitFor(() => expect(within(panel).queryByTestId('attachment-row')).not.toBeInTheDocument(), LONG)
    await add(panel, pickedFile('photo.png', 'png bytes', 'image/png'))
    await lists(panel, ['photo.png'])
  })
  await step('the Admin\'s form for the Task lists "photo.png"', async () => lists(await inTheAdmin(admin, row), ['photo.png']))
  await step('"notes.txt" is added to the Task in the Admin', async () => {
    const panel = screen.getByTestId('attachments-panel')
    await add(panel, pickedFile('notes.txt', 'two boxes short'))
    await lists(panel, ['photo.png', 'notes.txt'])
  })
  await step('the app\'s page lists "photo.png" and "notes.txt"', async () => lists(await onThePage(admin, row), ['photo.png', 'notes.txt']))
  await step('"photo.png" is removed on the app\'s page', async () => {
    const panel = screen.getByTestId('attachments-panel')
    await userEvent.click(within(panel).getByRole('button', { name: 'Remove photo.png' }))
    await lists(panel, ['notes.txt'])
  })
  await step('the Admin\'s form for the Task lists only "notes.txt"', async () => lists(await inTheAdmin(admin, row), ['notes.txt']))
}, 90_000)

scenario('Following the address signed out', async ({ admin, api }, step) => {
  let address = ''
  let answer: Response
  await step('the user added "notes.txt" to a Task from its list of files', async () => {
    const panel = await onThePage(admin, await aTask(admin))
    await add(panel, pickedFile('notes.txt', 'two boxes short'))
    await lists(panel, ['notes.txt'])
    address = within(panel).getByRole('link', { name: 'notes.txt' }).getAttribute('href')!
    expect(await (await admin.fetch(address)).text(), 'the user opens it').toBe('two boxes short')
  })
  await step("someone who is not signed in follows the file's address", async () => { answer = await api.fetch(address) })
  await step('it does not open', async () => {
    expect(answer.status).toBe(401)
    expect(await answer.text()).not.toContain('two boxes short')
  })
}, 90_000)
