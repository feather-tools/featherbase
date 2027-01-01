// #1806: what the agent-access scenarios leave out about the tools that reach an app's actions, a row's actions
// and what surrounds a row: who is shown which operation, what the declaration refuses, and each tool's edges.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { expectStatus, grantRole, makeTable, tableRef } from './fixtures'
import { sandboxRequest } from './pg-test-shared'
import { connectAgent, issueToken, type Agent, type ToolResult } from './agent-driver'
import { discoverPackages } from '../src/runtime-packages'
import { sql } from '../src/db'

const RECEPTION = resolve('../..', 'test-apps/reception')
const TASK = tableRef('Parity Task')
const KEEPER = 'Parity Keeper'

type CreateUser = (opts?: { roles?: string[]; fullName?: string; email?: string }) => Promise<TestClient>
type Operation = { name: string; description: string | null; destructive?: boolean }
type Offered = { apps: { app: string; actions: Operation[]; reads: Operation[] }[] }
type Row = Record<string, unknown> & { row_id: string; updated_at: string }

const words = (result: ToolResult) => result.content.map((c) => c.text).join('\n')
const agentOf = async (user: TestClient) => connectAgent(await issueToken(user))

/** Reception as it is, or with its declaration changed, from a folder of its own. */
async function reception(admin: TestClient, change?: (manifest: any) => void) {
  if (!change) {
    expect(await discoverPackages([RECEPTION])).toEqual([])
    await admin.post('/api/install_app', { name: 'reception' })
    return async () => {}
  }
  const directory = await mkdtemp(resolve('test/.reception-'))
  await cp(RECEPTION, directory, { recursive: true })
  const manifest = JSON.parse(await readFile(resolve(directory, 'featherbase.json'), 'utf8'))
  change(manifest)
  await writeFile(resolve(directory, 'featherbase.json'), JSON.stringify(manifest))
  const failures = await discoverPackages([directory])
  if (!failures.length) await admin.post('/api/install_app', { name: 'reception' })
  return Object.assign(async () => rm(directory, { recursive: true, force: true }), { failures })
}

async function tasks(admin: TestClient, grant: Record<string, boolean> = {}) {
  await makeTable(admin, { name: 'Parity Task', module: 'Custom', track_changes: true, columns: ['title', 'points:Int'] })
  await grantRole(admin, { role: KEEPER, table: 'Parity Task', can_read: true, can_write: true, can_create: true, ...grant })
  const ids: string[] = []
  for (const [title, points] of [['one', 3], ['two', 5]] as const) ids.push((await admin.post<Row>(TASK.url, { title, points })).row_id)
  return ids
}

