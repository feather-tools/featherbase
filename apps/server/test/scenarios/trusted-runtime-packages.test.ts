// trusted-runtime-packages' scenarios the server proves (#1070): what it
// serves for an installed app, what it refuses to install, and what an app is
// told and may protect through its actions and reads. Each test is one fenced
// scenario of the effective spec, step by step; what a person sees in the
// shared bar is in apps/web/test/scenarios/.
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, vi } from 'vitest'
import { type CreateUserFn, type TestClient } from 'feather-testing-postgres'
import { APP_ACCENTS } from 'shared'
import { loadInstalledApps, setAppEnabled } from '../../src/apps'
import { sql } from '../../src/db'
import { app as server } from '../../src/index'
import { artifactDigest, discoverPackages, repinToFolder, shippedDigest } from '../../src/runtime-packages'
import { appLibraryPaths } from '../../src/app-library'
import { appPathsFromEnvironment } from '../../src/app-delivery'
import { expectRefused, expectStatus, grantRole, makeTable } from '../fixtures'
import { depotAndShop, removeDepotAndShop } from '../off-app-world'
import { REPAIRS } from '../made-up-app'
import { test as pgTest } from '../pg-test'
import { ADMINISTRATOR, TEAM, Repairs, setting, type Reply } from '../repairs-world'
import { scenarioFor } from '../scenario'

const REPO = resolve(__dirname, '../../../..')
const PLUM = join(REPO, 'test-apps/fixtures/plum-accent')
const OTHER = join(REPO, 'test-apps/other')

const test = pgTest.extend<{ repairs: TestClient; people: CreateUserFn }>({
  repairs: async ({ admin }, use) => use(REPAIRS.pinned(admin)),
  people: async ({ createUser }, use) => use(async (options) => REPAIRS.pinned(await createUser(options))),
})
const scenario = scenarioFor(test, 'trusted-runtime-packages')
const save = (admin: TestClient, table: string, row: object) => admin.post<any>('/api/save_row', { table, row })

/** The request's answer, refused or not, as the browser receives it. */
async function attempt(promise: Promise<Response>) {
  const res = await promise
  const text = await res.text()
  let body: any
  try { body = JSON.parse(text) } catch { body = text }
  return { status: res.status, body }
}
const refused = (status: number) => expect([403, 409, 417]).toContain(status)

/** Repairs installed from `directory`; it opens for everyone. */
async function installRepairs(admin: TestClient, directory = REPAIRS.directory) {
  expect(await discoverPackages([directory])).toEqual([])
  await admin.post('/api/install_app', { name: 'repairs' })
}
const page = (client: TestClient, path: string) => client.fetch(path, { headers: { accept: 'text/html' } })

// #1178 (D8): what the deploy pipeline sends, every file of a built app folder.
async function filesOf(folder: string, under = ''): Promise<{ path: string; data: string }[]> {
  const out: { path: string; data: string }[] = []
  for (const entry of await readdir(join(folder, under), { withFileTypes: true })) {
    const path = under ? `${under}/${entry.name}` : entry.name
    if (entry.isDirectory()) out.push(...await filesOf(folder, path))
    else out.push({ path, data: (await readFile(join(folder, path))).toString('base64') })
  }
  return out
}
const DELIVERY_KEY = 'a-long-random-deploy-key-for-tests-only-0123456789'
const deliver = async (folder: string, key = DELIVERY_KEY) => server.request('/deliver/app', {
  method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
  body: JSON.stringify({ files: await filesOf(folder) }) })

