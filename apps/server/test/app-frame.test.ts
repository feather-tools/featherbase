// #2024: opening one page of an app asks about that app, not about every app. The bar and each of the app's files ask
// whether this person may open this app (`canOpenApp`); whoami lists the apps a person may open by name and title, and
// builds nothing else of the catalog. A file named after its own content is kept by the browser; the page is not. None of
// it changes who is answered: the lists and the refusals below are the catalog's own, for each kind of person.
// Fixture: a copy of test-apps/fixtures/bar-proof, given a gate, View as and built files; test-apps/other beside it.
import { afterEach, describe, expect } from 'vitest'
import { resolve } from 'node:path'
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { discoverPackages, hasContentHash } from '../src/runtime-packages'
import { sql } from '../src/db'
import { retireDoc } from '../src/document'
import { atMostQueries, expectRefused } from './fixtures'

const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')
const OTHER = resolve('../..', 'test-apps/other')
const TESTER = 'Bar Tester'
const LONG = 120_000
const tableRead = { policy: { kind: 'table' }, authorization: { kind: 'generic' } }

/** As its build names them: the two that carry a hash of their content, and three that do not. */
const HASHED = ['assets/index-Ddkyu00a.js', 'assets/index-DGLGYLMx.css']
const PLAIN = ['main.js', 'assets/settings.js', 'assets/app-settings.js']
const KEPT = 'private, max-age=31536000, immutable'

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

