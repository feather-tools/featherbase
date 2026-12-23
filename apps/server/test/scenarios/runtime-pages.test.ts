// runtime-pages' server scenarios (#1410): who may save a page, what a wrong
// page is told, and an agent building one through /mcp. The scenarios a
// person reads on screen are in apps/web/test/scenarios/.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { PAGE_STARTER } from 'shared'
import { test } from '../pg-test'
import { expectApiError, expectRefused, makeTable, patchDoc } from '../fixtures'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent } from '../agent-driver'

const scenario = scenarioFor(test, 'runtime-pages')

const PAGE = '/api/table/Page'
const saying = (words: string) => `export default function Page() {\n  return <p>${words}</p>\n}\n`
const HELLO = saying('What to reorder next month')
const reorderPlan = (source = HELLO) => ({ row_id: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', draft_source: source })
const saved = async (admin: TestClient) => (await admin.get<{ data: unknown[] }>(`${PAGE}?fields=${encodeURIComponent('["row_id"]')}`)).data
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
    let said = ''
    await step('the user may build Tables', () => {})
    await step('the user saves a page that imports from somewhere else and lists a Table that is not there', () => {
      save = admin.post(PAGE, reorderPlan("import { chunk } from 'lodash'\nimport { TableList } from '@featherbase/ui-kit'\nexport default function Page() {\n  return <TableList table=\"Reorder Line\" columns={chunk(['item'], 1)[0]} />\n}\n"))
      save.catch(() => {})
    })
    await step('the save is refused', async () => {
      const refusal = await expectRefused(save, 417, 'The page has 2 mistakes. Nothing was saved.')
      said = (refusal as unknown as { fields: Record<string, string> }).fields.draft_source!
    })
    await step('the refusal names the import, with its line', () => expect(said).toContain('Line 1: a page may import only from react, @featherbase/ui-kit and @featherbase/sdk, not "lodash"'))
    await step('the refusal names the Table that is not there, with its line', () => expect(said).toContain('Line 4: there is no Table "Reorder Line"'))
    await step('no page is saved', async () => expect(await saved(admin)).toEqual([]))
  })

  scenario('A page that does not compile is told where', async ({ admin }, step) => {
    let save!: Promise<unknown>
    await step('the user may build Tables', () => {})
    await step('the user saves a page with a tag left open', () => {
      save = admin.post(PAGE, reorderPlan('export default function Page() {\n  return <p>What to reorder\n}\n'))
      save.catch(() => {})
    })
    await step('the save is refused', () => expectRefused(save, 417, 'Nothing was saved.'))
    await step('the refusal names the line', async () => {
      const refusal = await expectApiError(save, { status: 417 })
      expect((refusal as unknown as { fields: Record<string, string> }).fields.draft_source).toMatch(/^Line \d+: /)
    })
  })

  scenario('The page to start from is an app\'s page', async ({ admin }, step) => {
    await step('the page an agent is given to start from', () => makeTable(admin, { name: 'Task', module: 'To Do', columns: ['title', 'status', 'assigned_to', 'due_on:Date'] }))
    await step('it imports only from React and the platform\'s own two packages', async () => {
      // The save refuses any other import; the starter is saved as it is.
      await admin.post(PAGE, reorderPlan(PAGE_STARTER))
      expect([...PAGE_STARTER.matchAll(/from '([^']+)'/g)].map((found) => found[1]).sort()).toEqual(['@featherbase/sdk', '@featherbase/ui-kit'])
    })
    await step('it draws the platform\'s list with pieces taken off, a column and a button of its own', () => {
      for (const part of ['<TableList', 'without={[', 'extraColumns={[', 'rowActions={']) expect(PAGE_STARTER).toContain(part)
    })
  })

  scenario('A change is seen by everyone only once it is published', async ({ admin, createUser }, step) => {
    type Opened = { code: string; updated_at: string; draft: boolean }
    const opens = (as: TestClient) => as.get<Opened>('/api/pages/reorder-plan')
    const change = async (values: Record<string, unknown>) => patchDoc(admin, `${PAGE}/reorder-plan`, { ...values, updated_at: (await opens(admin)).updated_at })
    let viewer!: TestClient
    await step('a published page "Reorder Plan" that says "First plan"', async () => {
      await admin.post(PAGE, { ...reorderPlan(), draft_source: null, source: saying('First plan') })
      viewer = await createUser()
    })
    await step('the user changes it to say "Second plan"', () => change({ draft_source: saying('Second plan') }))
    await step('the user sees "Second plan" at its address', async () => expect(await opens(admin)).toMatchObject({ code: expect.stringContaining('Second plan'), draft: true }))
    await step('a viewer still sees "First plan"', async () => expect(await opens(viewer)).toMatchObject({ code: expect.stringContaining('First plan'), draft: false, has_draft: false }))
    await step('the user publishes the change', () => change({ source: saying('Second plan'), draft_source: null }))
    await step('the viewer sees "Second plan"', async () => expect(await opens(viewer)).toMatchObject({ code: expect.stringContaining('Second plan') }))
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
      expect(guide).toContain('<TableList plain table="Task" /> is the platform\'s list')
      expect(guide).toContain(PAGE_STARTER)
    })
    await step('the agent saves a page titled "Reorder Plan"', async () => {
      answer = await agent.ok('save_page', { name: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', source: HELLO })
    })
    await step('the agent is given the page\'s address', () => expect(answer.address).toBe('/featherbase/admin/page/reorder-plan'))
    await step('the page is a draft', async () => {
      expect(answer.status).toBe('Draft')
      expect(await admin.get(`${PAGE}/reorder-plan`)).toMatchObject({ title: 'Reorder Plan', status: 'Draft', module: 'Reorder', source: null, draft_source: HELLO })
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
