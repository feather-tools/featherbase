// Repairs, a made-up app: report something broken, and follow it until it is fixed. The platform's tests and the
// made-up site run it, so each part here is one a test or a person clicking through needs, and no more.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ActionRow, RuntimeActionContext, RuntimeReadContext } from '@featherbase/sdk'

const REPAIR = 'repairs.repair'
const REQUEST = 'repairs.request'
const EVENT = 'repairs.event'
const STATES = ['New', 'Started', 'Done']
const DESK = 'Repairs Desk'

interface Validation { row: ActionRow; old?: ActionRow; user: string; isNew: boolean; reject(message: string): never }
export const platformVersion = '2026-10'

// Every write goes through an action: the Admin's own save, rename and delete are refused, even for Administrator.
const acting = new AsyncLocalStorage<string>()
const throughAnAction = (ctx: Validation) => { if (acting.getStore() !== ctx.user) ctx.reject('Use an action of Repairs') }
export const validators = {
  [REPAIR]: throughAnAction,
  [REQUEST]: throughAnAction,
  [EVENT]: (ctx: Validation) => { throughAnAction(ctx); if (!ctx.isNew) ctx.reject('The history of a repair is never changed') },
}
export const destructiveGuards = Object.fromEntries([REPAIR, REQUEST, EVENT].map(table =>
  [table, (ctx: Validation) => ctx.reject('A repair and its history cannot be renamed or deleted')]))

const isDesk = (ctx: { roles: readonly string[] }) => ctx.roles.includes(DESK)
const mayMove = (ctx: { user: string; roles: readonly string[] }, repair: ActionRow) => isDesk(ctx) || repair.assigned_to === ctx.user
function payload(ctx: RuntimeReadContext | RuntimeActionContext, keys: string[]): ActionRow {
  const given = (ctx.payload ?? {}) as ActionRow
  if (Object.keys(given).some(key => !keys.includes(key))) ctx.reject('Unknown field')
  return given
}
function words(ctx: RuntimeReadContext | RuntimeActionContext, value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) ctx.reject(`${label} is required`)
  return (value as string).trim()
}
const record = (ctx: RuntimeActionContext, repair: string, happened: string, more: { note?: string; person?: string } = {}) =>
  ctx.documents.create(EVENT, { repair, happened, ...more, by: ctx.user, at: new Date().toISOString() })
/** The repair as it is now: refused when someone changed it since the caller read it. */
async function current(ctx: RuntimeActionContext, given: ActionRow) {
  const repair = await ctx.documents.get(REPAIR, words(ctx, given.row_id, 'Repair'))
  return { ...repair, updated_at: given.updated_at } as ActionRow
}
const save = async (ctx: RuntimeActionContext, repair: ActionRow, values: ActionRow) =>
  ({ repair: await ctx.documents.update(REPAIR, { row_id: repair.row_id, updated_at: repair.updated_at, ...values }) })

