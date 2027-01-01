// #1951: a Person's Description through an agent, and the notes people keep on a Person as comments. What it reads as on
// screen, and that it is no part of the line a person is chosen by, is the person-line scenario
// (apps/web/test/scenarios/person-line.test.tsx). Made-up people.
import { expect } from 'vitest'
import { test } from './pg-test'
import { makePerson } from './fixtures'
import { connectAgent, issueToken } from './agent-driver'
import { sql } from '../src/db'

type Row = Record<string, unknown> & { row_id: string; updated_at: string }
const LINE = 'Brother of the managing director; based in the Kochi office'

test('an agent reads that a Person has a Description, writes one and reads it back', async ({ admin }) => {
  const ravi = await makePerson({ full_name: 'Ravi Kumar', email: 'ravi@example.test' })
  const agent = await connectAgent(await issueToken(admin))
  const { columns } = await agent.ok<{ columns: { name: string; type: string; required?: boolean }[] }>('describe_table', { table: 'Person' })
  expect(columns.find((c) => c.name === 'description')).toMatchObject({ name: 'description', type: 'Text' })
  const before = await agent.ok<Row>('get_row', { table: 'Person', id: ravi })
  expect(before.description ?? null).toBeNull()
  const saved = await agent.ok<Row>('update_row', { table: 'Person', id: ravi, values: { description: LINE }, updated_at: before.updated_at })
  expect(saved.description).toBe(LINE)
  expect((await agent.ok<Row>('get_row', { table: 'Person', id: ravi })).description).toBe(LINE)
})

test('a Person is not listed by their Description, and need not have one', async () => {
  expect(await sql`select in_list_view, reqd, hidden, read_only, tier from column_def where parent = 'Person' and column_name = 'description'`)
    .toEqual([{ in_list_view: false, reqd: false, hidden: false, read_only: false, tier: 'basic' }])
})

test('a note about a Person is a comment on their record, from the screen or through an agent', async ({ admin }) => {
  const ravi = await makePerson({ full_name: 'Ravi Kumar', email: 'ravi@example.test' })
  const agent = await connectAgent(await issueToken(admin))
  await agent.ok('comment_on_row', { table: 'Person', id: ravi, text: 'Visits the Kochi office on Fridays' })
  const { may, comments } = await agent.ok<{ may: { comment: boolean }; comments: { content: string }[] }>('get_row_context', { table: 'Person', id: ravi })
  expect(may.comment).toBe(true)
  expect(comments.map((c) => c.content)).toEqual(['Visits the Kochi office on Fridays'])
  const activity = await admin.get<{ comments: { content: string }[] }>(`/api/activity/Person/${ravi}`)
  expect(activity.comments.map((c) => c.content)).toEqual(['Visits the Kochi office on Fridays'])
})