/** bar-proof, opened only by someone with a note of their own that says `open`; `Bar Tester` may view as someone. */
async function gated() {
  const directory = await mkdtemp(resolve('test/.b5-2024-frame-'))
  directories.push(directory)
  await cp(BAR_PROOF, directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  manifest.roles = ['Bar Reader', TESTER]
  manifest.permissions = [...manifest.permissions, { table: 'barproof.note', role: TESTER, can_read: true }]
  manifest.reads.operations = { ...manifest.reads.operations, by_note: tableRead, people: tableRead }
  manifest.access = { gate: 'by_note' }
  manifest.viewAs = { role: TESTER, people: 'people' }
  manifest.bar = [{ picker: 'Part', options: 'by_report', sets: 'part', dependsOn: ['report'] }]
  await writeFile(file, JSON.stringify(manifest))
  await appendFile(resolve(directory, 'server.mjs'), `
reads.by_note = async ({ authorization, documents }) =>
  (await documents.list('barproof.note', { fields: ['row_id', 'body'] })).some((row) => row.row_id === authorization.user && row.body === 'open')
reads.people = ({ payload }) => (payload.persons ?? []).map(person => ({ person, name: 'Made-up ' + person.slice(-4) }))
`)
  await mkdir(resolve(directory, 'client/assets'))
  for (const name of [...HASHED, ...PLAIN]) await writeFile(resolve(directory, 'client', name), `/* ${name} */`)
  return directory
}

const BAR = '/api/app_bar/barproof?report=r1'
const PAGE = '/barproof/'
const FILE = `/barproof/${HASHED[0]}`
const page = (client: TestClient) => client.fetch(PAGE, { headers: { accept: 'text/html' }, redirect: 'manual' })
const opensNote = (admin: TestClient, person: string) => admin.post('/api/save_row', { table: 'barproof.note', row: { row_id: person, body: 'open' } })
const json = { 'content-type': 'application/json' }
const viewAs = async (tester: TestClient, person: string) =>
  expect((await tester.fetch('/api/view_as/start', { method: 'POST', headers: json, body: JSON.stringify({ person }) })).status).toBe(200)

interface Whoami { apps: { name: string; title: string }[] }
/** What one person is answered, by each way of asking. */
async function answers(client: TestClient) {
  const catalog = await client.get<{ name: string; title: string }[]>('/api/app_catalog')
  // By name: two apps installed in one moment come in either order, the same from both.
  const byName = (apps: { name: string; title: string }[]) => apps.map(({ name, title }) => ({ name, title })).sort((a, b) => a.name.localeCompare(b.name))
  return {
    apps: byName((await client.get<Whoami>('/api/whoami')).apps),
    catalog: byName(catalog),
    bar: (await client.fetch(BAR)).status,
    page: (await page(client)).status,
    file: (await client.fetch(FILE)).status,
  }
}
const BOTH = [{ name: 'barproof', title: 'Bar proof' }, { name: 'other', title: 'Other tasks' }]
const ONLY_OTHER = [{ name: 'other', title: 'Other tasks' }]
const open = { apps: BOTH, catalog: BOTH, bar: 200, page: 200, file: 200 }
const closed = (pageStatus: number) => ({ apps: ONLY_OTHER, catalog: ONLY_OTHER, bar: 404, page: pageStatus, file: 404 })

async function site(admin: TestClient, createUser: CreateUserFn) {
  expect(await discoverPackages([await gated(), OTHER])).toEqual([])
  await admin.post('/api/install_app', { name: 'barproof' })
  await admin.post('/api/install_app', { name: 'other' })
  const reader = await createUser({ email: 'frame-reader@example.test', roles: ['Bar Reader'] })
  await opensNote(admin, reader.user!)
  return reader
}

describe("who is answered an app's bar, its page and its files, and which apps whoami lists", () => {
  test('the same as the app catalog, for each kind of person', async ({ admin, createUser }) => {
    const reader = await site(admin, createUser)
    await opensNote(admin, 'Administrator')
    const refusedByGate = await createUser({ email: 'frame-no-note@example.test', roles: ['Bar Reader'] })
    const noRole = await createUser({ email: 'frame-no-role@example.test', roles: [] })
    // A note that opens the gate, and no role: the app's entry Table is not theirs to read.
    const noteOnly = await createUser({ email: 'frame-note-only@example.test', roles: [] })
    await opensNote(admin, noteOnly.user!)

    expect(await answers(admin)).toEqual(open)
    expect(await answers(reader)).toEqual(open)
    // The page of an app someone cannot open says so (403), having asked for it in their name.
    expect(await answers(refusedByGate)).toEqual(closed(403))
    expect(await answers(noRole)).toEqual(closed(403))
    expect(await answers(noteOnly)).toEqual(closed(403))
  }, LONG)

  // A Role row may be retired, and who holds it is not read through that (heldRoleRows): it still counts, today.
  // Pinned as it is, so that each way of asking keeps saying what the catalog says.
  test('someone whose only role is a retired Role row is answered as the app catalog answers them', async ({ admin, createUser }) => {
    await site(admin, createUser)
    const holder = await createUser({ email: 'frame-retired-role@example.test', roles: ['Bar Reader'] })
    await opensNote(admin, holder.user!)
    await retireDoc('Role', 'Bar Reader', 'no longer used')
    expect(await sql`select retired_at is not null as retired from role where row_id = 'Bar Reader'`).toEqual([{ retired: true }])
    const theirs = await answers(holder)
    expect(theirs.apps).toEqual(theirs.catalog)
    expect(theirs).toEqual(open)
  }, LONG)

  test('a role taken away, and a gate that closes, count on the very next request', async ({ admin, createUser }) => {
    const reader = await site(admin, createUser)
    const other = await createUser({ email: 'frame-second@example.test', roles: ['Bar Reader'] })
    await opensNote(admin, other.user!)
    expect(await answers(reader)).toEqual(open)
    expect(await answers(other)).toEqual(open)

    await sql`delete from has_role where parent = ${reader.user!} and role = 'Bar Reader'`
    await expectRefused(reader.get(BAR), 404, 'App is unavailable')
    expect((await reader.fetch(FILE)).status).toBe(404)
    expect(await answers(reader)).toEqual(closed(403))

    await sql`update barproof.note set body = 'shut' where row_id = ${other.user!}`
    expect((await other.fetch(FILE)).status).toBe(404)
    await expectRefused(other.get(BAR), 404, 'App is unavailable')
    expect(await answers(other)).toEqual(closed(403))
  }, LONG)

  test('while viewing as someone, the answers are that person\'s, whichever of the two may open the app', async ({ admin, createUser }) => {
    const reader = await site(admin, createUser)
    const shutOut = await createUser({ email: 'frame-shut-out@example.test', roles: ['Bar Reader'] })
    // One tester may open the app herself, the other may not.
    const inside = await createUser({ email: 'frame-tester-in@example.test', roles: [TESTER] })
    await opensNote(admin, inside.user!)
    const outside = await createUser({ email: 'frame-tester-out@example.test', roles: [TESTER] })
    expect(await answers(inside)).toEqual(open)
    expect(await answers(outside)).toEqual(closed(403))

    await viewAs(inside, shutOut.user!)
    expect(await answers(inside)).toEqual(closed(403))
    await viewAs(outside, reader.user!)
    expect(await answers(outside)).toEqual(open)
  }, LONG)

  test('an app that is switched off answers no one', async ({ admin, createUser }) => {
    const reader = await site(admin, createUser)
    await admin.post('/api/set_app_enabled', { name: 'barproof', enabled: false })
    expect(await answers(reader)).toMatchObject({ apps: ONLY_OTHER, catalog: ONLY_OTHER, bar: 404, file: 404 })
  }, LONG)
})

describe("what a browser may keep of an app's files", () => {
  test('a name that carries a hash of its content is told apart from one that does not', () => {
    for (const name of HASHED) expect(hasContentHash(name), name).toBe(true)
    for (const name of [...PLAIN, 'index.html', 'index-Ddkyu00a.js', 'assets/index-Ddkyu00a.js.map', 'assets/index-Ddkyu00.js', 'assets/Ddkyu00a.js'])
      expect(hasContentHash(name), name).toBe(false)
  })

  test('a file named after its content is kept by that browser for good; the page and every other file are asked for each time', async ({ admin, createUser }) => {
    const reader = await site(admin, createUser)
    for (const name of HASHED) {
      const file = await reader.fetch(`/barproof/${name}`)
      expect([name, file.status, file.headers.get('cache-control')]).toEqual([name, 200, KEPT])
      expect(await file.text()).toBe(`/* ${name} */`)
    }
    for (const name of PLAIN) {
      const file = await reader.fetch(`/barproof/${name}`)
      expect([name, file.status, file.headers.get('cache-control')]).toEqual([name, 200, 'no-store'])
    }
    for (const address of [PAGE, '/barproof/some/deep/page', '/barproof/assets/index-Ddkyu00a'])
      expect([address, (await reader.fetch(address, { headers: { accept: 'text/html' } })).headers.get('cache-control')]).toEqual([address, 'no-store'])
  }, LONG)

  test('a refusal is never kept: it says nothing a browser may hold on to', async ({ admin, createUser }) => {
    await site(admin, createUser)
    const noRole = await createUser({ email: 'frame-kept-no-role@example.test', roles: [] })
    const refused = await noRole.fetch(FILE)
    expect(refused.status).toBe(404)
    expect(refused.headers.get('cache-control') ?? '').not.toContain('immutable')
    expect(refused.headers.get('cache-control') ?? '').not.toContain('max-age')
  }, LONG)
})

// The numbers are what each call asks with two apps installed, one of them gated. Before #2024 the bar, the page and
// each file also asked about the other app (its entry Table and, where it has one, its gate): 46, 31 and 32. whoami
// asks what it asked before: it must still ask every app, and only stopped working out what it does not send.
describe('what opening a page of an app asks of the database', () => {
  const held = async <T>(most: number, call: () => Promise<T>): Promise<T> => { await call(); return atMostQueries(most, call) }
  const ok = async (sent: Promise<Response>) => expect((await sent).status).toBe(200)

  test("the bar, the page, a file and whoami ask about the one app, or about apps' names only", async ({ admin, createUser }) => {
    const reader = await site(admin, createUser)
    await held(BAR_ASKS, () => reader.get(BAR))
    await held(FILE_ASKS, () => ok(reader.fetch(FILE)))
    await held(PAGE_ASKS, () => ok(page(reader)))
    expect((await held(WHOAMI_ASKS, () => reader.get<Whoami>('/api/whoami'))).apps).toEqual(expect.arrayContaining(BOTH))
  }, LONG)
})
const BAR_ASKS = 42
const FILE_ASKS = 27
const PAGE_ASKS = 28
// #1772: two more, for the app with a gate: each time it is checked that the caller may make the gate's read, whether the
// app is given by levels and jobs is asked again like the rest, since it decides the answer.
const WHOAMI_ASKS = 34
