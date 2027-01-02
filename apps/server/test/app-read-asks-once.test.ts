// #2023: an app's read asks each permission fact once: while it works out the person's places and in an outbound read's
// prepare step too. What it remembers lives no longer than the read's own transaction, and both access checks (before
// the places and the authorization facts, and after them) still ask everything again.
// Fixtures: test-apps/fixtures/post-rounds, whose scope provider lists three Tables, and test-apps/scope-proof, whose
// `object` read locks an authorization fact.
import { AsyncLocalStorage } from 'node:async_hooks'
import { tracingChannel } from 'node:diagnostics_channel'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import postgres from 'postgres'
import { makeClient, type CreateUserFn, type TestClient } from 'feather-testing-postgres'
import { describe, expect } from 'vitest'
import { test as pgTest } from './pg-test'
import { committedTest } from './pg-test-shared'
import { config } from '../src/config'
import { sql } from '../src/db'
import { askRightsAgain, rememberingRights, rememberingRightsHere, rightsOnce } from '../src/rights-once'
import { availableRuntimeVersions, discoverPackages } from '../src/runtime-packages'
import { tableRelation } from '../src/table-engine'
import { atMostQueries, grantRole } from './fixtures'

const ROUNDS = resolve('../..', 'test-apps/fixtures/post-rounds')
const SCOPE_PROOF = resolve('../..', 'test-apps/scope-proof')
const PLACE_ROSTER = resolve('../..', 'test-apps/fixtures/place-roster')
const read = '/api/app_reads/postrounds/'
const LONG = 120_000
const REFUSED = { error: { type: 'PermissionError', message: 'Application access refused' } }
const pinned = (client: TestClient, version: string) => makeClient({ request: (path, init) => client.fetch(String(path), {
  ...init, headers: { 'X-Featherbase-App-Version': version, ...init?.headers },
}) }, client.token, client.user)
const test = pgTest.extend<{ admin: TestClient; createUser: CreateUserFn }>({
  admin: async ({ admin }, use) => use(pinned(admin, 'postrounds@1.0.0')),
  createUser: async ({ createUser }, use) => use(async options => pinned(await createUser(options), 'postrounds@1.0.0')),
})

interface Calls { provider: number; handler: number }
async function rounds(admin: TestClient, directory = ROUNDS): Promise<Calls> {
  expect(await discoverPackages([directory])).toEqual([])
  await admin.post('/api/install_app', { name: 'postrounds' })
  for (const body of ['Morning', 'Evening']) await admin.post('/api/save_row', { table: 'postrounds.round', row: { row_id: body, body } })
  for (const body of ['Gate', 'Dock', 'Floor']) await admin.post('/api/save_row', { table: 'postrounds.stop', row: { row_id: body, body } })
  const digest = availableRuntimeVersions().find(p => p.name === 'postrounds')!.digest
  const { calls } = await import(`${pathToFileURL(resolve(directory, 'server.mjs')).href}?artifact=${digest}`) as { calls: Calls }
  Object.assign(calls, { provider: 0, handler: 0 })
  return calls
}
/** A row in one of the three Tables the provider reads. */
async function post(admin: TestClient, table: 'store_post' | 'section_post' | 'cover', person: string, store: string, section?: string) {
  const row_id = [table, person, store, section].filter(Boolean).join('-')
  await admin.post('/api/save_row', { table: `postrounds.${table}`, row: { row_id, person, store, ...(section ? { section } : {}) } })
  return row_id
}
/** Someone posted at one store, at a section of another, and covering a third. */
async function posted(admin: TestClient, createUser: CreateUserFn, roles = ['Round Reader']) {
  const person = await createUser({ roles })
  await post(admin, 'store_post', person.user!, 'N1')
  await post(admin, 'section_post', person.user!, 'S1', 'kids')
  await post(admin, 'cover', person.user!, 'E1')
  await post(admin, 'store_post', 'someone-else', 'W1')
  return person
}
const PLACES = ['Store N1', 'S1 / kids', 'Cover E1']
const ROUNDS_READ = { result: { places: PLACES, rounds: ['Evening', 'Morning'] } }
/** What a call answers: its status and its body. */
async function answer(client: TestClient, name: string): Promise<{ status: number; body: unknown }> {
  const response = await client.fetch(read + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ payload: {} }) })
  return { status: response.status, body: await response.json() }
}
const refusals = async (person: TestClient) => (await sql`select method from access_log where "user" = ${person.user!} and operation = 'app_access_denied' order by created_at`).map(row => row.method)

