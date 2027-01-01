// running-an-instance (#1960): what the server tells a page that was open while the site was updated, and while it
// switches over. The screens are apps/web/test/scenarios/open-pages-after-an-update.test.tsx and the tour.
//
// "The new version is in place and the server still runs the one before" is the installation naming a later version than
// the files this process loaded: what a release leaves between its database step and the new server.
import { resolve } from 'node:path'
import type { TestClient } from 'feather-testing-postgres'
import { afterEach, beforeEach, describe, expect, vi, type MockInstance } from 'vitest'
import { SITE_HEADER, SITE_VERSION_PATH, PAGE_CRASH_PATH, type SiteVersion } from 'shared'
import { sql } from '../../src/db'
import { discoverPackages } from '../../src/runtime-packages'
import { assertStillServing, servingIdentity } from '../../src/app-lifecycle'
import { CRASH_REPORT_BYTES, forgetReports, siteUpdatingPage } from '../../src/site-version'
import { expectRefused } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'running-an-instance')
const TICKETS = resolve('../..', 'example-apps/tickets')
beforeEach(async () => { await discoverPackages([TICKETS]) })

const page = (as: TestClient) => as.fetch('/tickets/', { headers: { accept: 'text/html' } })
const site = (as: TestClient) => as.get<SiteVersion>(SITE_VERSION_PATH)
const versionInstalled = async () => String((await sql`select package_version from installed_app where name = 'tickets'`)[0]!.package_version)
const send = (as: TestClient, report: object) => as.fetch(PAGE_CRASH_PATH, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(report) })
const install = (version: string) => sql`update installed_app set package_version = ${version} where name = 'tickets'`

describe('while the site switches over', () => {
  scenario('An app is opened while the site switches over', async ({ admin }, step) => {
    let running = ''
    await step(/new version is in place/, async () => {
      await admin.post('/api/install_app', { name: 'tickets' })
      running = await versionInstalled()
      await install('99.0.0')
    })
    let shown = ''
    await step('a person opens the app', async () => { shown = await (await page(admin)).text() })
    await step(/being updated and will be back/, () => {
      expect(shown).toContain('Back in a moment')
      expect(shown).toContain('The site is being updated.')
      // It asks again by itself, with nothing but the page.
      expect(shown).toContain('http-equiv="refresh"')
    })
    await step('the server runs the new version', () => install(running))
    await step(/opens without them/, async () => {
      const opened = await page(admin)
      expect([opened.status, (await opened.text()).includes('featherbase-bar')]).toEqual([200, true])
    })
  })

  test('its Tables, its reads and the ping say so, the rest of the site goes on, and nothing says "disabled"', async ({ admin }) => {
    await admin.post('/api/install_app', { name: 'tickets' })
    const running = await versionInstalled()
    expect((await admin.fetch('/api/ping')).headers.get(SITE_HEADER)).toBeNull()
    await install('99.0.0')
    for (const path of ['/api/table/tickets.ticket?fields=["row_id"]', '/api/table/tickets.ticket/T-1']) {
      const held = await admin.fetch(path)
      expect([held.status, held.headers.get(SITE_HEADER)], path).toEqual([503, 'updating'])
      expect(await held.json()).toEqual({ error: { type: 'SiteUpdatingError', message: 'The site is being updated. It will be back in a moment.' } })
    }
    expect((await admin.fetch('/api/ping')).headers.get(SITE_HEADER)).toBe('updating')
    expect(await site(admin)).toMatchObject({ updating: true })
    expect((await admin.fetch('/api/table/Person?fields=["row_id"]')).status).toBe(200)
    await install(running)
    expect(await site(admin)).toMatchObject({ updating: false, apps: [`tickets@${running}`] })
  })

  test('a long read that ends before the new server is up is asked again, not taken for one from before the update', async ({ admin }) => {
    await admin.post('/api/install_app', { name: 'tickets' })
    const ran = await servingIdentity('tickets')
    await install('99.0.0')
    await expect(assertStillServing('tickets', ran, async () => {})).rejects.toMatchObject({ type: 'SiteUpdatingError' })
  })

  test('an app that stays like that is asked for less and less often', () => {
    const every = (after: number) => Number(/refresh" content="(\d+)"/.exec(siteUpdatingPage('made_up', after * 1000))![1])
    expect([0, 20, 60, 120, 200, 300, 400, 500, 600, 700].map(every)).toEqual([3, 3, 6, 12, 20, 30, 40, 50, 60, 60])
    // Another update, later.
    expect(every(5000)).toBe(3)
  })

  test('another app, the search bar and the linked records go on meanwhile', async ({ admin }) => {
    await admin.post('/api/install_app', { name: 'tickets' })
    const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Person', row: { full_name: 'Nila Rao', email: 'nila@people.example.test' } })
    await install('99.0.0')
    for (const path of ['/api/command_destinations', '/api/app_catalog', '/api/table_counts', '/api/search?q=Nila', `/api/table/Person/${row_id}:connections`, '/api/people/pick?q=Nila'])
      expect((await admin.fetch(path)).status, path).toBe(200)
    expect((await admin.fetch('/api/save_row', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ table: 'Person', row: { full_name: 'Ravi Nair', email: 'ravi@people.example.test' } }) })).status).toBe(201)
  })

  test("an app's record whose app is being updated has a name not known yet, never one the person may not see", async ({ admin }) => {
    await admin.post('/api/install_app', { name: 'tickets' })
    const running = `tickets@${await versionInstalled()}`
    const ask = async () => (await admin.fetch('/api/row_titles', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': running },
      body: JSON.stringify({ rows: [{ table: 'tickets.ticket', row_id: 'T-1' }] }) })).json()
    expect(await ask()).toEqual({ titles: [] })
    await install('99.0.0')
    expect(await ask()).toEqual({ titles: [], late: ['tickets.ticket'] })
  })
})

