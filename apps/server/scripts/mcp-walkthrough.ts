// #1806: a walk through what an agent can do over /mcp, against a server running on this machine, with the MCP
// SDK's own client over real HTTP. It raises a request through the made-up app Reception, assigns it, corrects its
// wording, comments on it, retires it and brings it back, then tries the same as someone without the rights.
// It prints each step and exits 1 on the first one that goes other than it should.
//
//   FEATHERBASE_APP_PATHS='["<repo>/test-apps/reception"]' PORT=8731 DATABASE_URL=<a scratch database> pnpm --filter server start
//   pnpm --filter server exec tsx scripts/mcp-walkthrough.ts http://127.0.0.1:8731
//
// Only for a development server on this machine: it signs in as the local Administrator with the development
// default password (or ADMIN_PASSWORD), installs Reception and adds three made-up people.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'

const base = (process.argv[2] ?? 'http://127.0.0.1:8000').replace(/\/$/, '')
if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(base).hostname)) throw new Error('This walk-through runs only against a server on this machine')

type Json = Record<string, any>
type Result = { isError?: boolean; content: { text: string }[]; structuredContent?: Json }

let failed = false
function check(what: string, ok: boolean, detail = '') {
  console.log(`${ok ? '  ok  ' : ' FAIL '} ${what}${detail ? `  — ${detail}` : ''}`)
  if (!ok) failed = true
}

