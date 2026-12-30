// #1806: what an agent does with a row beyond its values (retire it and bring it back, read what surrounds it,
// comment on it, assign, tag and share it), driven by the MCP SDK's own client against the real server. Each
// test is one fenced scenario of the agent-access spec.
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { grantRole, makeTable, tableRef } from '../fixtures'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent, type ToolResult } from '../agent-driver'
import { sql } from '../../src/db'

const scenario = scenarioFor(test, 'agent-access')

const CUSTOMER = tableRef('Customer')
const CLERK = 'Customer Clerk'
const LABEL = 'Claude on my laptop'

type CreateUser = (opts?: { roles?: string[]; fullName?: string; email?: string }) => Promise<TestClient>
type Row = Record<string, unknown> & { row_id: string; updated_at: string }
type Version = { created_by: string; data: { retirement?: { action: string; reason?: string }; sharing?: { action: string; person: string }; agent?: { token_label: string } } }
type Around = {
  may: Record<string, boolean>
  assignees: { id: string; name: string }[]
  tags: string[]
  comments: { content: string; created_by: string }[]
  history: Version[]
}

/** "Customer" with three customers, "Payroll" with one row, and a clerk who reads, adds and changes customers. */
async function setUp(admin: TestClient, clerk: Record<string, boolean> = {}) {
  await makeTable(admin, { name: 'Customer', module: 'Custom', track_changes: true, columns: [{ column_name: 'customer_name', column_type: 'Data', reqd: true }, 'city'] })
  await makeTable(admin, { name: 'Payroll', module: 'Custom', columns: ['employee'] })
  await grantRole(admin, { role: CLERK, table: 'Customer', can_read: true, can_write: true, can_create: true, ...clerk })
  // What the row's page asks of anyone who comments or assigns: the right to add a comment and a to-do.
  await grantRole(admin, { role: CLERK, table: ['Comment', 'ToDo'], can_read: true, can_create: true })
  const ids: Record<string, string> = {}
  for (const [name, city] of [['Acme Traders', 'Chennai'], ['Bala Stores', 'Chennai'], ['Coral Mart', 'Madurai']])
    ids[name!] = (await admin.post<Row>(CUSTOMER.url, { customer_name: name, city })).row_id
  const payroll = (await admin.post<Row>(tableRef('Payroll').url, { employee: 'Someone' })).row_id
  return { ids, payroll }
}

async function clerkAgent(createUser: CreateUser) {
  const user = await createUser({ roles: [CLERK] })
  return { user, agent: await connectAgent(await issueToken(user, LABEL)) }
}

const found = async (agent: Agent) => (await agent.ok<{ rows: Row[] }>('query_rows', { table: 'Customer' })).rows.map((r) => r.customer_name).sort()
const words = (result: ToolResult) => result.content.map((c) => c.text).join('\n')
const around = (agent: Agent, id: string) => agent.ok<Around>('get_row_context', { table: 'Customer', id })
const history = (admin: TestClient, id: string) => admin.get<{ versions: Version[] }>(`/api/activity/Customer/${id}`).then((a) => a.versions)
const retire = (agent: Agent, id: string) => agent.call('run_table_action', { table: 'Customer', id, action: 'retire', args: { reason: 'Closed down' } })

