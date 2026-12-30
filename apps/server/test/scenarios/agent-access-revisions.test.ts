// agent-access: the revisions of the protocol an agent may speak, and the version of Featherbase it is told (#1927). Each
// test is one fenced scenario of the spec, driven by the MCP SDK's own client against the real server.
import { afterEach, expect } from 'vitest'
import { test } from '../pg-test'
import { grantRole, makeTable } from '../fixtures'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent, type ToolResult } from '../agent-driver'
import { overrideVariable } from '../../src/env'

const scenario = scenarioFor(test, 'agent-access')
const SITE = ['FEATHERBASE_VERSION', 'FEATHERBASE_INSTANCE', 'RAILWAY_GIT_COMMIT_SHA'] as const
afterEach(() => { for (const name of SITE) overrideVariable(name, undefined) })

scenario('Two assistants of one person, one of them older', async ({ admin, createUser }, step) => {
  let agents!: Agent[], got!: { tools: unknown; customer: Record<string, unknown>; refused: ToolResult }[]
  await step(/^Asha's agent that speaks the newest revision/, async () => {
    await makeTable(admin, { name: 'Customer', module: 'Custom', columns: ['customer_name'] })
    await grantRole(admin, { role: 'Customer Keeper', table: 'Customer', can_read: true })
    const token = await issueToken(await createUser({ roles: ['Customer Keeper'] }))
    agents = [await connectAgent(token, 'newest'), await connectAgent(token, 'before')]
    expect(agents.map((agent) => agent.client.getProtocolEra())).toEqual(['modern', 'legacy'])
  })
  await step(/^each lists the tools/, async () => {
    const { row_id: id } = await admin.post<{ row_id: string }>('/api/table/Customer', { customer_name: 'Acme Traders' })
    got = []
    for (const agent of agents) got.push({
      tools: (await agent.client.listTools()).tools,
      customer: await agent.ok('get_row', { table: 'Customer', id }),
      refused: await agent.call('create_row', { table: 'Person', values: { full_name: 'Someone' } }),
    })
  })
  await step(/^both got the same tools/, () => {
    expect(got[0]!.tools).toEqual(got[1]!.tools)
    expect(got.map((one) => one.customer.customer_name)).toEqual(['Acme Traders', 'Acme Traders'])
  })
  await step(/^both were refused/, () => {
    expect(got[0]!.refused).toMatchObject({ isError: true, structuredContent: { error: { type: 'PermissionError' } } })
    expect(got[0]!.refused.content).toEqual(got[1]!.refused.content)
  })
})

scenario('Is this site up to date?', async ({ createUser }, step) => {
  let token!: string, about!: { version: string; running_since: string }
  const ask = async () => {
    const agent = await connectAgent(token)
    about = await agent.ok('about_this_site')
    expect(agent.client.getServerVersion()!.version).toBe(about.version)
  }
  await step(/^a client's site that runs/, async () => {
    overrideVariable('FEATHERBASE_VERSION', '2026-12-30-5d8fd0d9a')
    overrideVariable('FEATHERBASE_INSTANCE', 'made_up_client/tickets-only')
    overrideVariable('RAILWAY_GIT_COMMIT_SHA', 'c11e47c0de')
    token = await issueToken(await createUser())
  })
  await step(/^Asha asks her agent/, ask)
  await step(/^it says "2026-12-30-5d8fd0d9a"/, () => {
    expect(about.version).toBe('2026-12-30-5d8fd0d9a')
    expect(Date.parse(about.running_since)).toBeLessThanOrEqual(Date.now())
  })
  await step(/^where the platform's version is not known/, async () => {
    overrideVariable('FEATHERBASE_VERSION', undefined)
    await ask()
    expect(about.version).toBe('unknown')
  })
})
