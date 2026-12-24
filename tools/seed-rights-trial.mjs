// Made-up people and records for trying one way to give access (#1772), on a local site only:
//   pnpm dev made_up_client/rights-trial --made-up-data
// Seven made-up people. Two made-up apps: Claims (three jobs, and three levels made of them) and Lending Shelf
// (declares nothing, so it has the one level). And the Admin, which is an app with two jobs. Access is given to a
// person, or to a role. Run again, it changes nothing that is already there.
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const origin = new URL(process.env.FEATHERBASE_API_URL ?? 'http://127.0.0.1:8000')
assert(['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname), 'Made-up data is for a local site only')
// Development only, like the local Administrator's: these people exist on no other site.
const PASSWORD = ['Rights', 'Trial', '1772!'].join('-')
const PEOPLE = [
  { key: 'asha', full_name: 'Asha Menon', claims: 'claimant', lending: true },
  // Bram is given nothing himself: he holds the role Store Team, and the role has Claims.
  { key: 'bram', full_name: 'Bram Thomas', role: 'Store Team' },
  { key: 'chitra', full_name: 'Chitra Rao', claims: 'approver' },
  { key: 'dev', full_name: 'Dev Kapoor', claims: 'manager', lending: true },
  // One job in the Admin, and nothing else.
  { key: 'esha', full_name: 'Esha Nair', admin: 'link_motherduck_accounts' },
  // Farid holds the role Data Team, and the role has the other Admin job.
  { key: 'farid', full_name: 'Farid Khan', role: 'Data Team' },
  { key: 'gita', full_name: 'Gita Bose' },
]

let token
async function api(path, body) {
  const response = await fetch(new URL(path, origin), {
    method: body === undefined ? 'GET' : 'POST', redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': 'claims@1.0.0,lending@1.0.0', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  const result = await response.json()
  if (!response.ok) throw Error(`${path}: ${response.status} ${result.error?.message ?? 'Request failed'}`)
  return result
}
const signIn = async (usr, pwd) => { token = undefined; token = (await api('/api/login', { usr, pwd })).token }
const first = async (table, filters) => (await api(`/api/table/${encodeURIComponent(table)}?${new URLSearchParams({ filters: JSON.stringify(filters), fields: JSON.stringify(['row_id']) })}`)).data[0]
const act = (action, row) => api(`/api/app_actions/claims/${action}`, { idempotencyKey: `rights-trial-${action}-${row}`, payload: { row } })

const ping = await api('/api/ping')
assert(ping.environment === 'development' && ping.database_server_local === true, 'Made-up data refuses anything but a local development site')
await signIn('Administrator', 'admin')
const admin = token

for (const role of ['Store Team', 'Data Team'])
  if (!(await first('Role', [['row_id', '=', role]]))) await api('/api/save_row', { table: 'Role', row: { row_id: role } })
for (const person of PEOPLE) {
  person.email = `${person.key}@rights-trial.example.test`
  const existing = await first('Person', [['email', '=', person.email]])
  person.row_id = existing?.row_id ?? (await api('/api/save_row', { table: 'Person', row: { email: person.email, full_name: person.full_name, enabled: true, ...(person.role && { roles: [{ role: person.role }] }) } })).row_id
  if (!existing) await api('/api/set_password', { user: person.row_id, password: PASSWORD })
  if (person.claims) await api('/api/app_rights/give', { person: person.row_id, app: 'claims', level: person.claims })
  if (person.lending) await api('/api/app_rights/give', { person: person.row_id, app: 'lending' })
  if (person.admin) await api('/api/app_rights/allow', { person: person.row_id, app: 'admin', duty: person.admin, reason: 'Links the warehouse accounts each month' })
}
const who = Object.fromEntries(PEOPLE.map((person) => [person.key, person]))
// Access given to a role: everyone who holds it has it.
await api('/api/app_rights/give', { role: 'Store Team', app: 'claims', level: 'claimant' })
await api('/api/app_rights/allow', { role: 'Data Team', app: 'admin', duty: 'watch_health_and_jobs' })
// A level plus one more job, so "why can she do this?" has something to show: Chitra pays while the manager is away.
await api('/api/app_rights/allow', { person: who.chitra.row_id, app: 'claims', duty: 'pay_claims', reason: 'Covers payments while Dev is on leave', ends_on: '2027-01-31' })

// MotherDuck accounts and one failed job are written by the platform alone, so no request can make them. This
// script puts made-up ones straight into the local database it was started for.
const databaseUrl = new URL(process.env.DATABASE_URL ?? '')
assert(['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname), 'Made-up data is for a local database only')
const postgres = (await import(createRequire(join(process.cwd(), 'package.json')).resolve('postgres'))).default
const sql = postgres(databaseUrl.href, { max: 1, onnotice: () => {} })
try {
  for (const [username, full_name, person, service_account] of [
    ['esha.nair', 'Esha N', null, false], ['farid_k', 'Farid K', null, false], ['gita', 'G Bose', null, false],
    ['asha.menon', 'Asha Menon', who.asha.row_id, false], ['loader_bot', null, null, true]])
    await sql`insert into featherbase.motherduck_account ${sql({ row_id: `made-up-${username}`, username, full_name, person, service_account,
      email: service_account ? null : `${username}@warehouse.example.test`, account_status: 'Active' })} on conflict (row_id) do nothing`
  await sql`insert into featherbase.background_job ${sql({ row_id: 'made-up-failed-health-check', created_by: 'Administrator', updated_by: 'Administrator',
    method: 'check_instance_health', job_status: 'failed', attempts: 3, max_attempts: 3, payload: sql.json({}), error: 'Made-up failure, so Run Again has something to run' })}
    on conflict (row_id) do nothing`
} finally { await sql.end() }

for (const category_name of ['Travel', 'Meals', 'Training'])
  if (!(await first('claims.category', [['row_id', '=', category_name]]))) await api('/api/save_row', { table: 'claims.category', row: { row_id: category_name, category_name } })
for (const [item_name, kind] of [['Meeting room projector', 'Projector'], ['Field camera', 'Camera'], ['Cordless drill', 'Tool']])
  if (!(await first('lending.item', [['item_name', '=', item_name]]))) await api('/api/save_row', { table: 'lending.item', row: { item_name, kind } })

if (!(await first('claims.claim', []))) {
  const claim = async (key, title, amount, category, steps = []) => {
    await signIn(who[key].email, PASSWORD)
    const saved = await api('/api/save_row', { table: 'claims.claim', row: { title, amount, category } })
    for (const [actor, action] of steps) {
      if (actor === 'admin') token = admin
      else await signIn(who[actor].email, PASSWORD)
      await act(action, saved.row_id)
    }
  }
  await claim('asha', 'Train to Pune', 1840, 'Travel')
  await claim('asha', 'Client lunch', 2350, 'Meals', [['asha', 'submit']])
  await claim('bram', 'Taxi to the airport', 960, 'Travel', [['bram', 'submit']])
  await claim('bram', 'Design course', 12500, 'Training', [['bram', 'submit'], ['chitra', 'approve']])
  await claim('chitra', 'Conference fee', 8000, 'Training', [['chitra', 'submit']])
}

console.log(`
Made-up people, each signing in with their email and the password in tools/seed-rights-trial.mjs (development only):
  asha@rights-trial.example.test    Claims: Claimant, and Lending Shelf
  bram@rights-trial.example.test    Claims: Claimant, through the role Store Team
  chitra@rights-trial.example.test  Claims: Approver, and one more job, Pay Claims, until 31-Jan-2027
  dev@rights-trial.example.test     Claims: Manager, and Lending Shelf
  esha@rights-trial.example.test    Admin: the job Link MotherDuck Accounts, and nothing else
  farid@rights-trial.example.test   Admin: the job Watch Health And Jobs, through the role Data Team
  gita@rights-trial.example.test    nothing
Administrator gives and changes access at /featherbase/admin/access
`)
