// #1744: the record open in an app's address, and the browser's history (src/bar/open-record.ts): the app's own writes
// to its address, moves the person makes while a record holds unsaved changes, and addresses that arrive by a link.
// No screen: the store the bar's pane draws from, over jsdom's real history.
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { openRecordIn, withOpenRecord } from 'shared'
import { followOpenRecord, type OpenRecords } from '../src/bar/open-record'

const PAGE = '/planner/?job=1#view=mine'
const at = (row: string, page = PAGE) => withOpenRecord(page, { table: 'Site', row })
const here = () => window.location.pathname + window.location.search + window.location.hash
let records: OpenRecords
const shown = () => records.get().shown?.row ?? null
const settled = () => new Promise((r) => setTimeout(r, 30))
async function browserBack() { window.history.back(); await settled() }

beforeEach(() => { window.history.pushState({ app: 'state' }, '', PAGE); records = followOpenRecord() })
afterEach(() => { records.stop() })

test('a link to another page, another site or no record is left to the browser', () => {
  for (const href of ['/planner/', '/other/?job=1&open_table=Site&open_row=A#view=mine', 'https://example.test' + at('A'), at('A', '/planner/?job=2')])
    expect(records.follow(href)).toBe(false)
  expect(shown()).toBeNull()
})

test('closing after several records returns to the page in one go, with its own state', async () => {
  records.follow(at('A'))
  records.follow(at('B'), true)
  records.follow(at('C'), true)
  expect(records.get().shown).toMatchObject({ row: 'C', previous: { row: 'B' } })
  records.close()
  await settled()
  expect([shown(), here(), window.history.state]).toEqual([null, PAGE, { app: 'state' }])
})

test('a record opened from the page, not from the record, starts afresh', async () => {
  records.follow(at('A'))
  records.follow(at('B'))
  expect(records.get().shown?.previous).toBeUndefined()
  records.back()
  await settled()
  expect([shown(), here()]).toEqual([null, PAGE])
})

test('a record given the whole page keeps its place in the history, and one opened from it has the whole page too', async () => {
  records.follow(at('A'))
  const steps = window.history.length
  records.fill()
  expect(window.history.length).toBe(steps)
  records.follow(at('B'), true)
  expect(records.get().shown).toMatchObject({ row: 'B', full: true })
  records.back()
  await settled()
  expect(records.get().shown).toMatchObject({ row: 'A', full: true })
})

test('the app rewriting the address of the page it is on keeps the record, and closing then keeps what it wrote', () => {
  records.follow(at('A'))
  window.history.replaceState({ app: 'newer' }, '', '/planner/?job=2')
  expect([shown(), openRecordIn(here())?.row]).toEqual(['A', 'A'])
  records.close()
  expect([shown(), here(), window.history.state]).toEqual([null, '/planner/?job=2', { app: 'newer' }])
})

test('the app moving to another page of its own closes the record, whether or not it carried the address along', () => {
  records.follow(at('A'))
  window.history.pushState(null, '', '/planner/jobs')
  expect(shown()).toBeNull()
  window.history.replaceState(null, '', PAGE)
  records.follow(at('B'))
  window.history.pushState(null, '', at('B', '/planner/?job=3'))
  expect([shown(), here()]).toEqual([null, '/planner/?job=3'])
})

test("following one of the app's own views closes the record, and the browser's Back brings it back", async () => {
  records.follow(at('A'))
  window.location.hash = '#view=done'
  await settled()
  expect([shown(), here()]).toEqual([null, '/planner/?job=1#view=done'])
  await browserBack()
  expect(shown()).toBe('A')
})

test('a record arriving by a copied link closes onto its page without leaving the app', () => {
  records.stop()
  window.history.pushState(null, '', at('A'))
  records = followOpenRecord()
  expect(shown()).toBe('A')
  const steps = window.history.length
  records.follow(at('B'), true)
  records.close()
  expect([shown(), here(), window.history.length]).toEqual([null, PAGE, steps + 1])
})

test('unsaved changes are asked about before a move, and staying keeps the record', async () => {
  records.follow(at('A'))
  records.holdsChanges(true)
  records.follow(at('B'), true)
  expect([shown(), records.get().asking]).toEqual(['A', true])
  records.stay()
  expect([shown(), records.get().asking, openRecordIn(here())?.row]).toEqual(['A', false, 'A'])
  records.follow(at('B'), true)
  records.leave()
  expect([shown(), records.get().asking]).toEqual(['B', false])
})

test('a move of the app asks about unsaved changes first, then closes the record (#1768)', () => {
  const move = vi.fn(() => window.history.pushState(null, '', '/planner/?job=2'))
  records.follow(at('A'))
  records.holdsChanges(true)
  records.leaving(move)
  expect([move.mock.calls.length, shown(), records.get().asking]).toEqual([0, 'A', true])
  records.leave()
  expect([move.mock.calls.length, shown(), here()]).toEqual([1, null, '/planner/?job=2'])
})

