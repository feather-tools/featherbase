// act-as's fenced scenario about a person's own questions (#1654).
import { afterEach, describe, expect } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { sql } from '../../src/db'
import { expectRefused, grantRole, makeTable } from '../fixtures'
import { actAsWorld, removeActAsApps, start } from '../act-as-app'
import { answer, ask, say, seen } from '../conversation-world'

const scenario = scenarioFor(test, 'act-as')
afterEach(removeActAsApps)

describe('act-as', () => {
  scenario("The person's own comment stays as they wrote it", async ({ admin, createUser }, step) => {
    const w = await actAsWorld(admin, createUser)
    let record!: { table: string; row_id: string }, own!: string
    const tries: Promise<unknown>[] = []
    await step(/^Meena commented "Counted on Monday" on a shelf count, and Priya is acting as Meena/, async () => {
      await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
      await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
      await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true, can_write: true, can_delete: true })
      record = { table: 'Shelf Count', row_id: (await w.meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
      own = await say(w.meena, record, 'Counted on Monday')
      await start(w.priya, w.meena.user)
    })
    await step(/^Priya tries to change the comment to "Counted on Tuesday", and then to delete it/, async () => {
      const { updated_at } = await w.priya.get<{ updated_at: string }>(`/api/table/Comment/${own}`)
      tries.push(w.priya.post('/api/save_row', { table: 'Comment', row: { row_id: own, updated_at, content: 'Counted on Tuesday' } }), w.priya.delete(`/api/table/Comment/${own}`))
    })
    await step(/^both are refused, and the comment still says "Counted on Monday"/, async () => {
      for (const one of tries) await expectRefused(one, 403, 'acting as someone')
      expect((await sql`select content, retired_at from comment where row_id = ${own}`)[0]).toMatchObject({ content: 'Counted on Monday', retired_at: null })
    })
  })

  scenario('Priya acts as Meena', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof actAsWorld>>, record!: { table: string; row_id: string }, question!: string, call!: Promise<unknown>
    await step('Meena is asked "Is it counted?" on her own row', async () => {
      w = await actAsWorld(admin, createUser)
      await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
      await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
      await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true })
      record = { table: 'Shelf Count', row_id: (await w.meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
      question = await ask(w.arun, record, w.meena, 'Is it counted?')
    })
    let may!: string[]
    await step('Priya, acting as Meena, looks at the row and tries to answer the question', async () => {
      await start(w.priya, w.meena.user)
      may = (await seen(w.priya, record))[0]!.may
      call = answer(w.priya, record, question, 'Yes')
      await call.catch(() => {})
    })
    await step('the answer is refused, and the question stays open', async () => {
      await expectRefused(call, 403, 'acting as someone')
      expect(may).not.toContain('reply')
      expect((await sql`select question_state from comment where row_id = ${question}`)[0]!.question_state).toBe('Open')
    })
  })

  test("a tester changes and deletes what they wrote while acting, and nothing the person wrote themselves (#1936)", async ({ admin, createUser }) => {
    const w = await actAsWorld(admin, createUser)
    await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
    await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
    await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true, can_write: true, can_delete: true })
    const record = { table: 'Shelf Count', row_id: (await w.meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
    const question = await ask(w.meena, record, w.arun, 'Is it counted?')
    await start(w.priya, w.meena.user)
    const [seenAs] = await seen(w.priya, record)
    expect(seenAs!.may.filter((may) => ['edit', 'change_kind', 'delete'].includes(may))).toEqual([])
    const change = async (edit: Record<string, unknown>) => w.priya.post('/api/save_row', { table: 'Comment', row: { row_id: question, updated_at: (await w.priya.get<{ updated_at: string }>(`/api/table/Comment/${question}`)).updated_at, ...edit } })
    await expectRefused(change({ kind: 'Note', asked_of: null }), 403, 'acting as someone')
    await expectRefused(w.priya.delete(`/api/table/Comment/${question}`), 403, 'acting as someone')
    await expectRefused(change({ content: 'Is it all counted?' }), 403, 'acting as someone')
    // The person's own plain comment is theirs too: neither its words nor the comment goes.
    const own = await say(w.meena, record, 'Counted on Monday')
    const [, ownAs] = await seen(w.priya, record)
    expect(ownAs!.may.filter((may) => ['edit', 'change_kind', 'delete'].includes(may))).toEqual([])
    const changeOwn = async (edit: Record<string, unknown>) => w.priya.post('/api/save_row', { table: 'Comment', row: { row_id: own, updated_at: (await w.priya.get<{ updated_at: string }>(`/api/table/Comment/${own}`)).updated_at, ...edit } })
    await expectRefused(changeOwn({ content: 'Counted on Tuesday' }), 403, 'acting as someone')
    await expectRefused(w.priya.delete(`/api/table/Comment/${own}`), 403, 'acting as someone')
    expect((await sql`select kind, content, question_state from comment where row_id = ${question}`)[0]).toMatchObject({ kind: 'Question', content: 'Is it counted?', question_state: 'Open' })
    // What the tester wrote while acting is theirs to change and take back.
    const acted = await say(w.priya, record, 'Checking as Meena')
    const mine = (await seen(w.priya, record)).find((c) => c.row_id === acted)!
    expect(mine.may).toEqual(expect.arrayContaining(['edit', 'delete']))
    await w.priya.post('/api/save_row', { table: 'Comment', row: { row_id: acted, updated_at: (await w.priya.get<{ updated_at: string }>(`/api/table/Comment/${acted}`)).updated_at, content: 'Checked as Meena' } })
    await w.priya.delete(`/api/table/Comment/${acted}`)
  })
})
