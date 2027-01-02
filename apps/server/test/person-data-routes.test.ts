// #1771: anyone signed in finds a person by name, and learns who they are in one line (their code, job and
// store, #1810) and their email address: nothing else, by no route, and the line only where a person is named.
// Every route the server has is asked about a person, by someone whose one role reads Tasks and nothing of Person. The
// list comes from the server itself, so a new route is asked too; one that doesn't understand the
// questions fails the test until it is asked properly. Made-up people throughout.
import { afterEach, describe, expect } from 'vitest'
import { rm } from 'node:fs/promises'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { connectAgent, issueToken } from './agent-driver'
import { describingApp, said } from './describing-app'
import { grantRole, makePerson, makeTable } from './fixtures'
import { PAGE_FRAME } from 'shared'
import { app } from '../src/index'
import { listActions } from '../src/actions'
import { sql } from '../src/db'

const TASK = 'Pr Task'
const NAME = 'Priya Hidden', EMAIL = 'priya-found@example.test'
/** What Priya's record holds besides her name and email address, each value found nowhere else. */
const HIDDEN = {
  username: 'prhandle77', language: 'pr-lang', theme: 'pr-theme', user_image: '/files/pr-face.png'
}
/** Someone with a username and no name, found by their email address: a record that names them must not say it. */
const NAMELESS = 'prnameless9'
const SECRETS = [NAMELESS, ...Object.values(HIDDEN), '9000011122', 'Pr Secret Role']
/** Her line: told to everyone signed in, by the routes that say who a person is and no others. */
const LINE = ['PRC-7788', 'Pr Cashier', 'Pr Lakeside']
const SAYS_LINE = ['GET /api/activity/:table/:name', 'GET /api/assignments/:table/:name', 'GET /api/conversation/:table/:name/people', 'GET /api/people/pick',
  'POST /api/people/labels', 'POST /api/row_people']

/** Where a person's email address, or their name with nothing asked about a record that names them, is meant to show. */
const SAYS_EMAIL = ['GET /api/people/pick', 'GET /api/conversation/:table/:name/people']

/** Left out: they answer nobody's question about a person, and would end or change the asker's own sign-in. */
const OWN_SIGN_IN = /^(?:\/api\/(?:login|signup|accounts|logout|first_sign_in|reset_password|password_invite|oauth|set_password|handoff|agent-auth|me)\b|\/deliver|\/api\/view_as|\/mcp$|\/\.well-known|\/featherbase\/modules|\/preview|\/\*$)/

/** Routes that neither answer nor refuse the questions asked below: they write, serve files, or need something of their
 *  own that a person's record isn't part of. An app's own reads and actions are its code: what they may learn of people
 *  is `ctx.people` (people-directory.test.ts). A new route that isn't understood here fails the test: ask it properly,
 *  or add it here on purpose. */
const UNASKED = [
  'GET /api/app_bar/:app', 'GET /api/identifiers', 'GET /api/pages/:name', 'GET /api/signed_url',
  'GET /files/:stored', 'GET /privacy', 'GET /privacy/', 'GET /private/files/:stored', 'POST /api/access_request',
  'POST /api/access_request/:id/:decision', 'POST /api/access_tokens', 'POST /api/app_actions/:app/:action', 'POST /api/app_reads/:app/:read',
  'POST /api/conversation/:table/:name/follow', 'POST /api/load_dataset', 'POST /api/events', 'POST /api/app_views',
  'POST /api/glossary/take_app_wording', 'POST /api/my_details/corrections', 'POST /api/page_crash', 'POST /api/pages/:name/problem', 'POST /api/pin_chart_to_dashboard',
  'POST /api/questions/:id/pass_on', 'POST /api/request_trail', 'POST /api/reset_password_request', 'POST /api/run_script_report',
  'POST /api/saved_views', 'POST /api/saved_views/:name/share', 'POST /api/server_script/:method', 'POST /api/set_language', 'POST /api/set_theme',
  'POST /api/shares', 'POST /api/stars/move', 'POST /api/table/:table/:name', 'POST /api/tags', 'POST /api/upload_file',
  'GET /api/table/:table:motherduck_databases', 'GET /api/table/:table:row_sources',
  'GET /api/table/:table/:name:introspect', 'GET /api/table/:table/:name:tables', 'GET /api/table/:table/:name:preview',
  'GET /api/table/:table/:name:copy_check_key',
]

/** The platform's own page, the same for whoever asks and for someone not signed in; the walk checks that it is. Its answer
 *  depends on whether the platform's modules are built, so it is in neither list above. */
