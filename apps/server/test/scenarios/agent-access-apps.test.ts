// #1806: what an agent does through an app, driven by the MCP SDK's own client against the real server with the
// made-up app Desk (test-apps/desk) installed. Each test is one fenced scenario of the agent-access spec, or of
// trusted-runtime-packages where it is about what an app declares.
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent, type ToolResult } from '../agent-driver'
import { discoverPackages } from '../../src/runtime-packages'
import { sql } from '../../src/db'

const scenario = scenarioFor(test, 'agent-access')
const appScenario = scenarioFor(test, 'trusted-runtime-packages')

const DESK = resolve('../..', 'test-apps/desk')
const HANDLER = 'Desk Handler'
const LABEL = 'Claude on my laptop'

type CreateUser = (opts?: { roles?: string[]; fullName?: string; email?: string }) => Promise<TestClient>
type Request = { row_id: string; title: string; assigned_to: string | null; updated_at: string }
type Operation = { name: string; description: string | null; input?: Record<string, string>; destructive?: boolean }
type Offered = { apps: { app: string; title: string; actions: Operation[]; reads: Operation[] }[] }
type Version = { created_by: string; data: { created?: boolean; changed: [string, unknown, unknown][]; agent?: { token_label: string } } }

async function installDesk(admin: TestClient) {
  expect(await discoverPackages([DESK])).toEqual([])
  await admin.post('/api/install_app', { name: 'desk' })
}

/** Someone who can use Desk, and their agent. */
async function deskUser(createUser: CreateUser, roles: string[] = []) {
  const user = await createUser({ roles })
  return { user, agent: await connectAgent(await issueToken(user, LABEL)) }
}

let keys = 0
const act = (agent: Agent, action: string, payload: Record<string, unknown>, key = `key-${++keys}`) =>
  agent.call('run_app_action', { app: 'desk', action, payload, idempotency_key: key })
const done = async <T>(result: Promise<ToolResult>) => {
  const answer = await result
  if (answer.isError) throw new Error(answer.content.map((c) => c.text).join('\n'))
  return (answer.structuredContent as { result: T }).result
}
const raise = (agent: Agent, title: string, key?: string) => done<{ request: Request }>(act(agent, 'raise', { title }, key)).then((r) => r.request)
const stored = async (id: string) => (await sql`select title, assigned_to, created_by from desk.request where row_id = ${id}`)[0] as { title: string; assigned_to: string | null; created_by: string } | undefined
const words = (result: ToolResult) => result.content.map((c) => c.text).join('\n')
const history = (admin: TestClient, id: string) =>
  admin.get<{ versions: Version[] }>(`/api/activity/desk.request/${id}`).then((a) => a.versions)