// Each call is made once first, because the first one also reads what the server then keeps (test/query-caps.test.ts).
const held = async <T>(most: number, call: () => Promise<T>): Promise<T> => { await call(); return atMostQueries(most, call) }

describe('what one read of an app asks of the database', () => {
  test('a read scoped by places that three Tables give', async ({ admin, createUser }) => {
    await rounds(admin)
    const person = await posted(admin, createUser)
    expect(await held(ROUNDS_CAP, () => answer(person, 'rounds'))).toEqual({ status: 200, body: ROUNDS_READ })
  }, LONG)

  test('an outbound read that reads two Tables in its prepare step', async ({ admin, createUser }) => {
    await rounds(admin)
    const person = await createUser({ roles: ['Round Reader'] })
    expect(await held(SENT_CAP, () => answer(person, 'sent')))
      .toEqual({ status: 200, body: { result: { rounds: ['Evening', 'Morning'], stops: ['Dock', 'Floor', 'Gate'], count: 3 } } })
  }, LONG)
})
// It was 53: the three lists of the places step each asked again what the check before them had, and counted rows.
// #1772: and two more in each read, one for each time it is checked that the caller may make it: whether the app is given
// by levels and jobs, which decides the answer, so it is asked again like the rest.
const ROUNDS_CAP = 38
// It was 72: each of the prepare step's three reads asked again who the reader is and what they may do.
const SENT_CAP = 33

describe('the answers are the same as before', () => {
  test('someone with places gets them, and the rows they may read', async ({ admin, createUser }) => {
    const calls = await rounds(admin)
    const person = await posted(admin, createUser)
    expect(await answer(person, 'rounds')).toEqual({ status: 200, body: ROUNDS_READ })
    expect(calls).toEqual({ provider: 1, handler: 1 })
  })

  test('someone with no place is refused, and the handler never runs', async ({ admin, createUser }) => {
    const calls = await rounds(admin)
    const person = await createUser({ roles: ['Round Reader'] })
    await post(admin, 'store_post', 'someone-else', 'W1')
    expect(await answer(person, 'rounds')).toEqual({ status: 403, body: REFUSED })
    expect(calls.handler).toBe(0)
    expect(await refusals(person)).toEqual(['postrounds.rounds:scope'])
  })

  test('a System Manager gets their own places and no more, and none is not everything', async ({ admin, createUser }) => {
    const calls = await rounds(admin)
    const placed = await createUser({ roles: ['System Manager', 'Round Reader'] })
    await post(admin, 'cover', placed.user!, 'E1')
    await post(admin, 'store_post', 'someone-else', 'W1')
    expect(await answer(placed, 'rounds')).toEqual({ status: 200, body: { result: { places: ['Cover E1'], rounds: ['Evening', 'Morning'] } } })
    const unplaced = await createUser({ roles: ['System Manager', 'Round Reader'] })
    expect(await answer(unplaced, 'rounds')).toEqual({ status: 403, body: REFUSED })
    expect(await refusals(unplaced)).toEqual(['postrounds.rounds:scope'])
    const without = await createUser({ roles: ['System Manager'] })
    await post(admin, 'store_post', without.user!, 'N1')
    expect(await answer(without, 'rounds')).toEqual({ status: 403, body: REFUSED })
    expect(await refusals(without)).toEqual(['postrounds.rounds:role'])
    expect(calls.handler).toBe(1)
  })

  // #859: retiring a row never changes access, so the places step reads retired rows too.
  test('someone whose only post is a retired row keeps the place it gives', async ({ admin, createUser }) => {
    await rounds(admin)
    const person = await createUser({ roles: ['Round Reader'] })
    const row = await post(admin, 'section_post', person.user!, 'S1', 'kids')
    await admin.post(`/api/table/${encodeURIComponent('postrounds.section_post')}/${encodeURIComponent(row)}:retire`, { reason: 'Moved on' })
    expect((await admin.get<{ data: unknown[] }>(`/api/table/${encodeURIComponent('postrounds.section_post')}`)).data).toEqual([])
    expect(await answer(person, 'rounds')).toEqual({ status: 200, body: { result: { places: ['S1 / kids'], rounds: ['Evening', 'Morning'] } } })
  })

  test('an outbound read answers what its prepare step read', async ({ admin, createUser }) => {
    const calls = await rounds(admin)
    const person = await createUser({ roles: ['Round Reader'] })
    expect(await answer(person, 'sent')).toEqual({ status: 200, body: { result: { rounds: ['Evening', 'Morning'], stops: ['Dock', 'Floor', 'Gate'], count: 3 } } })
    expect(await answer(await createUser({ roles: [] }), 'sent')).toEqual({ status: 403, body: REFUSED })
    expect(calls.handler).toBe(1)
  })
})

