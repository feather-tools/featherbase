// #1410: pages below the scenarios (test/scenarios/runtime-pages.test.ts):
// who may open one, what the save check adds to the shared checker, and the
// page tools of /mcp.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { PAGE_STARTER } from 'shared'
import { test } from './pg-test'
import { expectRefused, grantRole, makeTable, patchDoc } from './fixtures'
import { connectAgent, issueToken } from './agent-driver'

const PAGE = '/api/table/Page'
type Opened = { name: string; title: string; module: string; status: string; description: string | null; html: string; updated_at: string; problem?: string | null }
type Listing = { pages: { name: string; title: string; module: string; status: string }[] }
type Home = { pages: { row_id: string; label: string; module: string | null; pages: { name: string; title: string; status: string }[] }[] }

const HELLO = '<p>What to reorder next month</p>'
/** A draft page; with `status: 'Published'`, one everyone sees. */
const page = (name: string, { status, html = HELLO, ...more }: Record<string, unknown> = {}) =>
  ({ row_id: name, title: 'Reorder Plan', module: 'Reorder', [status === 'Published' ? 'html' : 'draft_html']: html, ...more })
const fieldsOf = async (call: Promise<unknown>) => ((await expectRefused(call, 417)) as unknown as { fields: Record<string, string> }).fields
const reorderLine = (admin: TestClient) =>
  makeTable(admin, { name: 'Reorder Line', module: 'Reorder', columns: ['item', 'category', 'month', 'sold_qty:Int', 'sold_value:Int', 'returned_qty:Int', 'returned_value:Int', 'suggested_qty:Int', 'suggested_value:Int', 'planned_qty:Int'] })
const text = (result: { content: { text: string }[] }) => result.content.map((c) => c.text).join('\n')

describe('#1410 who may open a page', () => {
  test('a Published page opens for anyone signed in; a Draft only for someone who may build, and is otherwise not there', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan', { status: 'Published', description: 'Next month, by category' }))
    await admin.post(PAGE, page('reorder-draft', { title: 'Reorder Draft' }))
    const viewer = await createUser()

    expect(await viewer.get<Opened>('/api/pages/reorder-plan')).toMatchObject({
      name: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', status: 'Published', description: 'Next month, by category',
      html: HELLO,
    })
    await expectRefused(viewer.get('/api/pages/reorder-draft'), 404, 'There is no page "reorder-draft"')
    await expectRefused(viewer.get('/api/pages/nowhere'), 404, 'There is no page "nowhere"')
    await expectRefused(admin.get('/api/pages/nowhere'), 404, 'There is no page "nowhere"')
    expect((await admin.get<Opened>('/api/pages/reorder-draft')).status).toBe('Draft')

    expect((await viewer.get<Listing>('/api/pages')).pages).toEqual([{ name: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', status: 'Published', description: 'Next month, by category' }])
    expect((await admin.get<Listing>('/api/pages')).pages.map((p) => [p.name, p.status])).toEqual([['reorder-draft', 'Draft'], ['reorder-plan', 'Published']])
  })

  test('the Page Table itself stays closed: a viewer reads no row of it, published or not', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan', { status: 'Published' }))
    const viewer = await createUser()
    await expectRefused(viewer.get(`${PAGE}/reorder-plan`), 403)
    await expectRefused(viewer.get(PAGE), 403)
  })

  test('a retired page is not there, and is in nobody\'s list', async ({ admin }) => {
    await admin.post(PAGE, page('reorder-plan', { status: 'Published' }))
    await admin.post(`${PAGE}/reorder-plan:retire`, { reason: 'replaced' })
    await expectRefused(admin.get('/api/pages/reorder-plan'), 404)
    expect((await admin.get<Listing>('/api/pages')).pages).toEqual([])
  })

  test('the version a page is opened with is the one its save takes', async ({ admin }) => {
    await admin.post(PAGE, page('reorder-plan'))
    const opened = await admin.get<Opened>('/api/pages/reorder-plan')
    await patchDoc(admin, `${PAGE}/reorder-plan`, { html: opened.html, draft_html: null, updated_at: opened.updated_at })
    expect((await admin.get<Opened>('/api/pages/reorder-plan'))).toMatchObject({ status: 'Published', html: HELLO })
    await expectRefused(patchDoc(admin, `${PAGE}/reorder-plan`, { title: 'Stale', updated_at: opened.updated_at }), 409, 'has been modified after you loaded it')
  })

  test('nobody says a page is published: it is, once it has been', async ({ admin }) => {
    await admin.post(PAGE, page('reorder-plan', { status: undefined }))
    await admin.post(PAGE, { ...page('second-plan'), status: 'Published' })
    expect((await admin.get<Listing>('/api/pages')).pages.map((p) => p.status)).toEqual(['Draft', 'Draft'])
  })
})

describe('#1410 what went wrong with a page', () => {
  test('is kept from someone who may build, until the page is saved again; nobody else may say it', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan', { status: 'Published' }))
    const { updated_at } = await admin.get<Opened>('/api/pages/reorder-plan')
    const said = { problem: 'lines is not defined', updated_at }
    const viewer = await createUser()
    await expectRefused(viewer.post('/api/pages/reorder-plan/problem', said), 403)
    await admin.post('/api/pages/reorder-plan/problem', said)
    expect(await admin.get<Opened>('/api/pages/reorder-plan')).toMatchObject({ problem: 'lines is not defined', updated_at })
    expect(await viewer.get<Opened>('/api/pages/reorder-plan')).not.toHaveProperty('problem')

    await patchDoc(admin, `${PAGE}/reorder-plan`, { draft_html: '<p>Put right</p>', updated_at })
    // A window still showing the page as it was says nothing about the page as it is.
    await admin.post('/api/pages/reorder-plan/problem', said)
    expect((await admin.get<Opened>('/api/pages/reorder-plan')).problem).toBeNull()
  })
})

