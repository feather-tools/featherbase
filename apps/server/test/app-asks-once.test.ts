// #1970: within one request, an app's read asks once for what cannot change while it runs. A page that lists who is
// waiting for the app took many seconds on a large site: every list it read asked again whether the Table's app is
// installed and whose view the Table is, counted rows nobody wanted, and every person waiting had every installed
// app listed again. Who is let in, and what a read answers, is tested in app-gate.test.ts; here, only how often.
import { AsyncLocalStorage } from 'node:async_hooks'
import { afterEach, describe, expect, vi } from 'vitest'
import { resolve } from 'node:path'
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { expectStatus, makePerson } from './fixtures'

const seen = vi.hoisted(() => ({ statements: [] as string[], failing: null as RegExp | null }))
vi.mock('../src/db', async (original) => {
  const db = await original<typeof import('../src/db')>()
  return { ...db, sql: new Proxy(db.sql, { apply(target, self, args) {
    // A statement or a part of one, as written; sql(...) helpers are not.
    if (Array.isArray(args[0]) && 'raw' in args[0]) {
      const statement = (args[0] as string[]).join('?').replace(/\s+/g, ' ').trim()
      seen.statements.push(statement)
      // One statement of a kind fails before it reaches the database, as a lost connection would.
      if (seen.failing?.test(statement)) { seen.failing = null; return Promise.reject(new Error('The connection was lost')) }
    }
    return Reflect.apply(target as never, self, args)
  } }) }
})

const { discoverPackages } = await import('../src/runtime-packages')
const { requestAccess } = await import('../src/waiting-for-access')
const { sql } = await import('../src/db')
const { appOperation } = await import('../src/app-lifecycle')
const { setAppEnabled } = await import('../src/apps')
const { getMeta } = await import('../src/meta')

const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')
const directories: string[] = []
afterEach(async () => { seen.failing = null; for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true }) })