/** Runs `call`; `take` runs as someone else once the call's first statement that `at` matches is done. */
async function takenAwayAt(at: (statement: string) => boolean, take: () => Promise<unknown>, call: () => Promise<unknown>): Promise<void> {
  const asSomeoneElse = AsyncLocalStorage.snapshot()
  let taken = 0
  const channel = tracingChannel<{ query: string | null }, { query: string | null }>('postgres:query')
  const watch = {
    start: ({ query }: { query: string | null }) => {
      if (taken || !at(query ?? '')) return
      taken++
      // Behind that statement on the test's one connection, and ahead of whatever the call asks next.
      queueMicrotask(() => asSomeoneElse(() => { void take() }))
    },
    end() {}, asyncStart() {}, asyncEnd() {}, error() {},
  }
  channel.subscribe(watch)
  try { await call() } finally { channel.unsubscribe(watch) }
  expect(taken).toBe(1)
}

const CASES: [string, (person: string) => Promise<unknown>, string][] = [
  ['the role the read asks for', (person) => sql`delete from has_role where parent = ${person} and role = 'Round Reader'`.execute(), 'role'],
  ["every grant on the app's entry Table", () => sql`delete from permission where ref_table = 'postrounds.round'`.execute(), 'permission'],
]
/** Someone with places who reads the entry Table through a second role too, so that losing the read's role is refused as that. */
async function watcher(admin: TestClient, createUser: CreateUserFn) {
  await grantRole(admin, { role: 'Round Watcher', table: ['postrounds.round', 'postrounds.stop'], can_read: true })
  return posted(admin, createUser, ['Round Reader', 'Round Watcher'])
}