describe('agent-access', () => {
  scenario('A retired customer leaves the list and comes back', async ({ admin, createUser }, step) => {
    let user!: TestClient, agent!: Agent, coral = ''
    await step('the user may delete customers', async () => {
      coral = (await setUp(admin, { can_delete: true })).ids['Coral Mart']!
      ;({ user, agent } = await clerkAgent(createUser))
    })
    await step('the agent retires "Coral Mart", saying "Closed down"', async () => {
      const result = await retire(agent, coral)
      expect(result.isError, words(result)).toBeFalsy()
    })
    await step('"Coral Mart" is no longer among the customers the agent finds', async () => expect(await found(agent)).toEqual(['Acme Traders', 'Bala Stores']))
    await step('its history shows the user retired it, marked as made through an agent', async () => {
      const retired = (await history(admin, coral)).find((v) => v.data.retirement)
      expect(retired).toMatchObject({ created_by: user.user, data: { retirement: { action: 'retired', reason: 'Closed down' }, agent: { token_label: LABEL } } })
    })
    await step('the agent brings "Coral Mart" back', async () => { await agent.ok('run_table_action', { table: 'Customer', id: coral, action: 'reactivate' }) })
    await step('"Coral Mart" is among the customers the agent finds', async () => expect(await found(agent)).toContain('Coral Mart'))
  })

  scenario('Retiring without the right is refused', async ({ admin, createUser }, step) => {
    let agent!: Agent, coral = '', result!: ToolResult
    await step('the user may change customers but not delete them', async () => {
      coral = (await setUp(admin)).ids['Coral Mart']!
      ;({ agent } = await clerkAgent(createUser))
    })
    await step('the agent retires "Coral Mart", saying "Closed down"', async () => { result = await retire(agent, coral) })
    await step('"Coral Mart" is still among the customers the agent finds', async () => expect(await found(agent)).toContain('Coral Mart'))
    await step('the agent is told the user may not retire customers', () => {
      expect(result.isError).toBe(true)
      expect(words(result)).toMatch(/^PermissionError: /)
    })
  })

  scenario('The agent reads a customer\'s comments and who has it', async ({ admin, createUser }, step) => {
    let user!: TestClient, agent!: Agent, acme = '', answer!: Around
    await step('a colleague has commented "Call before delivery" on "Acme Traders"', async () => {
      acme = (await setUp(admin)).ids['Acme Traders']!
      ;({ user, agent } = await clerkAgent(createUser))
      await admin.post('/api/table/Comment', { ref_table: 'Customer', ref_name: acme, content: 'Call before delivery' })
    })
    await step('"Acme Traders" is assigned to the user', async () => { await admin.post('/api/assign', { table: 'Customer', row_id: acme, assign_to: user.user }) })
    await step('the agent asks what surrounds "Acme Traders"', async () => { answer = await around(agent, acme) })
    await step('it reads the comment "Call before delivery"', () => expect(answer.comments.map((c) => c.content)).toEqual(['Call before delivery']))
    await step('it reads that "Acme Traders" is assigned to the user', () => {
      expect(answer.assignees.map((a) => a.id)).toEqual([user.user])
      // What the user may do with the row now, as its page works it out.
      expect(answer.may).toMatchObject({ write: true, delete: false, retire: false, comment: true })
    })
  })

  scenario('The agent comments on a customer and assigns it', async ({ admin, createUser }, step) => {
    let user!: TestClient, agent!: Agent, acme = '', priya!: TestClient
    await step('the colleague "Priya", who can read customers', async () => {
      acme = (await setUp(admin)).ids['Acme Traders']!
      ;({ user, agent } = await clerkAgent(createUser))
      priya = await createUser({ roles: [CLERK], fullName: 'Priya' })
    })
    await step('the agent comments "Called, deliver on Friday" on "Acme Traders"', async () => {
      await agent.ok('comment_on_row', { table: 'Customer', id: acme, text: 'Called, deliver on Friday' })
    })
    await step('the agent assigns "Acme Traders" to "Priya"', async () => { await agent.ok('assign_row', { table: 'Customer', id: acme, assign_to: priya.user }) })
    await step('the comment on "Acme Traders" is the user\'s', async () => {
      expect((await around(agent, acme)).comments).toEqual([expect.objectContaining({ content: 'Called, deliver on Friday', created_by: user.user })])
    })
    await step('"Acme Traders" is assigned to "Priya"', async () => {
      expect((await priya.get<{ assignees: { id: string; name: string }[] }>(`/api/assignments/Customer/${acme}`)).assignees).toEqual([expect.objectContaining({ id: priya.user, name: 'Priya' })])
    })
  })

  scenario('The agent tags a customer and shares it', async ({ admin, createUser }, step) => {
    let user!: TestClient, agent!: Agent, acme = '', priya!: TestClient
    await step('the colleague "Priya", who cannot read customers', async () => {
      acme = (await setUp(admin)).ids['Acme Traders']!
      ;({ user, agent } = await clerkAgent(createUser))
      priya = await createUser({ fullName: 'Priya' })
    })
    await step('the agent tags "Acme Traders" as "priority"', async () => { await agent.ok('tag_row', { table: 'Customer', id: acme, tag: 'priority' }) })
    await step('the agent shares "Acme Traders" with "Priya" to view', async () => { await agent.ok('share_row', { table: 'Customer', id: acme, person: priya.user, may: 'view' }) })
    await step('"Acme Traders" carries the tag "priority"', async () => expect((await around(agent, acme)).tags).toEqual(['priority']))
    await step('"Priya" can open "Acme Traders"', async () => expect(await priya.get<Row>(CUSTOMER.rowUrl(acme))).toMatchObject({ customer_name: 'Acme Traders' }))
    await step('its history shows the user shared it, marked as made through an agent', async () => {
      const shared = (await history(admin, acme)).find((v) => v.data.sharing)
      expect(shared).toMatchObject({ created_by: user.user, data: { sharing: { action: 'shared', person: priya.user }, agent: { token_label: LABEL } } })
    })
  })

  scenario('A row the user cannot open takes no comment', async ({ admin, createUser }, step) => {
    let agent!: Agent, payroll = '', result!: ToolResult
    await step('the user cannot read "Payroll"', async () => {
      ;({ payroll } = await setUp(admin))
      ;({ agent } = await clerkAgent(createUser))
    })
    await step('the agent comments "Check this" on a payroll row', async () => { result = await agent.call('comment_on_row', { table: 'Payroll', id: payroll, text: 'Check this' }) })
    await step('the agent is refused', () => {
      expect(result.isError).toBe(true)
      expect(words(result)).toMatch(/^PermissionError: /)
    })
    await step('the payroll row has no comment', async () => expect(await sql`select row_id from comment where ref_table = 'Payroll'`).toEqual([]))
  })

  scenario('Running an app\'s action is flagged for approval', async ({ admin, createUser }, step) => {
    await setUp(admin)
    const { agent } = await clerkAgent(createUser)
    let tools: Record<string, { readOnlyHint?: boolean; destructiveHint?: boolean } | undefined> = {}
    await step('the agent\'s app lists what the agent can do', async () => {
      tools = Object.fromEntries((await agent.client.listTools()).tools.map((t) => [t.name, t.annotations]))
    })
    await step('listing what an app offers, reading from an app and reading what surrounds a row are marked as reading only', () => {
      for (const name of ['list_app_actions', 'run_app_read', 'list_table_actions', 'get_row_context']) expect(tools[name], name).toMatchObject({ readOnlyHint: true })
    })
    await step('running an app\'s action and running a row\'s action are marked as altering existing data', () => {
      for (const name of ['run_app_action', 'run_table_action']) expect(tools[name], name).toMatchObject({ readOnlyHint: false, destructiveHint: true })
    })
  })
})
