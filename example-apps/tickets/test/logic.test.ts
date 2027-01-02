// What the screens work out from the tickets (src/layouts/logic.ts, src/moves.ts, src/history.tsx's words), run in Node: `npm test`.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LISTS, addressOf, bandsOf, found, initials, isFinished, isUrgent, leftIn, mineOf, nextOpen, nextSort, ofType, openFor, othersIn, readRoute, saidOfMany, shapeOf, signOf, sortTickets, stepFrom, twice, urgentFirst, when, type GroupBy, type Layout, type Shown } from '../src/layouts/logic.ts'
import { movesOf, whyNoMoves } from '../src/moves.ts'
import { learnTypes, stateLabel } from '../src/ticket-words.ts'

learnTypes([{ key: 'return', name: 'Return', states: ['Received', 'Waiting for stock', 'Refunded'], done: ['Refunded'], reopen: 'Received', details_visible_to: 'everyone', fields: [] },
  { key: 'leave', name: 'Leave', states: ['Asked', 'Agreed'], done: ['Agreed'], details_visible_to: 'involved', transitions: true, fields: [] }] as never)
let n = 0
const ticket = (values: Partial<Shown> = {}): Shown => ({ row_id: `TKT-${++n}`, title: 'A ticket', kind: 'generic', ticket_state: 'New', owner: 'me', assigned_to: null, urgent: null, created_at: '2026-12-23T04:00:00Z', updated_at: `2026-12-23T10:00:${String(n % 60).padStart(2, '0')}Z`, ...values })
const nameOf = (id: string) => ({ me: 'Siraj', p1: 'Zoya', p2: 'Arjun' })[id] ?? id
const bands = (tickets: Shown[], group: GroupBy, layout: Layout = 'table', more = {}) => bandsOf(tickets, { shape: { layout, group }, nameOf, ...more }).map((b) => [b.title, b.tickets.length])

