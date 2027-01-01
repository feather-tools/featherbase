// Writes that arrive together never wait on each other for ever. A write holds a connection for its transaction, and asks
// some of its questions on another one (who may do this, is it shared with them). With every connection held that way, none
// could finish, and the server answered nobody again until it was restarted.
import './server-pool-size'
import { expect, vi } from 'vitest'
import { _getRootSql, sql, whileLocked } from '../src/db'
import { committedTest } from './pg-test-shared'

const TABLE = 'Storm Job'
/** More than the server has connections (twenty, and ten for app locks). */
const AT_ONCE = 30

/** `work` for all of them at the same moment. One that never comes back fails the test instead of holding it for ever:
 *  the server's connections are closed, as only a restart does on a real one. Whatever runs after it in this file then fails too. */
async function together<T>(work: (i: number) => Promise<T>): Promise<T[]> {
  const all = Promise.all(Array.from({ length: AT_ONCE }, (_, i) => work(i)))
  all.catch(() => {})
  let timer!: ReturnType<typeof setTimeout>
  const stuck = new Promise<'stuck'>((done) => { timer = setTimeout(() => done('stuck'), 8_000) })
  const first = await Promise.race([all, stuck])
  clearTimeout(timer)
  if (first !== 'stuck') return first
  await _getRootSql().end({ timeout: 0 })
  throw new Error(`${AT_ONCE} at once never finished: each held a connection and waited for another`)
}

committedTest('more saves, changes, tags and deletes at once than there are connections all go through', async ({ admin }) => {
  await admin.post('/api/table_def', { name: TABLE, id_pattern: 'JOB-.###', columns: [{ column_name: 'title', column_type: 'Data' }] })
  const send = async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
    const answer = await admin.fetch(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) })
    expect(answer.ok, `${method} ${path}: ${answer.status}`).toBe(true)
    return await answer.json() as T
  }
  const save = (row: Record<string, unknown>) => send<{ row_id: string }>('POST', '/api/save_row', { table: TABLE, row })
  // Twice: a server that has only just started still opens its connections one by one, which hides it.
  for (const storm of ['first', 'second']) {
    const made = await together((i) => save({ title: `${storm} ${i}` }))
    expect(new Set(made.map((row) => row.row_id)).size).toBe(AT_ONCE)
    await together((i) => save({ ...made[i], title: 'changed' }))
    await together((i) => send('POST', '/api/tags', { table: TABLE, row_id: made[i]!.row_id, tag: 'urgent' }))
    // Fresh ones: a row that was changed has a history, which holds it back.
    const fresh = await together((i) => save({ title: `${storm} fresh ${i}` }))
    await together((i) => send('DELETE', `/api/table/${encodeURIComponent(TABLE)}/${fresh[i]!.row_id}`))
  }
}, 90_000)

committedTest('a transaction opened inside another, by all of them at once, still finds a connection', async () => {
  const done = await together((i) => sql.begin(async () => sql.begin(async () => {
    // Long enough for every place inside to be taken: were there too many, no connection would be left to ask on.
    await new Promise((later) => setTimeout(later, 20))
    const [row] = await sql`select ${i}::int as i`
    return row!.i as number
  })))
  expect(done).toEqual(Array.from({ length: AT_ONCE }, (_, i) => i))
}, 30_000)

committedTest('a save goes through while more copies than there are places hold their locks, and one lock has one holder', async () => {
  let finish!: () => void
  const read = new Promise<void>((done) => { finish = done })
  let holding = 0
  const copies = Array.from({ length: 6 }, (_, i) => whileLocked(`storm-copy-${i}`, async () => { holding++; await read; await sql.begin(async (tx) => tx`select 1`) }))
  let second = false
  let waits = Promise.resolve()
  try {
    await vi.waitFor(() => expect(holding, 'copies that hold their lock').toBe(copies.length), { timeout: 5_000 })
    expect(await together(() => sql.begin(async () => 'made'))).toHaveLength(AT_ONCE)
    waits = whileLocked('storm-copy-0', async () => { second = true })
    await new Promise((later) => setTimeout(later, 100))
    expect(second).toBe(false)
  } finally { finish() }
  await Promise.all([...copies, waits])
  expect(second).toBe(true)
}, 30_000)

committedTest('one that fails gives its place back', async () => {
  const failed = await together((i) => sql.begin(async () => { throw new Error(`no ${i}`) }).then(() => 'made', () => 'refused'))
  expect(new Set(failed)).toEqual(new Set(['refused']))
  // More than there are places: were any lost, some of these would wait for ever.
  expect(await together(() => sql.begin(async () => 'made'))).toHaveLength(AT_ONCE)
}, 30_000)