describe('#1410 a module\'s home page lists its pages', () => {
  test('beside its Tables: Published pages for everyone, Drafts too for someone who may build', async ({ admin, createUser }) => {
    await reorderLine(admin)
    await admin.post(PAGE, page('reorder-plan', { status: 'Published' }))
    await admin.post(PAGE, page('reorder-draft', { title: 'Reorder Draft' }))
    await admin.post(PAGE, page('elsewhere', { title: 'Elsewhere', module: 'Stock', status: 'Published' }))
    const group = async (client: TestClient, module: string) => (await client.get<Home>('/api/home_pages')).pages.find((p) => p.module === module)

    expect((await group(admin, 'Reorder'))?.pages).toEqual([{ name: 'reorder-draft', title: 'Reorder Draft', status: 'Draft' }, { name: 'reorder-plan', title: 'Reorder Plan', status: 'Published' }])
    expect((await group(await createUser(), 'Reorder'))?.pages).toEqual([{ name: 'reorder-plan', title: 'Reorder Plan', status: 'Published' }])
    // A module that holds only a page still gets its home page, so the page is never lost from navigation.
    expect(await group(admin, 'Stock')).toMatchObject({ label: 'Stock', pages: [{ name: 'elsewhere', title: 'Elsewhere', status: 'Published' }] })
    // Every home page says which pages it has, even when it has none.
    expect((await admin.get<Home>('/api/home_pages')).pages.filter((p) => p.module !== 'Reorder' && p.module !== 'Stock').every((p) => p.pages.length === 0)).toBe(true)
  })

  test('deleting a page leaves its module\'s home page as it is', async ({ admin }) => {
    await admin.post(PAGE, page('reorder-plan'))
    await admin.delete(`${PAGE}/reorder-plan`)
    const homes = (await admin.get<Home>('/api/home_pages')).pages
    expect(homes.filter((p) => p.module === 'Reorder')).toHaveLength(1)
    expect(homes.some((p) => p.label === 'undefined')).toBe(false)
  })
})

