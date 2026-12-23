// made-apps' server scenarios (#1757): who may make an app, who sees it, what taking an item off its sidebar does, and
// saving it as code. The scenarios a person reads on screen are in apps/web/test/scenarios/.
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { afterAll, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import type { MadeApp } from 'shared'
import { test } from '../pg-test'
import { expectRefused, makeTable, patchDoc } from '../fixtures'
import { scenarioFor } from '../scenario'
import { discoverPackages } from '../../src/runtime-packages'
import type { AppCode } from '../../src/app-code'

const scenario = scenarioFor(test, 'made-apps')

const APP = '/api/table/App'
const HELLO = 'export default function Page() {\n  return <p>What to reorder next month</p>\n}\n'
type Listed = { name: string; title: string; href: string }[]
const listed = async (as: TestClient) => (await as.get<Listed>('/api/app_catalog')).map((app) => app.title)
const shopPlanning = (more: Record<string, unknown> = {}) => ({ row_id: 'shop_planning', title: 'Shop Planning', ...more })
const reorderPlan = (admin: TestClient) => admin.post('/api/table/Page', { row_id: 'reorder-plan', title: 'Reorder Plan', module: 'Shop Planning', source: HELLO })
const opened = (as: TestClient) => as.get<MadeApp>('/api/made_apps/shop_planning')
const change = async (admin: TestClient, values: Record<string, unknown>) => patchDoc(admin, `${APP}/shop_planning`, { ...values, updated_at: (await opened(admin)).updated_at })

const REORDER = `import { PageHeader, TableList } from '@featherbase/ui-kit'

export default function ReorderPlan() {
  return (
    <>
      <PageHeader title="Reorder Plan" />
      <TableList table="Reorder Line" />
    </>
  )
}
`
async function reorderLine(admin: TestClient) {
  await makeTable(admin, { name: 'Reorder Line', module: 'Shop Planning', title_column: 'item', columns: ['item', 'sold_qty:Int'] })
  await admin.post('/api/table/Reorder%20Line', { item: 'Notebook A5', sold_qty: 820 })
}
const savedAsCode = (as: TestClient) => as.get<AppCode>('/api/made_apps/shop_planning/code')
const fileOf = (code: AppCode, path: string) => code.files.find((file) => file.path === path)?.text

const folders: string[] = []
/** The saved files as a folder on this server, with the page its build would make. */
async function written(code: AppCode) {
  const folder = await mkdtemp(resolve('test/.made-app-'))
  folders.push(folder)
  for (const file of [...code.files, { path: 'dist/client/index.html', text: '<!doctype html><div id="root"></div>' }]) {
    await mkdir(dirname(resolve(folder, file.path)), { recursive: true })
    await writeFile(resolve(folder, file.path), file.text)
  }
  return folder
}
afterAll(async () => { for (const folder of folders) await rm(folder, { recursive: true, force: true }) })

describe('made-apps', () => {
  scenario('Someone who may not build cannot make an app', async ({ admin, createUser }, step) => {
    let viewer!: TestClient
    let save!: Promise<unknown>
    await step('a viewer who may not build Tables', async () => { viewer = await createUser() })
    await step('the viewer makes an app titled "Shop Planning"', () => {
      save = viewer.post(APP, shopPlanning())
      save.catch(() => {})
    })
    await step('the save is refused', () => expectRefused(save, 403))
    await step('no app is made', async () => expect(await listed(admin)).not.toContain('Shop Planning'))
  })

  scenario('An item taken off the sidebar is not deleted', async ({ admin }, step) => {
    await step('the app "Shop Planning" with the page "Reorder Plan" in its sidebar', async () => {
      await reorderPlan(admin)
      await admin.post(APP, shopPlanning({ sidebar: [{ kind: 'Page', name: 'reorder-plan' }] }))
      expect((await opened(admin)).sidebar).toEqual([{ kind: 'Page', name: 'reorder-plan', label: 'Reorder Plan', href: '/featherbase/app/shop_planning/page/reorder-plan' }])
    })
    await step('the user takes "Reorder Plan" off the sidebar', () => change(admin, { sidebar: [] }))
    await step('"Reorder Plan" is not in the app\'s sidebar', async () => expect((await opened(admin)).sidebar).toEqual([]))
    await step('the page "Reorder Plan" is still there', async () => expect(await admin.get('/api/pages/reorder-plan')).toMatchObject({ title: 'Reorder Plan' }))
  })

  scenario('A viewer sees an app only once it is open to everyone', async ({ admin, createUser }, step) => {
    let viewer!: TestClient
    await step('the app "Shop Planning", open only to its builders', async () => {
      await admin.post(APP, shopPlanning())
      viewer = await createUser()
      expect(await listed(admin)).toContain('Shop Planning')
    })
    await step('a viewer does not see "Shop Planning" among the apps', async () => {
      expect(await listed(viewer)).not.toContain('Shop Planning')
      await expectRefused(opened(viewer), 404, 'There is no app "shop_planning"')
    })
    await step('the app is opened to everyone', () => change(admin, { open_to: 'Everyone' }))
    await step('the viewer sees "Shop Planning" among the apps', async () => {
      expect(await listed(viewer)).toContain('Shop Planning')
      expect(await opened(viewer)).toMatchObject({ title: 'Shop Planning', builds: false })
    })
  })
})

describe('an app\'s sidebar, below the scenarios', () => {
  test('a viewer gets of the sidebar what their roles open: published pages, and Tables they may read', async ({ admin, createUser }) => {
    await makeTable(admin, { name: 'Reorder Line', module: 'Shop Planning', columns: ['item'] })
    await reorderPlan(admin)
    await admin.post('/api/table/Page', { row_id: 'reorder-draft', title: 'Reorder Draft', module: 'Shop Planning', draft_source: HELLO })
    await admin.post(APP, shopPlanning({ open_to: 'Everyone', sidebar: [
      { kind: 'Page', name: 'reorder-plan', label: 'The Plan' }, { kind: 'Page', name: 'reorder-draft' }, { kind: 'Table', name: 'Reorder Line' },
    ] }))
    expect((await opened(admin)).sidebar.map((item) => [item.label, item.draft ?? false])).toEqual([['The Plan', false], ['Reorder Draft', true], ['Reorder Line', false]])
    expect((await opened(await createUser())).sidebar.map((item) => item.label)).toEqual(['The Plan'])
  })

  test('a save names what is wrong with the sidebar and the name, and saves nothing', async ({ admin }) => {
    const refused = (await expectRefused(admin.post(APP, { row_id: 'Shop Planning', title: 'Shop Planning', sidebar: [{ kind: 'Page', name: 'nowhere' }, { kind: 'Chart', name: 'x' }] }), 417)) as unknown as { fields: Record<string, string> }
    expect(refused.fields).toEqual({
      row_id: 'An app\'s name is its address: lower-case letters, digits and underscores, starting with a letter, such as "shop_planning"',
      sidebar: 'Item 1: there is no page "nowhere"\nItem 2: needs kind ("Page" or "Table") and name',
    })
  })

  test('a builder is told which pages and Tables are not yet in the sidebar', async ({ admin, createUser }) => {
    await makeTable(admin, { name: 'Reorder Line', module: 'Shop Planning', columns: ['item'] })
    await reorderPlan(admin)
    await admin.post(APP, shopPlanning({ sidebar: [{ kind: 'Page', name: 'reorder-plan' }] }))
    const addable = await admin.get<{ pages: { name: string }[]; tables: { name: string }[] }>('/api/made_apps/shop_planning/addable')
    expect(addable.pages).toEqual([])
    expect(addable.tables.map((table) => table.name)).toContain('Reorder Line')
    expect(addable.tables.map((table) => table.name)).not.toContain('Person')
    await expectRefused((await createUser()).get('/api/made_apps/shop_planning/addable'), 403)
  })

  scenario('The folder holds each page unchanged', async ({ admin }, step) => {
    let code!: AppCode
    await step('the app "Shop Planning" with the page "Reorder Plan" and the Table "Reorder Line"', async () => {
      await reorderLine(admin)
      await admin.post('/api/table/Page', { row_id: 'reorder-plan', title: 'Reorder Plan', module: 'Shop Planning', source: REORDER })
      await admin.post(APP, shopPlanning({ sidebar: [{ kind: 'Page', name: 'reorder-plan' }, { kind: 'Table', name: 'Reorder Line', label: 'Lines' }] }))
    })
    await step('the user saves the app as code', async () => { code = await savedAsCode(admin) })
    await step('the folder holds the page "Reorder Plan" as it was written', () => {
      expect(code.folder).toBe('shop_planning')
      expect(fileOf(code, 'src/pages/reorder-plan.tsx')).toBe(REORDER)
      // The main file draws it, and the sidebar is the builder's, in order.
      expect(fileOf(code, 'src/main.tsx')).toContain("import ReorderPlanPage from './pages/reorder-plan'")
      // Its stylesheet import typechecks only with Vite's own types named (found by building a saved app for real).
      expect(fileOf(code, 'src/main.tsx')!.startsWith('/// <reference types="vite/client" />\n')).toBe(true)
      expect(JSON.parse(fileOf(code, 'featherbase.json')!).sidebar.sections[0].items).toEqual([
        { label: 'Reorder Plan', icon: 'clipboard', address: '?page=reorder-plan' },
        { label: 'Lines', icon: 'table', address: '?table=Reorder%20Line' },
      ])
    })
    await step('the folder\'s manifest names the Table "Reorder Line" with its columns', () => {
      const manifest = JSON.parse(fileOf(code, 'featherbase.json')!)
      expect(manifest).toMatchObject({ name: 'shop_planning', title: 'Shop Planning', entryTable: 'Reorder Line' })
      expect(manifest.tables).toHaveLength(1)
      expect(manifest.tables[0]).toMatchObject({ name: 'Reorder Line', module: 'Shop Planning', title_column: 'item' })
      expect(manifest.tables[0].columns.map((column: { column_name: string; column_type: string }) => [column.column_name, column.column_type])).toEqual([['item', 'Data'], ['sold_qty', 'Int']])
    })
  })

  scenario('The installed app takes the made app\'s place and keeps its rows', async ({ admin }, step) => {
    await step('the app "Shop Planning" with the Table "Reorder Line", which holds the row "Notebook A5"', async () => {
      await reorderLine(admin)
      await admin.post(APP, shopPlanning({ sidebar: [{ kind: 'Table', name: 'Reorder Line' }] }))
      expect(await listed(admin)).toContain('Shop Planning')
    })
    await step('the app is saved as code and that code is installed', async () => {
      await discoverPackages([await written(await savedAsCode(admin))])
      const installed = await admin.post<{ tables: string[]; adopted: { table: string; differences: unknown[] }[] }>('/api/install_app', { name: 'shop_planning' })
      // The Table is taken over as it stands: the code says what is here, so nothing differs.
      expect(installed.adopted).toEqual([{ table: 'Reorder Line', addedColumns: [], instanceColumns: [], differences: [] }])
    })
    await step('"Shop Planning" is listed among the apps once', async () => {
      const apps = (await admin.get<Listed>('/api/app_catalog')).filter((app) => app.title === 'Shop Planning')
      expect(apps.map((app) => app.href)).toEqual(['/shop_planning/'])
    })
    await step('the row "Notebook A5" of "Reorder Line" is still there', async () => {
      // The made app gives way everywhere: its own address answers that the app is installed now.
      await expectRefused(opened(admin), 404, 'is an installed app now')
      const rows = await admin.get<{ data: { row_id: string }[] }>('/api/table/Reorder%20Line')
      expect(rows.data).toHaveLength(1)
      expect(await admin.get(`/api/table/Reorder%20Line/${rows.data[0]!.row_id}`)).toMatchObject({ item: 'Notebook A5', sold_qty: 820 })
    })
  })

  test('saving as code is for people who may build, and needs a Table of the app\'s own', async ({ admin, createUser }) => {
    await admin.post(APP, shopPlanning({ open_to: 'Everyone' }))
    await expectRefused((await createUser()).get('/api/made_apps/shop_planning/code'), 403)
    await expectRefused(admin.get('/api/made_apps/shop_planning/code'), 417, 'Add a Table of the app\'s own to its sidebar first')
  })

  test('the zip holds every file under the app\'s folder', async ({ admin }) => {
    await reorderLine(admin)
    await admin.post(APP, shopPlanning({ sidebar: [{ kind: 'Table', name: 'Reorder Line' }] }))
    const { zipOf } = await import('../../src/app-code')
    const code = await savedAsCode(admin)
    const zip = Buffer.from(zipOf(code))
    // Stored, so each name and each file's text is in it as it is; the end record counts them.
    for (const file of code.files) {
      expect(zip.includes(Buffer.from(`shop_planning/${file.path}`))).toBe(true)
      expect(zip.includes(Buffer.from(file.text))).toBe(true)
    }
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50)
    expect(zip.readUInt16LE(zip.length - 12)).toBe(code.files.length)
  })

  test('an app cannot take the name of an installed app, nor one of the platform\'s own addresses', async ({ admin }) => {
    const { discoverPackages: found } = await import('../../src/runtime-packages')
    await reorderLine(admin)
    await admin.post(APP, shopPlanning({ sidebar: [{ kind: 'Table', name: 'Reorder Line' }] }))
    const code = await savedAsCode(admin)
    await found([await written({ ...code, files: code.files.map((file) => (file.path === 'featherbase.json' ? { ...file, text: file.text.replaceAll('shop_planning', 'shop_orders') } : file)) })])
    await admin.post('/api/install_app', { name: 'shop_orders' })
    const taken = await expectRefused(admin.post(APP, { row_id: 'shop_orders', title: 'Shop Orders' }), 417)
    expect(taken.fields?.row_id).toBe('There is an installed app named "shop_orders" already. Give this one another title.')
    await expectRefused(admin.post(APP, { row_id: 'login', title: 'Login' }), 417)
  })

  test('a sidebar that is not a list is refused in words', async ({ admin }) => {
    const refused = await expectRefused(admin.post(APP, shopPlanning({ sidebar: '{not a list' })), 417)
    expect(refused.fields?.sidebar).toContain('The sidebar is a list of items')
  })
})
