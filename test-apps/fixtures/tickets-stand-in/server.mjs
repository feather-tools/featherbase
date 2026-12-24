// A stand-in for the Tickets app a client installs from its own repository. The platform itself turns a comment into a
// ticket, raises a ticket for each MotherDuck account to link and for each difference a master sync finds, and clears
// its own links to tickets when the app is removed. This app has the shape those four rely on, and nothing else.
export const platformVersion = '2026-10'

const [TICKET, REQUEST, TYPE] = ['tickets.ticket', 'tickets.request', 'tickets.ticket_type']
const DONE = ['Resolved', 'Closed']
const list = value => JSON.parse(value ?? '[]')

function given(ctx, keys) {
  const unknown = Object.keys(ctx.payload).find(key => !keys.includes(key))
  if (unknown) ctx.reject(`Unknown field ${unknown}`)
  return ctx.payload
}
function supportOnly(ctx, what) {
  if (!list(ctx.settings.support_users).includes(ctx.user)) ctx.reject(`Only support may ${what}`)
}
const change = async (ctx, p, values) =>
  ({ ticket: await ctx.documents.update(TICKET, { row_id: p.row_id, updated_at: p.updated_at, ...values }) })

export const actions = {
  async create(ctx) {
    const p = given(ctx, ['title', 'original', 'kind', 'details', 'raiser', 'parent_ticket'])
    const raiser = p.raiser ?? ctx.user
    if (raiser !== ctx.user && !ctx.roles.includes('System Manager')) ctx.reject('Only a System Manager may raise a ticket for someone else')
    const details = p.details ?? {}
    const [type] = p.kind ? await ctx.documents.list(TYPE, { fields: ['states', 'routing'], filters: [['type_key', '=', p.kind]] }) : []
    if (p.kind && !type) ctx.reject(`${p.kind} is not a ticket type`)
    // A type may name who its tickets go to: the row of a linked Table that matches one of the ticket's details.
    const route = type?.routing ? JSON.parse(type.routing) : null
    const [to] = route ? await ctx.documents.list(route.table, { fields: [route.person], filters: [[route.match, '=', details[route.field]], [route.primary, '=', true]] }) : []
    const ticket = await ctx.documents.create(TICKET, { title: p.title, owner: raiser, kind: p.kind ?? 'generic',
      ticket_state: type ? type.states.split('\n')[0] : 'New', ...(to ? { assigned_to: to[route.person] } : {}), ...(p.parent_ticket ? { parent_ticket: p.parent_ticket } : {}) })
    await ctx.documents.create(REQUEST, { row_id: ticket.row_id, original: p.original, details_json: JSON.stringify(details) })
    if (raiser !== ctx.user) await ctx.documents.handOver(REQUEST, ticket.row_id, raiser)
    return { ticket }
  },
  async edit(ctx) {
    const { details, ...p } = given(ctx, ['row_id', 'updated_at', 'assigned_to', 'details', 'parent_ticket'])
    supportOnly(ctx, 'change a ticket')
    if (details) {
      const request = await ctx.documents.get(REQUEST, p.row_id)
      await ctx.documents.update(REQUEST, { row_id: request.row_id, updated_at: request.updated_at,
        details_json: JSON.stringify({ ...JSON.parse(request.details_json), ...details }) })
    }
    return change(ctx, p, p)
  },
  async resolve(ctx) {
    const p = given(ctx, ['row_id', 'updated_at', 'reason', 'reference'])
    supportOnly(ctx, 'resolve a ticket')
    const ticket = await ctx.documents.get(TICKET, p.row_id)
    if (ticket.kind === 'access') ctx.reject('Access must be completed through its own steps')
    return change(ctx, p, { ticket_state: 'Resolved' })
  },
  async reopen(ctx) {
    const p = given(ctx, ['row_id', 'updated_at', 'reason'])
    supportOnly(ctx, 'reopen a ticket')
    if (!DONE.includes((await ctx.documents.get(TICKET, p.row_id)).ticket_state)) ctx.reject('Only a resolved ticket can be reopened')
    return change(ctx, p, { ticket_state: 'In progress' })
  },
}