const handlers: Record<string, (ctx: RuntimeActionContext) => Promise<unknown>> = {
  async report(ctx) {
    const given = payload(ctx, ['title', 'details', 'place'])
    const repair = await ctx.documents.create(REPAIR, { title: words(ctx, given.title, 'What is broken'), reported_by: ctx.user,
      repair_state: 'New', ...(given.place ? { place: String(given.place) } : {}) })
    // What the reporter wrote is theirs and the desk's; whoever is given the repair reads it too.
    await ctx.documents.create(REQUEST, { row_id: repair.row_id, details: words(ctx, given.details, 'What happened') })
    return { repair }
  },
  async assign(ctx) {
    const given = payload(ctx, ['row_id', 'updated_at', 'assigned_to'])
    if (!isDesk(ctx)) ctx.reject('Only the repairs desk gives a repair to someone')
    const repair = await current(ctx, given)
    const person = given.assigned_to ? String(given.assigned_to) : null
    const id = String(repair.row_id)
    const saved = await save(ctx, repair, { assigned_to: person })
    await ctx.documents.setReaders(REQUEST, id, person && person !== repair.reported_by ? [person] : [])
    await record(ctx, id, person ? 'Assigned' : 'Unassigned', person ? { person } : {})
    if (person && person !== repair.assigned_to && person !== ctx.user) await ctx.mail.toPerson(person, {
      subject: `Repair assigned to you: ${repair.title}`, body: `${ctx.userName} gave you a repair: ${repair.title}`,
      path: `?repair=${encodeURIComponent(id)}`, ref_table: REPAIR, reference_name: id })
    return saved
  },
  async move(ctx) {
    const given = payload(ctx, ['row_id', 'updated_at', 'state', 'note'])
    const repair = await current(ctx, given)
    if (!mayMove(ctx, repair)) ctx.reject('Only the repairs desk and the person given it move a repair')
    if (!STATES.includes(String(given.state))) ctx.reject('Unknown state')
    const saved = await save(ctx, repair, { repair_state: given.state })
    await record(ctx, String(repair.row_id), String(given.state), given.note ? { note: String(given.note) } : {})
    return saved
  },
}
export const actions = Object.fromEntries(Object.entries(handlers).map(([name, handler]) =>
  [name, (ctx: RuntimeActionContext) => acting.run(ctx.user, () => handler(ctx))]))

const listed = ['row_id', 'title', 'reported_by', 'repair_state', 'assigned_to', 'place', 'updated_at']
/** The rows of the Tables an administrator linked, as this person may read them: where a repair can be. */
async function places(ctx: RuntimeReadContext): Promise<string[]> {
  const linked = JSON.parse(ctx.settings.linked_tables ?? '[]') as string[]
  const found = await Promise.all(linked.map(table => ctx.documents.list(table, { fields: ['row_id'], limit_page_length: 500 })))
  return found.flat().map(row => String(row.row_id)).sort()
}
const answered = async (ctx: RuntimeReadContext, answer: ActionRow, people: unknown[]) =>
  ({ answer: { ...answer, names: await ctx.people.names([...new Set(people.filter(Boolean).map(String))]) } })

export const reads = {
  async session(ctx: RuntimeReadContext) {
    return { answer: { user: ctx.user, name: ctx.userName, desk: isDesk(ctx), places: await places(ctx) } }
  },
  /** How many rows of a linked Table match, as this person may read them; null when they may not. */
  async count(ctx: RuntimeReadContext) {
    const { table, filters } = payload(ctx, ['table', 'filters']) as { table: string; filters: [string, string, unknown][] }
    return { answer: { count: await ctx.documents.count(table, filters) } }
  },
  async list(ctx: RuntimeReadContext) {
    const repairs = await ctx.documents.list(REPAIR, { fields: listed, order_by: 'row_id desc', limit_page_length: 500 })
    return answered(ctx, { repairs }, repairs.flatMap(repair => [repair.reported_by, repair.assigned_to]))
  },
  async detail(ctx: RuntimeReadContext) {
    const id = words(ctx, payload(ctx, ['row_id']).row_id, 'Repair')
    const repair = await ctx.documents.get(REPAIR, id)
    const history = await ctx.documents.list(EVENT, { fields: ['row_id', 'happened', 'note', 'person', 'by', 'at'], filters: [['repair', '=', id]], order_by: 'row_id asc', limit_page_length: 500 })
    // Read as the caller: nobody else's private report comes back. A list leaves out a row that is only shared.
    const [request] = await ctx.documents.isReader(REQUEST, id) ? [await ctx.documents.get(REQUEST, id)] : await ctx.documents.list(REQUEST, { fields: ['row_id', 'details'], filters: [['row_id', '=', id]], limit_page_length: 1 })
    return answered(ctx, { repair, history, may_move: mayMove(ctx, repair), ...(request ? { details: request.details } : {}) },
      [repair.reported_by, repair.assigned_to, ...history.flatMap(event => [event.person, event.by])])
  },
}