describe('#1806 what an app offers, and to whom', () => {
  test('the API answers the same list to a signed-in person: the tool adds nothing of its own', async ({ admin, createUser }) => {
    await reception(admin)
    const user = await createUser()
    const { apps } = await user.get<Offered>('/api/app_operations')
    expect(apps.map((a) => a.app)).toEqual(['reception'])
    expect((await (await agentOf(user)).ok<Offered>('list_app_actions')).apps).toEqual(apps)
  })

  test('an operation kept to certain roles is listed only for someone who holds one', async ({ admin, createUser }) => {
    const done = await reception(admin, (manifest) => {
      manifest.actions.operations.assign.policy = { kind: 'person_scope', readRoles: [], actionRoles: ['Reception Handler'] }
      manifest.reads.operations.open_requests.policy = { kind: 'person_scope', readRoles: ['Reception Handler'], actionRoles: [] }
    })
    try {
      const names = async (roles: string[]) => {
        const [app] = (await (await agentOf(await createUser({ roles }))).ok<Offered>('list_app_actions')).apps
        return { actions: app!.actions.map((a) => a.name), reads: app!.reads.map((r) => r.name) }
      }
      expect(await names([])).toEqual({ actions: ['raise', 'edit', 'reopen', 'remove'], reads: [] })
      expect(await names(['Reception Handler'])).toEqual({ actions: ['raise', 'edit', 'assign', 'reopen', 'remove'], reads: ['open_requests'] })
    } finally { await done() }
  })

  test('an app that is switched off is not listed, and its action is refused', async ({ admin, createUser }) => {
    await reception(admin)
    const agent = await agentOf(await createUser())
    await admin.post('/api/set_app_enabled', { name: 'reception', enabled: false })
    expect((await agent.ok<Offered>('list_app_actions')).apps).toEqual([])
    const refused = await agent.call('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'x' }, idempotency_key: 'off' })
    expect(refused.isError).toBe(true)
  })

  test('someone not signed in is refused the list', async ({ admin }) => {
    await reception(admin)
    await expectStatus(await sandboxRequest('http://localhost/api/app_operations', { method: 'GET' }), 401)
  })

  test('a read marked destructive is refused when the app is loaded, and says why', async ({ admin }) => {
    const done = await reception(admin, (manifest) => { manifest.reads.operations.open_requests.destructive = true })
    try {
      expect((done as unknown as { failures: { error: string }[] }).failures.map((f) => f.error).join('\n')).toMatch(/Only an action can be marked destructive/)
    } finally { await done() }
  })

  test('a description that is not text, or a payload field that is not a name, is refused', async ({ admin }) => {
    for (const change of [(m: any) => { m.actions.operations.raise.description = 7 }, (m: any) => { m.actions.operations.raise.input = { 'not a name': 'x' } }]) {
      const done = await reception(admin, change)
      try { expect((done as unknown as { failures: unknown[] }).failures).toHaveLength(1) } finally { await done() }
    }
  })
})

describe('#1806 an agent that starts from a Table finds the app', () => {
  test('the server says so when an agent connects, and the tools that would go past the app point to it', async ({ admin }) => {
    const { client } = await connectAgent(await issueToken(admin))
    expect(client.getInstructions()).toMatch(/list_app_actions/)
    const said = Object.fromEntries((await client.listTools()).tools.map((t) => [t.name, t.description ?? '']))
    for (const name of ['create_row', 'update_row', 'assign_row']) expect(said[name], name).toMatch(/list_app_actions/)
  })

  test('an app names only its own Tables, and only those the person may read', async ({ admin, createUser }) => {
    // Its actions also work on a Table that is not Reception's, and on one of its own nobody but an administrator reads.
    const done = await reception(admin, (manifest) => {
      manifest.tables.push({ ...manifest.tables[0], name: 'reception.ledger', label: 'Ledger' })
      manifest.actions.tables.push('Person', 'reception.ledger')
    })
    const { apps } = await (await createUser()).get<{ apps: { tables: string[] }[] }>('/api/app_operations')
    expect(apps[0]!.tables).toEqual(['reception.request'])
    await done()
  })
})

describe('#1806 running an app\'s action', () => {
  test('a call without its key is refused before the app is reached', async ({ admin, createUser }) => {
    await reception(admin)
    const agent = await agentOf(await createUser())
    await expect(agent.call('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'x' } })).resolves.toMatchObject({ isError: true })
    expect(await sql`select row_id from reception.request`).toEqual([])
  })

  test('an action the app does not have is refused in the API\'s words, and so is a payload the app does not take', async ({ admin, createUser }) => {
    await reception(admin)
    const agent = await agentOf(await createUser())
    expect(words(await agent.call('run_app_action', { app: 'reception', action: 'escalate', payload: {}, idempotency_key: 'a' })))
      .toBe('NotFoundError: Application action is undeclared or unavailable')
    expect(words(await agent.call('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'x', colour: 'red' }, idempotency_key: 'b' })))
      .toBe('ValidationError: Reception takes no "colour" here; it takes title, details')
  })

  test('a destructive action runs under the app\'s own rule: refused to a raiser, done for a handler', async ({ admin, createUser }) => {
    await reception(admin)
    const raiser = await agentOf(await createUser())
    const { result } = await raiser.ok<{ result: { request: Row } }>('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'Old request' }, idempotency_key: 'r' })
    const remove = (agent: Agent, key: string) => agent.call('run_app_action', { app: 'reception', action: 'remove', payload: { request: result.request.row_id, updated_at: result.request.updated_at }, idempotency_key: key })
    expect(words(await remove(raiser, 'x'))).toBe('ValidationError: Only a Reception Handler removes a request')
    expect((await remove(await agentOf(await createUser({ roles: ['Reception Handler'] })), 'y')).isError).toBeFalsy()
    // #1966: what the app deletes is kept, as deleted.
    expect(await sql`select row_id, retired_at is not null as deleted from reception.request`).toEqual([{ row_id: result.request.row_id, deleted: true }])
  })
})

describe('#1806 a Table\'s actions', () => {
  test('the list names row and Table actions, each as reading or writing', async ({ admin, createUser }) => {
    await tasks(admin)
    const listed = await (await agentOf(await createUser({ roles: [KEEPER] }))).ok<{ row_actions: { action: string; effect: string }[]; table_actions: { action: string; effect: string }[] }>('list_table_actions', { table: 'Parity Task' })
    expect(listed.row_actions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'retire', effect: 'write' }), expect.objectContaining({ action: 'capabilities', effect: 'read' })]))
    expect(listed.table_actions).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'summary', effect: 'read' }), expect.objectContaining({ action: 'bulk-edit', effect: 'write' })]))
  })

  test('an action that only reads takes its arguments and changes nothing', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    expect(await agent.ok('run_table_action', { table: 'Parity Task', id: one, action: 'capabilities' })).toMatchObject({ write: true, retire: false })
    expect(await agent.ok('run_table_action', { table: 'Parity Task', action: 'aggregate', args: { filters: [['points', '>', 3]] } })).toMatchObject({ count: 1 })
  })

  // #1966: retiring no longer needs a reason; the refusal the action still makes is for one too long.
  test('retiring with a reason too long, and an action that is not there, are refused, each in the API\'s words', async ({ admin, createUser }) => {
    const [one] = await tasks(admin, { can_delete: true })
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    const tooLong = await agent.call('run_table_action', { table: 'Parity Task', id: one, action: 'retire', args: { reason: 'x'.repeat(1001) } })
    expect(tooLong.isError).toBe(true)
    expect(words(tooLong)).toBe('ValidationError: A reason is at most 1000 characters\nretired_reason: Too long')
    expect(words(await agent.call('run_table_action', { table: 'Parity Task', id: one, action: 'vanish' }))).toMatch(/^NotFoundError: /)
    expect((await agent.ok<{ total: number }>('query_rows', { table: 'Parity Task' })).total).toBe(2)
  })

  test('a row already retired is refused a second retiring', async ({ admin, createUser }) => {
    const [one] = await tasks(admin, { can_delete: true })
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    const retire = () => agent.call('run_table_action', { table: 'Parity Task', id: one, action: 'retire', args: { reason: 'Done with' } })
    expect((await retire()).isError).toBeFalsy()
    expect((await retire()).isError).toBe(true)
  })
})

