// trusted-runtime-packages' fenced scenarios on removing an app (#1765), with made-up apps (test/app-removal-world.ts).
import { expect } from 'vitest'
import { sql } from '../../src/db'
import { createTable } from '../../src/table-engine'
import { appFolder, codeGone, install, link, preview, remove, said, save, switchOff, table, text, type Preview } from '../app-removal-world'
import { expectRefused, expectStatus } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'trusted-runtime-packages')
const SHELF = 'storeroom.shelf'
const installed = async (name: string) => (await sql`select 1 from installed_app where name = ${name}`).length

scenario('An app whose code is gone is removed', async ({ admin }, step) => {
  let file!: string
  await step('the user is a System Manager with an app that is switched off', async () => {
    await install(admin, [await appFolder('storeroom', [table(SHELF)])], 'storeroom')
  })
  await step('its Table holds two rows, one with a comment and a file', async () => {
    for (const title of ['Bolts', 'Nuts']) await save(admin, SHELF, { title })
    await save(admin, 'Comment', { ref_table: SHELF, ref_name: '1', content: 'Low' })
    const form = new FormData()
    form.append('file', new File(['made-up bytes'], 'note.txt', { type: 'text/plain' }))
    form.append('ref_table', SHELF)
    form.append('ref_name', '1')
    const sent = await admin.fetch('/api/upload_file', { method: 'POST', body: form })
    await expectStatus(sent, 201)
    file = (await sent.json() as { file_url: string }).file_url
    await switchOff(admin, 'storeroom')
  })
  await step("the app's code is no longer delivered", () => codeGone())
  await step('the user removes the app, typing its name', () => remove(admin, 'storeroom'))
  await step('the app, its Table, its rows, the comment and the file are gone', async () => {
    expect(await installed('storeroom')).toBe(0)
    expect(await sql`select to_regclass('storeroom.shelf') as rows`).toEqual([{ rows: null }])
    await expectRefused(admin.get(`/api/table/${SHELF}/1`), 403, 'App storeroom')
    expect(await sql`select 1 from comment where ref_table = ${SHELF}`).toEqual([])
    await expectStatus(await admin.fetch(file), 404)
  })
  await step('the access log says who removed it and how many rows its Table held', async () => {
    const [entry] = await sql`select "user", snapshot from access_log where operation = 'remove_app' and reference_name = 'storeroom'`
    expect(entry).toMatchObject({ user: 'Administrator', snapshot: { tables: [{ table: SHELF, rows: 2 }] } })
  })
})

scenario('An app that is on is not removed', async ({ admin }, step) => {
  await step('the user is a System Manager with an app that is switched on', async () => {
    await install(admin, [await appFolder('storeroom', [table(SHELF)])], 'storeroom')
  })
  let answer!: Promise<unknown>
  await step('the user asks to remove the app', () => { answer = preview(admin, 'storeroom'); answer.catch(() => {}) })
  await step('the user is told to switch it off first', async () => { await expectRefused(answer, 409, 'Switch it off first') })
})

scenario('Installing it again starts clean', async ({ admin }, step) => {
  await step('the user has removed an app whose rows were numbered 1 and 2', async () => {
    await install(admin, [await appFolder('storeroom', [table(SHELF)], { roles: ['Shelf Keeper'], permissions: [{ table: SHELF, role: 'Shelf Keeper', operations: { read: '*' } }] })], 'storeroom')
    expect([(await save(admin, SHELF, { title: 'Bolts' })).row_id, (await save(admin, SHELF, { title: 'Nuts' })).row_id]).toEqual(['1', '2'])
    await save(admin, 'Comment', { ref_table: SHELF, ref_name: '1', content: 'Low' })
    await switchOff(admin, 'storeroom')
    await remove(admin, 'storeroom')
  })
  let row!: { row_id: string }
  await step('the user installs the app again and adds a row', async () => {
    await admin.post('/api/install_app', { name: 'storeroom' })
    row = await save(admin, SHELF, { title: 'Screws' })
  })
  await step('the row is numbered 1', () => expect(row.row_id).toBe('1'))
  await step('nothing from before the removal is there', async () => {
    expect(await sql`select title from storeroom.shelf`).toEqual([{ title: 'Screws' }])
    expect(await sql`select 1 from comment where ref_table = ${SHELF}`).toEqual([])
    expect(await sql`select 1 from has_role where role = 'Shelf Keeper'`).toEqual([])
    expect(await sql`select 1 from permission where ref_table = ${SHELF}`).toHaveLength(1)
  })
})

