// Made-up data for trying Tickets on a laptop: `pnpm dev made_up_client/tickets-only --made-up-data` runs it. Every name is
// invented. It refuses anything but a local development database, and adds nothing twice.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync(new URL('../featherbase.json', import.meta.url), 'utf8')) as { version: string }
const origin = new URL(process.env.FEATHERBASE_API_URL ?? 'http://127.0.0.1:8000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), 'Made-up data goes to a local server only')
type Row = Record<string, unknown> & { row_id: string; updated_at: string }
let token = ''
async function api<T = Row>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(new URL(path, origin), { method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': `tickets@${process.env.TICKETS_VERSION ?? version}`, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Error(`${path}: ${response.status} ${result.error?.message ?? 'Request failed'}`)
  return result as T
}
const list = async (table: string, filters: unknown[], fields: string[]) =>
  (await api<{ data: Row[] }>(`/api/table/${encodeURIComponent(table)}?${new URLSearchParams({ filters: JSON.stringify(filters), fields: JSON.stringify(['row_id', ...fields]), limit_page_length: '500' })}`)).data
const act = async (name: string, payload: Record<string, unknown>) =>
  (await api<{ result: { ticket: Row } }>(`/api/app_actions/tickets/${name}`, { idempotencyKey: crypto.randomUUID(), payload })).result.ticket

const ping = await api<{ environment?: string; database_server_local?: boolean }>('/api/ping')
assert(ping.environment === 'development' && ping.database_server_local === true, 'Made-up data refuses a non-local database or another environment')
const signIn = async (usr: string, pwd: string) => { token = (await api<{ token: string }>('/api/login', { usr, pwd })).token; return token }
const admin = await signIn('Administrator', process.env.ADMIN_PASSWORD ?? 'admin')
const me = (await api('/api/whoami')).row_id
const PASSWORD = ['Tickets', 'Demo', '810!'].join('-')
const people: Record<string, string> = { Me: me }
for (const full_name of ['Arjun Rao', 'Meera Nair', 'Kavya Iyer', 'Rohan Das', 'Farah Ali']) {
  const name = full_name.split(' ')[0]!, email = `${name.toLowerCase()}@tickets.example.test`
  const [found] = await list('Person', [['email', '=', email]], [])
  const person = found ?? await api('/api/save_row', { table: 'Person', row: { email, full_name, enabled: true } })
  if (!found) await api('/api/set_password', { user: person.row_id, password: PASSWORD })
  people[name] = person.row_id
}
if (!(await list('Metadata Override', [['table_name', '=', 'tickets.ticket'], ['property', '=', 'enable_discussion']], [])).length)
  await api('/api/save_row', { table: 'Metadata Override', row: { table_name: 'tickets.ticket', property: 'enable_discussion', value: 'true' } })

// Support is Me and Meera; the rest raise tickets and are given some.
const settings = await list('App Setting', [['app', '=', 'tickets']], ['setting'])
for (const [setting, value] of Object.entries({ support_users: [me, people.Meera], assignees: [people.Arjun, people.Rohan], verification_admins: [me], fulfillment_admins: [me], approval_routes: { South: [me] }, restricted_resources: [] }))
  if (!process.env.NO_SETTINGS && !settings.some((s) => s.setting === setting)) await api('/api/save_row', { table: 'App Setting', row: { row_id: `tickets.${setting}`, app: 'tickets', setting, value: JSON.stringify(value) } })

const meera = await api<Row & { roles: { role: string }[] }>(`/api/table/Person/${people.Meera}`), roles = meera.roles.map(({ role }) => ({ role }))
if (!roles.some((r) => r.role === 'Tickets Support')) await api('/api/save_row', { table: 'Person', row: { row_id: people.Meera, updated_at: meera.updated_at, roles: [...roles, { role: 'Tickets Support' }] } })

if ((await list('tickets.ticket', [], [])).length) console.log('Tickets already has made-up data; nothing added.')
else {
  const TICKETS: [string, string, string, string | null, string, Record<string, string>?][] = [
    ['Stock count is blank for two items', 'freshness', 'Rohan', 'Me', 'Resolved'],
    ['Change my login email', 'generic', 'Kavya', null, 'Cancelled'],
    ['Weekly report arrives twice', 'report', 'Farah', 'Arjun', 'Resolved'],
    ['Return dates look one day early', 'quality', 'Rohan', null, 'New'],
    ['Which report should we use for footfall?', 'generic', 'Farah', null, 'New'],
    ['Sales by hour for the new store', 'report', 'Farah', 'Arjun', 'In progress'],
    ['Add the supplier\'s phone number to the order page', 'generic', 'Kavya', 'Rohan', 'In progress'],
    ['Nightly load failed at the returns step', 'pipeline', 'Meera', 'Me', 'In progress'],
    ['Access to the purchase reports for a new buyer', 'access', 'Farah', 'Me', 'New', { email: 'farah@example.test', resource: 'Purchase reports', scope: 'Read only' }],
    ['Export the stock list to Excel every Friday', 'report', 'Kavya', null, 'New'],
    ['Reorder report shows last month\'s prices', 'quality', 'Rohan', null, 'New', { source: 'Reorder report', expected: 'Prices from 1 December', actual: 'Prices from November' }],
    ['Yesterday\'s sales are missing for the Lakeside store', 'freshness', 'Kavya', 'Arjun', 'In progress', { source: 'Daily sales', store: 'Lakeside', period: '22-Dec-2026' }],
  ]
  for (const [title, kind, by, to, state, details = {}] of TICKETS) {
    await signIn(`${by.toLowerCase()}@tickets.example.test`, PASSWORD)
    let ticket = await act('create', { title, kind, details, original: `${title}. I noticed it this morning, and we need it before the Monday review.` })
    token = admin
    const step = async (name: string, more: Record<string, unknown>) => { ticket = await act(name, { row_id: ticket.row_id, updated_at: ticket.updated_at, ...more }) }
    if (process.env.NO_SETTINGS) continue
    if (to) await step('edit', { assigned_to: people[to] })
    if (state === 'In progress') await step('start', {})
    if (state === 'Resolved') await step('resolve', { reason: 'Fixed and checked with the store', reference: 'Checked on the report' })
    if (state === 'Cancelled') await step('cancel', { reason: 'Raised by accident' })
  }
  console.log(`Tickets: ${TICKETS.length} made-up tickets.`)
}