/** bar-proof with a gate that reads the person's note, and reads that list its notes once or ten times. */
async function installed(admin: TestClient) {
  const directory = await mkdtemp(resolve('test/.b5-1970-once-'))
  directories.push(directory)
  await cp(BAR_PROOF, directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  const tableRead = { policy: { kind: 'table' }, authorization: { kind: 'generic' } }
  manifest.roles = ['Bar Reader', 'Bar Approver']
  manifest.reads.operations = { ...manifest.reads.operations, by_note: tableRead, waiting_list: tableRead, list_once: tableRead, list_often: tableRead }
  manifest.baseTables = { read: { 'barproof.note': ['body'] } }
  manifest.access = { gate: 'by_note', approvers: ['Bar Approver'] }
  await writeFile(file, JSON.stringify(manifest))
  await appendFile(resolve(directory, 'server.mjs'), `
reads.by_note = async ({ authorization, documents }) => (await documents.list('barproof.note', { fields: ['row_id', 'body'] })).some((row) => row.row_id === authorization.user && row.body === 'open')
reads.waiting_list = ({ people }) => people.waitingForAccess()
const listed = async ({ documents, baseTables }, times) => {
  let rows = 0
  for (let i = 0; i < times; i++) rows += (await documents.list('barproof.note', { fields: ['body'] })).length + (await baseTables.list('barproof.note', { fields: ['body'] })).length
  return rows
}
reads.list_once = (context) => listed(context, 1)
reads.list_often = (context) => listed(context, 10)
`)
  expect(await discoverPackages([directory])).toEqual([])
  await admin.post('/api/install_app', { name: 'barproof' })
  await admin.post('/api/save_row', { table: 'barproof.note', row: { row_id: 'n1', body: 'kept' } })
}

/** The statements one read sends, once a first call has filled what the server keeps between requests. */
async function statementsOf(client: TestClient, read: string): Promise<{ result: unknown; statements: string[] }> {
  const call = async () => {
    const response = await client.fetch(`/api/app_reads/barproof/${read}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'X-Featherbase-App-Version': 'barproof@1.0.0' }, body: JSON.stringify({ payload: {} }),
    })
    await expectStatus(response, 200)
    return (await response.json() as { result: unknown }).result
  }
  await call()
  seen.statements.length = 0
  const result = await call()
  return { result, statements: [...seen.statements] }
}
const asking = (statements: string[], what: RegExp) => statements.filter((statement) => what.test(statement)).length
/** Is this app installed and switched on? */
const INSTALLED = /from installed_app where name = /
/** Every installed app's whole record. */
const EVERY_APP = /^select \* from installed_app /
/** Whose view is this Table? */
const VIEW_OF = /->>'view_of'/
/** How many rows match, which a list's `total` is. */
const COUNTED = /^select count\(\*\)::int as count from/
/** Whole statements, without the parts they are built from. */
const whole = (statements: string[]) => statements.filter((statement) => /^(select|with|insert|update|delete) /.test(statement) && !/^select \? from \?$/.test(statement))

describe("what an app's read asks the database", () => {
  test('listing a Table ten times asks no more about its app or its view than listing it once, and counts no rows', async ({ admin }) => {
    await installed(admin)
    const once = await statementsOf(admin, 'list_once')
    const often = await statementsOf(admin, 'list_often')
    expect([once.result, often.result]).toEqual([2, 20])
    for (const what of [INSTALLED, VIEW_OF]) {
      // Above none: a statement worded anew would count nothing on both sides.
      expect([what, asking(once.statements, what)]).toEqual([what, expect.toSatisfy((count: number) => count > 0)])
      expect([what, asking(often.statements, what)]).toEqual([what, asking(once.statements, what)])
    }
    expect(asking(often.statements, COUNTED)).toBe(0)
    // Each list after the first is one statement: its rows. Two lists a turn, nine more turns.
    expect(whole(often.statements).length - whole(once.statements).length).toBe(18)
  })

  test('listing who is waiting asks about the apps as often for twelve people as for three', async ({ admin }) => {
    await installed(admin)
    // They hold the app's role and its gate refuses them, so each one waits, and the gate is asked about each.
    const waits = async (n: number) => {
      const person = await makePerson({ full_name: `Waiting ${n}`, email: `waiting-${n}@example.test` })
      expect(await requestAccess(person, 'barproof')).toMatchObject({ state: 'waiting' })
      await sql`insert into has_role (row_id, parent, parenttype, parentfield, role, created_by, updated_by)
        values (${`hr-${person}`}, ${person}, 'Person', 'roles', 'Bar Reader', 'Administrator', 'Administrator')`
    }
    for (let n = 0; n < 3; n++) await waits(n)
    const three = await statementsOf(admin, 'waiting_list')
    for (let n = 3; n < 12; n++) await waits(n)
    const twelve = await statementsOf(admin, 'waiting_list')
    expect([(three.result as unknown[]).length, (twelve.result as unknown[]).length]).toEqual([3, 12])
    for (const what of [INSTALLED, EVERY_APP, VIEW_OF]) {
      expect([what, asking(three.statements, what)]).toEqual([what, expect.toSatisfy((count: number) => count > 0)])
      expect([what, asking(twelve.statements, what)]).toEqual([what, asking(three.statements, what)])
    }
    expect(asking(twelve.statements, COUNTED)).toBe(0)
    // What is left for each person is theirs alone: whether they are enabled, their name, their data scopes, and the
    // gate's own list as them. It was 22.
    expect((whole(twelve.statements).length - whole(three.statements).length) / 9).toBe(6)
  })

  test("people waiting who hold none of the app's roles add nothing: their roles come in one statement", async ({ admin }) => {
    await installed(admin)
    const waits = async (n: number) => expect(await requestAccess(await makePerson({ full_name: `No Role ${n}`, email: `no-role-${n}@example.test` }), 'barproof')).toMatchObject({ state: 'waiting' })
    for (let n = 0; n < 3; n++) await waits(n)
    const three = await statementsOf(admin, 'waiting_list')
    for (let n = 3; n < 12; n++) await waits(n)
    const twelve = await statementsOf(admin, 'waiting_list')
    expect([(three.result as unknown[]).length, (twelve.result as unknown[]).length]).toEqual([3, 12])
    // It was two for each: their roles, and every installed app's whole record.
    expect(whole(twelve.statements).length).toBe(whole(three.statements).length)
  })

  /** Whether the app's Table can be read now: 'read', or why not. */
  const available = () => getMeta('barproof.note').then(() => 'read', (error: Error) => error.message)
  const OFF = 'App barproof is disabled or unavailable'

  test('what an operation remembers of an installation is gone when it ends, also when it throws', async ({ admin }) => {
    await installed(admin)
    // Work left over from an operation runs later in that operation's own context, as a streamed answer does.
    let later!: <T>(work: () => T) => T
    let laterAfterThrow!: <T>(work: () => T) => T
    expect(await appOperation(async () => { later = AsyncLocalStorage.snapshot(); return available() })).toBe('read')
    await appOperation(async () => { await available(); laterAfterThrow = AsyncLocalStorage.snapshot(); throw new Error('The work failed') }).catch(() => {})
    await setAppEnabled('barproof', false)
    expect([await later(available), await laterAfterThrow(available)]).toEqual([OFF, OFF])
  })

  test('a read of an installation that failed is not kept: the next one in the same operation asks again', async ({ admin }) => {
    await installed(admin)
    const answers = await appOperation(async () => {
      seen.failing = INSTALLED
      return [await available(), await available(), seen.statements.splice(0).filter((statement) => INSTALLED.test(statement)).length > 0]
    })
    expect(answers).toEqual(['The connection was lost', 'read', true])
  })
})