describe('#1410 the command bar finds a page by its title', () => {
  test('a Published page for anyone who uses the Admin, a Draft only for someone who may build', async ({ admin, createUser }) => {
    await reorderLine(admin)
    await grantRole(admin, { role: 'Reorder Reader', table: 'Reorder Line', can_read: true })
    await admin.post(PAGE, page('reorder-plan', { status: 'Published' }))
    await admin.post(PAGE, page('reorder-draft', { title: 'Reorder Draft' }))
    const found = async (client: TestClient) =>
      (await client.get<{ pages: { label: string; href: string; kind: string }[] }>('/api/command_destinations')).pages.filter((p) => p.href.startsWith('/featherbase/admin/page/'))
    expect(await found(admin)).toEqual([
      { label: 'Reorder Draft', href: '/featherbase/admin/page/reorder-draft', kind: 'Page' },
      { label: 'Reorder Plan', href: '/featherbase/admin/page/reorder-plan', kind: 'Page' },
    ])
    expect(await found(await createUser({ roles: ['Reorder Reader'] }))).toEqual([{ label: 'Reorder Plan', href: '/featherbase/admin/page/reorder-plan', kind: 'Page' }])
  })
})

describe('#1410 what the save check adds', () => {
  test('a name that is not an address, a module that is the platform\'s own, and a page with no HTML are each named', async ({ admin }) => {
    expect(await fieldsOf(admin.post(PAGE, page('Reorder Plan', { module: 'System', html: ' ' })))).toEqual({
      row_id: 'A page\'s name is its address: lower-case words joined by hyphens, such as "reorder-plan"',
      module: '"System" is the platform\'s own module. Put this page in another module.',
      draft_html: 'A page needs its HTML',
    })
  })

  test('the page to start from is right once its Table is there, and wrong without it', async ({ admin }) => {
    const wrong = await fieldsOf(admin.post(PAGE, page('to-do', { html: PAGE_STARTER })))
    expect(new Set(Object.values(wrong))).toEqual(new Set(['There is no Table "Task"']))
    await makeTable(admin, { name: 'Task', module: 'To Do', columns: ['title', 'status', 'assigned_to', 'due_on:Date'] })
    await admin.post(PAGE, page('to-do', { html: PAGE_STARTER }))
  })

  test('a published page whose Table has since lost a column does not stop the draft that puts it right', async ({ admin }) => {
    await reorderLine(admin)
    await admin.post(PAGE, page('reorder-plan', { status: 'Published', html: '<fb-list table="Reorder Line" columns="item, planned_qty"></fb-list>' }))
    const builderAgent = await connectAgent(await issueToken(admin))
    await builderAgent.ok('remove_column', { table: 'Reorder Line', column: 'planned_qty' })
    const { updated_at } = await admin.get<Opened>('/api/pages/reorder-plan')
    expect(await patchDoc(admin, `${PAGE}/reorder-plan`, { draft_html: '<fb-list table="Reorder Line" columns="item"></fb-list>', updated_at })).toMatchObject({ status: 'Published' })
  })
})