test('each state is drawn as the Projects status it is most like', () => {
  const signs = Object.fromEntries(['New', 'In progress', 'On hold', 'Resolved', 'Cancelled'].map((s) => [s, signOf(ticket({ ticket_state: s }))]))
  assert.deepEqual(signs, { New: 'Open', 'In progress': 'In Progress', 'On hold': 'On Hold', Resolved: 'Done', Cancelled: 'Cancelled' })
  assert.deepEqual(['Needs verification', 'Policy review', 'Awaiting approval', 'Approved', 'Rejected'].map((s) => signOf(ticket({ kind: 'access', ticket_state: s }))), ['On Hold', 'On Hold', 'On Hold', 'Assigned', 'Cancelled'])
  assert.deepEqual(['Received', 'Waiting for stock', 'Refunded'].map((s) => signOf(ticket({ kind: 'return', ticket_state: s }))), ['Open', 'On Hold', 'Done'])
})
test('finished: a configured type says which of its states are', () => {
  assert.equal(isFinished(ticket({ kind: 'return', ticket_state: 'Refunded' })), true)
  assert.equal(isFinished(ticket({ kind: 'return', ticket_state: 'Received' })), false)
  assert.equal(isFinished(ticket({ ticket_state: 'Rejected' })), true)
})
test('urgent means something only while there is work left, and those come first', () => {
  const a = ticket(), b = ticket({ urgent: true }), c = ticket({ urgent: true, ticket_state: 'Resolved' })
  assert.deepEqual(urgentFirst([a, c, b]), [b, a, c])
  assert.equal(isUrgent(c), false)
})
test('My Tickets: urgent, then under way, then the rest; the finished ones have left it', () => {
  const plain = ticket({ assigned_to: 'me' }), going = ticket({ assigned_to: 'me', ticket_state: 'In progress' }), hot = ticket({ assigned_to: 'me', urgent: true }), done = ticket({ assigned_to: 'me', ticket_state: 'Resolved' })
  assert.deepEqual(mineOf([plain, going, hot, done, ticket()], 'me'), [hot, going, plain])
  assert.deepEqual(LISTS.mine.left!([plain, done], 'me'), [done])
})
test('a sub-ticket stands by itself only where it is somebody\'s work', () => {
  const sub = ticket({ parent_ticket: 'TKT-0', assigned_to: 'me', urgent: true })
  assert.deepEqual(LISTS.all.pick([sub], 'me'), [])
  assert.deepEqual(LISTS.raised.pick([sub], 'me'), [])
  assert.deepEqual(ofType([sub], 'generic'), [])
  assert.deepEqual(LISTS.mine.pick([sub], 'me'), [sub])
  assert.deepEqual(LISTS.urgent.pick([sub], 'me'), [sub])
  assert.deepEqual(LISTS.nobody.pick([{ ...sub, assigned_to: null }], 'me').length, 1)
})
test('the Board has a column for every status a ticket passes through; the table has no empty groups', () => {
  assert.deepEqual(bands([ticket()], 'status', 'board'), [['New', 1], ['On Hold', 0], ['In Progress', 0], ['Resolved', 0]])
  assert.deepEqual(bands([ticket(), ticket({ ticket_state: 'In progress' }), ticket({ ticket_state: 'Resolved' })], 'status'), [['In Progress', 1], ['New', 1], ['Resolved', 1]])
  assert.deepEqual(bands([ticket({ kind: 'return', ticket_state: 'Received' })], 'status', 'board', { kind: 'return' }).map(([t]) => t), ['Received', 'Waiting For Stock', 'Refunded'])
  assert.deepEqual(bands([], 'person', 'board', { people: ['p1', 'p2'] }), [['Arjun', 0], ['Zoya', 0], ['Nobody Yet', 0]])
})
test('each ticket is in exactly one group, the finished ones last', () => {
  const all = [ticket({ assigned_to: 'p1', ticket_state: 'Resolved' }), ticket({ assigned_to: 'p1' }), ticket({ urgent: true }), ticket({ kind: 'quality', owner: 'p2' })]
  for (const group of ['none', 'status', 'person', 'type', 'raiser', 'urgent'] as const) assert.equal(bands(all, group).reduce((sum, [, count]) => sum + Number(count), 0), 4, group)
  assert.deepEqual(bandsOf(all, { shape: { layout: 'table', group: 'person' }, nameOf })[0]!.tickets.map((t) => t.ticket_state), ['New', 'Resolved'])
  assert.deepEqual(bands([all[1]!], 'none', 'table', { after: [all[0]!], afterTitle: 'Finished' }), [['', 1], ['Finished', 1]])
})
test('sorting: a heading goes one way, the other, then back; nothing there comes last', () => {
  assert.deepEqual([nextSort(undefined, 'title'), nextSort({ field: 'title', dir: 'asc' }, 'title'), nextSort({ field: 'title', dir: 'desc' }, 'title'), nextSort(undefined, 'updated_at')], [{ field: 'title', dir: 'asc' }, { field: 'title', dir: 'desc' }, undefined, { field: 'updated_at', dir: 'desc' }])
  const a = ticket({ assigned_to: 'p1' }), b = ticket({ assigned_to: 'p2' }), c = ticket()
  assert.deepEqual(sortTickets([c, a, b], { field: 'person', dir: 'asc' }, nameOf), [b, a, c])
  assert.deepEqual(sortTickets([c, a, b], { field: 'person', dir: 'desc' }, nameOf), [a, b, c])
})
test('dates in few words, in India\'s day', () => {
  const now = new Date('2026-12-23T12:00:00Z')
  assert.equal(when('2026-12-23T04:00:00Z', now), '9:30 am')
  assert.equal(when('2026-12-20T04:00:00Z', now), '20 Dec')
  assert.equal(when('2025-12-20T04:00:00Z', now), '20 Dec 2025')
  assert.equal(openFor(ticket({ created_at: '2026-12-21T04:00:00Z' }), now), 'open 2 days')
  assert.equal(openFor(ticket({ created_at: '2026-12-21T04:00:00Z', ticket_state: 'Resolved' }), now), null)
})
test('the page\'s address is read and written the same', () => {
  for (const at of ['?all', '?mine', '?urgent&ticket=TKT-1', '?type=access&view=board&group=person', '?mine&view=cards&ticket=TKT-1', '?raised&ticket=TKT-1&full', '?ticket=TKT-1']) assert.equal(addressOf(readRoute(at)), at)
  assert.equal(readRoute('').screen, 'all')
  assert.equal(readRoute('?ticket=TKT-1').full, true)
  assert.equal(readRoute('?all&view=nonsense&group=nonsense').layout, null)
  assert.equal(readRoute('?type=').screen, 'all')
})
test('what is not ours in the address is found, word for word', () => {
  assert.deepEqual(othersIn('?mine&view=board&group=type&ticket=TKT-1&full'), [])
  assert.deepEqual(othersIn('?type=access&open_table=Person&ticket=TKT-1&open_row=a%20b+c'), ['open_table=Person', 'open_row=a%20b+c'])
  assert.deepEqual([othersIn(''), othersIn('?')], [[], []])
})
test('links from before the one page still open the right list', () => {
  assert.deepEqual([readRoute('', '#view=assigned').screen, readRoute('', '#view=mine').screen, readRoute('', '#view=all&type=access').type, readRoute('?ticket=TKT-1', '#view=all').screen], ['mine', 'raised', 'access', 'ticket'])
})
test('a list shows as asked, else as it was left; a Board always has groups', () => {
  assert.deepEqual(shapeOf('all', {}), { layout: 'table', group: 'status' })
  assert.deepEqual(shapeOf('mine', {}, { layout: 'board' }), { layout: 'board', group: 'status' })
  assert.deepEqual(shapeOf('nobody', { group: 'person' }), { layout: 'table', group: 'none' })
})
test('what opens next, the arrow keys, two clicks, search and counts', () => {
  assert.deepEqual([nextOpen(['a', 'b', 'c'], ['a', 'c'], 'b'), nextOpen(['a', 'b'], ['a'], 'b'), nextOpen([], [], 'b')], ['c', 'a', null])
  assert.deepEqual([stepFrom(['a', 'b'], 'a', 1), stepFrom(['a', 'b'], 'b', 1), stepFrom([], null, 1)], ['b', 'b', null])
  const last = { id: '', at: 0 }
  assert.deepEqual([twice(last, 'a', 1000), twice(last, 'a', 1200), twice(last, 'a', 1300)], [false, true, false])
  assert.equal(found('stock arj', 'TKT-1', 'Stock count', 'Arjun Rao'), true)
  assert.equal(found('stock meera', 'TKT-1', 'Stock count', null), false)
  assert.equal(leftIn([ticket(), ticket({ ticket_state: 'Cancelled' })]), 1)
  assert.equal(initials('arjun k rao'), 'AK')
  assert.equal(initials('Asha (Ashalatha Menon)'), 'A')
  assert.equal(saidOfMany(2, 'resolved', ['changed meanwhile', 'changed meanwhile']), '2 tickets resolved. 2 not: changed meanwhile')
})