describe('a page from before an update', () => {
  test('is told so, whether it reads, saves or runs an action, and never that it may not', async ({ admin }) => {
    await admin.post('/api/install_app', { name: 'tickets' })
    await sql`update installed_app set migration_ledger = ${sql.json([{ id: 'a_step' }])} where name = 'tickets'`
    const said = { error: { type: 'SiteUpdatedError', message: 'The site was just updated. Load the page again to go on.' } }
    for (const [path, body] of [
      ['/api/table/tickets.ticket/T-1', undefined],
      ['/api/save_row', { table: 'tickets.ticket', row: { row_id: 'T-1' } }],
      ['/api/app_reads/tickets/anything', { payload: {} }],
      ['/api/app_actions/tickets/anything', { idempotencyKey: 'k', payload: {} }],
    ] as const) {
      const refused = await admin.fetch(path, { method: body ? 'POST' : 'GET', ...(body ? { body: JSON.stringify(body) } : {}),
        headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': 'tickets@0.0.1' } })
      expect([refused.status, refused.headers.get(SITE_HEADER), await refused.json()], path).toEqual([409, 'updated', said])
    }
  })

  test('only a signed-in page may ask what the site is now', async ({ api }) => {
    expect((await api.fetch(SITE_VERSION_PATH)).status).toBe(401)
  })
})

describe('what the log keeps of a page that stopped working', () => {
  let log!: MockInstance<typeof console.error>
  beforeEach(() => { forgetReports(); log = vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => log.mockRestore())
  const logged = () => log.mock.calls.filter(([tag]) => tag === '[page crash]').map(([, line]) => JSON.parse(String(line)))

  test("the kind of error, the kind of page and where in the code: nothing of the record", async ({ admin }) => {
    await admin.post('/api/install_app', { name: 'tickets' })
    const stack = `TypeError: Cannot read properties of undefined (reading 'Lakeside')
      at Lakeside (https://made-up.test/assets/index-Ab_1cdE2.js?v=Lakeside:12:345)
      at https://made-up.test/featherbase/bar.js?v=123:1:2
      at https://made-up.test/tickets/main.js:5:6
      at https://made-up.test/featherbase/admin/table/Store/Lakeside:3:4`
    await admin.post(PAGE_CRASH_PATH, { message: "Cannot read properties of undefined (reading 'Lakeside')", stack, page: '/featherbase/admin/table/$table/row/$name' })
    await admin.post(PAGE_CRASH_PATH, { message: 'No such store: Lakeside', stack: '', page: '/tickets/' })
    await admin.post(PAGE_CRASH_PATH, { message: 'Minified React error #130; visit https://react.dev/errors/130?args[]=Lakeside', stack: '', page: '/$app/$record' })
    expect(logged()).toEqual([
      { what: 'Cannot read properties of undefined', page: '/featherbase/admin/table/$table/row/$name', at: ['/assets/gone-Ab_1cdE2.js:12:345', '/featherbase/bar.js:1:2', '/tickets/main.js:5:6'] },
      { what: 'an error in other words', page: '/tickets/', at: [] },
      { what: 'Minified React error #130', page: '/$app/$record', at: [] },
    ])
    await expectRefused(admin.post(PAGE_CRASH_PATH, 'nothing'), 417)
  })

  test('a report made by hand puts no words of its own in the log', async ({ admin }) => {
    for (const page of ['/Lakeside/', '/featherbase/admin/table/Lakeside', '/planner/?job=Lakeside', 'Lakeside', '/$Lakeside/'])
      await admin.post(PAGE_CRASH_PATH, { message: 'Lakeside is not defined', page,
        stack: ['/assets/Lakeside.js', '/Lakeside/main.js', '/featherbase/modules/Lakeside/x.js', '/featherbase/Lakeside.js', '/src/Lakeside.js'].map((file) => `at ${file}:1:2`).join('\n') })
    expect(logged()).toHaveLength(5)
    expect(logged()[0]).toEqual({ what: 'is not defined', page: 'another page',
      at: ['/assets/gone:1:2', 'another script:1:2', 'a module of the platform:1:2', 'another script:1:2', 'another script:1:2'] })
    expect(JSON.stringify(logged())).not.toContain('Lakeside')
  })

  test('a long report is refused, and so is one person sending many', async ({ admin, createUser }) => {
    const report = { message: 'x', stack: '', page: '/featherbase' }
    await expectRefused(admin.post(PAGE_CRASH_PATH, { ...report, message: 'x'.repeat(501) }), 417)
    await expectRefused(admin.post(PAGE_CRASH_PATH, { ...report, stack: 'x'.repeat(4001) }), 417)
    await expectRefused(admin.post(PAGE_CRASH_PATH, { ...report, more: 'x'.repeat(CRASH_REPORT_BYTES) }), 417)
    const nila = await createUser({ email: 'nila@people.example.test' }), ravi = await createUser({ email: 'ravi@people.example.test' })
    const statuses = []
    for (let n = 0; n < 12; n++) statuses.push((await send(nila, report)).status)
    expect(statuses).toEqual([...Array(10).fill(200), 429, 429])
    expect((await send(ravi, report)).status).toBe(200)
    expect(logged()).toHaveLength(11)
  })

  test('a page that stops working while somebody acts or views as another is told of, and names neither', async ({ admin, createUser }) => {
    const nila = await createUser({ email: 'nila@people.example.test' })
    await admin.post('/api/view_as/start', { person: nila.user })
    expect((await send(admin, { message: 'x is not a function', stack: '', page: '/featherbase' })).status).toBe(200)
    expect(logged()).toEqual([{ what: 'is not a function', page: '/featherbase', at: [] }])
  })
})
