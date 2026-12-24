// #1806: what an app says about its own actions, as an agent working for the user reads it. One fenced scenario
// of the trusted-runtime-packages spec, with the made-up app Reception (test-apps/reception).
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { connectAgent, issueToken, type Agent } from '../agent-driver'
import { discoverPackages } from '../../src/runtime-packages'

const scenario = scenarioFor(test, 'trusted-runtime-packages')

type Offered = { apps: { app: string; actions: { name: string; description: string | null }[] }[] }

describe('trusted-runtime-packages', () => {
  scenario('An action its app does not describe is still offered', async ({ admin, createUser }, step) => {
    let agent!: Agent, offered!: Offered
    await step('the user can use the app "Reception"', async () => {
      expect(await discoverPackages([resolve('../..', 'test-apps/reception')])).toEqual([])
      await admin.post('/api/install_app', { name: 'reception' })
      agent = await connectAgent(await issueToken(await createUser()))
    })
    await step('Reception does not describe reopening a request', () => {})
    await step('the agent asks what the user\'s apps let it do', async () => { offered = await agent.ok<Offered>('list_app_actions', { app: 'reception' }) })
    await step('reopening a request is listed by name, as not described by its app', () => {
      expect(offered.apps[0]!.actions.find((a) => a.name === 'reopen')).toEqual({ name: 'reopen', description: null })
    })
  })
})
