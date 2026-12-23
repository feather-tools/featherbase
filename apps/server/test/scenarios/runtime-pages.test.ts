// runtime-pages' server scenarios (#1410): who may save a page, what a wrong
// page is told, and an agent building one through /mcp. The scenarios a
// person reads on screen are in apps/web/test/scenarios/.
import { describe, expect, onTestFinished } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { PAGE_STARTER } from 'shared'
import { test } from '../pg-test'
import { expectApiError, expectRefused, makeTable, patchDoc } from '../fixtures'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent } from '../agent-driver'
import { depotAndShop, removeDepotAndShop } from '../off-app-world'

const scenario = scenarioFor(test, 'runtime-pages')

const PAGE = '/api/table/Page'
const HELLO = '<p>What to reorder next month</p>'
const reorderPlan = (html = HELLO) => ({ row_id: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', draft_html: html })
const saved = async (admin: TestClient) => (await admin.get<{ data: unknown[] }>(`${PAGE}?fields=${encodeURIComponent('["row_id"]')}`)).data
const reorderLine = (admin: TestClient) => makeTable(admin, { name: 'Reorder Line', module: 'Reorder', columns: ['item', 'category', 'sold_qty:Int', 'planned_qty:Int'] })
const builderAgent = async (createUser: (opts?: { roles?: string[] }) => Promise<TestClient>) =>
  connectAgent(await issueToken(await createUser({ roles: ['System Manager'] })))

describe('runtime-pages', () => {
  scenario('Someone who may not build is refused', async ({ admin, createUser }, step) => {
    let viewer!: TestClient
    let save!: Promise<unknown>
    await step('a viewer who may not build Tables', async () => {
      viewer = await createUser()
    })
    await step('the viewer saves a page titled "Reorder Plan"', () => {
      save = viewer.post(PAGE, reorderPlan())
      save.catch(() => {})
    })
    await step('the save is refused', () => expectRefused(save, 403))
    await step('no page is saved', async () => expect(await saved(admin)).toEqual([]))
  })

  scenario('Two mistakes are both named', async ({ admin }, step) => {
    let save!: Promise<unknown>
    let fields: Record<string, string> = {}
    await step('the user may build Tables', () => reorderLine(admin))
    await step('the user saves a page with a tag that does not exist and a misspelled piece on another tag', () => {
      save = admin.post(PAGE, reorderPlan('<fb-chart table="Reorder Line"></fb-chart>\n<fb-list table="Reorder Line" without="bullk"></fb-list>'))
      save.catch(() => {})
    })
    await step('the save is refused', async () => {
      const refusal = await expectRefused(save, 417, 'The page has 2 mistakes. Nothing was saved.')
      fields = (refusal as unknown as { fields: Record<string, string> }).fields
    })
    await step('the refusal names the tag that does not exist, with its line', () => expect(fields['line 1']).toMatch(/^There is no <fb-chart>\. The tags are <fb-list>, /))
    await step('the refusal names the misspelled piece, with its line', () => expect(fields['line 2']).toMatch(/^A list has no piece "bullk"\. Its pieces: bulk, views, /))
    await step('no page is saved', async () => expect(await saved(admin)).toEqual([]))
  })

  scenario('A column the Table does not have is named', async ({ admin }, step) => {
    let save!: Promise<unknown>
    await step('a Table "Reorder Line" with no column "planed_qty"', () => reorderLine(admin))
    await step('the user saves a page that lists "planed_qty" of "Reorder Line"', () => {
      save = admin.post(PAGE, reorderPlan('<fb-list table="Reorder Line" columns="item, planed_qty"></fb-list>'))
      save.catch(() => {})
    })
    await step('the save is refused', () => expectRefused(save, 417, 'The page has a mistake. Nothing was saved.'))
    await step('the refusal says "Reorder Line" has no column "planed_qty"', async () => {
      const refusal = await expectApiError(save, { status: 417 })
      expect((refusal as unknown as { fields: Record<string, string> }).fields).toEqual({ 'line 1': '"Reorder Line" has no column "planed_qty"' })
    })
  })

  scenario('A page can be changed while one of its apps is off', async ({ admin }, step) => {
    onTestFinished(removeDepotAndShop)
    const html = (heading: string) => `<h2>${heading}</h2><fb-list table="Reorder Line" columns="item"></fb-list><fb-list table="depot.place" columns="title"></fb-list>`
    let world!: Awaited<ReturnType<typeof depotAndShop>>
    await step('a page that lists "Reorder Line" and a Table of an app', async () => {
      await reorderLine(admin)
      world = await depotAndShop(admin)
      await admin.post(PAGE, reorderPlan(html('Next month')))
    })
    await step('that app is switched off', () => world.stop('switched off'))
    await step('the user changes the page\'s heading', async () => {
      const { updated_at } = await admin.get<{ updated_at: string }>(`${PAGE}/reorder-plan`)
      await patchDoc(admin, `${PAGE}/reorder-plan`, { draft_html: html('Next week'), updated_at })
    })
    await step('the change is saved', async () => expect(await admin.get(`${PAGE}/reorder-plan`)).toMatchObject({ draft_html: html('Next week') }))
  })

  scenario('A change is seen by everyone only once it is published', async ({ admin, createUser }, step) => {
    type Opened = { html: string; updated_at: string; draft: boolean }
    const opens = (as: TestClient) => as.get<Opened>('/api/pages/reorder-plan')
    const change = async (values: Record<string, unknown>) => patchDoc(admin, `${PAGE}/reorder-plan`, { ...values, updated_at: (await opens(admin)).updated_at })
    let viewer!: TestClient
    await step('a published page "Reorder Plan" that says "First plan"', async () => {
      await admin.post(PAGE, { ...reorderPlan(), draft_html: null, html: '<p>First plan</p>' })
      viewer = await createUser()
    })
    await step('the user changes it to say "Second plan"', () => change({ draft_html: '<p>Second plan</p>' }))
    await step('the user sees "Second plan" at its address', async () => expect(await opens(admin)).toMatchObject({ html: '<p>Second plan</p>', draft: true }))
    await step('a viewer still sees "First plan"', async () => expect(await opens(viewer)).toMatchObject({ html: '<p>First plan</p>', draft: false, has_draft: false }))
    await step('the user publishes the change', () => change({ html: '<p>Second plan</p>', draft_html: null }))
    await step('the viewer sees "Second plan"', async () => expect(await opens(viewer)).toMatchObject({ html: '<p>Second plan</p>' }))
  })

  scenario('An agent reads the guide and saves a page', async ({ admin, createUser }, step) => {
    let agent!: Agent
    let guide = ''
    let answer!: { name: string; address: string; status: string }
    await step('an agent connected for a user who may build Tables', async () => {
      agent = await builderAgent(createUser)
    })
    await step('the agent asks how a page is written', async () => {
      ({ guide } = await agent.ok<{ guide: string }>('page_guide'))
    })
    await step('the answer explains the platform\'s list and holds a page to start from', () => {
      expect(guide).toContain('<fb-list table="Task"> is the platform\'s list')
      expect(guide).toContain(PAGE_STARTER)
    })
    await step('the agent saves a page titled "Reorder Plan"', async () => {
      answer = await agent.ok('save_page', { name: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', html: HELLO })
    })
    await step('the agent is given the page\'s address', () => expect(answer.address).toBe('/featherbase/admin/page/reorder-plan'))
    await step('the page is a draft', async () => {
      expect(answer.status).toBe('Draft')
      expect(await admin.get(`${PAGE}/reorder-plan`)).toMatchObject({ title: 'Reorder Plan', status: 'Draft', module: 'Reorder', html: null, draft_html: HELLO })
    })
  })

  scenario('An agent\'s new Table is listed in its group', async ({ admin, createUser }, step) => {
    let agent!: Agent
    await step('an agent connected for a user who may build Tables', async () => {
      agent = await builderAgent(createUser)
    })
    await step('the agent makes a Table "Reorder Line" in the group "Reorder"', async () => {
      await agent.ok('create_table', { table: 'Reorder Line', module: 'Reorder', columns: [{ name: 'item', type: 'Data' }] })
    })
    await step('"Reorder Line" is listed in the group "Reorder"', async () => {
      const { pages } = await admin.get<{ pages: { label: string; module: string | null; cards: { links: { link_to: string }[] }[] }[] }>('/api/home_pages')
      const group = pages.find((page) => page.module === 'Reorder')
      expect(group?.cards.flatMap((card) => card.links.map((link) => link.link_to))).toEqual(['Reorder Line'])
    })
  })
})