const SAME_FOR_ALL = [PAGE_FRAME]

const directories: string[] = []
afterEach(async () => {
  said().answer = undefined
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

interface World { priya: string; other: string; task: string; own: string; asha: TestClient }
async function world(admin: TestClient, createUser: CreateUserFn): Promise<World> {
  await makeTable(admin, { name: TASK, title_column: 'title', columns: ['title', { column_name: 'lead', column_type: 'Reference', reference_table: 'Person' }] })
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: TASK, property: 'enable_assignments', value: 'true' } })
  await grantRole(admin, { role: 'Pr Worker', table: [TASK, 'Comment', 'ToDo'], can_read: true, can_create: true, can_write: true })
  await grantRole(admin, { role: 'Pr Secret Role', table: [] })
  const priya = (await createUser({ email: EMAIL, fullName: NAME, roles: ['Pr Worker', 'Pr Secret Role'] })).user!
  await sql`update person set ${sql(HIDDEN)} where row_id = ${priya}`
  const other = await makePerson({ full_name: 'Ravi Other', email: 'ravi-other@example.test' })
  await sql`insert into identifier_system (row_id, label, kind, sensitivity, match, enabled) values ('pr-code', 'Made-up code', 'employee-record', 'Normal', 'Off', true)`
  for (const [id, system, value] of [['pid_prcodeaaaaaaaaaaaaaa', 'pr-code', 'PRC-7788'], ['pid_prphoneaaaaaaaaaaaaa', 'phone', '9000011122']])
    await sql`insert into person_identifier (id, person_id, system, value, one_holder, source, recorded_by, valid)
      values (${id!}, ${priya}, ${system!}, ${value!}, true, 'test', 'test', daterange('2026-01-01', null))`
  // An app that says what she does, and where.
  await makeTable(admin, { name: 'Pr Store', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: 'Pr Store', row: { row_id: 'pr-lk', title: 'Pr Lakeside' } })
  directories.push(await describingApp(admin))
  said().answer = (persons) => persons.map((person) => person !== priya ? { person, status: 'none' } : { person, status: 'current', code: 'PRC-7788',
    jobs: [{ job: 'Pr Cashier', site: { table: 'Pr Store', id: 'pr-lk', name: 'the app says' } }] })
  const task = (await admin.post<{ row_id: string }>('/api/save_row', { table: TASK, row: { title: 'Count shelf 4', lead: priya } })).row_id
  await admin.post('/api/save_row', { table: 'Comment', row: { ref_table: TASK, ref_name: task, content: `For @[${NAME}]` } })
  await admin.post('/api/assign', { table: TASK, row_id: task, assign_to: priya })
  const asha = await createUser({ email: 'asha-pr@example.test', fullName: 'Asha Rao', roles: ['Pr Worker'] })
  // Asha names someone who has no name in every way she can.
  const nameless = await makePerson({ email: 'pr-nameless@example.test', username: NAMELESS })
  const own = await asha.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: TASK, row: { title: 'Count shelf 5', lead: priya } })
  await asha.post('/api/shares', { table: TASK, row_id: own.row_id, person: nameless, may: 'view' })
  await sql`insert into has_role (row_id, parent, parenttype, parentfield, role) values ('pr-nameless-role', ${nameless}, 'Person', 'roles', 'Pr Worker')`
  await asha.post('/api/save_row', { table: TASK, row: { row_id: own.row_id, updated_at: own.updated_at, lead: nameless } })
  await asha.post('/api/assign', { table: TASK, row_id: own.row_id, assign_to: nameless })
  await asha.post('/api/save_row', { table: 'Comment', row: { ref_table: TASK, ref_name: own.row_id, content: 'Done?', kind: 'Question', asked_of: nameless } })
  expect((await asha.fetch(`/api/table/Person/${priya}`)).status).toBe(403)
  return { priya, other, task, own: own.row_id, asha }
}

