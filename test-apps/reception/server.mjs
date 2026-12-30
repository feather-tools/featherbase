// #1806: a made-up app whose requests change only through its own actions, as a real app's tickets do. The tests
// of what an agent can do through an app (apps/server/test/scenarios/agent-access-apps.test.ts) run against it.
import { AsyncLocalStorage } from 'node:async_hooks'

export const platformVersion = '2026-10'

const HANDLER = 'Reception Handler'
const REQUEST = 'reception.request'
/** Set while one of the actions below saves, so the validator can tell its save from a plain change to the row. */
const acting = new AsyncLocalStorage()

function text(ctx, value, label) {
  if (typeof value !== 'string' || !value.trim()) ctx.reject(`${label} is required`, { [label.toLowerCase()]: 'Required' })
  return value.trim()
}
function fields(ctx, allowed) {
  const payload = ctx.payload
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) ctx.reject('Expected an object')
  const unknown = Object.keys(payload).find((key) => !allowed.includes(key))
  if (unknown) ctx.reject(`Reception takes no "${unknown}" here; it takes ${allowed.join(', ')}`)
  return payload
}

export const validators = {
  [REQUEST](ctx) {
    if (acting.getStore()) return
    const guarded = ['title', 'details', 'assigned_to', 'request_state']
    if (ctx.isNew || guarded.some((column) => (ctx.old?.[column] ?? null) !== (ctx.row[column] ?? null)))
      ctx.reject('Change a request through Reception: raise, edit, assign or reopen it there')
  },
}

export const actions = {
  raise: (ctx) => acting.run(true, async () => {
    const payload = fields(ctx, ['title', 'details'])
    const request = await ctx.documents.create(REQUEST, { title: text(ctx, payload.title, 'Title'), details: payload.details ?? null, request_state: 'Open' })
    return { request }
  }),
  edit: (ctx) => acting.run(true, async () => {
    const payload = fields(ctx, ['request', 'title', 'details', 'updated_at'])
    const id = text(ctx, payload.request, 'Request')
    const values = { row_id: id, updated_at: text(ctx, payload.updated_at, 'Updated_at') }
    if (payload.title !== undefined) values.title = text(ctx, payload.title, 'Title')
    if (payload.details !== undefined) values.details = payload.details
    return { request: await ctx.documents.update(REQUEST, values) }
  }),
  assign: (ctx) => acting.run(true, async () => {
    const payload = fields(ctx, ['request', 'person', 'updated_at'])
    if (!ctx.roles.includes(HANDLER)) ctx.reject('Only a Reception Handler assigns a request')
    return { request: await ctx.documents.update(REQUEST, { row_id: text(ctx, payload.request, 'Request'), updated_at: text(ctx, payload.updated_at, 'Updated_at'), assigned_to: text(ctx, payload.person, 'Person') }) }
  }),
  reopen: (ctx) => acting.run(true, async () => {
    const payload = fields(ctx, ['request', 'updated_at'])
    return { request: await ctx.documents.update(REQUEST, { row_id: text(ctx, payload.request, 'Request'), updated_at: text(ctx, payload.updated_at, 'Updated_at'), request_state: 'Open' }) }
  }),
  remove: (ctx) => acting.run(true, async () => {
    const payload = fields(ctx, ['request', 'updated_at'])
    if (!ctx.roles.includes(HANDLER)) ctx.reject('Only a Reception Handler removes a request')
    await ctx.documents.delete(REQUEST, text(ctx, payload.request, 'Request'), text(ctx, payload.updated_at, 'Updated_at'))
    return { removed: payload.request }
  }),
}

export const reads = {
  async open_requests(ctx) {
    const rows = await ctx.documents.list(REQUEST, { fields: ['row_id', 'title', 'assigned_to', 'updated_at'], filters: [['request_state', '=', 'Open']], order_by: 'created_at desc' })
    return { requests: rows }
  },
}
