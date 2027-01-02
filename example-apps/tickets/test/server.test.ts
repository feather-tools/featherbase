// The server module against a stand-in for the platform's documents: who is told that a ticket is resolved, and what the
// email says; who raised a ticket for whom. Run in Node: `npm test`.
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { actions, reads, validators } from '../src/server.ts'

type Row = Record<string, any>
const NAMES: Row = { boss: 'Asha Menon', sup: 'Meera Nair', kavya: 'Kavya Iyer', arjun: 'Arjun Rao' }
const SETTINGS = { support_users: '["sup"]', assignees: '["arjun"]', verification_admins: '["sup"]', fulfillment_admins: '["sup"]', approval_routes: '{"South":["sup"]}', restricted_resources: '[]' }
let store: Record<string, Row[]>, readers: Record<string, string[]>, mails: { to: string; subject: string; body: string; path?: string }[], seq = 0
const reject = (message: string): never => { throw new Error(message) }
const rowsOf = (table: string) => (store[table] ??= [])
const readsPrivately = (user: string, table: string, id: string) => {
  const row = rowsOf(table).find((r) => r.row_id === id)
  return Boolean(row) && (!/request$|event$/.test(table) || /open_/.test(table) || user === 'sup' || user === 'boss' || row!.kept_by === user || (readers[`${table}/${id}`] ?? []).includes(user))
}
function context(user: string, payload: Row) {
  const list = async (table: string, { filters = [], limit_start = 0, limit_page_length = 20 }: Row = {}) => rowsOf(table)
    .filter((r) => filters.every(([c, op, v]: [string, string, any]) => (op === 'in' ? v.includes(r[c]) : r[c] === v))).slice(limit_start, limit_start + limit_page_length).map((r) => ({ ...r }))
  const get = async (table: string, id: string) => (readsPrivately(user, table, id) ? { ...rowsOf(table).find((r) => r.row_id === id)! } : reject(`${user} may not read ${table} ${id}`))
  const save = (table: string, row: Row, old?: Row) => {
    ;(validators as Row)[table]?.({ row, old, user, isNew: !old, reject })
    row.updated_at = `v${String(++seq).padStart(4, '0')}`
    store[table] = old ? rowsOf(table).map((r) => (r.row_id === row.row_id ? row : r)) : [...rowsOf(table), row]
    return { ...row }
  }
  return {
    user, userName: NAMES[user], roles: user === 'boss' ? ['System Manager'] : [], payload, settings: SETTINGS, reject,
    people: { names: async () => ({}), actorNames: async (ids: string[]) => Object.fromEntries(ids.map((id) => [id, NAMES[id] ?? null])), enabled: async (ids: string[]) => ids.filter((id) => id in NAMES) },
    mail: { leavesSite: true, reaches: async (id: string) => id !== 'rohan', mayRead: async (person: string, table: string, id: string) => readsPrivately(person, table, id), toPerson: async (to: string, message: Row) => { mails.push({ to, ...message } as (typeof mails)[number]) } },
    documents: {
      list, get, count: async () => 0, isReader: async (table: string, id: string) => (readers[`${table}/${id}`] ?? []).includes(user), activity: async () => ({ versions: [] }),
      create: async (table: string, values: Row) => save(table, { row_id: `${table}-${++seq}`, created_by: user, created_at: '2026-12-24T05:00:00Z', kept_by: user, ...values }),
      update: async (table: string, values: Row) => { const old = rowsOf(table).find((r) => r.row_id === values.row_id)!; assert.equal(values.updated_at, old.updated_at); return save(table, { ...old, ...values }, old) },
      handOver: async (table: string, id: string, person: string) => { store[table] = rowsOf(table).map((r) => (r.row_id === id ? { ...r, kept_by: person } : r)) },
      setReaders: async (table: string, id: string, people: string[]) => { readers[`${table}/${id}`] = people }, delete: async () => undefined,
    },
  }
}
const act = async (user: string, name: string, payload: Row) => (await (actions[name] as any)(context(user, payload))).ticket as Row
const on = (user: string, name: string, ticket: Row, more: Row = {}) => act(user, name, { row_id: ticket.row_id, updated_at: rowsOf('tickets.ticket').find((t) => t.row_id === ticket.row_id)!.updated_at, ...more })
const read = async (user: string, name: keyof typeof reads, payload: Row = {}) => (await (reads[name] as any)(context(user, payload))).answer as Row
const raise = (user: string, more: Row = {}) => act(user, 'create', { title: 'The chair is broken', original: 'Its left arm came off', ...more })
const DONE = { reason: 'Mended it', reference: 'The office' }
const LEAVE = { row_id: 'type-1', type_key: 'leave', label: 'Leave', enabled: true, states: 'Asked\nAgreed\nDeclined', done_states: 'Agreed\nDeclined', details_visible_to: 'private',
  transitions: JSON.stringify([{ state: 'Asked', action: 'Agree', next_state: 'Agreed', allowed: 'assignee' }, { state: 'Asked', action: 'Decline', next_state: 'Declined', allowed: 'assignee' }]) }