const encode = encodeURIComponent
/** The addresses a route is asked at: about Priya herself, and about the Task that names her. */
function addresses(path: string, w: World): string[] {
  const at = (table: string, row: string) => path.replace(/:(\w+)(?:\{[^}]*\})?/g, (_, name: string) =>
    encode(name === 'table' || (name === 'name' && !path.includes(':table')) ? table : ['app'].includes(name) ? 'barproof' : row))
  return [...new Set([at('Person', w.priya), at(TASK, w.task), at(TASK, w.own), at(TASK, w.priya)])]
}
/** What a list is asked: plainly, for a column by name, sorted and narrowed by what Priya's record hides. */
const asks = (w: World) => {
  const query = (ask: Record<string, unknown>) => `?${new URLSearchParams(Object.entries(ask).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))}`
  const about = { table: 'Person', name: w.priya, row_id: w.priya, id: w.priya, person: w.priya, run_id: w.priya }
  return ['', query({ ...about, q: 'Priya', query: 'Priya', search: 'Priya' }), query({ q: HIDDEN.username, query: HIDDEN.username, value: '9000011122' }),
    query({ fields: ['row_id', 'full_name', 'email', 'username'], order_by: 'username asc', filters: [['username', '=', HIDDEN.username]] }),
    query({ ...about, table: TASK, fields: ['*'], for: 'mention', q: 'pri' }),
    query({ of: { table: TASK, group_by: 'lead', filters: [] } }), query({ of: { table: 'Person', group_by: 'username', filters: [] } })]
}
const bodies = (w: World) => [
  { table: 'Person', row_id: w.priya, name: w.priya, id: w.priya, ids: [w.priya], people: [w.priya], persons: [w.priya], person: w.priya, rows: [w.priya],
    columns: ['username'], q: 'Priya', filters: [['username', '=', HIDDEN.username]], payload: { ids: [w.priya] } },
  { table: TASK, row_id: w.task, rows: [w.task, w.own], columns: ['lead'], ids: [w.priya], refs: [{ table: 'Person', row_id: w.priya }],
    titles: [{ table: 'Person', row_id: w.priya }], group_by: 'lead', column: 'lead', filters: [] },
  { rows: [{ table: TASK, row_id: w.own }, { table: 'Person', row_id: w.priya }] },
  { columns: ['lead', 'title'], file: { name: 'Priya.csv', sheets: [{ name: 'Sheet1', fingerprint: w.priya }] } },
  { columns: ['lead', 'title'], rows: [{ lead: w.priya }], run_ids: ['pr-import'], within_ms: 2000 },
  { table: TASK, row_id: w.own, person: w.priya, assign_to: w.priya, may: 'view', row: { title: 'Count shelf 6', lead: w.priya } },
]

test('no route tells someone who may not read people more than who they are in one line and an email address', async ({ admin, createUser }) => {
  const w = await world(admin, createUser)
  const routes = [...new Set(app.routes.filter((r) => ['GET', 'POST'].includes(r.method) && !OWN_SIGN_IN.test(r.path) && !SAME_FOR_ALL.includes(r.path)).map((r) => `${r.method} ${r.path}`))].sort()
  // A Table's and a row's own reads hang on a colon: `:meta`, `:count`, `:export`, and whatever is registered next.
  const { collection, row } = suffixes()
  // The import's question is a POST for its size alone, so it is asked here by name.
  const reads = ['POST /api/table/:table:import-before', ...collection.map((s) => `GET /api/table/:table:${s}`), ...row.map((s) => `GET /api/table/:table/:name:${s}`)]
  expect(routes.length).toBeGreaterThan(120)
  expect(reads.length).toBeGreaterThan(5)

  const told = new Map<string, Set<string>>(), lines = new Map<string, Set<string>>()
  const learn = async (route: string, res: Response) => {
    const words = await res.text()
    for (const word of LINE) if (words.includes(word)) lines.set(route, (lines.get(route) ?? new Set()).add(word))
    for (const secret of SECRETS) if (words.includes(secret)) told.set(route, (told.get(route) ?? new Set()).add(secret))
    if (words.includes(EMAIL) && !SAYS_EMAIL.includes(route)) told.set(route, (told.get(route) ?? new Set()).add(EMAIL))
  }
  let answered = 0, refused = 0
  const silent: string[] = []
  for (const route of [...routes, ...reads]) {
    const [method, path] = route.split(' ') as [string, string]
    // `:table:meta` is a parameter and a suffix, not two parameters.
    const [, bare, suffix = ''] = /^(.*?\/:\w+?)(:[a-z_-]+)?$/.exec(path) ?? [null, path]
    const before = answered + refused
    for (const address of addresses(bare!, w))
      for (const ask of method === 'GET' ? asks(w) : bodies(w)) {
        const res = await w.asha.fetch(`${address}${suffix}${method === 'GET' ? ask : ''}`, method === 'GET' ? {} : { method, body: JSON.stringify(ask) })
        if (res.ok) answered += 1
        if (res.status === 403) refused += 1
        await learn(route, res)
      }
    if (answered + refused === before) silent.push(route)
  }
  // Every route answered or refused her, but for the ones known not to understand these questions.
  expect(silent.filter((route) => !UNASKED.includes(route)), 'These routes neither answered nor refused (403) what this walk asks. Does the route say anything about a person? '
    + 'If it can, give `asks` or `bodies` what it needs to answer. If it cannot, add it to UNASKED; if it is the same page for everybody, to SAME_FOR_ALL.').toEqual([])
  expect(UNASKED.filter((route) => !silent.includes(route)), 'These routes are asked now: take them out of UNASKED.').toEqual([])
  for (const path of SAME_FOR_ALL) {
    const [hers, anyones] = await Promise.all([w.asha.fetch(path), app.request(path)])
    expect([hers.status, await hers.text()], path).toEqual([anyones.status, await anyones.text()])
  }
  // The walk really did ask: this many answers came back.
  expect(answered).toBeGreaterThan(100)
  expect(Object.fromEntries([...told].map(([route, what]) => [route, [...what]]))).toEqual({})
  expect([...lines.keys()].sort()).toEqual(SAYS_LINE)
  for (const [route, words] of lines) expect([...words].sort(), route).toEqual([...LINE].sort())
  // And she can still ask at the end of it.
  expect(await w.asha.get('/api/people/pick?q=priya')).toEqual({ people: [{ row_id: w.priya, label: `${NAME} · PRC-7788 · Pr Cashier at Pr Lakeside` }] })
}, 300_000)