test("the browser's Back asks too: staying keeps the changes, leaving goes back", async () => {
  records.follow(at('A'))
  records.holdsChanges(true)
  await browserBack()
  expect([shown(), records.get().asking]).toEqual(['A', true])
  records.stay()
  expect([shown(), openRecordIn(here())?.row]).toEqual(['A', 'A'])
  // The page it was opened from is still the step before.
  records.holdsChanges(false)
  await browserBack()
  expect([shown(), here(), window.history.state]).toEqual([null, PAGE, { app: 'state' }])
})

test('staying after going back from one record to another leaves that other a step back', async () => {
  records.follow(at('A'))
  records.follow(at('B'), true)
  records.holdsChanges(true)
  await browserBack()
  records.stay()
  expect(records.get().shown).toMatchObject({ row: 'B', previous: { row: 'A' } })
  records.holdsChanges(false)
  await browserBack()
  expect(shown()).toBe('A')
  records.close()
  await settled()
  expect([shown(), here()]).toEqual([null, PAGE])
})

for (const unsaved of [false, true]) test(`an app that rewrites its address before the browser's move is heard of still ${unsaved ? 'has the person asked' : 'closes the record'}`, async () => {
  records.stop()
  // Chrome lets an app redraw between two listeners of one event, so its write can come first.
  const first = () => window.history.replaceState(window.history.state, '', window.location.href.replace('job=1', 'job=9'))
  window.addEventListener('popstate', first, true)
  records = followOpenRecord()
  records.follow(at('A'))
  records.holdsChanges(unsaved)
  window.location.hash = '#view=done'
  await settled()
  window.removeEventListener('popstate', first, true)
  expect([shown(), records.get().asking]).toEqual(unsaved ? ['A', true] : [null, false])
  if (unsaved) records.leave()
  expect([shown(), here()]).toEqual([null, '/planner/?job=9#view=done'])
})

test('the app moving on keeps a record that holds unsaved changes', () => {
  records.follow(at('A'))
  records.holdsChanges(true)
  window.history.pushState(null, '', '/planner/jobs')
  expect([shown(), openRecordIn(here())?.row]).toEqual(['A', 'A'])
})

test('an app that follows the link itself opens the record all the same', async () => {
  window.history.pushState(null, '', at('A'))
  expect(shown()).toBe('A')
  records.close()
  await settled()
  expect([shown(), here()]).toEqual([null, PAGE])
})

test('whoever draws the record hears each change', () => {
  const heard = vi.fn()
  const stop = records.subscribe(heard)
  records.follow(at('A'))
  expect(heard).toHaveBeenCalled()
  stop()
  heard.mockClear()
  records.close()
  expect(heard).not.toHaveBeenCalled()
})

test('an app rewriting its address in answer to a move does not take back the question about unsaved changes', async () => {
  records.follow(at('A'))
  records.holdsChanges(true)
  // Tickets does this: its list follows the view, and its address the list's first ticket.
  const follow = () => window.history.replaceState(window.history.state, '', window.location.href.replace('job=1', 'job=9'))
  window.addEventListener('hashchange', follow, { once: true })
  window.location.hash = '#view=done'
  await settled()
  expect([shown(), records.get().asking]).toEqual(['A', true])
  records.leave()
  expect([shown(), here()]).toEqual([null, '/planner/?job=9#view=done'])
})

test('a record named by an oddly encoded address closes like any other', () => {
  records.stop()
  window.history.pushState(null, '', '/planner/?job=1&open%5Ftable=Site&open%5Frow=A')
  records = followOpenRecord()
  expect(shown()).toBe('A')
  records.close()
  expect([shown(), here()]).toEqual([null, '/planner/?job=1'])
})

test('a move that leaves the same record open asks nothing about its unsaved changes', async () => {
  records.follow(at('A'))
  records.holdsChanges(true)
  // A step of the app's own on the same page, taken while the record keeps its changes.
  window.history.pushState(null, '', here())
  await browserBack()
  expect([shown(), records.get().asking]).toEqual(['A', false])
})

test('staying with a record that arrived by a link keeps it on the view the app has moved to', async () => {
  records.stop()
  window.history.pushState(null, '', at('A'))
  records = followOpenRecord()
  records.holdsChanges(true)
  window.location.hash = '#view=done'
  await settled()
  expect(records.get().asking).toBe(true)
  records.stay()
  expect([shown(), records.get().asking, here()]).toEqual(['A', false, at('A', '/planner/?job=1#view=done')])
})
