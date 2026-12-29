// app-views' fenced scenarios (#1891). The `barproof` app and every person are made up.
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { APP_VIEW_PATH, type AppViewReport } from 'shared'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { APP_VIEW_RETENTION_DAYS, recordAppView } from '../../src/app-views'
import { expectRefused } from '../fixtures'
import { installed, removeLogProof } from '../request-log-app'

const scenario = scenarioFor(test, 'app-views')
afterEach(removeLogProof)

const ID = 'opening00001'
const said = (over: Partial<AppViewReport>): AppViewReport => ({ app: 'barproof', id: ID, view: 'daily-sales', report: 1, age: 0, visible: 0, ...over })
const tell = (client: TestClient, over: Partial<AppViewReport>) => client.post<{ recorded: boolean }>(APP_VIEW_PATH, said(over))
const kept = () => sql`select *, extract(epoch from ready_at - opened_at)::float8 as ready_after, extract(epoch from hidden_at - opened_at)::float8 as hidden_after,
  extract(epoch from ended_at - opened_at)::float8 as ended_after from app_view`.then((rows) => rows.map((r) => ({ ...r })))

describe('app-views', () => {
  scenario('A view read and closed', async ({ admin, createUser }, step) => {
    let people!: Awaited<ReturnType<typeof installed>>
    await step('an app running on this site', async () => { people = await installed(admin, createUser) })
    await step('a person opens the view "daily-sales", it is ready after 2 seconds, and they close it after 60', async () => {
      await tell(people.leader, {})
      await tell(people.leader, { report: 2, age: 2000, visible: 2000, ready: 2000, ready_by: 'said_ready' })
      await tell(people.leader, { report: 3, age: 60_000, visible: 60_000, ready: 2000, ready_by: 'said_ready', ended: 60_000, ended_by: 'left' })
    })
    let rows: Record<string, unknown>[] = []
    await step('there is one record naming the person, the app and "daily-sales"', async () => {
      rows = await kept()
      expect(rows).toEqual([expect.objectContaining({ row_id: ID, person: people.leader.user, person_name: 'Made-up Team Leader', app: 'barproof', view: 'daily-sales' })])
    })
    await step('it says ready 2 seconds after opening, ended 60 seconds after opening, and 60 seconds on screen', async () => {
      expect(rows).toEqual([expect.objectContaining({ ready_after: 2, ended_after: 60, visible_seconds: 60, ready_by: 'said_ready', ended_by: 'left' })])
    })
  })

  scenario('Closed before it was ready', async ({ admin, createUser }, step) => {
    let people!: Awaited<ReturnType<typeof installed>>
    await step('an app running on this site', async () => { people = await installed(admin, createUser) })
    await step('a person opens the view "daily-sales" and closes it after 3 seconds, before it is ready', async () => {
      await tell(people.leader, { age: 3000, visible: 3000, ended: 3000, ended_by: 'left' })
    })
    await step('the record has an end and no ready time', async () =>
      expect(await kept()).toEqual([expect.objectContaining({ ended_after: 3, ready_at: null, ready_by: null, visible_seconds: 3 })]))
  })

  scenario('Hidden and never returned to', async ({ admin, createUser }, step) => {
    let people!: Awaited<ReturnType<typeof installed>>
    await step('an app running on this site', async () => { people = await installed(admin, createUser) })
    await step('a person opens the view "daily-sales" and hides its tab after 10 seconds, and nothing more is heard', async () => {
      await tell(people.leader, { age: 10_000, visible: 10_000, hidden: 10_000 })
    })
    await step('the record has the time it was hidden, 10 seconds on screen, and no end', async () =>
      expect(await kept()).toEqual([expect.objectContaining({ hidden_after: 10, visible_seconds: 10, returned_at: null, ended_at: null, ended_by: null })]))
  })

  scenario('A late report changes nothing', async ({ admin, createUser }, step) => {
    let people!: Awaited<ReturnType<typeof installed>>
    await step('an app running on this site', async () => { people = await installed(admin, createUser) })
    await step('a person\'s opening of "daily-sales" that has already ended', async () => { await tell(people.leader, { report: 4, age: 5000, visible: 5000, ended: 5000 }) })
    await step('an earlier report of that opening arrives late', async () =>
      expect(await tell(people.leader, { report: 2, age: 1000, visible: 1000 })).toEqual({ recorded: false }))
    await step('the record still has its end', async () => expect(await kept()).toEqual([expect.objectContaining({ ended_after: 5, reports: 4 })]))
  })

  scenario('Another person\'s opening cannot be changed', async ({ admin, createUser }, step) => {
    let people!: Awaited<ReturnType<typeof installed>>
    let before: unknown
    await step('an app running on this site', async () => { people = await installed(admin, createUser) })
    await step('one person\'s opening of "daily-sales"', async () => { await tell(people.leader, {}); before = await kept() })
    await step('another person sends a report with that opening\'s id', async () =>
      expect(await tell(people.tester, { report: 9, age: 1000, visible: 1000, ended: 1000 })).toEqual({ recorded: false }))
    await step('the record still names the first person and is unchanged', async () => {
      expect(await kept()).toEqual(before)
      expect(before).toEqual([expect.objectContaining({ person: people.leader.user })])
    })
  })

  scenario('Viewing as someone', async ({ admin, createUser }, step) => {
    let people!: Awaited<ReturnType<typeof installed>>
    await step('an app running on this site', async () => { people = await installed(admin, createUser) })
    await step('a tester viewing as another person', async () => { await people.tester.post('/api/view_as/start', { person: people.leader.user }) })
    await step('the tester opens the view "daily-sales"', async () => {
      const answer = await people.tester.fetch(APP_VIEW_PATH, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(said({})) })
      expect(answer.status).toBe(204)
    })
    await step('there is no record of it for either of them', async () => expect(await kept()).toEqual([]))
  })

  test('a first report slow to arrive does not shorten how long the view took to load', async ({ admin, createUser }) => {
    const { leader } = await installed(admin, createUser)
    // Sent at the opening, it took 3 seconds to arrive; the ready one, sent 2 seconds after the opening, took none.
    await sql`insert into app_view ${sql({ row_id: ID, opened_at: new Date(Date.now() + 1000), person: leader.user!, app: 'barproof', view: 'daily-sales', reports: 1 })}`
    await tell(leader, { report: 2, age: 2000, visible: 2000, ready: 2000 })
    const [row] = await kept()
    expect(row).toMatchObject({ ready_after: 2 })
    expect(Math.abs(Date.now() - 2000 - (row.opened_at as Date).getTime())).toBeLessThan(1000)
  })

  test('a report the server cannot read, or for an app that is not running, is refused', async ({ admin }) => {
    await expectRefused(admin.post(APP_VIEW_PATH, { app: 'barproof' }), 417)
    await expectRefused(admin.post(APP_VIEW_PATH, said({ id: 'NOT AN ID' as string })), 417)
    await expectRefused(admin.post(APP_VIEW_PATH, said({ app: 'nowhere' })), 417)
    expect(await kept()).toEqual([])
  })

  test('how ready was known and how it ended have a plain default, and a record goes after its time', async ({ admin, createUser }) => {
    const { leader } = await installed(admin, createUser)
    await sql`insert into app_view ${sql({ row_id: 'long-gone', opened_at: new Date(Date.now() - (APP_VIEW_RETENTION_DAYS + 1) * 86_400_000), person: leader.user!, app: 'barproof', view: 'x', reports: 1 })}`
    expect(await recordAppView({ row_id: leader.user! }, said({ age: 100, ready: 50, ended: 90 }))).toBe(true)
    expect(await kept()).toEqual([expect.objectContaining({ row_id: ID, person_name: null, ready_by: 'said_ready', ended_by: 'left' })])
  })
})