describe('agent-access', () => {
  scenario('The agent learns what Desk offers', async ({ admin, createUser }, step) => {
    let agent!: Agent, desk!: Offered['apps'][number]
    await step('the user can use the app "Desk"', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
    })
    await step('the agent asks what the user\'s apps let it do', async () => {
      const offered = await agent.ok<Offered>('list_app_actions')
      desk = offered.apps.find((a) => a.app === 'desk')!
    })
    await step('"Desk" is listed with raising, correcting and assigning a request', () => {
      expect(desk).toMatchObject({ app: 'desk', title: 'Desk' })
      expect(desk.actions.map((a) => a.name)).toEqual(expect.arrayContaining(['raise', 'edit', 'assign']))
      expect(desk.reads.map((r) => r.name)).toEqual(['open_requests'])
    })
    await step('correcting a request says it needs the request, the new wording and the version the agent read', () => {
      const edit = desk.actions.find((a) => a.name === 'edit')!
      expect(edit.description).toMatch(/Correct a request's wording/)
      expect(Object.keys(edit.input!)).toEqual(['request', 'title', 'details', 'updated_at'])
    })
    await step('removing a request is marked as destroying something', () => {
      expect(desk.actions.find((a) => a.name === 'remove')).toMatchObject({ destructive: true })
      expect(desk.actions.find((a) => a.name === 'edit')).not.toHaveProperty('destructive')
    })
  })

  scenario('An app the user cannot use is not listed', async ({ admin, createUser }, step) => {
    let agent!: Agent, offered!: Offered
    await step('the user cannot use the app "Desk"', async () => {
      await installDesk(admin)
      // Everyone may read a request of their own; taking that away closes Desk to this user.
      await sql`delete from permission where ref_table = 'desk.request' and role = 'All'`
      ;({ agent } = await deskUser(createUser))
    })
    await step('the agent asks what the user\'s apps let it do', async () => { offered = await agent.ok<Offered>('list_app_actions') })
    await step('"Desk" is not listed', async () => {
      expect(offered.apps.map((a) => a.app)).not.toContain('desk')
      // Asking for it by name says no more, and running one of its actions is refused as on the API.
      expect((await agent.ok<Offered>('list_app_actions', { app: 'desk' })).apps).toEqual([])
      const refused = await act(agent, 'raise', { title: 'Printer jammed' })
      expect(refused.isError).toBe(true)
      expect(words(refused)).toMatch(/PermissionError/)
    })
  })

  scenario('A request is raised and its wording corrected through the app', async ({ admin, createUser }, step) => {
    let user!: TestClient, agent!: Agent, request!: Request
    await step('the user can use the app "Desk"', async () => {
      await installDesk(admin)
      ;({ user, agent } = await deskUser(createUser))
    })
    await step('the agent raises the request "Printer jamed" through Desk', async () => { request = await raise(agent, 'Printer jamed') })
    await step('the agent corrects its wording to "Printer jammed" through Desk', async () => {
      await done(act(agent, 'edit', { request: request.row_id, title: 'Printer jammed', updated_at: request.updated_at }))
    })
    await step('the request reads "Printer jammed"', async () => expect(await stored(request.row_id)).toMatchObject({ title: 'Printer jammed', created_by: user.user }))
    await step('its history shows the user raised and corrected it, each marked as made through an agent', async () => {
      const versions = await history(admin, request.row_id)
      expect(versions).toHaveLength(2)
      for (const version of versions) expect(version).toMatchObject({ created_by: user.user, data: { agent: { token_label: LABEL } } })
      expect(versions[0]!.data.created).toBe(true)
      expect(versions[1]!.data.changed).toEqual([['title', 'Printer jamed', 'Printer jammed']])
    })
  })

  scenario('A plain change is refused where the app must be used', async ({ admin, createUser }, step) => {
    let agent!: Agent, request!: Request, result!: ToolResult
    await step('a request "Printer jammed" the user raised in Desk', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
      request = await raise(agent, 'Printer jammed')
    })
    await step('the agent changes its wording to "Printer broken" as a plain change to the row', async () => {
      result = await agent.call('update_row', { table: 'desk.request', id: request.row_id, values: { title: 'Printer broken' }, updated_at: request.updated_at })
    })
    await step('the request still reads "Printer jammed"', async () => expect(await stored(request.row_id)).toMatchObject({ title: 'Printer jammed' }))
    await step('the agent is told to change a request through Desk', () => {
      expect(result.isError).toBe(true)
      expect(words(result)).toMatch(/ValidationError: Change a request through Desk/)
    })
  })

  scenario('A handler\'s agent assigns a request', async ({ admin, createUser }, step) => {
    let agent!: Agent, request!: Request, priya!: TestClient
    await step('a request "Printer jammed" the user raised in Desk', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser, [HANDLER]))
      request = await raise(agent, 'Printer jammed')
    })
    await step('the user is one of Desk\'s handlers', () => {})
    await step('the agent assigns the request to the colleague "Priya" through Desk', async () => {
      priya = await createUser({ fullName: 'Priya' })
      await done(act(agent, 'assign', { request: request.row_id, person: priya.user, updated_at: request.updated_at }))
    })
    await step('the request is assigned to "Priya"', async () => expect(await stored(request.row_id)).toMatchObject({ assigned_to: priya.user }))
  })

  scenario('The app\'s refusal reaches the agent', async ({ admin, createUser }, step) => {
    let agent!: Agent, request!: Request, result!: ToolResult
    await step('a request "Printer jammed" the user raised in Desk', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
      request = await raise(agent, 'Printer jammed')
    })
    await step('the user is not one of Desk\'s handlers', () => {})
    await step('the agent assigns the request to the colleague "Priya" through Desk', async () => {
      const priya = await createUser({ fullName: 'Priya' })
      result = await act(agent, 'assign', { request: request.row_id, person: priya.user, updated_at: request.updated_at })
    })
    await step('the request is assigned to no one', async () => expect(await stored(request.row_id)).toMatchObject({ assigned_to: null }))
    await step('the agent is told only a handler assigns a request', () => {
      expect(result.isError).toBe(true)
      expect(words(result)).toBe('ValidationError: Only a Desk Handler assigns a request')
      expect(result.structuredContent).toEqual({ error: { type: 'ValidationError', message: 'Only a Desk Handler assigns a request' } })
    })
  })

  scenario('A correction made on an old version is refused', async ({ admin, createUser }, step) => {
    let agent!: Agent, request!: Request, result!: ToolResult
    await step('a request "Printer jammed" the user raised in Desk', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
      request = await raise(agent, 'Printer jammed')
    })
    await step('a handler has corrected its wording to "Printer jammed on floor 2" since the agent read it', async () => {
      const handler = await deskUser(createUser, [HANDLER])
      await done(act(handler.agent, 'edit', { request: request.row_id, title: 'Printer jammed on floor 2', updated_at: request.updated_at }))
    })
    await step('the agent corrects its wording to "Printer broken" through Desk, with the version it read', async () => {
      result = await act(agent, 'edit', { request: request.row_id, title: 'Printer broken', updated_at: request.updated_at })
    })
    await step('the request still reads "Printer jammed on floor 2"', async () => expect(await stored(request.row_id)).toMatchObject({ title: 'Printer jammed on floor 2' }))
    await step('the agent is told the request was changed since it was read', () => {
      expect(result.isError).toBe(true)
      expect(words(result)).toMatch(/ConflictError/)
    })
  })

  scenario('A request raised twice with one key is raised once', async ({ admin, createUser }, step) => {
    let agent!: Agent, first!: Request, second!: Request
    await step('the user can use the app "Desk"', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
    })
    await step('the agent raises the request "Printer jammed" through Desk', async () => { first = await raise(agent, 'Printer jammed', 'raise-once') })
    await step('the agent sends the very same call again', async () => { second = await raise(agent, 'Printer jammed', 'raise-once') })
    await step('there is one request "Printer jammed"', async () => {
      expect(await sql`select row_id from desk.request where title = 'Printer jammed'`).toHaveLength(1)
    })
    await step('both calls gave the same request', async () => {
      expect(second).toEqual(first)
      // The same key with other words is refused, as on the API: a key names one call.
      const other = await act(agent, 'raise', { title: 'Badge lost' }, 'raise-once')
      expect(words(other)).toBe('ConflictError: Idempotency key was already used with a different payload')
    })
  })

  scenario('The agent reads the user\'s open requests', async ({ admin, createUser }, step) => {
    let agent!: Agent, answer!: { result: { requests: Request[] } }
    await step('a request "Printer jammed" the user raised in Desk', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
      await raise(agent, 'Printer jammed')
    })
    await step('a request "Badge lost" a colleague raised, which the user may not see', async () => {
      await raise((await deskUser(createUser)).agent, 'Badge lost')
    })
    await step('the agent asks Desk for the open requests', async () => { answer = await agent.ok('run_app_read', { app: 'desk', read: 'open_requests', payload: {} }) })
    await step('it gets "Printer jammed"', () => expect(answer.result.requests.map((r) => r.title)).toContain('Printer jammed'))
    await step('it does not get "Badge lost"', () => expect(answer.result.requests.map((r) => r.title)).toEqual(['Printer jammed']))
  })
})

describe('trusted-runtime-packages', () => {
  appScenario('An action its app does not describe is still offered', async ({ admin, createUser }, step) => {
    let agent!: Agent, offered!: Offered
    await step('the user can use the app "Desk"', async () => {
      await installDesk(admin)
      ;({ agent } = await deskUser(createUser))
    })
    await step('Desk does not describe reopening a request', () => {})
    await step('the agent asks what the user\'s apps let it do', async () => { offered = await agent.ok<Offered>('list_app_actions', { app: 'desk' }) })
    await step('reopening a request is listed by name, as not described by its app', () => {
      expect(offered.apps[0]!.actions.find((a) => a.name === 'reopen')).toEqual({ name: 'reopen', description: null })
    })
  })
})
