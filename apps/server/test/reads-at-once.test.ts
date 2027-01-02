// #1974: an app's read does not take a place kept for saves. Since #1890 at most five transactions are open at once, so that
// saves arriving together always find a connection for their own questions. An app's read is a transaction too: more than
// five open reads waited for each other, and one opening of an app's page starts more than five.
// Fixture: a copy of test-apps/fixtures/bar-proof with a read that stays open until the test lets it go.
import './server-pool-size'
import { afterEach, expect, vi } from 'vitest'
import { resolve } from 'node:path'
import { appendFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import type { TestClient } from 'feather-testing-postgres'
import { committedTest } from './pg-test-shared'
import { discoverPackages } from '../src/runtime-packages'
import { appOperation } from '../src/app-lifecycle'
import { _forgetWaitsSaid, _getRootSql, sql, withReadTransaction } from '../src/db'

const BAR_PROOF = resolve('../..', 'test-apps/fixtures/bar-proof')
const tableRead = { policy: { kind: 'table' }, authorization: { kind: 'generic' } }

const directories: string[] = []
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

/** bar-proof with the reads `held`, which stays open until the test lets it go, and `ways`: what a read is given to work with. */
async function installed(admin: TestClient) {
  const directory = await mkdtemp(resolve('test/.b5-1974-reads-'))
  directories.push(directory)
  await cp(BAR_PROOF, directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  manifest.reads.operations = { ...manifest.reads.operations, held: tableRead, ways: tableRead }
  manifest.baseTables = { read: { 'barproof.note': ['body'] } }
  await writeFile(file, JSON.stringify(manifest))
  await appendFile(resolve(directory, 'server.mjs'), `
reads.held = async ({ documents }) => { await documents.list('barproof.note', { fields: ['body'] }); return globalThis.readHeld() }
reads.ways = (context) => Object.fromEntries(['documents', 'baseTables'].map((name) => [name, Object.keys(context[name]).sort()]))
`)
  expect(await discoverPackages([directory])).toEqual([])
  await admin.post('/api/install_app', { name: 'barproof' })
}

async function appRead(client: TestClient, read: string): Promise<unknown> {
  const response = await client.fetch(`/api/app_reads/barproof/${read}`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'X-Featherbase-App-Version': 'barproof@1.0.0' }, body: JSON.stringify({ payload: {} }),
  })
  expect(response.status, `${read}: ${await response.clone().text()}`).toBe(200)
  return (await response.json() as { result: unknown }).result
}

/** Reads that stay open: how many are inside their transaction now, the most there ever were, and the way to let them all go. */
function holding() {
  const state = { inside: 0, most: 0, release: () => {} }
  const released = new Promise<void>((done) => { state.release = done })
  Object.assign(globalThis, { readHeld: async () => {
    state.most = Math.max(state.most, ++state.inside)
    await released
    state.inside--
    return true
  } })
  return state
}

/** `work` for `count` at the same moment. One that never comes back fails the test instead of holding it for ever: the
 *  server's connections are closed, as only a restart does on a real one. */
async function together<T>(count: number, work: (i: number) => Promise<T>): Promise<T[]> {
  const all = Promise.all(Array.from({ length: count }, (_, i) => work(i)))
  all.catch(() => {})
  let timer!: ReturnType<typeof setTimeout>
  const stuck = new Promise<'stuck'>((done) => { timer = setTimeout(() => done('stuck'), 8_000) })
  const first = await Promise.race([all, stuck])
  clearTimeout(timer)
  if (first !== 'stuck') return first
  await _getRootSql().end({ timeout: 0 })
  throw new Error(`${count} at once never finished: each held a connection and waited for another`)
}

committedTest('ten app reads started together are all open at the same moment: none waits for another', async ({ admin }) => {
  await installed(admin)
  const reads = holding()
  const answers = Promise.all(Array.from({ length: 10 }, () => appRead(admin, 'held')))
  answers.catch(() => {})
  try {
    // It was five: the other five waited for a place kept for saves.
    await vi.waitFor(() => expect(reads.inside).toBe(10), { timeout: 5_000 })
  } finally { reads.release() }
  expect(await answers).toEqual(Array.from({ length: 10 }, () => true))
}, 60_000)