describe('#1806 what surrounds a row', () => {
  test('a comment that names a person as the tool says tells them; a bare @name tells nobody', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const meera = await createUser({ roles: [KEEPER], fullName: 'Meera Parity' })
    const agent = await agentOf(admin)
    expect((await agent.client.listTools()).tools.find((t) => t.name === 'comment_on_row')!.description).toContain('@[Full Name]')
    const told = async () => (await sql`select subject from notification_log where for_user = ${meera.user}`).length
    await agent.ok('comment_on_row', { table: 'Parity Task', id: one, text: '@Meera Parity please look' })
    expect(await told()).toBe(0)
    await agent.ok('comment_on_row', { table: 'Parity Task', id: one, text: '@[Meera Parity] please look' })
    expect(await told()).toBe(1)
  })

  test('a row the person cannot open answers nothing at all', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const result = await (await agentOf(await createUser())).call('get_row_context', { table: 'Parity Task', id: one })
    expect(result.isError).toBe(true)
    expect(words(result)).toMatch(/^PermissionError: /)
  })

  test('the newest changes are kept, and the total says how many there are', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    for (const points of [7, 8, 9]) {
      const { updated_at } = await agent.ok<Row>('get_row', { table: 'Parity Task', id: one })
      await agent.ok('update_row', { table: 'Parity Task', id: one, values: { points }, updated_at })
    }
    const around = await agent.ok<{ history: { data: { changed: unknown[][] } }[]; history_total: number }>('get_row_context', { table: 'Parity Task', id: one, limit: 1 })
    expect(around.history_total).toBe(3)
    expect(around.history.map((v) => v.data.changed)).toEqual([[['points', 8, 9]]])
  })

  test('a tag goes on and comes off, and following changes only the person\'s own notices', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    expect(await agent.ok('tag_row', { table: 'Parity Task', id: one, tag: 'urgent' })).toEqual({ tags: ['urgent'] })
    expect(await agent.ok('tag_row', { table: 'Parity Task', id: one, tag: 'urgent', remove: true })).toEqual({ tags: [] })
    // The row's history says an agent did both, not only whose token it was.
    const { history } = await agent.ok<{ history: { data: { tag?: { action: string }; agent?: object } }[] }>('get_row_context', { table: 'Parity Task', id: one })
    expect(history.filter((h) => h.data.tag).map((h) => [h.data.tag!.action, Boolean(h.data.agent)]).sort()).toEqual([['added', true], ['removed', true]])
    expect(await agent.ok('follow_row', { table: 'Parity Task', id: one, mode: 'Muted' })).toEqual({ follow: 'Muted' })
    expect((await agent.ok<{ follow: string }>('get_row_context', { table: 'Parity Task', id: one })).follow).toBe('Muted')
  })

  test('a share is given, changed and taken back, and a person is found by name first', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    const priya = await createUser({ fullName: 'Priya Parity', email: 'priya-parity@example.test' })
    const { people } = await agent.ok<{ people: { row_id: string; label: string }[] }>('find_people', { q: 'Priya Par' })
    expect(people).toEqual([expect.objectContaining({ row_id: priya.user })])
    const share = (may: string) => agent.call('share_row', { table: 'Parity Task', id: one, person: priya.user, may })
    const opens = () => priya.get(TASK.rowUrl(one!)).then(() => true, () => false)
    expect((await share('view')).structuredContent).toEqual({ shared: true, may: 'view', ends_on: null })
    expect(await opens()).toBe(true)
    expect((await share('edit')).structuredContent).toEqual({ shared: true, may: 'edit', ends_on: null })
    expect((await share('none')).structuredContent).toEqual({ shared: false })
    expect(await opens()).toBe(false)
    expect(words(await share('none'))).toBe('ValidationError: This row is not shared with them')
  })

  test('someone who may only read a row cannot share it: the API refuses, in its words', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    await grantRole(admin, { role: 'Parity Reader', table: 'Parity Task', can_read: true })
    const agent = await agentOf(await createUser({ roles: ['Parity Reader'] }))
    const priya = await createUser({ fullName: 'Priya Parity' })
    const result = await agent.call('share_row', { table: 'Parity Task', id: one, person: priya.user, may: 'edit' })
    expect(result.isError).toBe(true)
    expect(await sql`select row_id from share`).toEqual([])
  })
})