describe('a right taken away', () => {
  test.for(CASES)('%s, and the very next call is refused', async ([, take, reason], { admin, createUser }) => {
    const calls = await rounds(admin)
    const person = await watcher(admin, createUser)
    expect(await answer(person, 'rounds')).toEqual({ status: 200, body: ROUNDS_READ })
    expect(await answer(person, 'sent')).toMatchObject({ status: 200 })
    await take(person.user!)
    expect(await answer(person, 'rounds')).toEqual({ status: 403, body: REFUSED })
    // The outbound read asks for no role of its own: only the entry Table's grant admits to it.
    expect(await answer(person, 'sent')).toMatchObject({ status: reason === 'permission' ? 403 : 200 })
    expect(calls.handler).toBe(reason === 'permission' ? 2 : 3)
    expect((await refusals(person))[0]).toBe(`postrounds.rounds:${reason}`)
  })

  // No lock in between: the check after the places asks again, whatever the first check and the places step remember.
  test.for(CASES)('%s while the places are worked out, after the first check: the read is refused', async ([, take, reason], { admin, createUser }) => {
    const calls = await rounds(admin)
    const person = await watcher(admin, createUser)
    expect(await answer(person, 'rounds')).toEqual({ status: 200, body: ROUNDS_READ })
    const [schema, relation] = (await tableRelation('postrounds.cover')).split('.')
    const lastList = new RegExp(`from "?${schema}"?\\."?${relation}"?`)
    await takenAwayAt((statement) => lastList.test(statement), () => take(person.user!),
      async () => expect(await answer(person, 'rounds')).toEqual({ status: 403, body: REFUSED }))
    expect(calls).toEqual({ provider: 2, handler: 1 })
    expect(await refusals(person)).toEqual([`postrounds.rounds:${reason}`])
  })
})

// The same, with a real wait: another connection holds the row the read's resolver locks (an authorization fact), takes
// the right away and commits, and only then does the read get its lock.
describe('a right taken away on another connection while a read waits for an authorization fact', () => {
  committedTest.for<[string, (tx: postgres.TransactionSql, person: string) => Promise<unknown>]>([
    ['the role the read asks for', (tx, person) => tx`delete from featherbase.has_role where parent = ${person} and role = 'Scope Reader'`],
    ['the Data Scope that gives the store', (tx, person) => tx`delete from featherbase.data_scope where person = ${person}`],
  ])('%s: the read is refused', { timeout: LONG }, async ([, take], { admin: unpinned, createUser }) => {
    const admin = pinned(unpinned, 'scopeproof@1.0.0')
    expect(await discoverPackages([SCOPE_PROOF])).toEqual([])
    await admin.post('/api/install_app', { name: 'scopeproof' })
    const person = pinned(await createUser({ roles: ['Scope Reader'] }), 'scopeproof@1.0.0')
    await admin.post('/api/save_row', { table: 'scopeproof.store', row: { row_id: 'A', label: 'A' } })
    await admin.post('/api/save_row', { table: 'Data Scope', row: { person: person.user, allow_table: 'scopeproof.store', for_value: 'A' } })
    await admin.post('/api/save_row', { table: 'scopeproof.object', row: { row_id: 'draft', stores: ['A'] } })
    const ask = async () => (await person.fetch('/api/app_reads/scopeproof/object', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ payload: { id: 'draft', storeCodes: ['A'] } }) })).status
    expect(await ask()).toBe(200)
    const [schema, relation] = (await tableRelation('scopeproof.object')).split('.')
    const holder = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
    const watcher = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
    const readWaits = async () => {
      for (let n = 0; n < 500; n++) {
        const [{ waiting }] = await watcher`select count(*)::int as waiting from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock' and query ilike ${`%${relation}%for update%`}`
        if (waiting > 0) return
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      throw new Error('the read never waited for the row')
    }
    try {
      let asked: Promise<number> | undefined
      await holder.begin(async (tx) => {
        await tx`select 1 from ${tx(schema)}.${tx(relation)} where row_id = 'draft' for update`
        asked = ask()
        await readWaits()
        await take(tx, person.user!)
      })
      expect(await asked).toBe(403)
    } finally {
      await holder.end({ timeout: 5 })
      await watcher.end({ timeout: 5 })
    }
  })
})

