// #1982: who may call a route is said where the route is registered (src/declared-access.ts).
// These are the form's own promises, on a small app of the test's own; the guard beside this file
// (declared-access-guard.test.ts) holds the real server to them.
import { Hono } from 'hono'
import { describe, expect, test } from 'vitest'
import { access, declaredAccess, entryPoints } from '../src/declared-access'
import { errorResponse } from '../src/errors'
import type { Env } from '../src/route-context'
import type { SessionUser } from '../src/auth'

const signedInAs = (row_id: string) => ({ row_id }) as SessionUser

function smallApp() {
  const app = new Hono<Env>()
  app.onError((err, c) => errorResponse(c, err))
  app.get('/open', access.public('a health check has no one to sign in'), (c) => c.text('open'))
  app.get('/mine', access.signedIn, (c) => c.text('mine'))
  app.use('/after/*', async (c, next) => {
    c.set('user', signedInAs('Administrator'))
    await next()
  })
  app.get('/after/mine', access.signedIn, (c) => c.text(`mine: ${c.get('user').row_id}`))
  app.get('/after/managers', access.systemManager, (c) => c.text('managers'))
  app.get('/after/undeclared', (c) => c.text('whoever'))
  return app
}

describe('access declared where a route is registered', () => {
  test('a public route answers a caller with no session', async () => {
    const res = await smallApp().request('/open')
    expect([res.status, await res.text()]).toEqual([200, 'open'])
  })

  test('a signed-in route refuses a caller with no session, and never reaches its handler', async () => {
    const res = await smallApp().request('/mine')
    expect(res.status).toBe(401)
    expect(await res.json()).toEqual({ error: { type: 'AuthenticationError', message: 'Sign in first' } })
  })

  test('a signed-in route answers whoever is signed in', async () => {
    const res = await smallApp().request('/after/mine')
    expect([res.status, await res.text()]).toEqual([200, 'mine: Administrator'])
  })

  test('a System Manager route answers the Administrator', async () => {
    const res = await smallApp().request('/after/managers')
    expect([res.status, await res.text()]).toEqual([200, 'managers'])
  })

  test('each route is listed once with what it declared; a middleware is not a route', () => {
    expect(entryPoints(smallApp())).toEqual([
      { route: 'GET /open', method: 'GET', path: '/open', access: { who: 'public', why: 'a health check has no one to sign in' } },
      { route: 'GET /mine', method: 'GET', path: '/mine', access: { who: 'signed-in' } },
      { route: 'GET /after/mine', method: 'GET', path: '/after/mine', access: { who: 'signed-in' } },
      { route: 'GET /after/managers', method: 'GET', path: '/after/managers', access: { who: 'system-manager' } },
      { route: 'GET /after/undeclared', method: 'GET', path: '/after/undeclared', access: undefined },
    ])
  })

  test('a declaration is still read on a group of routes mounted with its own error handler', () => {
    const group = new Hono<Env>()
    group.onError((err, c) => errorResponse(c, err))
    group.post('/group/run', access.systemManager, (c) => c.text('ran'))
    const app = new Hono<Env>().route('/', group)
    expect(entryPoints(app)).toEqual([{ route: 'POST /group/run', method: 'POST', path: '/group/run', access: { who: 'system-manager' } }])
  })

  test('a public route says why', () => {
    expect(() => access.public('  ')).toThrow('A public route says why it is open')
  })

  test('a plain handler declares nothing', () => {
    expect(declaredAccess(() => undefined)).toBeUndefined()
  })
})