const none = { support: false, verify: false, fulfill: false }, session = (capabilities = {}) => ({ user: { row_id: 'me' }, capabilities: { ...none, ...capabilities } }) as never
const detail = (values: object, t: Partial<Shown> = {}) => ({ ticket: ticket(t), moves: {}, events: [], ...values }) as never
const labels = (d: never, s: never) => movesOf(d, s).map((m) => m.label)
test('the moves offered are only those the server allows', () => {
  assert.deepEqual(labels(detail({ moves: { start: true, hold: true, resolve: true, cancel: true } }), session()), ['Start', 'Put On Hold', 'Resolve', 'Cancel Ticket'])
  assert.deepEqual(labels(detail({}), session()), [])
  assert.deepEqual(labels(detail({ moves: { start: true } }, { ticket_state: 'On hold' }), session()), ['Resume'])
  assert.deepEqual(labels(detail({ moves: { reopen: true } }, { ticket_state: 'Resolved' }), session({ support: true })), ['Reopen'])
  assert.match(whyNoMoves(detail({}), session()), /Only the person who raised it/)
})
test('support must say where to see that it is done; whoever raised it need not', () => {
  const asks = (support: boolean) => movesOf(detail({ moves: { resolve: true } }), session({ support }))[0]!.fields.map((f) => f.required)
  assert.deepEqual([asks(true), asks(false)], [[true, true], [true, false]])
  assert.deepEqual(movesOf(detail({ moves: { resolve: true } }), session())[0]!.payload({ reason: 'Done', reference: ' ' }), { reason: 'Done' })
})
test('an access request moves by verification, decision and access, each for the people named for it', () => {
  const at = (ticket_state: string) => ({ kind: 'access', ticket_state }), all = { support: true, verify: true, fulfill: true }
  assert.deepEqual(labels(detail({}, at('Needs verification')), session()), [])
  assert.deepEqual(labels(detail({}, at('Needs verification')), session(all)), ['Record Verification'])
  assert.deepEqual(labels(detail({ verification: { active: true }, capabilities: { decide: true } }, at('Awaiting approval')), session({ support: true })), ['Approve', 'Reject'])
  assert.deepEqual(labels(detail({ verification: { active: true }, capabilities: { decide: true } }, at('Awaiting approval')), session(all)), ['Approve', 'Reject', 'Verify Again'])
  assert.deepEqual(labels(detail({ verification: { active: false }, capabilities: { decide: true } }, at('Awaiting approval')), session({ support: true })), [])
  assert.deepEqual(labels(detail({}, at('Approved')), session({ support: true, fulfill: true })), ['Record Access Given'])
  assert.equal(movesOf(detail({}, at('Needs verification')), session(all))[0]!.payload({ active: 'false' }).active, false)
})
test('a type\'s own states and own actions', () => {
  const t = { kind: 'return', ticket_state: 'Received' }
  const all = movesOf(detail({ moves: { resolve: true } }, t), session({ support: true }))
  assert.deepEqual(all.map((m) => [m.label, m.act]), [['Refunded', 'resolve'], ['Waiting For Stock', 'edit']])
  assert.equal(all[0]!.payload({ reason: 'x', reference: 'y' }).state, 'Refunded')
  const own = movesOf(detail({ actions: [{ action: 'Agree', next_state: 'Agreed', fields: [] }] }, { kind: 'leave', ticket_state: 'Asked' }), session())
  assert.deepEqual([own[0]!.label, own[0]!.payload({})], ['Agree', { action: 'Agree' }])
  assert.equal(stateLabel('Waiting for stock'), 'Waiting For Stock')
})
