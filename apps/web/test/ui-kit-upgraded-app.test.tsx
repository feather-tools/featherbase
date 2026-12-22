// #1653: the UI kit on a package's page, against an app that has had a migration. Once it has, the server refuses a
// call that does not name the app's version (409, "reload"); the kit's own page client names it, so a record's tags
// still read and change there, and its PDF downloads (#1662). In-process server, test-apps/other upgraded to 2.0.0 with a column added.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { PlatformProvider, Tags, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { test, expect } from './pg-test'

// The web lanes have no browser for the server's PDFs: the print path runs whole, up to the page it would make, which
// comes back as the file. The PDF's bytes are the server's tests' (print-pdf.test.ts).
vi.mock('server/src/print', async (load) => ({
  ...await load<typeof import('server/src/print')>(),
  renderPdf: async (html: string) => Buffer.from(html),
}))

const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }
let upgraded = ''

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
  if (upgraded) await rm(upgraded, { recursive: true, force: true })
})

test("a kit component on a package's page reads and changes an upgraded app's row, and fetches its PDF: it names the app's version", async ({ admin }) => {
  upgraded = await mkdtemp(resolve('test/.upgrade-'))
  await cp(OTHER, upgraded, { recursive: true })
  const manifest = JSON.parse(await readFile(join(upgraded, 'featherbase.json'), 'utf8'))
  const column = { column_name: 'notes', label: 'Notes', column_type: 'Text' }
  manifest.tables[0].columns.push(column)
  manifest.migrations = [{ id: 'add_notes', fromVersion: manifest.version, toVersion: '2.0.0', operations: [{ kind: 'addColumn', table: 'other.task', column }] }]
  manifest.version = '2.0.0'
  await writeFile(join(upgraded, 'featherbase.json'), JSON.stringify(manifest))

  expect(await discoverPackages([OTHER])).toEqual([])
  await admin.post('/api/install_app', { name: 'other' })
  await admin.post('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-UP', quantity: 1 } })
  await discoverPackages([OTHER, upgraded]); await loadInstalledApps()
  const plan = await admin.post<{ planId: string }>('/api/preview_app_upgrade', { name: 'other', version: '2.0.0' })
  await admin.post('/api/upgrade_app', { name: 'other', version: '2.0.0', planId: plan.planId })
  await discoverPackages([OTHER, upgraded]); await loadInstalledApps()
  await admin.post('/api/activate_app_upgrade', { name: 'other', version: '2.0.0' })
  const tagged = await admin.fetch('/api/tags', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Featherbase-App-Version': 'other@2.0.0' },
    body: JSON.stringify({ table: 'other.task', row_id: 'TASK-UP', tag: 'cold' }) })
  expect(tagged.status).toBe(201)

  // The guard is live: the same read without the version is refused.
  const bare = await admin.fetch('/api/tags/other.task/TASK-UP')
  expect(bare.status).toBe(409)

  // The app's page: the kit's Tags alone, signed in as the page's client is.
  localStorage.setItem('fc_token', admin.token!)
  signPageCallsAs({ storedSignIn: true, app: 'other@2.0.0' })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><Tags table="other.task" row="TASK-UP" /></PlatformProvider>)
  const panel = await screen.findByTestId('tags-panel', {}, LONG)
  await waitFor(() => expect(within(panel).getAllByTestId('tag-chip').map((c) => c.firstChild?.textContent)).toEqual(['cold']), LONG)
  await userEvent.type(await within(panel).findByTestId('tag-input', {}, LONG), 'fragile')
  await userEvent.click(within(panel).getByTestId('tag-add'))
  await waitFor(() => expect(within(panel).getAllByTestId('tag-chip').map((c) => c.firstChild?.textContent)).toEqual(['cold', 'fragile']), LONG)

  // A file too (#1662): the record's PDF comes through the kit's page client; a plain link to it is refused.
  expect((await admin.fetch('/api/print/other.task/TASK-UP')).status).toBe(409)
  const pdf = await pageCalls.download('/api/print/other.task/TASK-UP')
  expect(pdf.name).toBe('TASK-UP.pdf')
  expect(await pdf.blob.text()).toContain('TASK-UP')
}, 90_000)
