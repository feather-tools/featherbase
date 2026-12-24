// #1806 (ADR 0036): nothing a person can do is left out of an agent's reach by accident. Every `/api` route the
// server registers has a decision in src/mcp-reach.ts: the tool that reaches it, or the reason it stays with the
// person. A new route with no decision fails here, and so does a decision that names a route or a tool that is
// not there.
import { describe, expect } from 'vitest'
import { test } from './pg-test'
import { app } from '../src/index'
import { LEFT_OUT, REACH, TOOLS_WITHOUT_A_ROUTE } from '../src/mcp-reach'
import { connectAgent, issueToken } from './agent-driver'

/** Every `/api` route, as "METHOD /path". Middleware (registered for every method) is no route. */
const routes = () => [...new Set(app.routes.filter((r) => r.method !== 'ALL' && r.path.startsWith('/api/')).map((r) => `${r.method} ${r.path}`))].sort()
const namedTools = () => new Set(Object.values(REACH).flatMap((reach) => ('tools' in reach ? reach.tools : [])))

describe('#1806 every API route is decided for agents', () => {
  test('each route has a decision: add a line to src/mcp-reach.ts for a new one', () => {
    expect(routes().filter((route) => !Object.hasOwn(REACH, route))).toEqual([])
  })

  test('no decision is left for a route that is gone', () => {
    const registered = new Set(routes())
    expect(Object.keys(REACH).filter((route) => !registered.has(route))).toEqual([])
  })

  test('a decision names tools that exist, and every tool is named by a route it reaches', async ({ admin }) => {
    const listed = (await (await connectAgent(await issueToken(admin))).client.listTools()).tools.map((t) => t.name).sort()
    const named = namedTools()
    expect([...named].filter((tool) => !listed.includes(tool))).toEqual([])
    expect(listed.filter((tool) => !named.has(tool) && !TOOLS_WITHOUT_A_ROUTE.includes(tool))).toEqual([])
    expect(TOOLS_WITHOUT_A_ROUTE.filter((tool) => !listed.includes(tool) || named.has(tool))).toEqual([])
  })

  test('a route left to the person says why, in a sentence', () => {
    for (const [route, reach] of Object.entries(REACH)) if ('out' in reach) expect(LEFT_OUT[reach.out], route).toMatch(/\.$/)
    // Every reason is used: one nothing points at is a decision nobody made.
    const used = new Set(Object.values(REACH).flatMap((reach) => ('out' in reach ? [reach.out] : [])))
    expect(Object.keys(LEFT_OUT).filter((reason) => !used.has(reason as keyof typeof LEFT_OUT))).toEqual([])
  })

  test('nothing that makes or changes a way in is reachable: tokens, connections, service accounts, sign-in', () => {
    const ways = Object.entries(REACH).filter(([route]) => /access_tokens|agent-(auth|connections)|service_accounts|identities|password|view_as|login|oauth/.test(route))
    expect(ways.length).toBeGreaterThan(30)
    for (const [route, reach] of ways) expect('out' in reach, route).toBe(true)
  })
})
