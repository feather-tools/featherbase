// request-log's scenarios about what a call cost the database (#1997). The small app and the job are made up.
import { describe, expect } from 'vitest'
import { Hono } from 'hono'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { drainJobs, enqueue, registerJob } from '../../src/jobs'
import { requestLog } from '../../src/request-log'

const scenario = scenarioFor(test, 'request-log')
const askForNote = (n: number) => sql`select ${n}::int as note`

function notesApp() {
  const app = new Hono()
  app.use('*', requestLog)
  app.get('/api/one_note', async (c) => c.json(await askForNote(1)))
  app.get('/api/two_notes', async (c) => c.json([await askForNote(1), await askForNote(2)]))
  return app
}

async function askOneThenTwo(): Promise<void> {
  const app = notesApp()
  expect((await app.request('/api/one_note')).status).toBe(200)
  expect((await app.request('/api/two_notes')).status).toBe(200)
}

describe('request-log: what a call cost the database', () => {
  scenario('Two notes asked for one by one cost twice as much as one', async ({}, step) => {
    await step('an app whose page can ask for one note or for two notes one after the other')
    await step('a page asks for one note, and another page asks for two', askOneThenTwo)
    const records = await sql`select path, queries, database_ms, duration_ms from request_log where path in ('/api/one_note', '/api/two_notes') order by path`
    await step('the Request Log says the first call made 1 query and the second made 2', () =>
      expect(records.map((r) => [r.path, r.queries])).toEqual([['/api/one_note', 1], ['/api/two_notes', 2]]))
    await step('each says how long it waited for the database, no longer than the call took', () => {
      for (const r of records) {
        expect(r.database_ms).toBeGreaterThanOrEqual(0)
        expect(r.database_ms).toBeLessThanOrEqual(r.duration_ms)
      }
    })
  })

  scenario("A job's run says what it cost", async ({}, step) => {
    await step('a job that asks the database 3 times', async () => {
      registerJob('query_count_proof_1997', async () => { for (const n of [1, 2, 3]) await askForNote(n) })
      await enqueue('query_count_proof_1997', {}, { maxAttempts: 1, runAt: new Date(Date.now() - 60_000) })
    })
    await step('the job runs', async () => { expect(await drainJobs()).toBe(1) })
    await step("the Request Log's record of the run says it made 3 queries", async () =>
      expect(await sql`select queries, database_ms >= 0 as waited from request_log where operation = 'query_count_proof_1997'`).toEqual([{ queries: 3, waited: true }]))
  })

  scenario('An administrator finds the heaviest call', async ({ admin }, step) => {
    await step('a call that made 2 queries and a call that made 1', askOneThenTwo)
    let listed: { path: string; queries: number }[] = []
    await step('a System Manager sorts the Request Log by the number of queries, highest first', async () => {
      const search = new URLSearchParams({ filters: JSON.stringify([['path', 'in', ['/api/one_note', '/api/two_notes']]]), fields: JSON.stringify(['path', 'queries']), order_by: 'queries desc' })
      listed = (await admin.get<{ data: typeof listed }>(`/api/table/${encodeURIComponent('Request Log')}?${search}`)).data
    })
    await step('the call that made 2 is listed above the call that made 1', () =>
      expect(listed.map((r) => [r.path, r.queries])).toEqual([['/api/two_notes', 2], ['/api/one_note', 1]]))
  })
})
