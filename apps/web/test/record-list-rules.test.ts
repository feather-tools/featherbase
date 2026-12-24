// #1819: the shared list's rules on their own: its order, a search, the arrows, what opens next, a range, and the one
// order that settles how a list opens.
import { describe, expect, test } from 'vitest'
import { nextListSort, nextToOpen, openingOf, rowsBetween, saysAll, sortRows, stepFrom } from '../../../packages/ui-kit/src/record-list/rules'

test('a heading sorts its first way, then the other, then the list goes back to its own order', () => {
  const one = nextListSort(null, 'title'), two = nextListSort(one, 'title')
  expect([one, two, nextListSort(two, 'title')]).toEqual([{ field: 'title', dir: 'asc' }, { field: 'title', dir: 'desc' }, null])
  expect(nextListSort(two, 'changed', true)).toEqual({ field: 'changed', dir: 'desc' })
})

test('a sort counts numbers as numbers, keeps alike rows in order, and puts nothing last both ways', () => {
  const rows = [{ id: 1, who: 'Room 10' }, { id: 2, who: undefined }, { id: 3, who: 'room 9' }, { id: 4, who: 'Room 10' }]
  const ids = (dir: 'asc' | 'desc') => sortRows(rows, dir, (r) => r.who).map((r) => r.id)
  expect(ids('asc')).toEqual([3, 1, 4, 2])
  expect(ids('desc')).toEqual([1, 4, 3, 2])
  expect(sortRows([1.5, 0, null, 1.25, -2], 'asc', (n) => n)).toEqual([-2, 0, 1.25, 1.5, null])
})

test('a search finds every word typed, in any order and anywhere in what the row says', () => {
  expect(saysAll('gate paint', ['J-1', 'Paint the gate', null])).toBe(true)
  expect(saysAll('gate roof', ['J-1', 'Paint the gate'])).toBe(false)
})

test('the arrows stop at the ends, and start at the top when nothing is open', () => {
  expect([stepFrom(['a', 'b'], 'a', 1), stepFrom(['a', 'b'], 'b', 1), stepFrom(['a', 'b'], 'a', -1), stepFrom(['a', 'b'], null, 1), stepFrom([], null, 1)]).toEqual(['b', 'b', 'a', 'a', null])
})

test('once the open row has left, the one after it opens, else the one before, else the first', () => {
  expect(nextToOpen(['a', 'b', 'c'], ['a', 'c'], 'b')).toBe('c')
  expect(nextToOpen(['a', 'b'], ['a'], 'b')).toBe('a')
  expect(nextToOpen([], ['x', 'y'], 'b')).toBe('x')
  expect(nextToOpen(['b'], [], 'b')).toBeNull()
  expect(nextToOpen(['a', 'b'], ['a', 'b'], 'b')).toBe('b')
})

test('a range is every row between two picks, whichever came first', () => {
  expect(rowsBetween(['a', 'b', 'c', 'd'], 'c', 'a')).toEqual(['a', 'b', 'c'])
  expect(rowsBetween(['a', 'b'], null, 'b')).toEqual(['b'])
  expect(rowsBetween(['a', 'b'], 'a', 'gone')).toEqual([])
})

describe('how a list opens', () => {
  const may = { layouts: ['table', 'board', 'cards'], groups: ['none', 'stage', 'who'] } as const
  const app = { group: 'stage' } as const

  test('with nothing said, a table without groups, its first record beside it', () => {
    expect(openingOf({}, may)).toMatchObject({ layout: 'table', group: 'none', sort: null, beside: true })
  })
  test('a link, then the person, then the site, then the app', () => {
    const site = { layout: 'cards', width: 60 } as const, person = { layout: 'board' } as const
    expect(openingOf({ app }, may)).toMatchObject({ layout: 'table', group: 'stage' })
    expect(openingOf({ site, app }, may)).toMatchObject({ layout: 'cards', group: 'stage', width: 60 })
    expect(openingOf({ person, site, app }, may)).toMatchObject({ layout: 'board', group: 'stage', width: 60 })
    expect(openingOf({ link: { layout: 'table' }, person, site, app }, may)).toMatchObject({ layout: 'table', group: 'stage' })
  })
  test('each setting is settled by itself: a changed default reaches whoever has not chosen that one', () => {
    const person = { sort: { field: 'who', dir: 'asc' as const } }
    expect(openingOf({ person, site: { layout: 'cards', beside: false }, app }, may)).toMatchObject({ layout: 'cards', beside: false, sort: person.sort })
  })
  test('no is an answer: a person who closed the record keeps it closed whatever the site says', () => {
    expect(openingOf({ person: { beside: false }, site: { beside: true } }, may).beside).toBe(false)
  })
  test('a layout or a grouping the page does not have is passed over', () => {
    expect(openingOf({ person: { layout: 'cards', group: 'gone' }, site: { layout: 'board' }, app }, { ...may, layouts: ['table', 'board'] })).toMatchObject({ layout: 'board', group: 'stage' })
    expect(openingOf({}, { layouts: ['cards'], groups: ['stage'] })).toMatchObject({ layout: 'cards', group: 'stage' })
  })
  test('a board always has columns, and the grouping chosen is there again in a table', () => {
    expect(openingOf({ person: { layout: 'board', group: 'none' }, app }, may)).toMatchObject({ group: 'stage', chosenGroup: 'none' })
  })
})
