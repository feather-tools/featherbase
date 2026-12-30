// #1910: the star on every row of the shared list, and the starred rows first for whoever chose that.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { PlatformProvider, RecordList, ToastProvider, groupedBy, noGroups, useStarredFirst, type PlatformCalls, type RecordListPieces } from '@featherbase/ui-kit'

type Yard = { row_id: string; title: string; town: string }
const YARDS: Yard[] = [['Y-1', 'Canal Yard', 'Leiden'], ['Y-2', 'North Yard', 'Delft'], ['Y-3', 'Pine Yard', 'Leiden']].map(([row_id, title, town]) => ({ row_id, title, town }) as Yard)
let mine: string[], letIn: () => void, starsIn: Promise<void>
beforeEach(() => { mine = []; starsIn = Promise.resolve() })
afterEach(cleanup)
const calls = {
  get: async (path: string) => {
    if (!path.startsWith('/api/stars')) throw Object.assign(new Error('Not found'), { status: 404 })
    await starsIn
    return { stars: mine.map((row_id) => ({ table: 'yards.yard', row_id })) }
  },
  put: async (_: string, { row_id }: { row_id: string }) => { mine = [row_id, ...mine] },
  delete: async (path: string) => { mine = mine.filter((id) => !path.endsWith(id)) },
} as unknown as PlatformCalls
const pieces = (more: Partial<RecordListPieces<Yard>> = {}): RecordListPieces<Yard> => ({
  name: 'yards', table: 'yards.yard', label: 'Yards', rows: YARDS, nameOf: (yard) => yard.title, empty: { title: 'No yards', body: 'None.' },
  columns: [{ name: 'title', label: 'Yard', sort: (yard) => yard.title, cell: (yard) => yard.title }], card: (yard) => yard.title, record: (yard) => <h2>{yard.title}</h2>, opensFirst: false, ...more,
})
async function draw(page: React.ReactNode) { render(<PlatformProvider calls={calls}><ToastProvider>{page}</ToastProvider></PlatformProvider>); await screen.findAllByTestId('record-list'); await act(async () => {}) }
const click = (at: Element) => act(async () => { fireEvent.click(at) })
const rows = () => screen.getAllByTestId('row').map((row) => row.textContent)
const star = (name: string) => screen.getByRole('button', { name: `Star: ${name}` })
const choose = async (what: string) => { await click(screen.getByTestId('sort-by')); await click(screen.getByRole('menuitem', { name: what })) }

test('every row has its star, which opens nothing and moves nothing', async () => {
  await draw(<RecordList {...pieces()} />)
  await click(star('Pine Yard'))
  expect(star('Pine Yard')).toHaveAttribute('aria-pressed', 'true')
  expect(mine).toEqual(['Y-3'])
  expect(rows()).toEqual(['Canal Yard', 'North Yard', 'Pine Yard'])
  expect(screen.queryByTestId('beside')).toBeNull()
})

test('Starred First puts the starred rows before the others, each in the sort, and a row starred then moves up', async () => {
  mine = ['Y-1', 'Y-3']
  await draw(<RecordList {...pieces()} />)
  await choose('Starred First')
  expect(rows()).toEqual(['Canal Yard', 'Pine Yard', 'North Yard'])
  await choose('Yard')
  await choose('Z To A')
  expect(rows()).toEqual(['Pine Yard', 'Canal Yard', 'North Yard'])
  expect(screen.getByTestId('sort-by')).toHaveAccessibleName('Starred first. Sorted by Yard, descending')
  await click(star('North Yard'))
  expect(rows()).toEqual(['Pine Yard', 'North Yard', 'Canal Yard'])
  await choose('Starred First')
  await choose('The List’s Own Order')
  expect(rows()).toEqual(['Canal Yard', 'North Yard', 'Pine Yard'])
})

test('a list none of whose columns sorts still offers it, in groups first in each, as cards and as a board', async () => {
  mine = ['Y-3']
  const columns = [{ name: 'title', label: 'Yard', cell: (yard: Yard) => yard.title }]
  await draw(<RecordList {...pieces({ columns, groupings: [groupedBy<Yard>({ name: 'town', label: 'Town', by: (yard) => yard.town }), noGroups()] })} />)
  await choose('Starred First')
  expect(within(screen.getAllByTestId('group').find((group) => group.getAttribute('aria-label') === 'Leiden')!).getAllByTestId('row').map((row) => row.textContent)).toEqual(['Pine Yard', 'Canal Yard'])
  await click(screen.getByTestId('layout-board'))
  expect(within(screen.getByRole('region', { name: 'Leiden' })).getAllByTestId('tile').map((tile) => tile.textContent)).toEqual(['Pine Yard', 'Canal Yard'])
  expect(star('North Yard')).toBeInTheDocument()
})

test('the first record opens by itself only once the stars say which is first', async () => {
  mine = ['Y-3']
  starsIn = new Promise((done) => { letIn = done })
  await draw(<RecordList {...pieces({ opensFirst: true, start: { starredFirst: true } })} />)
  expect(screen.queryByTestId('beside')).toBeNull()
  await act(async () => letIn())
  expect(within(await screen.findByTestId('beside')).getByRole('heading')).toHaveTextContent('Pine Yard')
})

test('a list in an order of its own has the stars, and nothing to sort by', async () => {
  await draw(<RecordList {...pieces({ fixedOrder: true, start: { starredFirst: true } })} />)
  expect(star('Canal Yard')).toBeInTheDocument()
  expect(screen.queryByTestId('sort-by')).toBeNull()
  expect(screen.queryByTestId('sort-title')).toBeNull()
})

test('rows of no Table have no star', async () => {
  await draw(<RecordList {...pieces({ table: undefined, record: false })} />)
  expect(screen.queryByTestId('star')).toBeNull()
  expect(screen.getByTestId('sort-by')).toBeInTheDocument()
})

test('the same records listed elsewhere on the page follow what was chosen on the list', async () => {
  mine = ['Y-3']
  const Sidebar = () => <nav>{useStarredFirst({ name: 'yards', table: 'yards.yard' }, YARDS).map((yard) => yard.title).join(', ')}</nav>
  await draw(<><Sidebar /><RecordList {...pieces()} /></>)
  expect(screen.getByRole('navigation')).toHaveTextContent('Canal Yard, North Yard, Pine Yard')
  await choose('Starred First')
  expect(screen.getByRole('navigation')).toHaveTextContent('Pine Yard, Canal Yard, North Yard')
})
