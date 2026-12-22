// #1662: a record's PDF from a package's page. The package's page is the kit's button mounted alone, with nothing
// declared, signed in as the page's own client is (the tab's stored sign-in). In-process server, real PDF.
// The app is a copy of test-apps/other with a restricted cost and no read grant for everyone.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import { PlatformProvider, RecordPdf, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { createUserWithRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'printing')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 30_000 }
/** The text of a PDF, read by the server's own PDF reader in plain Node (it does not load in a browser-like test). */
async function textOf(blob: Blob): Promise<string> {
  const file = join(app, 'downloaded.pdf')
  await writeFile(file, new Uint8Array(await blob.arrayBuffer()))
  const read = `const { PDFParse } = require('pdf-parse'); const fs = require('node:fs');
    new PDFParse({ data: new Uint8Array(fs.readFileSync(process.argv[1])) }).getText().then((r) => process.stdout.write(r.text))`
  return (await promisify(execFile)(process.execPath, ['-e', read, file], { cwd: resolve('../server') })).stdout
}
let app = ''

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
  if (app) await rm(app, { recursive: true, force: true })
})

scenario("A record's PDF from a package's page", async ({ admin, createUser }, step) => {
  type Person = typeof admin
  let reader!: Person
  let stranger!: Person
  let pdf = ''
  /** The app's page as `as`: the kit's button alone. What it saves is caught here. */
  const onThePage = (as: Person) => {
    cleanup()
    localStorage.setItem('fc_token', as.token!)
    signPageCallsAs({})
    signPageCallsAs({ storedSignIn: true })
    const saved: Blob[] = []
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { saved.push(blob as Blob); return 'blob:pdf' })
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
    render(<PlatformProvider calls={pageCalls}><RecordPdf table="other.task" row="TASK-PDF" /></PlatformProvider>)
    return saved
  }

  await step('a Task of the app "other" with a restricted cost, and a default print format for Tasks', async () => {
    app = await mkdtemp(resolve('test/.pdf-app-'))
    await cp(OTHER, app, { recursive: true })
    const manifest = JSON.parse(await readFile(join(app, 'featherbase.json'), 'utf8'))
    manifest.tables[0].columns.push({ column_name: 'cost', column_type: 'Currency', tier: 'restricted' })
    manifest.permissions = []
    await writeFile(join(app, 'featherbase.json'), JSON.stringify(manifest))
    expect(await discoverPackages([app])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    await admin.post('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-PDF', quantity: 7, cost: 4200 } })
    await admin.post('/api/save_row', {
      table: 'Print Format',
      row: { row_id: 'Task slip', ref_table: 'other.task', is_default: true, template: '<h2>Task slip</h2><p>Quantity {{quantity}}</p><p>Cost {{cost}}</p>' },
    })
  })
  await step("someone who may read Tasks, but not their cost, downloads the Task's PDF on the app's page", async () => {
    reader = await createUserWithRole(admin, createUser, { role: 'Task Reader', table: 'other.task', tier: 'basic', can_read: true })
    const saved = onThePage(reader)
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(saved).toHaveLength(1), LONG)
    pdf = await textOf(saved[0])
  })
  await step("the PDF is laid out by the default print format and carries the Task's values", async () => {
    expect(pdf).toContain('Task slip')
    expect(pdf).toContain('Quantity 7')
  })
  await step('the PDF does not carry the cost', async () => {
    expect(pdf).not.toContain('4200')
    // while the same format, for someone who may read the cost, carries it
    expect(await textOf(await (await admin.fetch('/api/print/other.task/TASK-PDF')).blob())).toContain('Cost 4200')
  })
  await step("someone who may not read Tasks asks for the Task's PDF on the app's page", async () => {
    stranger = await createUser({ email: 'stranger.pdf@example.com', fullName: 'Stranger Sam' })
    onThePage(stranger)
    await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  })
  await step("the page says the PDF could not be made, in the platform's words", async () => {
    expect(await screen.findByRole('alert', {}, LONG)).toHaveTextContent("The PDF could not be made: You don't have read permission on Task.")
  })
}, 120_000)