describe('#1410 the page tools of /mcp', () => {
  const builder = async (createUser: (opts?: { roles?: string[] }) => Promise<TestClient>) => connectAgent(await issueToken(await createUser({ roles: ['System Manager'] })))

  test('an agent lists the pages its person may open, and reads one', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan', { status: 'Published' }))
    await admin.post(PAGE, page('reorder-draft', { title: 'Reorder Draft' }))
    const viewer = await connectAgent(await issueToken(await createUser()))
    expect((await viewer.ok<Listing>('list_pages')).pages.map((p) => p.name)).toEqual(['reorder-plan'])
    expect(await viewer.ok<Opened>('get_page', { name: 'reorder-plan' })).toMatchObject({ title: 'Reorder Plan', html: HELLO })
    const hidden = await viewer.call('get_page', { name: 'reorder-draft' })
    expect(hidden.isError).toBe(true)
    expect(text(hidden)).toBe('NotFoundError: There is no page "reorder-draft"')
  })

  test('save_page changes a page that exists only with the version get_page gave, and only what it names', async ({ admin, createUser }) => {
    const agent = await builder(createUser)
    await agent.ok('save_page', { name: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', description: 'Next month', html: HELLO })
    expect(text(await agent.call('save_page', { name: 'reorder-plan', html: '<p>Two</p>' }))).toBe('ValidationError: This page exists. Read it first (get_page) and pass the updated_at it gave')

    const { updated_at } = await agent.ok<Opened>('get_page', { name: 'reorder-plan' })
    expect(await agent.ok('save_page', { name: 'reorder-plan', html: '<p>Two</p>', updated_at })).toMatchObject({ name: 'reorder-plan', address: '/featherbase/admin/page/reorder-plan', title: 'Reorder Plan', status: 'Draft' })
    expect(await admin.get<Opened>('/api/pages/reorder-plan')).toMatchObject({ description: 'Next month', html: '<p>Two</p>' })
    expect(text(await agent.call('save_page', { name: 'reorder-plan', html: '<p>Stale</p>', updated_at }))).toMatch(/^ConflictError: Page reorder-plan has been modified after you loaded it/)
  })

  test('edit_page changes one place of a page and puts it in the draft; publish_page shows it to everyone', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan', { status: 'Published', html: '<h2>Plan</h2><p>One</p><p>Two</p>' }))
    const agent = await builder(createUser), viewer = await createUser()
    const { updated_at } = await agent.ok<Opened>('get_page', { name: 'reorder-plan' })
    const twice = await agent.call('edit_page', { name: 'reorder-plan', updated_at, edits: [{ old_text: '<p>', new_text: '<b>' }] })
    expect(twice.isError).toBe(true)
    const edited = await agent.ok<Opened>('edit_page', { name: 'reorder-plan', updated_at, edits: [{ old_text: 'One', new_text: '1' }, { old_text: 'Two', new_text: '2' }] })
    expect((await viewer.get<Opened>('/api/pages/reorder-plan')).html).toContain('One')
    await agent.ok('publish_page', { name: 'reorder-plan', updated_at: edited.updated_at })
    const live = await viewer.get<Opened>('/api/pages/reorder-plan')
    expect(live.html).toBe('<h2>Plan</h2><p>1</p><p>2</p>')
    const nothing = await agent.call('publish_page', { name: 'reorder-plan', updated_at: live.updated_at })
    expect(text(nothing)).toBe('ValidationError: This page has no draft: everyone already sees it as it is')
  })

  test('adding a row whose id is taken tells someone who may not add rows only that, never that the id is in use', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan'))
    const viewer = await createUser()
    await expectRefused(viewer.post(PAGE, page('reorder-plan')), 403)
    await expectRefused(viewer.post(PAGE, page('another-plan')), 403)
    await expectRefused(admin.post(PAGE, page('reorder-plan')), 409, 'Page reorder-plan already exists')
  })

  test('an agent whose person may not build is refused, whether or not a Draft of that name exists', async ({ admin, createUser }) => {
    await admin.post(PAGE, page('reorder-plan'))
    const agent = await connectAgent(await issueToken(await createUser()))
    for (const name of ['reorder-plan', 'another-plan']) {
      const refused = await agent.call('save_page', { name, title: 'Reorder Plan', module: 'Reorder', html: HELLO })
      expect(refused.isError).toBe(true)
      expect(text(refused)).toMatch(/^PermissionError: /)
    }
    expect((await admin.get<Listing>('/api/pages')).pages.map((p) => p.name)).toEqual(['reorder-plan'])
  })
})

test('what went wrong is kept only when the request says what and in which version', async ({ admin }) => {
  await admin.post(PAGE, page('reorder-plan'))
  for (const body of ['{ "problem":', JSON.stringify({ problem: 'lines is not defined' })]) {
    const res = await admin.fetch('/api/pages/reorder-plan/problem', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
    expect(res.status).toBe(417)
  }
  expect((await admin.get<Opened>('/api/pages/reorder-plan')).problem).toBeNull()
})
