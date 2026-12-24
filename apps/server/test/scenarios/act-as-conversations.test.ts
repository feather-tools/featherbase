// act-as's fenced scenario about a person's own questions and notes (#1654).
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
  scenario('Priya acts as Meena', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof actAsWorld>>, record!: { table: string; row_id: string }, question!: string, call!: Promise<unknown>
    await step('Meena keeps the note "Ask for a raise" on her own row only for herself, and is asked "Is it counted?" on it', async () => {
      w = await actAsWorld(admin, createUser)
      await makeTable(admin, { name: 'Shelf Count', columns: ['note'] })
      await grantRole(admin, { role: 'All', table: 'Shelf Count', can_read: true, can_create: true })
      await grantRole(admin, { role: 'All', table: 'Comment', can_read: true, can_create: true })
      record = { table: 'Shelf Count', row_id: (await w.meena.post<{ row_id: string }>('/api/save_row', { table: 'Shelf Count', row: { note: 'Aisle 4' } })).row_id }
      await say(w.meena, record, 'Ask for a raise', { kind: 'Note', only_me: true })
      question = await ask(w.arun, record, w.meena, 'Is it counted?')
    })
    let shown!: string[], may!: string[]
    await step('Priya, acting as Meena, looks at the row and tries to answer the question', async () => {
      await start(w.priya, w.meena.user)
      const comments = await seen(w.priya, record)
      shown = comments.map((c) => c.content)
      may = comments[0]!.may
      call = answer(w.priya, record, question, 'Yes')
      await call.catch(() => {})
    })
    await step('Priya sees the question and not the note', async () => expect(shown).toEqual(['Is it counted?']))
    await step('the answer is refused, and the question stays open', async () => {
      await expectRefused(call, 403, 'acting as someone')
      expect(may).not.toContain('reply')
      expect((await sql`select question_state from comment where row_id = ${question}`)[0]!.question_state).toBe('Open')
    })
  })
})
