// The record panel's own Activity (components/ActivityTimeline): what was said, whom the record was shared with and what
// changed, in the order it happened. The form's Activity tab is the kit's Comments (activity-timeline.test.tsx).
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { RecordShares } from 'shared'
import { rowHref } from 'shared'
import { sql } from 'server/src/db'
import { makeTable, patchDoc } from 'server/test/fixtures'
import { connectAgent, issueToken } from 'server/test/agent-driver'
import { test, expect, renderApp } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'
import { afterEach } from 'vitest'

let stopBridge: ReturnType<typeof bridgeRealtime> | undefined
afterEach(() => { stopBridge?.(); stopBridge = undefined })

test('says who commented, who tagged it, whom it was shared with until when, and nothing of a creation twice', async ({ admin, createUser }) => {
  const COURSE = await makeTable(admin, { name: 'Course', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  const PLACE = await makeTable(admin, { name: 'Course Place', id_pattern: 'prompt', title_column: 'title', enable_discussion: true,
    columns: ['title', { column_name: 'course', column_type: 'Reference', reference_table: 'Course', in_list_view: true }] })
  await admin.post(COURSE.url, { row_id: 'C1', title: 'Weaving' })
  await admin.post(PLACE.url, { row_id: 'P1', title: 'Loom By The Door', course: 'C1' })
  const suresh = await createUser({ fullName: 'Suresh Example', roles: [] })
  const nobody = await createUser({ fullName: 'Nobody Yet', roles: [] })
  await sql`update "person" set full_name = null where row_id = ${nobody.user!}`
  for (const [id, by, content] of [['c1', 'Administrator', 'Ask @[Suresh Example] about the loom'], ['c2', nobody.user!, 'It squeaks']] as const)
    await sql`insert into comment ${sql({ row_id: id, created_by: by, updated_by: by, submission_status: 'draft', ref_table: 'Course Place', ref_name: 'P1', content })}`
  await admin.post('/api/shares', { table: 'Course Place', row_id: 'P1', person: suresh.user, may: 'view', ends_on: '2099-01-31' })
  const [share] = (await admin.get<RecordShares>('/api/shares/Course Place/P1')).shares
  await patchDoc(admin, `/api/shares/${share!.id}`, { may: 'edit' })
  await admin.fetch(`/api/shares/${share!.id}`, { method: 'DELETE' })
  await admin.post('/api/tags', { table: 'Course Place', row_id: 'P1', tag: 'urgent' })
  await admin.fetch('/api/tags/Course Place/P1/urgent', { method: 'DELETE' })
  // What an agent's creation leaves beside the row, only to carry its mark.
  await sql`insert into version ${sql({ row_id: 'v-made', created_by: 'Administrator', updated_by: 'Administrator', submission_status: 'draft', ref_table: 'Course Place', ref_name: 'P1',
    data: sql.json({ created: true, agent: { token_id: 't', token_label: 'Desk agent' } }) as never })}`

  stopBridge = bridgeRealtime()
  await renderApp(rowHref('Course', 'C1'), admin)
  fireEvent.click(await screen.findByRole('tab', { name: 'Links' }))
  fireEvent.click(await within(await screen.findByTestId('record-links')).findByRole('link', { name: 'Loom By The Door' }))
  const timeline = await within(await screen.findByTestId('record-panel')).findByTestId('activity-timeline')
  const said = async (words: string) => waitFor(() => expect(timeline).toHaveTextContent(words))
  await said('shared this with Suresh Example, to view, until 31-Jan-2099')
  await said('changed the share with Suresh Example: to edit, until 31-Jan-2099')
  await said('took this back from Suresh Example')
  await said('added the tag urgent')
  await said('removed the tag urgent')
  await said('Ask @[Suresh Example] about the loom')
  expect(within(timeline).getByText('@[Suresh Example]')).toHaveClass('text-action')
  const [byAdministrator, byNobody] = within(timeline).getAllByTestId('comment-initials')
  expect(byAdministrator).toHaveTextContent('A')
  expect(byNobody).toHaveTextContent('·')
  expect(within(timeline).getByTestId('activity-created')).toHaveTextContent(/Administrator created this via Desk agent · /)
  expect(timeline.textContent?.match(/created/g)).toHaveLength(1)
  // Someone else tags it while the panel is open.
  await waitFor(() => expect(JSON.parse(document.documentElement.dataset.realtimeChannels ?? '[]')).toContain('row:Course Place:P1'))
  await admin.post('/api/tags', { table: 'Course Place', row_id: 'P1', tag: 'squeaks' })
  await said('added the tag squeaks')
})

// #1955
test('marks a comment an assistant wrote, and one it changed, as it marks a change', async ({ admin }) => {
  const COURSE = await makeTable(admin, { name: 'Course', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  const PLACE = await makeTable(admin, { name: 'Course Place', id_pattern: 'prompt', title_column: 'title', enable_discussion: true,
    columns: ['title', { column_name: 'course', column_type: 'Reference', reference_table: 'Course', in_list_view: true }] })
  await admin.post(COURSE.url, { row_id: 'C1', title: 'Weaving' })
  await admin.post(PLACE.url, { row_id: 'P1', title: 'Loom By The Door', course: 'C1' })
  const agent = await connectAgent(await issueToken(admin, 'Desk agent'))
  const byHand = (content: string) => admin.post<{ row_id: string; updated_at: string }>('/api/table/Comment', { ref_table: 'Course Place', ref_name: 'P1', content })
  await byHand('It squeaks')
  const reworded = await byHand('Ask someone')
  await agent.ok('update_row', { table: 'Comment', id: reworded.row_id, values: { content: 'Ask the carpenter' }, updated_at: reworded.updated_at })
  await agent.ok('comment_on_row', { table: 'Course Place', id: 'P1', text: 'Oiled today' })

  await renderApp(rowHref('Course', 'C1'), admin)
  fireEvent.click(await screen.findByRole('tab', { name: 'Links' }))
  fireEvent.click(await within(await screen.findByTestId('record-links')).findByRole('link', { name: 'Loom By The Door' }))
  const timeline = await within(await screen.findByTestId('record-panel')).findByTestId('activity-timeline')
  await waitFor(() => expect(within(timeline).getAllByTestId('activity-comment')).toHaveLength(3))
  const [squeaks, ask, oiled] = within(timeline).getAllByTestId('activity-comment')
  expect(squeaks).toHaveTextContent(/Administrator commented · /)
  expect(ask).toHaveTextContent(/Administrator commented, edited via Desk agent · /)
  expect(oiled).toHaveTextContent(/Administrator commented via Desk agent · /)
})