describe('#1806 a tool reaches only its own routes', () => {
  test('a name of ".." never walks to another route: nothing is sent, whatever the tool', async ({ admin, createUser }) => {
    await tasks(admin)
    const agent = await agentOf(admin)
    const [{ id: token }] = await sql`select id from access_token order by created_at desc limit 1`
    const attempts: [string, Record<string, unknown>][] = [
      ['tag_row', { table: '..', id: 'table_def', tag: 'Parity Task', remove: true }],
      ['tag_row', { table: '..', id: 'access_tokens', tag: token, remove: true }],
      ['run_app_action', { app: '..', action: 'logout', payload: {}, idempotency_key: 'walk' }],
      ['get_row_context', { table: '..', id: 'access_tokens' }],
      ['get_row', { table: '..', id: '../access_tokens' }],
      ['get_row', { table: 'Parity Task', id: '.' }],
    ]
    for (const [name, args] of attempts) {
      const result = await agent.call(name, args)
      expect(result.isError, name).toBe(true)
      expect(words(result), name).toBe('ValidationError: "." and ".." name nothing here')
    }
    expect(await sql`select name from table_def where name = 'Parity Task'`).toHaveLength(1)
    expect(await sql`select id from access_token where id = ${token as string} and revoked_at is null`).toHaveLength(1)
    await agent.ok('list_tables')
    void createUser
  })

  test('a Table named with an action after a colon is no Table: the withheld actions have no side door', async ({ admin }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(admin)
    for (const [action, values] of [['purge', { ids: [one], reason: 'Side door', confirm: true }], ['import', { rows: [{ title: 'three' }] }], ['import-revert', { run_id: 'x' }]] as const) {
      const result = await agent.call('create_row', { table: `Parity Task:${action}`, values })
      expect(words(result), action).toBe('ValidationError: A Table\'s name has no colon. Actions have their own tools: list_table_actions names them')
    }
    expect((await agent.ok<{ rows: Row[] }>('query_rows', { table: 'Parity Task', order_by: 'title asc' })).rows.map((r) => r.title)).toEqual(['one', 'two'])
  })

  test('importing and undoing an import keep to their own tools, with their checks', async ({ admin, createUser }) => {
    await tasks(admin)
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    const listed = await agent.ok<{ table_actions: { action: string }[] }>('list_table_actions', { table: 'Parity Task' })
    expect(listed.table_actions.map((a) => a.action)).not.toEqual(expect.arrayContaining(['import']))
    expect(listed.table_actions.map((a) => a.action)).not.toEqual(expect.arrayContaining(['import-revert']))
    expect(words(await agent.call('run_table_action', { table: 'Parity Task', action: 'import', args: { rows: [{ title: 'three' }] } })))
      .toBe('ValidationError: Use check_import and run_import for this: they check the file first')
    expect(words(await agent.call('run_table_action', { table: 'Parity Task', action: 'import-revert', args: {} })))
      .toBe('ValidationError: Use undo_import for this')
    expect((await agent.ok<{ total: number }>('query_rows', { table: 'Parity Task' })).total).toBe(2)
  })

  test('deleting rows for good with their history stays with the person, even for a System Manager\'s agent', async ({ admin }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(admin)
    const listed = await agent.ok<{ table_actions: { action: string }[] }>('list_table_actions', { table: 'Parity Task' })
    expect(listed.table_actions.map((a) => a.action)).toEqual(expect.arrayContaining(['purge_preview']))
    expect(listed.table_actions.map((a) => a.action)).not.toEqual(expect.arrayContaining(['purge']))
    expect(words(await agent.call('run_table_action', { table: 'Parity Task', action: 'purge', args: { ids: [one], links: 'clear', reason: 'tidy', confirm: true } })))
      .toBe('ValidationError: Deleting rows for good with their history is for your person to do on the screen. Use delete_row, which keeps the row so that it can come back')
    expect((await agent.ok<{ total: number }>('query_rows', { table: 'Parity Task' })).total).toBe(2)
  })

  test('changing a share without naming its end keeps the end it had, and says so', async ({ admin, createUser }) => {
    const [one] = await tasks(admin)
    const agent = await agentOf(await createUser({ roles: [KEEPER] }))
    const priya = await createUser({ fullName: 'Priya Parity' })
    const share = (args: Record<string, unknown>) => agent.ok('share_row', { table: 'Parity Task', id: one, person: priya.user, ...args })
    expect(await share({ may: 'view', ends_on: '2999-01-31' })).toEqual({ shared: true, may: 'view', ends_on: '2999-01-31' })
    expect(await share({ may: 'edit' })).toEqual({ shared: true, may: 'edit', ends_on: '2999-01-31' })
  })
})