describe('trusted-runtime-packages', () => {
  // ---- An app's code fix can be delivered to a running instance ----

  async function runningVersionOne(admin: TestClient) {
    const installed = await mkdtemp(resolve('test/.delivery-installed-'))
    const storage = await mkdtemp(resolve('test/.delivery-storage-'))
    await cp(OTHER, installed, { recursive: true })
    vi.stubEnv('FEATHERBASE_APP_PATHS', JSON.stringify([installed]))
    vi.stubEnv('FILE_STORAGE_DIR', storage)
    vi.stubEnv('APP_DELIVERY_TOKEN', DELIVERY_KEY)
    expect(await discoverPackages([installed])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    const fixed = await mkdtemp(resolve('test/.delivery-fixed-'))
    await cp(installed, fixed, { recursive: true })
    const html = await readFile(join(fixed, 'client/index.html'), 'utf8')
    await writeFile(join(fixed, 'client/index.html'), html.replace('<h1>Other tasks</h1>', '<h1>Other tasks, fixed</h1>'))
    const pageText = async () => (await page(admin, '/other/')).text()
    const cleanup = async () => {
      vi.unstubAllEnvs()
      for (const folder of [installed, storage, fixed]) await rm(folder, { recursive: true, force: true })
      await discoverPackages([])
      await loadInstalledApps()
    }
    return { fixed, storage, pageText, cleanup }
  }

  scenario('A delivered fix is live at once', async ({ admin }, step) => {
    let run: Awaited<ReturnType<typeof runningVersionOne>> | undefined
    try {
      await step('version 1 of an app is installed and running', async () => {
        run = await runningVersionOne(admin)
        expect(await run.pageText()).toContain('<h1>Other tasks</h1>')
      })
      await step('the deploy pipeline delivers version 1 with its page changed', async () => {
        const res = await deliver(run!.fixed)
        await expectStatus(res, 200)
        expect(await res.json()).toMatchObject({ name: 'other', version: '0.0.1', outcome: 'repinned' })
      })
      await step("the app's page shows the change at once, still as version 1", async () => {
        expect(await run!.pageText()).toContain('<h1>Other tasks, fixed</h1>')
        expect(await sql`select package_version from installed_app where name = 'other'`).toEqual([{ package_version: '0.0.1' }])
      })
    } finally { await run?.cleanup() }
  })

  // #1178 (D8): a restart serves the delivered copy; an image that brings
  // other files for the same version wins over it.
  test('a delivered copy survives a restart, and a deploy with other files replaces it', async ({ admin }) => {
    const run = await runningVersionOne(admin)
    try {
      await expectStatus(await deliver(run.fixed), 200)
      await discoverPackages(await appLibraryPaths(appPathsFromEnvironment()))
      await loadInstalledApps()
      expect(await run.pageText()).toContain('<h1>Other tasks, fixed</h1>')
      // A development server lists the app's source folder after the delivered copies; order doesn't matter.
      await discoverPackages([...appPathsFromEnvironment()].reverse())
      await loadInstalledApps()
      expect(await run.pageText()).toContain('<h1>Other tasks, fixed</h1>')
      const installed = (JSON.parse(process.env.FEATHERBASE_APP_PATHS!) as string[])[0]
      const html = await readFile(join(installed, 'client/index.html'), 'utf8')
      await writeFile(join(installed, 'client/index.html'), html.replace('<h1>Other tasks</h1>', '<h1>Other tasks, next deploy</h1>'))
      expect(await shippedDigest([installed], 'other', '0.0.1')).toBe(await artifactDigest(installed))
      // The deploy re-pins to the image's files, then the new server boots with the delivered copy still on the volume.
      await discoverPackages([installed])
      expect(await repinToFolder('other', true)).toBe('repinned')
      await discoverPackages(await appLibraryPaths(appPathsFromEnvironment()))
      await loadInstalledApps()
      expect(await run.pageText()).toContain('<h1>Other tasks, next deploy</h1>')
    } finally { await run.cleanup() }
  })

  scenario('A delivery without the deploy key is refused', async ({ admin }, step) => {
    let run: Awaited<ReturnType<typeof runningVersionOne>> | undefined
    try {
      await step('version 1 of an app is installed and running', async () => { run = await runningVersionOne(admin) })
      await step('someone delivers version 1 with its page changed but without the deploy key', async () => {
        await expectStatus(await deliver(run!.fixed, 'a-wrong-key-of-the-same-sort-0123456789abcdefghij'), 404)
      })
      await step("the delivery is refused and the app's page is unchanged", async () => {
        expect(await run!.pageText()).toContain('<h1>Other tasks</h1>')
      })
    } finally { await run?.cleanup() }
  })

  scenario('A delivery that changes what the app declares is refused', async ({ admin }, step) => {
    let run: Awaited<ReturnType<typeof runningVersionOne>> | undefined
    let res: Response | undefined
    try {
      await step('version 1 of an app is installed and running', async () => { run = await runningVersionOne(admin) })
      await step('the deploy pipeline delivers version 1 with a changed declaration', async () => {
        const manifest = JSON.parse(await readFile(join(run!.fixed, 'featherbase.json'), 'utf8'))
        await writeFile(join(run!.fixed, 'featherbase.json'), JSON.stringify({ ...manifest, title: 'Renamed tasks' }))
        res = await deliver(run!.fixed)
      })
      await step("the delivery is refused, asks for an ordinary deploy, and the app's page is unchanged", async () => {
        await expectStatus(res!, 409)
        expect(JSON.stringify(await res!.json())).toContain('ordinary deploy')
        expect(await run!.pageText()).toContain('<h1>Other tasks</h1>')
        // Refused before anything of it was kept or loaded.
        expect(await readdir(join(run!.storage, 'delivered-apps'))).toEqual([])
      })
    } finally { await run?.cleanup() }
  })

  // ---- An upgrade needs only the new version ----

  scenario('An app upgrades once its old files are gone', async ({ admin }, step) => {
    const first = await mkdtemp(resolve('test/.upgrade-first-'))
    const second = await mkdtemp(resolve('test/.upgrade-second-'))
    try {
      await step('the user installed version 1 of an app and added a row to it', async () => {
        await cp(OTHER, first, { recursive: true })
        expect(await discoverPackages([first])).toEqual([])
        await admin.post('/api/install_app', { name: 'other' })
        await admin.post('/api/save_row', { table: 'other.task', row: { row_id: 'kept', quantity: 7 } })
      })
      await step('the server now holds only version 2 of that app', async () => {
        // Version 2 adds a Notes column, with the step that moves version 1 to it.
        await cp(OTHER, second, { recursive: true })
        const manifest = JSON.parse(await readFile(join(second, 'featherbase.json'), 'utf8'))
        const column = { column_name: 'notes', label: 'Notes', column_type: 'Text' }
        manifest.tables[0].columns.push(column)
        manifest.migrations = [{ id: 'add_notes', fromVersion: manifest.version, toVersion: '2.0.0',
          operations: [{ kind: 'addColumn', table: 'other.task', column }] }]
        await writeFile(join(second, 'featherbase.json'), JSON.stringify({ ...manifest, version: '2.0.0' }))
        await rm(first, { recursive: true, force: true })
        expect(await discoverPackages([second])).toEqual([])
      })
      await step('the user previews and applies the upgrade to version 2', async () => {
        const plan = await admin.post<{ planId: string }>('/api/preview_app_upgrade', { name: 'other', version: '2.0.0' })
        await admin.post('/api/upgrade_app', { name: 'other', version: '2.0.0', planId: plan.planId })
        await admin.post('/api/activate_app_upgrade', { name: 'other', version: '2.0.0' })
      })
      await step('the app is on version 2 and the row is still there', async () => {
        expect(await sql`select package_version from installed_app where name = 'other'`).toEqual([{ package_version: '2.0.0' }])
        expect(await sql`select quantity, notes from other.task where row_id = 'kept'`).toEqual([{ quantity: 7, notes: null }])
      })
    } finally {
      await rm(first, { recursive: true, force: true })
      await rm(second, { recursive: true, force: true })
      await discoverPackages([])
      await loadInstalledApps()
    }
  })

  // ---- An app owns its screen under the shared top bar ----

  scenario('A missing piece stays missing', async ({ admin }, step) => {
    let missing!: Response
    await step('the user is using Repairs', async () => {
      await installRepairs(admin)
      const home = await page(admin, '/repairs/')
      await expectStatus(home, 200)
      expect(await home.text()).toContain('<featherbase-bar data-app="repairs"')
    })
    await step("a piece of Repairs' content cannot load", async () => { missing = await admin.fetch('/repairs/missing-navigation-proof.js') })
    await step('that piece is shown as missing', () => expectStatus(missing, 404))
    await step("neither Repairs' home nor Featherbase replaces it", async () => {
      expect(missing.headers.get('content-type') ?? '').not.toContain('text/html')
      const body = await missing.text()
      expect(body).not.toContain('<featherbase-bar')
      expect(body).not.toContain('<div id="root">')
    })
  })

  scenario('An app can be delivered without rebuilding core', async ({ admin }, step) => {
    let delivered = ''
    try {
      await step("Featherbase has been built without Repairs' client files", async () => {
        // The platform's own pages name no app: none of its routes is Repairs'.
        const routes = await readFile(join(REPO, 'apps/web/src/router.tsx'), 'utf8')
        expect(routes.toLowerCase()).not.toContain('repairs')
      })
      await step('built Repairs is installed', async () => {
        // Its built package, delivered on its own beside the platform.
        delivered = await mkdtemp(resolve('test/.delivered-repairs-'))
        for (const file of ['featherbase.json', 'package.json', 'dist']) await cp(join(REPAIRS.directory, file), join(delivered, file), { recursive: true })
        await installRepairs(admin, delivered)
      })
      await step('Repairs opens with the shared navigation without rebuilding Featherbase or adding an app-specific platform route', async () => {
        const home = await page(admin, '/repairs/')
        await expectStatus(home, 200)
        const html = await home.text()
        expect(html).toContain('<featherbase-bar data-app="repairs" data-title="Repairs"')
        expect(html).toMatch(/<script type="module" src="\/featherbase\/bar\.js(\?v=[0-9a-f]{12})?" blocking="render"><\/script>/)
        const script = /src="(\/repairs\/[^"]+\.js)"/.exec(html)?.[1]
        expect(script, "the page loads Repairs' own built script").toBeDefined()
        const served = await admin.fetch(script!)
        await expectStatus(served, 200)
        expect(served.headers.get('content-type')).toContain('javascript')
      })
    } finally {
      if (delivered) await rm(delivered, { recursive: true, force: true })
      await discoverPackages([])
      await loadInstalledApps()
    }
  })

  // ---- An app knows the roles of the person it acts for ----

  scenario('Repairs offers a step to the holder of a role', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    let offered = false
    await step('a repair that Bala has been given and has started', async () => {
      await w.report()
      await w.assign('Bala')
      await w.action('move', { state: 'Started' }, 'Bala')
    })
    await step('a person who holds the "Repairs Team" role and is not involved in the repair', async () => {
      const holder = await w.person('Leela', [TEAM])
      expect([w.repair.reported_by, w.repair.assigned_to]).not.toContain(holder.user)
      // Someone else who is not involved either is offered nothing.
      expect((await w.open('Colleague')).may_move).toBe(false)
    })
    await step('that person opens the repair in Repairs', async () => { offered = (await w.open('Leela')).may_move })
    await step('Repairs offers that person to finish it', async () => {
      expect(offered).toBe(true)
      expect((await w.action('move', { state: 'Done' }, 'Leela')).body.result.repair.repair_state).toBe('Done')
    })
  })

  // ---- An app can choose its accent colour ----

  scenario('An accent Featherbase does not provide is refused', async ({ admin }, step) => {
    let answer!: { status: number; body: any }
    try {
      await step('an app names an accent that Featherbase does not provide', async () => {
        const manifest = JSON.parse(await readFile(join(PLUM, 'featherbase.json'), 'utf8')) as { accent: string }
        expect(APP_ACCENTS as readonly string[]).not.toContain(manifest.accent)
        await discoverPackages([REPAIRS.directory, PLUM])
      })
      await step('a System Manager installs that app', async () => {
        answer = await attempt(admin.fetch('/api/install_app', { method: 'POST', body: JSON.stringify({ name: 'plumproof' }) }))
      })
      await step('the installation is refused and names the accents Featherbase provides', async () => {
        expect(answer.status).toBeGreaterThanOrEqual(400)
        for (const accent of APP_ACCENTS) expect(JSON.stringify(answer.body)).toContain(accent)
        const { installed } = await admin.get<{ installed: { name: string }[] }>('/api/apps')
        expect(installed.map((app) => app.name)).not.toContain('plumproof')
      })
    } finally {
      await discoverPackages([])
      await loadInstalledApps()
    }
  })

  // ---- An app can protect its rows' names and records ----

  scenario('Seeing a row that everyone shares does not let anyone rename it', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    const details = 'It rings all night'
    let answer!: Reply
    await step('Anjali has reported a repair that everyone sees in the list', async () => {
      await w.report('Freezer alarm', details)
      expect((await w.read('list', {}, 'Colleague')).repairs.map((r: { row_id: string }) => r.row_id)).toContain(w.repair.row_id)
    })
    await step('the user is another person without the team\'s role', async () => {
      const roles = await sql`select role from has_role where parent = ${w.ids.Colleague!}`
      expect(roles.map((r) => r.role)).not.toContain(TEAM)
    })
    await step("the user attempts to rename Anjali's repair", async () => {
      answer = await w.call('Colleague', `/api/table/repairs.repair/${w.repair.row_id}:rename`, { new_name: 'changed-by-another-person' })
    })
    await step('the rename is refused and the original number still opens her private report for Anjali', async () => {
      refused(answer.status)
      expect(await w.open('Anjali')).toMatchObject({ repair: { row_id: w.repair.row_id }, details })
    })
  })

  scenario('Administrator cannot erase protected history', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    let before!: Record<string, unknown>
    let answer!: Reply
    await step("Anjali's repair has a note of what was found", async () => {
      await w.report()
      await w.action('move', { state: 'Started', note: 'The door seal is torn' }, 'Farida')
    })
    await step('Administrator attempts to delete that note using the current revision', async () => {
      const [event] = (await w.open('Farida')).history
      before = await repairs.get(`/api/table/repairs.event/${event.row_id}`)
      answer = await w.call(ADMINISTRATOR, `/api/table/repairs.event/${event.row_id}?updated_at=${encodeURIComponent(String(before.updated_at))}`, undefined, 'DELETE')
    })
    await step("deletion is refused and the note remains, attributed, in the repair's history", async () => {
      refused(answer.status)
      expect(await repairs.get(`/api/table/repairs.event/${before.row_id}`)).toEqual(before)
      expect((await w.open('Farida')).history).toEqual([expect.objectContaining({ note: 'The door seal is torn', by: w.ids.Farida })])
    })
  })

  // ---- An app's actions and reads know their caller's own name ----

  scenario('Repairs records the name of the person acting', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    await step('the user is signed in as Anjali', async () => { await w.setup() })
    await step('the user reports the repair "Freezer alarm"', async () => { await w.report() })
    await step("the repairs team sees who reported it by the name Anjali's own session shows, not by her person id", async () => {
      const { name } = await w.read('session', {}, 'Anjali')
      expect(name).toBe('Anjali')
      expect((await w.open('Farida')).names[w.repair.reported_by]).toBe(name)
    })
  })

  // ---- An install or enable takes effect without a restart ----

  scenario('An app turned on by another process works at once', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    let answer!: Reply
    await step('Repairs was turned off and then turned on again by another process while the server ran', async () => {
      await w.setup()
      await setAppEnabled('repairs', false)
      // Another process turns it back on: the database changes, this server is not told.
      await sql`update installed_app set enabled = true where name = 'repairs'`
    })
    await step('Anjali opens Repairs', async () => { answer = await w.call('Anjali', '/api/app_reads/repairs/session', { payload: {} }) })
    await step('Repairs answers without a restart', () => expect(answer.status).toBe(200))
  })

  scenario('A changed app under the same version says why', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    let answer!: Reply
    await step('the installed Repairs records a different build of its version than the one this server holds', async () => {
      await w.setup()
      await setAppEnabled('repairs', false)
      await sql`update installed_app set enabled = true, artifact_digest = 'an-earlier-build' where name = 'repairs'`
    })
    await step('Anjali opens Repairs', async () => { answer = await w.call('Anjali', '/api/app_reads/repairs/session', { payload: {} }) })
    await step('the refusal says its files changed under the same version and how to fix it', () => {
      expect(answer.status).toBe(403)
      expect(answer.body.error.message).toMatch(/files changed on this server under the same version.*install-app repairs/)
    })
  })

  // ---- An administrator may let an app read named instance Tables ----

  scenario('Repairs reads a linked instance Table as the person asking', async ({ repairs, people }, step) => {
    const w = new Repairs(repairs, people)
    const places: Record<string, string[]> = {}
    await step("an administrator lists a Building Table that only Pat may read in Repairs' linked_tables setting", async () => {
      await w.setup()
      await makeTable(repairs, { name: 'Building', id_pattern: 'prompt', columns: ['city'] })
      for (const row_id of ['Lakeside', 'Hill House']) await save(repairs, 'Building', { row_id, city: 'Pune' })
      await grantRole(repairs, { role: 'Building Reader', table: 'Building', can_read: true })
      await w.person('Pat', ['Building Reader'])
      await setting(repairs, 'repairs.linked_tables', ['Building'])
    })
    await step('Pat and Anjali open the form for a new repair', async () => {
      for (const name of ['Pat', 'Anjali']) places[name] = (await w.read('session', {}, name)).places
    })
    await step("Pat's Place field offers the buildings and Anjali's offers none", () => expect(places).toEqual({ Pat: ['Hill House', 'Lakeside'], Anjali: [] }))
  })

  // ---- #1764: an app that is off stops only itself ----

  describe('beside "Depot", which is off', () => {
    afterEach(removeDepotAndShop)
    type Order = { updated_at: string; title: string; place: string | null }
    const O1 = '/api/table/Order/O1'
    let world!: Awaited<ReturnType<typeof depotAndShop>>
    const off = () => world.stop('switched off')

    scenario('Another app\'s order still opens and saves', async ({ admin }, step) => {
      await step('an order of the app "Shop" that links to a place of the app "Depot"', async () => {
        world = await depotAndShop(admin)
        await world.add('Order', { row_id: 'O1', title: 'Pens', place: 'P1', north: 'P1' })
      })
      await step('the app "Depot" is switched off', off)
      await step('the user opens the order and changes its title', async () => {
        const { updated_at } = await admin.get<Order>(O1)
        await save(admin, 'Order', { row_id: 'O1', updated_at, title: 'Pens and ink' })
      })
      await step('the order has the new title', async () => expect((await admin.get<Order>(O1)).title).toBe('Pens and ink'))
      await step('it still links to the same place', async () => expect(await admin.get(O1)).toMatchObject({ place: 'P1', north: 'P1' }))
    })

    scenario('A new link to a place waits for the app', async ({ admin }, step) => {
      let refused!: Promise<unknown>
      await step('an order of the app "Shop" that links to no place', async () => {
        world = await depotAndShop(admin)
        await world.add('Order', { row_id: 'O1', title: 'Pens' })
      })
      await step('the app "Depot" is switched off', off)
      await step('the user links the order to a place of "Depot"', async () => {
        const { updated_at } = await admin.get<Order>(O1)
        refused = save(admin, 'Order', { row_id: 'O1', updated_at, place: 'P1' })
        refused.catch(() => {})
      })
      await step('the save is refused', () => expectRefused(refused, 403, 'App depot is disabled or unavailable'))
    })

    scenario('Nested rows of the other app are still listed', async ({ admin }, step) => {
      let items: string[] = []
      await step('the orders of "Shop" and the trips of "Depot" both hold packing lines', async () => {
        world = await depotAndShop(admin)
        await world.add('Order', { row_id: 'O1', title: 'Pens', lines: [{ item: 'box' }] })
        await world.add('Trip', { row_id: 'T1', title: 'Morning run', lines: [{ item: 'crate' }] })
      })
      await step('the app "Depot" is switched off', off)
      await step('the user lists the packing lines', async () => {
        items = (await admin.get<{ data: { item: string }[] }>(`/api/table/Packing Line?fields=${encodeURIComponent('["item"]')}`)).data.map((line) => line.item)
      })
      await step('the lines of the orders are listed', () => expect(items).toContain('box'))
      await step('the lines of the trips are not', () => expect(items).not.toContain('crate'))
    })

    scenario('An order a trip points at is kept', async ({ admin }, step) => {
      const refusals: number[] = []
      await step('a trip of the app "Depot" that links to an order of the app "Shop"', async () => {
        world = await depotAndShop(admin)
        await world.add('Order', { row_id: 'O1', title: 'Pens' })
        await world.add('Trip', { row_id: 'T1', title: 'Morning run', order: 'O1' })
      })
      await step('the app "Depot" is switched off', off)
      await step('the user deletes the order, for good or not', async () => {
        const { updated_at } = await admin.get<Order>(O1)
        refusals.push((await admin.fetch(`${O1}?${new URLSearchParams({ updated_at })}`, { method: 'DELETE' })).status)
        refusals.push((await admin.fetch('/api/table/Order:purge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: ['O1'], reason: 'Made by mistake', confirm: true }) })).status)
      })
      await step('the delete is refused', () => expect(refusals).toEqual([403, 403]))
      await step('the order is still there', async () => expect((await admin.get<Order>(O1)).title).toBe('Pens'))
    })
  })
})
