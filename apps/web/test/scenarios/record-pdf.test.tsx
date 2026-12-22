// #1662: a record's PDF from a package's page. The package's page is the kit's button mounted alone, with nothing
// declared, signed in as the page's own client is (the tab's stored sign-in). In-process server.
// The app is a copy of test-apps/other with a restricted cost and no read grant for everyone.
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

// The web lanes have no browser for the server's PDFs: the print path runs whole, up to the page it would make, which
// comes back as the file and is read as text. The PDF's bytes are the server's tests' (print-pdf.test.ts).
vi.mock('server/src/print', async (load) => ({
  ...await load<typeof import('server/src/print')>(),
  renderPdf: async (html: string) => Buffer.from(html),
}))

const scenario = scenarioFor(test, 'printing')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 30_000 }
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
    pdf = await saved[0].text()
  })
  await step("the PDF is laid out by the default print format and carries the Task's values", async () => {
    expect(pdf).toContain('Task slip')
    expect(pdf).toContain('Quantity 7')
  })
  await step('the PDF does not carry the cost', async () => {
    // The cost in neither its stored nor its printed form (#1707: ₹4,200.00).
    expect(pdf).not.toMatch(/4,?200/)
    // while the same format, for someone who may read the cost, carries it
    expect(await (await admin.fetch('/api/print/other.task/TASK-PDF')).text()).toContain('Cost ₹4,200.00')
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