const VISIT = { row_id: 'type-2', type_key: 'visit', label: 'Visit', enabled: true, states: 'Asked\nVisited', done_states: 'Visited', details_visible_to: 'everyone' }
beforeEach(() => { store = { 'tickets.ticket_type': [LEAVE, VISIT] }; readers = {}; mails = []; seq = 0 })

test('whoever raised a ticket is told by email when it is resolved: what was asked, a link, and that it can be reopened', async () => {
  const t = await raise('kavya')
  await on('sup', 'resolve', t, DONE)
  assert.deepEqual(mails.map((m) => [m.to, m.subject, m.path]), [['kavya', 'Resolved: The chair is broken', `?ticket=${t.row_id}`]])
  assert.match(mails[0]!.body, /^Meera Nair resolved the ticket you raised\./)
  assert.match(mails[0]!.body, /What was asked:\nIts left arm came off/)
  assert.match(mails[0]!.body, /reopen it/i)
  assert.doesNotMatch(mails[0]!.body, /Mended it|Public update/, 'the reason is not a public update')
})
test('a public update is in it, where there is one', async () => {
  const t = await raise('kavya')
  await on('sup', 'edit', t, { public_update: 'A new arm is on it' })
  await on('sup', 'resolve', t, DONE)
  assert.match(mails[0]!.body, /Public update:\nA new arm is on it/)
})
test('nobody is emailed about their own click, and no other change of status sends one', async () => {
  const own = await raise('kavya')
  await on('kavya', 'resolve', own, { reason: 'It was nothing' })
  const t = await raise('kavya')
  await on('sup', 'start', t); await on('sup', 'hold', t, { reason: 'Parts' }); await on('sup', 'cancel', t, { reason: 'Twice' }); await on('sup', 'reopen', t, { reason: 'No' })
  assert.equal(mails.length, 0)
  await on('sup', 'resolve', t, DONE)
  assert.equal(mails.length, 1)
})
test('a private ticket\'s words go only to those who may read them', async () => {
  const t = await raise('kavya')
  // Its private row is no longer hers to read, whatever the reason.
  store['tickets.request'] = rowsOf('tickets.request').map((r) => ({ ...r, kept_by: 'nobody' }))
  await on('sup', 'resolve', t, DONE)
  assert.doesNotMatch(mails[0]!.body, /left arm/)
  assert.match(mails[0]!.body, /private, so it is left out/)
})
test('access given, a type\'s own done state and its own action tell them too; a refusal does not', async () => {
  const access = await raise('kavya', { kind: 'access', details: { email: 'k@example.test', resource: 'Orders', scope: 'Read' } })
  await on('sup', 'verify', access, { email: 'k@example.test', active: true, region: 'South', evidence: 'Asked HR' })
  await on('sup', 'decide', access, { decision: 'approved' })
  assert.equal(mails.length, 0)
  await on('sup', 'fulfill', access, { reference: 'Done by hand' })
  assert.equal(mails.length, 1)
  assert.doesNotMatch(mails[0]!.body, /reopen it/i, 'only support reopens an access request')
  const visit = await raise('kavya', { kind: 'visit' })
  await on('sup', 'edit', visit, { state: 'Visited' })
  assert.deepEqual([mails.length, mails[1]!.subject], [2, 'Visited: The chair is broken'])
  for (const action of ['Agree', 'Decline']) {
    const leave = await raise('kavya', { kind: 'leave' })
    store['tickets.ticket'] = rowsOf('tickets.ticket').map((r) => (r.row_id === leave.row_id ? { ...r, assigned_to: 'arjun' } : r)); readers[`tickets.request/${leave.row_id}`] = ['arjun']
    await on('arjun', 'transition', leave, { action })
  }
  assert.deepEqual(mails.slice(2).map((m) => m.subject), ['Agreed: The chair is broken'])
})
test('an administrator names a type\'s last states freely: one that ends undone tells nobody, and a real success does', async () => {
  const undone = ['Refused', 'Denied', 'Not approved', 'Withdrawn', 'Cancelled', 'Canceled', 'Rejected', 'Declined', 'Won\u2019t do', 'Wont fix', 'not_approved'], good = ['Won the bid', 'Wonderful', 'Delivered']
  store['tickets.ticket_type'] = [...undone, ...good].map((state, i) => ({ row_id: `t-${i}`, type_key: `t${i}`, label: `T${i}`, enabled: true, states: `Asked\n${state}`, done_states: state, details_visible_to: 'everyone' }))
  for (const [i, state] of [...undone, ...good].entries()) await on('sup', 'edit', await raise('kavya', { kind: `t${i}` }), { state })
  assert.deepEqual(mails.map((m) => m.subject.split(':')[0]!.toLowerCase()), good.map((x) => x.toLowerCase()))
})
test('one who may move a private ticket and not read it sends none of its words', async () => {
  const leave = await raise('kavya', { kind: 'leave' })
  store['tickets.ticket'] = rowsOf('tickets.ticket').map((r) => (r.row_id === leave.row_id ? { ...r, assigned_to: 'arjun' } : r))
  await on('arjun', 'transition', leave, { action: 'Agree' })
  assert.equal(mails.length, 1)
  assert.doesNotMatch(mails[0]!.body, /left arm/)
})