/** The reads a colon adds to a Table's and a row's address. */
function suffixes(): { collection: string[]; row: string[] } {
  const known = listActions()
  const read = (actions: { action: string; effect: string }[]) => actions.filter((a) => a.effect === 'read').map((a) => a.action)
  return { collection: [...new Set(['meta', 'count', 'actions', ...read(known.collection)])], row: read(known.row) }
}

describe('nothing about a person can be worked out from what a route filters or sorts by', () => {
  test('a person search takes no filter, order or column', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    await sql`update person set full_name = 'Priya Other' where row_id = ${w.other}`
    const people = async (ask: string) => (await w.asha.get<{ people: unknown[] }>(`/api/people/pick?q=priya${ask}`)).people
    const plain = await people('')
    expect(plain).toHaveLength(2)
    for (const ask of ['&filters=[["username","=","prhandle77"]]', '&order_by=username desc', '&fields=["username"]', '&username=prhandle77', '&with_retired=true'])
      expect(await people(ask), ask).toEqual(plain)
  })

  test('a Task cannot be found by what is hidden of the person it names', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const ask = (filters: unknown, more = '') => w.asha.fetch(`/api/table/${encode(TASK)}?filters=${encode(JSON.stringify(filters))}${more}`)
    // By the person themself, yes: she is a column of the Task.
    expect(((await (await ask([['lead', '=', w.priya]])).json()) as { data: unknown[] }).data).toHaveLength(1)
    const answers = async (value: string) => {
      const said: string[] = []
      for (const filters of [[['lead', 'related', { table: 'Person', filters: [['username', '=', value]] }]], [['lead.username', '=', value]],
        [['lead', 'not related', { table: 'Person', filters: [['username', '=', value]] }]]]) {
        const res = await ask(filters)
        said.push(`${res.status} ${await res.text()}`)
      }
      return said
    }
    const right = await answers(HIDDEN.username), wrong = await answers('nobodyhere')
    expect(right.map((a) => a.replaceAll(HIDDEN.username, '…'))).toEqual(wrong.map((a) => a.replaceAll('nobodyhere', '…')))
    for (const answer of right) expect(answer).not.toContain('Count shelf 4')
    expect((await ask([], `&order_by=${encode('lead.username asc')}`)).ok).toBe(false)
  })

  test("a connected assistant acting for them is refused people's records", async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const agent = await connectAgent(await issueToken(w.asha))
    const { tools } = await agent.client.listTools()
    const words: string[] = []
    for (const { name, annotations } of tools) {
      if (annotations?.readOnlyHint !== true) continue
      for (const table of ['Person', TASK])
        words.push(JSON.stringify(await agent.client.callTool({ name, arguments: { table, row_id: w.priya, name: w.priya,
          ...(name === 'query_rows' && table === 'Person' ? { filters: [['username', '=', HIDDEN.username]] } : {}) } }).catch(String)))
    }
    expect(words.length).toBeGreaterThan(6)
    for (const secret of [...SECRETS, ...LINE, EMAIL]) expect(words.join('\n').replaceAll(`"${HIDDEN.username}"`, ''), secret).not.toContain(secret)
  })
})
