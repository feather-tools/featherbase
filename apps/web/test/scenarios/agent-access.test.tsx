// agent-access's scenarios a person reads on screen (#1101). Each test is one
// fenced scenario of openspec/specs/agent-access/spec.md, step by step,
// rendered in jsdom against the real in-process server, the agent driven by
// the MCP SDK's own client; the rest are in apps/server/test/scenarios/.
process.env.TZ = 'Asia/Kolkata'

import { tableSlug } from 'shared'
import { screen, waitFor, within } from '@testing-library/react'
import { describe } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { grantRole, makeTable, patchDoc, tableRef } from 'server/test/fixtures'
import { connectAgent, issueToken, type Agent } from 'server/test/agent-driver'
import { test, expect, renderSession } from '../pg-test'

const scenario = scenarioFor(test, 'agent-access')

const CUSTOMER = tableRef('Customer')
const CLERK = 'Customer Clerk'
type Row = { row_id: string; updated_at: string }

describe('agent-access', () => {
  scenario('A change through an agent is marked', async ({ admin, createUser }, step) => {
    let user!: TestClient
    let agent!: Agent
    let id = ''
    await step('the user has connected an agent with their access token labelled "Claude on my laptop"', async () => {
      await makeTable(admin, { name: 'Customer', module: 'Custom', track_changes: true, columns: ['customer_name', 'city'] })
      await grantRole(admin, { role: CLERK, table: 'Customer', can_read: true, can_write: true, can_create: true })
      id = (await admin.post<Row>(CUSTOMER.url, { customer_name: 'Acme Traders', city: 'Chennai' })).row_id
      user = await createUser({ fullName: 'Meena Iyer', roles: [CLERK] })
      agent = await connectAgent(await issueToken(user, 'Claude on my laptop'))
    })
    await step('the agent changes the city of "Acme Traders" to "Madurai"', async () => {
      const { updated_at } = await agent.ok<Row>('get_row', { table: 'Customer', id })
      await agent.ok('update_row', { table: 'Customer', id, values: { city: 'Madurai' }, updated_at })
    })
    let change!: HTMLElement
    await step('the change in its history is by the user', async () => {
      // Read by an administrator: a clerk may not read the Person directory, so
      // the Admin names the clerk "Unnamed person" to themselves (a finding of #1101).
      const { session } = await renderSession(`/featherbase/admin/table/${tableSlug('Customer')}/row/${id}`, admin)
      await session.click('Activity')
      const timeline = await screen.findByTestId('activity-timeline', {}, { timeout: 10_000 })
      await waitFor(() => {
        change = within(timeline).getAllByTestId('activity-version').find((e) => e.textContent?.includes('Chennai → Madurai'))!
        expect(within(change).getByRole('link', { name: 'Meena Iyer' })).toBeInTheDocument()
      })
    })
    await step('the history reads "edited via Claude on my laptop" after the user\'s name', () =>
      expect(change).toHaveTextContent(/^Meena Iyer edited via Claude on my laptop/))
  })
  // #1955: a comment says who wrote it, as a change does.
  const LABEL = 'Claude on my laptop'
  async function commentsWorld(admin: TestClient, createUser: (opts?: { roles?: string[]; fullName?: string }) => Promise<TestClient>) {
    await makeTable(admin, { name: 'Customer', module: 'Custom', columns: ['customer_name'] })
    await grantRole(admin, { role: CLERK, table: 'Customer', can_read: true })
    await grantRole(admin, { role: CLERK, table: 'Comment', can_read: true, can_create: true, can_write: true })
    const id = (await admin.post<Row>(CUSTOMER.url, { customer_name: 'Acme Traders' })).row_id
    const user = await createUser({ fullName: 'Meena Iyer', roles: [CLERK] })
    const agent = await connectAgent(await issueToken(user, LABEL))
    return {
      id, user, agent,
      byHand: (content: string) => user.post<Row>(tableRef('Comment').url, { ref_table: 'Customer', ref_name: id, content }),
      byAgent: (content: string) => agent.ok<Row>('comment_on_row', { table: 'Customer', id, text: content }),
    }
  }
  /** What stands beside a comment's writer on the record's page. */
  async function writerLine(admin: TestClient, id: string, words: string) {
    if (!screen.queryByTestId('activity-timeline')) {
      const { session } = await renderSession(`/featherbase/admin/table/${tableSlug('Customer')}/row/${id}`, admin)
      await session.click('Activity')
    }
    const said = await screen.findByText(words, {}, { timeout: 10_000 })
    return within(said.closest<HTMLElement>('[data-testid="activity-comment"]')!).getByTestId('comment-author').parentElement!
  }

  scenario('A comment through an agent is marked', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof commentsWorld>>
    await step('the user has connected an agent with their access token labelled "Claude on my laptop"', async () => { w = await commentsWorld(admin, createUser) })
    await step('the agent comments "Called, deliver on Friday" on "Acme Traders"', () => w.byAgent('Called, deliver on Friday'))
    await step('the user comments "Friday is fine" themselves', () => w.byHand('Friday is fine'))
    await step('"Called, deliver on Friday" reads "via Claude on my laptop" after the user\'s name', async () =>
      expect(await writerLine(admin, w.id, 'Called, deliver on Friday')).toHaveTextContent(/^Meena Iyer.*via Claude on my laptop$/))
    await step('"Friday is fine" carries no mark', async () => {
      const line = await writerLine(admin, w.id, 'Friday is fine')
      expect(line).toHaveTextContent(/^Meena Iyer/)
      expect(line).not.toHaveTextContent(/via|edited/)
    })
  })

  scenario('The agent rewords the user\'s comment', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof commentsWorld>>, comment!: Row
    await step('the user has commented "Friday is fine" themselves', async () => {
      w = await commentsWorld(admin, createUser)
      comment = await w.byHand('Friday is fine')
    })
    await step('their agent changes it to "Friday before noon is fine"', () =>
      w.agent.ok('update_row', { table: 'Comment', id: comment.row_id, values: { content: 'Friday before noon is fine' }, updated_at: comment.updated_at }))
    await step('the comment reads "edited via Claude on my laptop" after the user\'s name', async () =>
      expect(await writerLine(admin, w.id, 'Friday before noon is fine')).toHaveTextContent(/^Meena Iyer.*edited via Claude on my laptop$/))
  })

  scenario('The user rewords the agent\'s comment', async ({ admin, createUser }, step) => {
    let w!: Awaited<ReturnType<typeof commentsWorld>>, comment!: Row
    await step('their agent has commented "Called, deliver on Friday"', async () => {
      w = await commentsWorld(admin, createUser)
      comment = await w.byAgent('Called, deliver on Friday')
    })
    await step('the user changes it to "Called, deliver on Saturday"', () =>
      patchDoc(w.user, tableRef('Comment').rowUrl(comment.row_id), { content: 'Called, deliver on Saturday', updated_at: comment.updated_at }))
    await step('the comment reads "via Claude on my laptop, edited by hand" after the user\'s name', async () =>
      expect(await writerLine(admin, w.id, 'Called, deliver on Saturday')).toHaveTextContent(/^Meena Iyer.*via Claude on my laptop, edited by hand$/))
  })
})
