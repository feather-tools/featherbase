// #1997: what counts as a query, and whose it is. That the Request Log shows the numbers is its spec's scenarios
// (test/scenarios/request-log-query-counts.test.ts).
import { describe, expect } from 'vitest'
import postgres from 'postgres'
import { config } from '../src/config'
import { sql, withTransaction } from '../src/db'
import { QueryCount, countingQueries, uncounted } from '../src/query-count'
import { test } from './pg-test'
import { atMostQueries } from './fixtures'

const ask = () => sql`select 1 as one`
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
async function countOf(work: () => unknown): Promise<number> {
  const count = new QueryCount()
  await countingQueries(count, async () => { await work() })
  return count.queries
}

describe('what counts as a query', () => {
  test('each one sent, a refused one too, however it was started', async ({}) => {
    expect(await countOf(async () => { await ask(); await Promise.all([ask(), ask()]); await sql.unsafe('select 1') })).toBe(4)
    expect(await countOf(() => withTransaction(async () => { await sql`select no_such_column` }).catch(() => {}))).toBe(1)
  })

  test('a piece of a query is not one of its own, nor is opening or ending a transaction', async ({}) => {
    expect(await countOf(() => sql`select 1 where ${sql`true`}`)).toBe(1)
    expect(await countOf(() => sql.begin(async (tx) => { await tx`select 1`; await withTransaction(async () => { await ask() }) }))).toBe(2)
  })

  test("another database's queries are not ours", async ({}) => {
    const elsewhere = new URL(config.databaseUrl)
    elsewhere.pathname = '/postgres'
    const client = postgres(elsewhere.href, { max: 1 })
    try { expect(await countOf(async () => { await client`select 1`; await ask() })).toBe(1) }
    finally { await client.end() }
  })
})

describe('whose query it is', () => {
  test('a call made inside another counts for both; what is set aside counts for neither', async ({}) => {
    const outer = new QueryCount()
    const inner = new QueryCount()
    await countingQueries(outer, async () => {
      await ask()
      await countingQueries(inner, async () => { await ask(); await uncounted(async () => { await ask() }) })
    })
    await ask()
    expect([outer.queries, inner.queries]).toEqual([2, 1])
  })

  test('calls at the same moment keep their own counts', async ({}) => {
    expect(await Promise.all([countOf(ask), countOf(async () => { await ask(); await ask() }), countOf(() => {})])).toEqual([1, 2, 0])
  })
})

describe('how long it waited for the database', () => {
  test('the time a query was awaited, not the time between queries', async ({}) => {
    const count = new QueryCount()
    await countingQueries(count, async () => { await sql`select pg_sleep(0.05)`; await wait(200); await ask() })
    expect(count.databaseMs).toBeGreaterThanOrEqual(45)
    expect(count.databaseMs).toBeLessThan(200)
  })

  test('queries awaited together are not added up, and one still running counts so far', async ({}) => {
    const count = new QueryCount()
    const started = performance.now()
    await countingQueries(count, () => Promise.all([sql`select pg_sleep(0.05)`, sql`select pg_sleep(0.05)`]))
    expect(count.databaseMs).toBeLessThanOrEqual(performance.now() - started)
    const running = countingQueries(count, () => sql`select pg_sleep(0.1)`.execute())
    const before = count.databaseMs
    await wait(50)
    expect(count.databaseMs).toBeGreaterThan(before + 25)
    await running
  })
})

describe('a call held to a number of queries', () => {
  test('within the number the answer comes back; past it the failure says what was asked, the most repeated first', async ({}) => {
    const work = async () => { await sql`select 'a store'`; await ask(); await ask(); return 'done' }
    expect(await atMostQueries(3, work)).toBe('done')
    await expect(atMostQueries(2, work)).rejects.toThrow("expected at most 2 queries, and the call made 3:\n  2 x select 1 as one\n  1 x select 'a store'")
  })
})