describe('what a read remembers of rights', () => {
  const counted = () => {
    let asked = 0
    return { ask: () => rightsOnce('a made-up question', async () => ++asked), times: () => asked }
  }

  test('a read that is a request of its own remembers until it is over, and not after', async () => {
    const { ask, times } = counted()
    let later!: <T>(work: () => T) => T
    await rememberingRightsHere(async () => { await ask(); await ask(); later = AsyncLocalStorage.snapshot() })
    expect(times()).toBe(1)
    // What it started and left behind runs in its context, and is not answered from it.
    await later(ask)
    await ask()
    expect(times()).toBe(3)
  })

  test('a read inside a request that remembers is part of that request: checking again asks again for both', async () => {
    const { ask, times } = counted()
    await rememberingRights(async () => {
      await ask()
      await rememberingRightsHere(async () => {
        await ask()
        expect(times()).toBe(1)
        askRightsAgain()
        await ask()
      })
      await ask()
    })
    expect(times()).toBe(2)
  })

  test('a read inside a request that has changed a right remembers nothing, as the request does', async () => {
    const { ask, times } = counted()
    await rememberingRights(async () => {
      await sql`delete from has_role where parent = 'nobody at all'`
      await rememberingRightsHere(async () => { await ask(); await ask() })
    })
    expect(times()).toBe(2)
  })
})

// Review round 1 on #2023: places a role gives, so that the roles handed to the provider are seen in the answer.
const places = (...labels: string[]) => ({ status: 200, body: { result: { places: labels, rounds: ['Evening', 'Morning'] } } })
const retire = (admin: TestClient, role: string) => admin.post(`/api/table/Role/${encodeURIComponent(role)}:retire`, { reason: 'No longer used' })

describe('people of different kinds, by the roles they hold', () => {
  test.for<[string, string[], string | null, { status: number; body: unknown }, string | null]>([
    ['one role that gives a place', ['Round Reader', 'Round Auditor'], null, places('Round Auditor'), null],
    ['two roles that each give a place', ['Round Reader', 'Round Auditor', 'Round Inspector'], null, places('Round Auditor', 'Round Inspector'), null],
    ['a role that admits to the read and gives no place', ['Round Reader'], null, { status: 403, body: REFUSED }, 'scope'],
    ['a role that gives a place and does not admit to the read', ['Round Auditor'], null, { status: 403, body: REFUSED }, 'permission'],
    ['no role at all', [], null, { status: 403, body: REFUSED }, 'permission'],
    ['a role that gives a place, retired', ['Round Reader', 'Round Auditor'], 'Round Auditor', places('Round Auditor'), null],
    ["the read's own role, retired", ['Round Reader', 'Round Auditor'], 'Round Reader', places('Round Auditor'), null],
  ])('someone with %s', async ([, roles, retired, expected, reason], { admin, createUser }) => {
    await rounds(admin)
    const person = await createUser({ roles })
    if (retired) await retire(admin, retired)
    expect(await answer(person, 'rounds')).toEqual(expected)
    expect(await refusals(person)).toEqual(reason ? [`postrounds.rounds:${reason}`] : [])
  })
})