committedTest('saves that arrive together go through while as many reads as can be open are held', async ({ admin }) => {
  await installed(admin)
  await admin.post('/api/table_def', { name: 'Flood Job', id_pattern: 'FJ-.###', columns: [{ column_name: 'title', column_type: 'Data' }] })
  const save = async (i: number) => {
    const answer = await admin.fetch('/api/save_row', { method: 'POST', body: JSON.stringify({ table: 'Flood Job', row: { title: `job ${i}` } }) })
    expect(answer.ok, `save ${i}: ${answer.status}`).toBe(true)
    return (await answer.json() as { row_id: string }).row_id
  }
  // Eight reads held: a request holds the app lock on a connection of its own, and there are ten of those for reads and saves alike.
  let reads = holding()
  let answers = Promise.all(Array.from({ length: 8 }, () => appRead(admin, 'held')))
  answers.catch(() => {})
  try {
    await vi.waitFor(() => expect(reads.inside).toBe(8), { timeout: 5_000 })
    expect(new Set(await together(30, save)).size).toBe(30)
  } finally { reads.release() }
  await answers

  // Every read there can be, and three times as many asked for: the rest wait, holding no connection of the saves'.
  reads = holding()
  answers = Promise.all(Array.from({ length: 30 }, () => appRead(admin, 'held')))
  answers.catch(() => {})
  try {
    await vi.waitFor(() => expect(reads.inside).toBe(10), { timeout: 5_000 })
    // What #1890 promised: a transaction, one opened inside it, and a question asked beside them, thirty at once.
    const done = await together(30, (i) => sql.begin(async () => sql.begin(async () => {
      await new Promise((later) => setTimeout(later, 20))
      const [row] = await sql`select ${i}::int as i`
      return row!.i as number
    })))
    expect(done).toEqual(Array.from({ length: 30 }, (_, i) => i))
  } finally { reads.release() }
  expect(await answers).toHaveLength(30)
  expect(reads.most).toBe(10)
}, 120_000)

committedTest("an app's read is given no way to write", async ({ admin }) => {
  await installed(admin)
  expect(await appRead(admin, 'ways')).toEqual({ documents: ['activity', 'count', 'get', 'isReader', 'list'], baseTables: expect.not.arrayContaining(['create', 'update', 'delete', 'save']) })
}, 60_000)

committedTest('a slow wait for a turn is said in the log once, with how long and how many, not once for each', async () => {
  const said: string[] = []
  // The tests above made reads wait too: start as a server that has said nothing yet.
  _forgetWaitsSaid()
  const warn = vi.spyOn(console, 'warn').mockImplementation((line: unknown) => { said.push(String(line)) })
  try {
    const open = (begin: (work: () => Promise<void>) => Promise<void>) => begin(async () => { await sql`select pg_sleep(0.4)` })
    // Fourteen reads: ten places, so four wait about 400 ms. Eight writes: five places, so three wait.
    await Promise.all([
      ...Array.from({ length: 14 }, () => open((work) => withReadTransaction(work))),
      ...Array.from({ length: 8 }, () => open((work) => sql.begin(work) as Promise<void>)),
    ])
    const turns = said.filter((line) => line.startsWith('[db] a '))
    expect(turns.filter((line) => / a read waited \d+ ms for its turn; \d+ more are waiting/.test(line))).toHaveLength(1)
    expect(turns.filter((line) => / a write waited \d+ ms for its turn; \d+ more are waiting/.test(line))).toHaveLength(1)
    expect(turns).toHaveLength(2)
  } finally { warn.mockRestore() }
}, 30_000)

committedTest('a slow wait for one of the ten app-lock connections is said in the log once', async () => {
  // In a flood this is the wait that happens: at most ten requests are inside at once, reads and saves together.
  _forgetWaitsSaid()
  const said: string[] = []
  const warn = vi.spyOn(console, 'warn').mockImplementation((line: unknown) => { said.push(String(line)) })
  try {
    // Fourteen requests of 400 ms each: four wait for the first ten.
    await Promise.all(Array.from({ length: 14 }, () => appOperation(() => new Promise((done) => setTimeout(done, 400)))))
    expect(said.filter((line) => /^\[db\] a request waited \d+ ms for the app lock; \d+ more are waiting/.test(line))).toHaveLength(1)
  } finally { warn.mockRestore() }
}, 30_000)
