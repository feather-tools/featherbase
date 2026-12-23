// made-apps' server scenarios (#1757): who may make an app, who sees it, what taking an item off its sidebar does, and
// saving it as code. The scenarios a person reads on screen are in apps/web/test/scenarios/.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import type { MadeApp } from 'shared'
import { test } from '../pg-test'
import { expectRefused, makeTable, patchDoc } from '../fixtures'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'made-apps')

const APP = '/api/table/App'
const HELLO = 'export default function Page() {\n  return <p>What to reorder next month</p>\n}\n'
type Listed = { name: string; title: string; href: string }[]
const listed = async (as: TestClient) => (await as.get<Listed>('/api/app_catalog')).map((app) => app.title)
const shopPlanning = (more: Record<string, unknown> = {}) => ({ row_id: 'shop_planning', title: 'Shop Planning', ...more })
const reorderPlan = (admin: TestClient) => admin.post('/api/table/Page', { row_id: 'reorder-plan', title: 'Reorder Plan', module: 'Shop Planning', source: HELLO })
const opened = (as: TestClient) => as.get<MadeApp>('/api/made_apps/shop_planning')
const change = async (admin: TestClient, values: Record<string, unknown>) => patchDoc(admin, `${APP}/shop_planning`, { ...values, updated_at: (await opened(admin)).updated_at })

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
})