async function http(token: string, method: string, path: string, body?: Json): Promise<Json> {
  const res = await fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const json = (await res.json().catch(() => ({}))) as Json
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${json.error?.message ?? ''}`)
  return json
}

async function agent(token: string) {
  const client = new Client({ name: 'mcp-walkthrough', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }))
  const call = async (name: string, args: Json = {}) => (await client.callTool({ name, arguments: args })) as unknown as Result
  const said = (result: Result) => result.content.map((c) => c.text).join(' / ')
  const ok = async (name: string, args: Json = {}) => {
    const result = await call(name, args)
    if (result.isError) throw new Error(`${name} was refused: ${said(result)}`)
    return result.structuredContent as Json
  }
  return { client, call, ok, said }
}

const run = Date.now().toString(36)
let n = 0
const key = () => `walkthrough-${run}-${++n}`

async function main() {
  // Set-up, as the local Administrator: Reception installed, and three made-up people.
  const login = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usr: 'Administrator', pwd: process.env.ADMIN_PASSWORD ?? 'admin' }) })
  if (!login.ok) throw new Error(`Could not sign in as the local Administrator (${login.status})`)
  const admin = ((await login.json()) as { token: string }).token
  const versions = (await http(admin, 'GET', '/api/apps')).installed as { name: string }[]
  if (!versions.some((app) => app.name === 'reception')) await http(admin, 'POST', '/api/install_app', { name: 'reception' })
  const person = async (name: string, roles: string[]) => {
    const made = await http(admin, 'POST', '/api/table/Person', { email: `${name.toLowerCase()}-${run}@example.test`, full_name: `${name} ${run}`, enabled: true, roles: roles.map((role) => ({ role })) })
    return { id: String(made.row_id), token: String((await http(admin, 'POST', '/api/access_tokens', { label: `${name}'s agent`, owner: made.row_id })).token) }
  }
  // What a row's page asks of anyone who comments: the right to read and add comments.
  const COMMENTER = 'Walkthrough Commenter'
  const listed = async (table: string, filters: unknown[]) => (await http(admin, 'GET', `/api/table/${table}?${new URLSearchParams({ filters: JSON.stringify(filters) })}`)).data as unknown[]
  if (!(await listed('Role', [['row_id', '=', COMMENTER]])).length) await http(admin, 'POST', '/api/save_row', { table: 'Role', row: { row_id: COMMENTER } })
  for (const operation of ['read', 'create'])
    if (!(await listed('Permission', [['ref_table', '=', 'Comment'], ['role', '=', COMMENTER], ['operation', '=', operation]])).length)
      await http(admin, 'POST', '/api/save_row', { table: 'Permission', row: { ref_table: 'Comment', role: COMMENTER, operation, scope_mode: 'all', column_rule: 'basic' } })
  const hema = await person('Hema', ['Reception Handler', 'Walkthrough Commenter'])
  const ravi = await person('Ravi', [])
  const priya = await person('Priya', [])

  console.log('\nAs Hema, a Reception Handler, over MCP alone')
  const h = await agent(hema.token)
  const tools = (await h.client.listTools()).tools.map((t) => t.name)
  check('the tools are listed', tools.includes('run_app_action') && tools.includes('run_table_action'), `${tools.length} tools`)
  const reception = (await h.ok('list_app_actions', { app: 'reception' })).apps[0]
  check('Reception says what it offers', reception?.actions.some((a: Json) => a.name === 'edit' && a.input?.updated_at), reception?.actions.map((a: Json) => a.name).join(', '))
  let request = (await h.ok('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'Printer jamed', details: 'Second floor' }, idempotency_key: key() })).result.request
  check('a request is raised through Reception', request.title === 'Printer jamed', request.row_id)
  const plain = await h.call('update_row', { table: 'reception.request', id: request.row_id, values: { title: 'Printer jammed' }, updated_at: request.updated_at })
  check('a plain change to it is refused, and names Reception', plain.isError === true && /through Reception/.test(h.said(plain)), h.said(plain))
  request = (await h.ok('run_app_action', { app: 'reception', action: 'edit', payload: { request: request.row_id, title: 'Printer jammed', updated_at: request.updated_at }, idempotency_key: key() })).result.request
  check('its wording is corrected through Reception', request.title === 'Printer jammed')
  const found = (await h.ok('find_people', { q: `Priya ${run}` })).people
  check('a colleague is found by name', found.length === 1 && found[0].row_id === priya.id, found[0]?.label)
  request = (await h.ok('run_app_action', { app: 'reception', action: 'assign', payload: { request: request.row_id, person: priya.id, updated_at: request.updated_at }, idempotency_key: key() })).result.request
  check('it is assigned through Reception', request.assigned_to === priya.id)
  const once = key()
  const first = await h.ok('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'Sent twice' }, idempotency_key: once })
  const second = await h.ok('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'Sent twice' }, idempotency_key: once })
  check('a call sent twice with one key is done once', first.result.request.row_id === second.result.request.row_id)
  await h.ok('comment_on_row', { table: 'reception.request', id: request.row_id, text: 'Engineer booked for Friday' })
  await h.ok('tag_row', { table: 'reception.request', id: request.row_id, tag: 'hardware' })
  const retired = await h.call('run_table_action', { table: 'reception.request', id: request.row_id, action: 'retire', args: { reason: 'Raised by mistake' } })
  check('it is retired, with a reason', !retired.isError, h.said(retired).slice(0, 80))
  const inList = async () => (await h.ok('query_rows', { table: 'reception.request', filters: [['row_id', '=', request.row_id]] })).total
  check('a retired request leaves the list', (await inList()) === 0)
  await h.ok('run_table_action', { table: 'reception.request', id: request.row_id, action: 'reactivate' })
  check('it is brought back', (await inList()) === 1)
  const around = await h.ok('get_row_context', { table: 'reception.request', id: request.row_id })
  check('its comment and tag are read back', around.comments.some((c: Json) => /Engineer booked/.test(c.content)) && around.tags.includes('hardware'))
  const marks = around.history.map((v: Json) => v.data.agent?.token_label)
  check('every change in its history is Hema\'s, marked as made through her agent', around.history.length >= 5 && marks.every((label: string) => label === "Hema's agent") && around.history.every((v: Json) => v.created_by === hema.id),
    around.history.map((v: Json) => v.data.retirement?.action ?? (v.data.created ? 'created' : v.data.changed.map((c: unknown[]) => c[0]).join('+'))).join(', '))

  console.log('\nAs Ravi, who is no handler and may not see Hema\'s request')
  const r = await agent(ravi.token)
  const cannot = async (what: string, result: Promise<Result>, expected: RegExp) => {
    const answer = await result
    check(what, answer.isError === true && expected.test(r.said(answer)), r.said(answer))
  }
  await cannot('he cannot open it', r.call('get_row', { table: 'reception.request', id: request.row_id }), /PermissionError|NotFoundError/)
  await cannot('he cannot correct it through Reception', r.call('run_app_action', { app: 'reception', action: 'edit', payload: { request: request.row_id, title: 'Mine now', updated_at: request.updated_at }, idempotency_key: key() }), /PermissionError|NotFoundError/)
  await cannot('he cannot retire it', r.call('run_table_action', { table: 'reception.request', id: request.row_id, action: 'retire', args: { reason: 'Not mine' } }), /PermissionError|NotFoundError/)
  await cannot('he cannot comment on it', r.call('comment_on_row', { table: 'reception.request', id: request.row_id, text: 'Hello' }), /PermissionError|NotFoundError/)
  await cannot('he cannot read what surrounds it', r.call('get_row_context', { table: 'reception.request', id: request.row_id }), /PermissionError|NotFoundError/)
  const own = (await r.ok('run_app_action', { app: 'reception', action: 'raise', payload: { title: 'Badge lost' }, idempotency_key: key() })).result.request
  check('he raises a request of his own', own.title === 'Badge lost')
  await cannot('he cannot assign even his own: Reception says why', r.call('run_app_action', { app: 'reception', action: 'assign', payload: { request: own.row_id, person: priya.id, updated_at: own.updated_at }, idempotency_key: key() }), /Only a Reception Handler assigns a request/)
  await cannot('he cannot retire his own: he may not delete requests', r.call('run_table_action', { table: 'reception.request', id: own.row_id, action: 'retire', args: { reason: 'Found it' } }), /PermissionError/)
  const open = (await r.ok('run_app_read', { app: 'reception', read: 'open_requests', payload: {} })).result.requests.map((q: Json) => q.title)
  check('Reception\'s own list shows him only his request', open.length === 1 && open[0] === 'Badge lost', open.join(', '))
  const stored = await http(admin, 'GET', `/api/table/reception.request/${request.row_id}`)
  check('Hema\'s request is as she left it', stored.title === 'Printer jammed' && stored.assigned_to === priya.id)

  console.log(failed ? '\nSomething went other than it should.' : '\nEverything went as it should.')
  process.exit(failed ? 1 : 0)
}

main().catch((error) => { console.error(error); process.exit(1) })
