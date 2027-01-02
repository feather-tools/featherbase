// #1982: who may call a route is said where the route is registered, ahead of its handler:
//
//   app.post('/api/enqueue_job', access.systemManager, async (c) => { ... })
//
// The declaration runs the check before the handler, so a handler cannot forget it, and it can be
// read back from the registered routes, so a route that says nothing is found
// (test/declared-access-guard.test.ts). "Anyone signed in" and "public" are said on purpose too,
// never by leaving the declaration out.
import type { Hono, MiddlewareHandler } from 'hono'
import { assertAdminRequest } from './app-rights'
import { AppError } from './errors'
import { assertSystemManager } from './permissions'
import { who, type Env } from './route-context'

export type Access =
  /** No session is needed. `why` says what makes that right. */
  | { who: 'public'; why: string }
  /** Anyone signed in. What they may see or change is decided further in, by their roles and rows. */
  | { who: 'signed-in' }
  /** Only a System Manager (or the Administrator). */
  | { who: 'system-manager' }
  /** #1772: a System Manager, or whoever holds the Admin's job that names this route (admin-duties.ts). */
  | { who: 'admin-duty' }

const declared = new WeakMap<object, Access>()

function declare(stated: Access, check: MiddlewareHandler<Env>): MiddlewareHandler<Env> {
  declared.set(check, stated)
  return check
}

export const access = {
  public(why: string): MiddlewareHandler<Env> {
    if (!why.trim()) throw new Error('A public route says why it is open')
    return declare({ who: 'public', why }, (_c, next) => next())
  },
  /** The session itself is resolved by the `/api/*` middleware (index.ts); a route registered ahead of it has none. */
  signedIn: declare({ who: 'signed-in' }, (c, next) => {
    if (!c.get('user')) throw new AppError('AuthenticationError', 'Sign in first')
    return next()
  }),
  systemManager: declare({ who: 'system-manager' }, async (c, next) => {
    await assertSystemManager(who(c))
    await next()
  }),
  /** The job is found by the route as registered, so the two can't name different ones. */
  adminDuty: declare({ who: 'admin-duty' }, async (c, next) => {
    await assertAdminRequest(who(c), `${c.req.method === 'HEAD' ? 'GET' : c.req.method} ${c.req.routePath}`)
    await next()
  }),
}

/** Hono's own name for the handler it wraps when a group of routes is mounted with its own error handler
 *  (`Hono.route`, hono/utils/constants, which the package does not export). */
const WRAPPED = '__COMPOSED_HANDLER'

/** What a registered handler declared, if it is one of `access`'s. */
export function declaredAccess(handler: unknown): Access | undefined {
  if (typeof handler !== 'function') return undefined
  return declared.get(handler) ?? declaredAccess((handler as unknown as Record<string, unknown>)[WRAPPED])
}

export interface EntryPoint {
  /** `POST /api/enqueue_job`: the method and the path as registered. */
  route: string
  method: string
  path: string
  access: Access | undefined
}

/** Every route `app` answers, once each, with what it declared. A middleware is not a route: something registered
 *  for every method on a path ending in `*`, or a catch-all `/*` a page navigation falls through. */
export function entryPoints(app: Pick<Hono<Env>, 'routes'>): EntryPoint[] {
  const found = new Map<string, EntryPoint>()
  for (const { method, path, handler } of app.routes) {
    if (path.endsWith('*') && (method === 'ALL' || path === '/*')) continue
    const route = `${method} ${path}`
    const entry = found.get(route) ?? { route, method, path, access: undefined }
    entry.access ??= declaredAccess(handler)
    found.set(route, entry)
  }
  return [...found.values()]
}