describe('a role taken away, seen by the places step and by the check after it', () => {
  // The first statement of the places step: the first check is over, and the provider has not been asked yet.
  test("the read's own role, right after the first check: the check after the places still refuses", async ({ admin, createUser }) => {
    const calls = await rounds(admin)
    const person = await watcher(admin, createUser)
    expect(await answer(person, 'rounds')).toEqual({ status: 200, body: ROUNDS_READ })
    await takenAwayAt((statement) => /manifest \? 'scopeProvider'/.test(statement), () => CASES[0][1](person.user!),
      async () => expect(await answer(person, 'rounds')).toEqual({ status: 403, body: REFUSED }))
    expect(calls.handler).toBe(1)
    expect(await refusals(person)).toEqual(['postrounds.rounds:role'])
  })

  // The provider declares an identifier system, so the places step locks its row before it reads the person's roles.
  // Another connection holds that row, takes the place-giving role away and commits: the provider gets the roles as
  // they are after the wait.
  committedTest('a role that gives a place, while the read waits for the identifier system: the place is gone', { timeout: LONG }, async ({ admin: unpinned, createUser }) => {
    const copy = await mkdtemp(resolve('test/.b5-2023-rounds-'))
    const holder = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
    const watching = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
    try {
      await cp(ROUNDS, copy, { recursive: true })
      const manifest = JSON.parse(await readFile(resolve(copy, 'featherbase.json'), 'utf8'))
      await writeFile(resolve(copy, 'featherbase.json'), JSON.stringify({ ...manifest, scopeProvider: { ...manifest.scopeProvider, identifiers: ['round-badge'] } }))
      const admin = pinned(unpinned, 'postrounds@1.0.0')
      await admin.post('/api/save_row', { table: 'Identifier System', row: { row_id: 'round-badge', label: 'Round badge', kind: 'employee-record' } })
      await rounds(admin, copy)
      const person = pinned(await createUser({ roles: ['Round Reader', 'Round Auditor'] }), 'postrounds@1.0.0')
      await post(admin, 'store_post', person.user!, 'N1')
      expect(await answer(person, 'rounds')).toEqual(places('Store N1', 'Round Auditor'))
      const readWaits = async () => {
        for (let n = 0; n < 500; n++) {
          const [{ waiting }] = await watching`select count(*)::int as waiting from pg_stat_activity
            where datname = current_database() and wait_event_type = 'Lock' and query ilike '%identifier_system%for share%'`
          if (waiting > 0) return
          await new Promise((resolve) => setTimeout(resolve, 20))
        }
        throw new Error('the read never waited for the identifier system')
      }
      let asked: ReturnType<typeof answer> | undefined
      await holder.begin(async (tx) => {
        await tx`select 1 from featherbase.identifier_system where row_id = 'round-badge' for update`
        asked = answer(person, 'rounds')
        await readWaits()
        await tx`delete from featherbase.has_role where parent = ${person.user!} and role = 'Round Auditor'`
      })
      expect(await asked).toEqual(places('Store N1'))
    } finally {
      await holder.end({ timeout: 5 })
      await watching.end({ timeout: 5 })
      await rm(copy, { recursive: true, force: true })
    }
  })
})

// The places step of an action runs as a pass too. Fixtures: test-apps/scope-proof's `place` action, and
// test-apps/fixtures/place-roster, which gives the places.
describe('an action scoped by places', () => {
  pgTest('answers as before for someone with places, and is refused when its role goes between the first check and the handler', async ({ admin, createUser }) => {
    expect(await discoverPackages([SCOPE_PROOF, PLACE_ROSTER])).toEqual([])
    for (const name of ['scopeproof', 'placeroster']) await admin.post('/api/install_app', { name })
    const person = await createUser({ roles: ['Scope Planner'] })
    await admin.post('/api/save_row', { table: 'placeroster.position', row: { row_id: 'p1', person: person.user, place: 'North / Kids', store: 'N1', section: 'kids' } })
    const act = async (effect: string) => {
      const response = await person.fetch('/api/app_actions/scopeproof/place', { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': 'scopeproof@1.0.0' },
        body: JSON.stringify({ idempotencyKey: effect, payload: { effect } }) })
      return { status: response.status, body: await response.json() }
    }
    expect(await act('effect-1')).toEqual({ status: 200, body: { result: { places: 'North / Kids' } } })
    const [schema, relation] = (await tableRelation('placeroster.position')).split('.')
    const list = new RegExp(`from "?${schema}"?\\."?${relation}"?`)
    await takenAwayAt((statement) => list.test(statement), () => sql`delete from has_role where parent = ${person.user!} and role = 'Scope Planner'`.execute(),
      async () => expect(await act('effect-2')).toEqual({ status: 403, body: REFUSED }))
    expect(await sql`select row_id, value from scopeproof.effect order by row_id`).toEqual([{ row_id: 'effect-1', value: 'North / Kids' }])
    expect(await refusals(person)).toEqual(['scopeproof.place:role'])
  })
})
