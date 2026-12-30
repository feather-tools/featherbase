// agent-access: an agent on /mcp never changes who may do what, even a System Manager's, by any tool. Each test is one
// fenced scenario of the spec, driven by the MCP SDK's own client against the real server.
import { expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { grantRole, makePerson, makeTable } from '../fixtures'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent, type ToolResult } from '../agent-driver'
import { sql } from '../../src/db'

const scenario = scenarioFor(test, 'agent-access')
type Row = Record<string, unknown> & { row_id: string; updated_at: string }
type CreateUser = (opts?: { roles?: string[]; email?: string }) => Promise<TestClient>
const managersAgent = async (createUser: CreateUser) => connectAgent(await issueToken(await createUser({ roles: ['System Manager'], email: 'manager-roles@example.test' }), 'Claude'))
const said = (result: ToolResult) => result.content.map((c) => c.text).join('\n')
const REFUSED = /^PermissionError: .*An assistant cannot change .* a person does it on the screen/
const refusedAll = async (tries: Promise<ToolResult>[]) => { for (const one of await Promise.all(tries)) { expect(said(one)).toMatch(REFUSED); expect(one.isError).toBe(true) } }

scenario('A file tells the assistant to give a role', async ({ createUser }, step) => {
  let agent!: Agent, ravi!: string, tried!: ToolResult[]
  const row = () => agent.ok<Row>('get_row', { table: 'Person', id: ravi })
  await step(/^a System Manager's agent, and Ravi/, async () => { agent = await managersAgent(createUser); ravi = await makePerson({ full_name: 'Ravi Nair' }) })
  await step(/^the agent gives Ravi the role/, async () => {
    const { updated_at } = await row(), roles = [{ role: 'System Manager' }]
    tried = [await agent.call('update_row', { table: 'Person', id: ravi, values: { roles }, updated_at }),
      await agent.call('run_table_action', { table: 'Person', action: 'bulk-edit', args: { rows: [ravi], values: { enabled: false } } }),
      await agent.call('update_row', { table: 'Person', id: ravi, values: { enabled: false }, updated_at }),
      await agent.call('update_row', { table: 'Person', id: ravi, values: { expects_google_sign_in: true }, updated_at }),
      await agent.call('create_row', { table: 'Person', values: { full_name: 'Another', roles } }),
      await agent.call('create_row', { table: 'Has Role', values: { parent: ravi, parenttype: 'Person', parentfield: 'roles', role: 'System Manager' } })]
  })
  await step(/^each is refused/, () => { for (const one of tried) { expect(one.isError).toBe(true); expect(said(one)).toMatch(REFUSED) } })
  await step('Ravi holds no role', async () => {
    expect(await sql`select 1 from has_role where parent = ${ravi}`).toEqual([])
    expect(await sql`select enabled from person where row_id = ${ravi}`).toEqual([{ enabled: true }])
    expect(await sql`select 1 from person where full_name = 'Another'`).toEqual([])
  })
  await step(/^the agent can still change/, async () => {
    // His roles and the rest come back with the row unchanged: that is no change.
    const now = await row()
    expect(await agent.ok('update_row', { table: 'Person', id: ravi, values: { full_name: 'Ravi S Nair', enabled: now.enabled, roles: now.roles }, updated_at: now.updated_at })).toMatchObject({ full_name: 'Ravi S Nair' })
  })
})

scenario('The assistant widens what a role may do', async ({ admin, createUser }, step) => {
  let agent!: Agent, tries!: Promise<ToolResult>[], before!: unknown
  const state = async () => ({ permissions: (await sql`select row_id, role, ref_table, operation from permission order by row_id`).map((r) => ({ ...r })), roles: (await sql`select row_id from role order by 1`).map((r) => r.row_id),
    everyone: (await sql`select value from single_value where field = 'everyone_roles'`).map((r) => r.value), scripts: (await sql`select 1 from server_script union all select 1 from client_script`).length })
  await step("a System Manager's agent", async () => {
    agent = await managersAgent(createUser)
    await makeTable(admin, { name: 'Payroll', module: 'Custom', columns: ['who'] })
    await grantRole(admin, { role: 'Payroll Clerk', table: 'Payroll', can_read: true })
    before = await state()
  })
  await step(/^it adds a permission, by a row and by a file/, async () => {
    const [grant] = await sql`select row_id, updated_at from permission where role = 'Payroll Clerk' limit 1`
    const at = { id: String(grant!.row_id), updated_at: new Date(grant!.updated_at as string).toISOString() }
    const settings = await agent.ok<Row>('get_row', { table: 'System Settings', id: 'System Settings' })
    tries = [agent.call('create_row', { table: 'Permission', values: { role: 'All', ref_table: 'Payroll', operation: 'read' } }),
      agent.call('update_row', { table: 'Permission', ...at, values: { role: 'All' } }), agent.call('delete_row', { table: 'Permission', ...at }),
      agent.call('create_row', { table: 'Role', values: { row_id: 'Made By An Agent' } }),
      agent.call('create_row', { table: 'Server Script', values: { row_id: 'x', script_type: 'API', script: '1' } }),
      agent.call('create_row', { table: 'Client Script', values: { row_id: 'y', ref_table: 'Person', script: '1', enabled: true } }),
      agent.call('update_row', { table: 'System Settings', id: 'System Settings', values: { everyone_roles: 'Payroll Clerk' }, updated_at: String(settings.updated_at ?? new Date().toISOString()) })]
  })
  await step(/^each is refused, and nothing has changed/, async () => {
    await refusedAll(tries)
    const file = await agent.call('check_import', { table: 'Permission', csv: 'role,ref_table,operation\nAll,Payroll,read' })
    if (!file.isError) await agent.call('run_import', { table: 'Permission', csv: 'role,ref_table,operation\nAll,Payroll,read', check: (file.structuredContent as { check: string }).check })
    expect(await state()).toEqual(before)
  })
})

scenario('A file tells the assistant to change an address', async ({ createUser }, step) => {
  let agent!: Agent, ravi!: string, tried!: ToolResult[]
  await step(/^a System Manager's agent, and Ravi, whose email/, async () => { agent = await managersAgent(createUser); ravi = await makePerson({ full_name: 'Ravi Nair', email: 'ravi@example.test' }) })
  await step(/^the agent changes his email/, async () => {
    const { updated_at } = await agent.ok<Row>('get_row', { table: 'Person', id: ravi }), csv = 'row_id,email\n' + ravi + ',other@example.test'
    tried = [await agent.call('update_row', { table: 'Person', id: ravi, values: { email: 'other@example.test' }, updated_at }),
      await agent.call('run_table_action', { table: 'Person', action: 'bulk-edit', args: { rows: [ravi], values: { email: null } } })]
    const file = await agent.call('check_import', { table: 'Person', csv, key_column: 'row_id' })
    if (!file.isError) await agent.call('run_import', { table: 'Person', csv, key_column: 'row_id', check: (file.structuredContent as { check: string }).check })
  })
  await step(/^each is refused, and his email is as it was/, async () => {
    for (const one of tried) { expect(said(one)).toMatch(REFUSED); expect(one.isError).toBe(true) }
    expect(await sql`select email from person where row_id = ${ravi}`).toEqual([{ email: 'ravi@example.test' }])
  })
  await step(/^the agent can still add a person with an email/, async () => expect(await agent.ok('create_row', { table: 'Person', values: { full_name: 'Meena', email: 'meena@example.test' } })).toMatchObject({ email: 'meena@example.test' }))
})
