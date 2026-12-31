// #1046: an app may add its own check to who opens it (`access.gate`, one of
// its reads, failing closed) and name its own roles as approvers, who are
// mailed about people waiting and may list them. Fixture: a copy of
// test-apps/fixtures/bar-proof with an `access` block and a few more reads.
import { afterEach, describe, expect } from 'vitest'
import { resolve } from 'node:path'
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { committedTest } from './pg-test-shared'
import { appCatalog, discoverPackages } from '../src/runtime-packages'
import { _setAlertSender, countWaitingForAccess, requestAccess } from '../src/waiting-for-access'
import { sql } from '../src/db'
import { expectStatus, makePerson } from './fixtures'

const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')

const directories: string[] = []
afterEach(async () => {
  _setAlertSender(null)
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

const tableRead = { policy: { kind: 'table' }, authorization: { kind: 'generic' } }

/** bar-proof, given `access` and the reads `yes`, `no_note`, `approver` and `waiting_list`. */
async function gated(access: Record<string, unknown>, roles: string[] | null = ['Bar Reader']) {
  const directory = await mkdtemp(resolve('test/.b5-1046-gate-'))
  directories.push(directory)
  await cp(BAR_PROOF, directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  if (roles) manifest.roles = roles
  else delete manifest.roles
  manifest.reads.operations = { ...manifest.reads.operations, yes: tableRead, no_note: tableRead, waiting_list: tableRead, approver: tableRead,
    roles_of: tableRead, roles_of_many: tableRead, names_of: tableRead, role_names: tableRead, own_notes: tableRead,
    by_note: tableRead, asked: tableRead, meet: tableRead }
  manifest.baseTables = { read: { 'barproof.note': ['body'] } }
  manifest.access = access
  await writeFile(file, JSON.stringify(manifest))
  await appendFile(resolve(directory, 'server.mjs'), `
reads.yes = () => true
reads.no_note = async ({ documents }) => (await documents.list('barproof.note', { fields: ['body'] })).length === 0
reads.waiting_list = ({ people }) => people.waitingForAccess()
reads.approver = ({ roles }) => roles.includes('Bar Approver')
reads.roles_of = ({ people, payload }) => people.rolesOf(payload.person)
reads.roles_of_many = ({ people, payload }) => people.rolesOfMany(payload.persons)
reads.names_of = ({ people, payload }) => people.names(payload.ids)
reads.role_names = ({ people }) => people.roleNames()
reads.by_note = async ({ authorization, documents }) => {
  const [note] = (await documents.list('barproof.note', { fields: ['row_id', 'body'] })).filter((row) => row.row_id === authorization.user)
  if (note?.body === 'broken') throw new Error('The gate broke')
  return note?.body === 'open'
}
reads.asked = ({ authorization }) => { globalThis.gateAsked.push(authorization.user); return true }
reads.meet = ({ authorization }) => globalThis.gateMeets(authorization.user)
reads.own_notes = ({ baseTables }) => baseTables.list('barproof.note', { fields: ['body'] })
`)
  return directory
}

/** A read as the app's own page sends it, naming the installed version. */
async function appRead(client: TestClient, read: string, payload: Record<string, unknown> = {}): Promise<{ result: unknown }> {
  const response = await client.fetch(`/api/app_reads/barproof/${read}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Featherbase-App-Version': 'barproof@1.0.0' }, body: JSON.stringify({ payload }),
  })
  await expectStatus(response, 200)
  return response.json() as Promise<{ result: unknown }>
}
const waitingList = (client: TestClient) => appRead(client, 'waiting_list') as Promise<{ result: unknown[] }>

const opens = async (user: string) => (await appCatalog(user)).some((entry) => entry.name === 'barproof')

describe('an app gate: discovery', () => {
  test('a gate that is not one of the app\'s reads is refused', async () => {
    expect(await discoverPackages([await gated({ gate: 'nothing' })])).toEqual([
      expect.objectContaining({ error: "The app's gate is its read nothing, which is not one of the app's reads" }),
    ])
  })

  // ADR 0037: approvers may be any role, the platform's or one the app does not create.
  test('an approver that is not one of the app\'s roles is accepted', async () => {
    expect(await discoverPackages([await gated({ approvers: ['System Manager'] })])).toEqual([])
  })

  test('an app with no roles of its own may name approvers', async () => {
    expect(await discoverPackages([await gated({ approvers: ['Bar Approver'] }, null)])).toEqual([])
  })

  test.for(['view=access', '?View=x', '?a b'])('an access page %j is refused', async (page) => {
    expect(await discoverPackages([await gated({ page })])).toEqual([expect.objectContaining({ error: expect.any(String) })])
  })
})

describe('an app gate: who opens the app', () => {
  async function install(admin: TestClient, createUser: CreateUserFn, access: Record<string, unknown>, roles?: string[]) {
    expect(await discoverPackages([await gated(access, roles)])).toEqual([])
    await admin.post('/api/install_app', { name: 'barproof' })
    return createUser({ email: 'gate-reader@example.test', roles: ['Bar Reader'] })
  }

  test('a gate answering true opens the app for someone holding its role', async ({ admin, createUser }) => {
    const reader = await install(admin, createUser, { gate: 'yes' })
    expect(await opens(reader.user!)).toBe(true)
  })

  test.for(['malformed', 'broken'])('a gate answering anything but true, or failing (%s), keeps it closed', async (gate, { admin, createUser }) => {
    const reader = await install(admin, createUser, { gate })
    expect(await opens(reader.user!)).toBe(false)
  })

  test('the gate is read fresh: the app closes as soon as its answer changes', async ({ admin, createUser }) => {
    const reader = await install(admin, createUser, { gate: 'no_note' })
    expect(await opens(reader.user!)).toBe(true)
    await admin.post('/api/save_row', { table: 'barproof.note', row: { row_id: 'n1', body: 'closes it' } })
    expect(await opens(reader.user!)).toBe(false)
  })

  test("approvers are mailed with the app's own page, and only they and System Managers list who is waiting", async ({ admin, createUser }) => {
    expect(await discoverPackages([await gated({ gate: 'approver', approvers: ['Bar Approver'], page: '?view=access' }, ['Bar Reader', 'Bar Approver'])])).toEqual([])
    await admin.post('/api/install_app', { name: 'barproof' })
    const reader = await createUser({ email: 'gate-reader@example.test', roles: ['Bar Reader'] })
    const approver = await createUser({ email: 'gate-approver@example.test', roles: ['Bar Reader', 'Bar Approver'] })
    await sql`update person set email = 'gate-approver@example.test' where row_id = ${approver.user!}`
    const mailed: { to: string; body: string }[] = []
    _setAlertSender(async (message) => { mailed.push({ to: message.to, body: message.body }) })
    await expectStatus(await reader.fetch('/barproof/', { headers: { accept: 'text/html' } }), 403)
    expect(mailed.find((m) => m.to === 'gate-approver@example.test')?.body).toContain('/barproof/?view=access')

    const list = (client: TestClient) => waitingList(client) as Promise<{ result: { person: string }[] }>
    expect((await list(approver)).result.map((r) => r.person)).toEqual([reader.user])
    expect((await list(admin)).result.map((r) => r.person)).toEqual([reader.user])
    // A name that is still an address isn't shown.
    await sql`update person set full_name = 'gate-reader@example.test' where row_id = ${reader.user!}`
    expect((await waitingList(admin)).result).toEqual([expect.objectContaining({ person: reader.user, name: null })])
  })

  // ADR 0037: an approver role the app does not create works like its own: holding it is what decides.
  test('a holder of an approver role the app does not create is mailed and lists who is waiting', async ({ admin, createUser }) => {
    expect(await discoverPackages([await gated({ gate: 'approver', approvers: ['Store Lead'], page: '?view=access' }, ['Bar Reader', 'Bar Approver'])])).toEqual([])
    await admin.post('/api/install_app', { name: 'barproof' })
    const reader = await createUser({ email: 'outside-gate-reader@example.test', roles: ['Bar Reader'] })
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Store Lead' } })
    const lead = await createUser({ email: 'store-lead@example.test', roles: ['Bar Reader', 'Store Lead'] })
    await sql`update person set email = 'store-lead@example.test' where row_id = ${lead.user!}`
    const mailed: { to: string; body: string }[] = []
    _setAlertSender(async (message) => { mailed.push({ to: message.to, body: message.body }) })
    await expectStatus(await reader.fetch('/barproof/', { headers: { accept: 'text/html' } }), 403)
    expect(mailed.find((m) => m.to === 'store-lead@example.test')?.body).toContain('/barproof/?view=access')
  })

  test('someone who opens the app but is not an approver lists no one', async ({ admin, createUser }) => {
    const reader = await install(admin, createUser, { gate: 'yes', approvers: ['Bar Approver'] }, ['Bar Reader', 'Bar Approver'])
    expect((await waitingList(reader)).result).toEqual([])
  })

  test("an app says why someone has a role: the roles a current person holds, none for anyone else", async ({ admin, createUser }) => {
    const reader = await install(admin, createUser, { gate: 'yes' })
    expect((await appRead(admin, 'roles_of', { person: reader.user })).result).toEqual(expect.arrayContaining(['Bar Reader']))
    expect((await appRead(admin, 'roles_of', { person: reader.user })).result).not.toContain('All')
    expect((await appRead(admin, 'roles_of', { person: 'nobody@example.test' })).result).toEqual([])
    expect((await appRead(admin, 'roles_of', { person: 42 })).result).toEqual([])
    await sql`update person set enabled = false where row_id = ${reader.user!}`
    expect((await appRead(admin, 'roles_of', { person: reader.user })).result).toEqual([])
  })

  // #1277: many people's roles in one ask, each exactly as rolesOf gives it.
  test('an app asks many people\'s roles at once, each as rolesOf gives them', async ({ admin, createUser }) => {
    const reader = await install(admin, createUser, { gate: 'yes' })
    const persons = [reader.user!, admin.user!, 'nobody@example.test', reader.user!, '', 42]
    const many = (await appRead(admin, 'roles_of_many', { persons })).result as Record<string, string[]>
    const one = async (person: unknown) => (await appRead(admin, 'roles_of', { person })).result
    expect(many).toEqual({ [reader.user!]: await one(reader.user), [admin.user!]: await one(admin.user), 'nobody@example.test': [] })
    expect(many[reader.user!]).toEqual(expect.arrayContaining(['Bar Reader']))
    await sql`update person set enabled = false where row_id = ${reader.user!}`
    expect((await appRead(admin, 'roles_of_many', { persons: [reader.user] })).result).toEqual({ [reader.user!]: [] })
    expect((await appRead(admin, 'roles_of_many', { persons: 'not a list' })).result).toEqual({})
  })

  test('an app names people for someone who may not read their records', async ({ admin, createUser }) => {
    const reader = await install(admin, createUser, { gate: 'yes' })
    const asha = await createUser({ fullName: 'Asha Rao' })
    expect((await appRead(reader, 'names_of', { ids: [asha.user] })).result).toEqual({ [asha.user!]: 'Asha Rao' })
  })

  test('an app lists the roles it may give, without the platform\'s own', async ({ admin, createUser }) => {
    await install(admin, createUser, { gate: 'yes' })
    const names = (await appRead(admin, 'role_names')).result as string[]
    expect(names).toContain('Bar Reader')
    expect(names).not.toContain('System Manager')
    expect(names).toEqual([...names].sort())
  })

  test("an app reads its own Tables without the instance listing them", async ({ admin, createUser }) => {
    await install(admin, createUser, { gate: 'yes' })
    await admin.post('/api/save_row', { table: 'barproof.note', row: { row_id: 'n1', body: 'kept' } })
    expect((await appRead(admin, 'own_notes')).result).toEqual([expect.objectContaining({ body: 'kept' })])
  })
})

// #1938: settling asks only what each request needs, several requests at a time. It deletes requests, so the same ones
// must go whichever way it runs: on connections of its own, or inside an app's transaction.
describe('settling requests for a gated app', () => {
  const waitingIn = async () => (await sql`select p.full_name, r.app_name from access_request r join person p on p.row_id = r.person order by 1, 2`)
    .map((row) => `${row.full_name}: ${row.app_name}`)

  /** Requests of every kind, more than are checked at once. */
  async function everyKind(admin: TestClient) {
    expect(await discoverPackages([await gated({ gate: 'by_note', approvers: ['Bar Approver'] }, ['Bar Reader', 'Bar Approver'])])).toEqual([])
    await admin.post('/api/install_app', { name: 'barproof' })
    const asks = async (name: string, { app = 'barproof', role = false, note, declined = false, disabled = false }:
      { app?: string; role?: boolean; note?: string; declined?: boolean; disabled?: boolean } = {}) => {
      const person = await makePerson({ full_name: name, email: `${name.toLowerCase().replaceAll(' ', '.')}@example.test` })
      expect(await requestAccess(person, app)).toMatchObject({ state: 'waiting' })
      if (role) await sql`insert into has_role (row_id, parent, parenttype, parentfield, role, created_by, updated_by)
        values (${`hr-${person}`}, ${person}, 'Person', 'roles', 'Bar Reader', 'Administrator', 'Administrator')`
      if (note) await admin.post('/api/save_row', { table: 'barproof.note', row: { row_id: person, body: note } })
      if (declined) await sql`update access_request set declined_at = now(), declined_by = 'Administrator' where person = ${person}`
      if (disabled) await sql`update person set enabled = false where row_id = ${person}`
    }
    // First, so that two open gates are checked at the same moment.
    await asks('Open gate', { role: true, note: 'open' })
    await asks('Open gate too', { role: true, note: 'open' })
    await asks('Broken gate', { role: true, note: 'broken' })
    await asks('Closed gate', { role: true, note: 'closed' })
    await asks('Declined and closed', { role: true, note: 'closed', declined: true })
    await asks('Declined but open', { role: true, note: 'open', declined: true })
    await asks('Disabled', { role: true, note: 'open', disabled: true })
    await asks('Featherbase with a role', { app: 'featherbase', role: true })
    await asks('Featherbase without', { app: 'featherbase' })
    await asks('No role', { note: 'open' })
  }
  const STAYING = ['Broken gate: barproof', 'Closed gate: barproof', 'Declined and closed: barproof', 'Featherbase without: featherbase', 'No role: barproof']

  committedTest('by the menu count', async ({ admin }) => {
    await everyKind(admin)
    expect(await countWaitingForAccess()).toBe(4)
    expect(await waitingIn()).toEqual(STAYING)
  })

  test("by an app's own list of who is waiting, inside its transaction", async ({ admin }) => {
    await everyKind(admin)
    expect((await waitingList(admin)).result).toHaveLength(3)
    expect(await waitingIn()).toEqual(STAYING)
  })

  test("another app's gate is not asked", async ({ admin, createUser }) => {
    const asked: string[] = []
    Object.assign(globalThis, { gateAsked: asked })
    expect(await discoverPackages([await gated({ gate: 'asked' }), resolve('../..', 'test-apps/other')])).toEqual([])
    for (const name of ['barproof', 'other']) await admin.post('/api/install_app', { name })
    await sql`delete from permission where ref_table = 'other.task' and role = 'All'`
    const reader = await createUser({ email: 'other-asker@example.test', fullName: 'Other Asker', roles: ['Bar Reader'] })
    await requestAccess(reader.user!, 'other')
    asked.length = 0
    expect(await countWaitingForAccess()).toBe(1)
    expect(await waitingIn()).toEqual(['Other Asker: other'])
    expect(asked).toEqual([])
  })

  committedTest('two requests are checked at the same time', async ({ admin, createUser }) => {
    // Opens only once two people are at the gate together; one at a time, the first gives up.
    const here = new Set<string>()
    let both!: () => void
    const met = new Promise<boolean>((done) => { both = () => done(true) })
    let meeting = false
    Object.assign(globalThis, { gateMeets: async (person: string) => {
      if (!meeting) return false
      if (here.add(person).size === 2) both()
      return Promise.race([met, new Promise<boolean>((done) => setTimeout(() => done(false), 3000))])
    } })
    expect(await discoverPackages([await gated({ gate: 'meet' })])).toEqual([])
    await admin.post('/api/install_app', { name: 'barproof' })
    for (const name of ['one', 'two']) {
      const reader = await createUser({ email: `meets-${name}@example.test`, roles: ['Bar Reader'] })
      await requestAccess(reader.user!, 'barproof')
    }
    meeting = true
    expect(await countWaitingForAccess()).toBe(0)
  })
})