scenario('A row added after the preview asks for a new one', async ({ admin }, step) => {
  let seen!: Preview
  await step('the user has previewed the removal of an app that is switched off', async () => {
    await install(admin, [await appFolder('storeroom', [table(SHELF)])], 'storeroom')
    await save(admin, SHELF, { title: 'Bolts' })
    await switchOff(admin, 'storeroom')
    seen = await preview(admin, 'storeroom')
  })
  await step('one of its rows has changed since', async () => {
    await admin.post('/api/set_app_enabled', { name: 'storeroom', enabled: true })
    await save(admin, SHELF, { title: 'Nuts' })
    await switchOff(admin, 'storeroom')
  })
  let answer!: Promise<unknown>
  await step('the user confirms that preview', () => {
    answer = admin.post('/api/remove_app', { name: 'storeroom', planId: seen.planId, confirm: 'storeroom' })
    answer.catch(() => {})
  })
  await step('the removal is refused and asks for a new preview', async () => { await expectRefused(answer, 409, 'Preview it again') })
  await step('every row is still there', async () => expect(await sql`select title from storeroom.shelf order by row_id`).toEqual([{ title: 'Bolts' }, { title: 'Nuts' }]))
})

scenario('Another app links to it', async ({ admin }, step) => {
  await step("the Visits app links to the Stores app's Table", async () => {
    await install(admin, [await appFolder('stores', [table('stores.store')]), await appFolder('visits', [table('visits.visit', [text('title'), link('store', 'stores.store')])])], 'stores', 'visits')
  })
  await step('the Stores app is switched off', () => switchOff(admin, 'stores'))
  let seen!: Preview
  await step('the user previews the removal of the Stores app', async () => { seen = await preview(admin, 'stores') })
  await step("the preview names the Visits app's link as what stands in the way", () =>
    expect(seen.blockers.map(said)).toEqual(['visits.visit.store (the app visits) links to stores.store. Remove that link first']))
  await step('removing the Stores app is refused', async () => {
    await expectRefused(remove(admin, 'stores'), 409, 'visits.visit.store')
    expect(await installed('stores')).toBe(1)
  })
})

scenario('A Table it took over is an ordinary Table again', async ({ admin }, step) => {
  await step('the Places app took over the Table "Site", with three rows made before it', async () => {
    await createTable({ name: 'Site', module: 'Places', columns: [text('title')] })
    for (const title of ['North', 'South', 'East']) await save(admin, 'Site', { title })
    await install(admin, [await appFolder('places', [table('places.zone'), table('Site')])], 'places')
  })
  await step('the Places app is switched off', () => switchOff(admin, 'places'))
  await step('the user removes the Places app', () => remove(admin, 'places'))
  const titles = async () => (await admin.get<{ data: { title: string }[] }>('/api/table/Site?fields=["title"]')).data.map((r) => r.title).sort()
  await step('"Site" still has its three rows', async () => expect(await titles()).toEqual(['East', 'North', 'South']))
  await step('the user can add a fourth', async () => {
    await save(admin, 'Site', { title: 'West' })
    expect(await titles()).toEqual(['East', 'North', 'South', 'West'])
  })
})

scenario('A renamed app leaves the old one behind', async ({ admin, createUser }, step) => {
  const roles = { roles: ['Asset Reader'] }
  await step('an app was renamed, so the old one and the new one are both installed', async () => {
    const both = await Promise.all(['old_assets', 'inventory'].map((app) => appFolder(app, [table(`${app}.item`)], { ...roles, permissions: [{ table: `${app}.item`, role: 'Asset Reader', operations: { read: '*' } }] })))
    await install(admin, both, 'old_assets', 'inventory')
    await save(admin, 'inventory.item', { title: 'Ladder' })
    await switchOff(admin, 'old_assets')
    await codeGone(both[1])
  })
  await step('both use the role "Asset Reader"', async () =>
    expect(await sql`select ref_table from permission where role = 'Asset Reader' order by 1`).toEqual([{ ref_table: 'inventory.item' }, { ref_table: 'old_assets.item' }]))
  const reader = await createUser({ roles: ['Asset Reader'] })
  await step('the user removes the old app', async () => {
    expect((await preview(admin, 'old_assets')).stays).toEqual([{ what: 'The role Asset Reader', why: 'The app inventory uses it too' }])
    await remove(admin, 'old_assets')
  })
  await step("the new app's Table and its rows are untouched", async () => expect(await sql`select title from inventory.item`).toEqual([{ title: 'Ladder' }]))
  await step('people who hold "Asset Reader" can still read them', async () =>
    expect(await reader.get('/api/table/inventory.item/1')).toMatchObject({ title: 'Ladder' }))
})