test('a System Manager raises a ticket for someone else, who then reads it, and who raised it is kept', async () => {
  const t = await raise('boss', { raiser: 'kavya' })
  assert.deepEqual([t.owner, t.created_by], ['kavya', 'boss'])
  const d = await read('kavya', 'detail', { row_id: t.row_id })
  assert.equal(d.details.original, 'Its left arm came off')
  assert.deepEqual([d.names.boss, d.names.kavya], ['Asha Menon', 'Kavya Iyer'])
  assert.deepEqual(d.moveHistory.map((e: Row) => [e.operation, e.by, JSON.parse(e.text).raiser]), [['raise_on_behalf', 'boss', 'kavya']])
  await on('sup', 'resolve', t, DONE)
  assert.deepEqual(mails.map((m) => m.to), ['kavya'])
  assert.match(mails[0]!.body, /resolved the ticket Asha Menon raised for you/)
})
test('who raised a ticket is changed with a reason, and the new one reads the ticket and that it was changed', async () => {
  const t = await raise('boss')
  await assert.rejects(on('boss', 'change_raiser', t, { new_raiser: 'kavya' }), /Reason/)
  await on('boss', 'change_raiser', t, { new_raiser: 'kavya', reason: 'It is hers' })
  const d = await read('kavya', 'detail', { row_id: t.row_id })
  assert.deepEqual([d.ticket.owner, d.ticket.created_by, d.details.original], ['kavya', 'boss', 'Its left arm came off'])
  assert.deepEqual(d.moveHistory.map((e: Row) => e.operation), ['change_raiser'])
  // On a private ticket the reason stays with support.
  assert.doesNotMatch(JSON.stringify(d), /It is hers/)
  assert.deepEqual((await read('sup', 'queue')).tickets.map((x: Row) => [x.owner, x.created_by]), [['kavya', 'boss']])
})
test('only a System Manager is offered either, and the server refuses everyone else', async () => {
  assert.deepEqual([(await read('boss', 'session')).capabilities.change_raiser, (await read('sup', 'session')).capabilities.change_raiser, (await read('kavya', 'session')).capabilities.change_raiser], [true, false, false])
  await assert.rejects(raise('sup', { raiser: 'kavya' }), /Only a System Manager/)
  const t = await raise('kavya')
  for (const who of ['sup', 'kavya']) await assert.rejects(on(who, 'change_raiser', t, { new_raiser: 'arjun', reason: 'x' }), /Only a System Manager/)
})
