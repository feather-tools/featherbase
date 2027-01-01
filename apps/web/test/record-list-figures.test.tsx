// #2009: the shared list as a table of figures: totals, headings over several columns, and a first column that stays. On
// made-up rows, with no platform behind it. Where things stand while it scrolls is for a real browser: the list's stories.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { PlatformProvider, RecordList, ToastProvider, groupedBy, noGroups, type PlatformCalls, type RecordColumn, type RecordListPieces } from '@featherbase/ui-kit'

const scenario = scenarioFor(test, 'shared-list')
type Job = { row_id: string; title: string; yard: string; planned: number; worked: number; cost: number }
const JOBS: Job[] = ([['Paint the fence', 'North', 10, 5, 300], ['Fix the gate', 'North', 30, 30, 100], ['Sweep the yard', 'South', 60, 30, 200]] as const)
  .map(([title, yard, planned, worked, cost], i) => ({ row_id: `J-${i + 1}`, title, yard, planned, worked, cost }))
const sum = (rows: Job[], of: 'planned' | 'worked' | 'cost') => rows.reduce((all, job) => all + job[of], 0)
const done = (rows: Job[]) => `${Math.round((sum(rows, 'worked') / sum(rows, 'planned')) * 100)}%`

const title: RecordColumn<Job> = { name: 'title', label: 'Job', sort: (job) => job.title, cell: (job) => job.title }
const HOURS: RecordColumn<Job>[] = [title,
  { name: 'planned', label: 'Planned', kind: 'count', width: '6rem', sort: (job) => job.planned, cell: (job) => job.planned, total: (rows) => sum(rows, 'planned') },
  { name: 'worked', label: 'Worked', kind: 'count', width: '6rem', cell: (job) => job.worked, total: (rows) => sum(rows, 'worked') },
  { name: 'done', label: 'Done', kind: 'percent', width: '6rem', cell: (job) => done([job]), total: done }]
const ALIKE: RecordColumn<Job>[] = [title,
  { name: 'planned', label: 'Planned', over: 'Hours', kind: 'count', sort: (job) => job.planned, cell: (job) => job.planned },
  { name: 'worked', label: 'Worked', over: 'Hours', kind: 'count', sort: (job) => job.worked, cell: (job) => job.worked },
  { name: 'cost', label: 'Planned', over: 'Cost', kind: 'money', sort: (job) => job.cost, cell: (job) => job.cost },
  { name: 'spent', label: 'Worked', over: 'Cost', kind: 'money', cell: () => 0 }]
const byYard = groupedBy<Job>({ name: 'yard', label: 'Yard', by: (job) => job.yard })

const calls = { get: async () => { throw Object.assign(new Error('Not found'), { status: 404 }) } } as unknown as PlatformCalls
async function draw(more: Partial<RecordListPieces<Job>> = {}) {
  render(<PlatformProvider calls={calls}><ToastProvider><RecordList<Job> name="jobs" label="Jobs" rows={JOBS} columns={HOURS} groupings={[byYard, noGroups()]} totalRow="All Jobs" record={false}
    nameOf={(job) => job.title} search={(job) => [job.title]} card={(job) => job.title} empty={{ title: 'No jobs', body: 'None.' }} {...more} /></ToastProvider></PlatformProvider>)
  await screen.findAllByTestId('record-list')
}
const click = (at: Element) => act(async () => { fireEvent.click(at) })
async function seek(words: string) {
  await act(async () => { fireEvent.keyDown(document.body, { key: '/' }) })
  await act(async () => { fireEvent.change(screen.getByTestId('search-box'), { target: { value: words } }) })
}
const said = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent)
const group = (name: string) => said(within(screen.getByLabelText(name)).getByTestId('group-totals'))
const whole = () => said(screen.getByTestId('total-row'))
const titles = () => screen.getAllByTestId('row').map((row) => within(row).getAllByRole('cell')[0]!.textContent)
afterEach(cleanup)

scenario('Each yard and the whole list have totals', async (_, step) => {
  await step(/a list of Jobs by yard/)
  await step('the user opens the list', () => draw())
  await step(/"North" has/, () => expect(group('North')).toEqual(['40', '35', '88%']))
  await step(/"South" has/, () => expect(group('South')).toEqual(['60', '30', '50%']))
  await step(/the whole list has/, () => expect(whole()).toEqual(['100', '65', '65%']))
  expect(within(screen.getByTestId('total-row')).getByRole('rowheader')).toHaveTextContent('All Jobs')
})

scenario('Totals follow a search', async (_, step) => {
  await step(/the same Jobs/, async () => { await draw(); expect(whole()[0]).toBe('100') })
  await step('the user searches for "gate"', () => seek('gate'))
  await step(/both have 30/, () => { expect(group('North')[0]).toBe('30'); expect(whole()[0]).toBe('30') })
})

scenario('Sort by one of two alike columns', async (_, step) => {
  await step(/a list of Jobs with "Planned"/, () => draw({ columns: ALIKE, groupings: [noGroups()] }))
  expect(screen.getAllByTestId('over').map((over) => [over.textContent, over.getAttribute('colspan')])).toEqual([['Hours', '2'], ['Cost', '2']])
  await step('the user sorts by "Planned" under "Cost"', () => click(screen.getByRole('button', { name: 'Cost: Planned' })))
  await step('the Jobs are in the order of their planned cost', () => expect(titles()).toEqual(['Fix the gate', 'Sweep the yard', 'Paint the fence']))
  await step(/the list says/, () => expect(screen.getByTestId('sort-by')).toHaveAccessibleName('Sorted by Cost: Planned, ascending'))
})

test('a list that asks for no totals and no shared heading has one row of headings and a plain band', async () => {
  await draw({ columns: [title, { name: 'yard', label: 'Yard', cell: (job) => job.yard }], totalRow: undefined })
  const table = screen.getByTestId('table')
  expect(table.querySelectorAll('thead tr')).toHaveLength(1)
  expect(table.querySelector('tfoot')).toBeNull()
  expect(screen.queryByTestId('group-totals')).toBeNull()
  expect(within(screen.getByLabelText('North')).getAllByRole('row')[0]!.children).toHaveLength(1)
  expect(table.style.minWidth).toBe('')
})

test('an empty list, and a search that finds nothing, have no totals', async () => {
  await draw()
  await seek('nothing like it')
  expect(screen.getByTestId('table')).toHaveTextContent('Nothing matches')
  expect(screen.queryByTestId('total-row')).toBeNull()
})

test('a row that is in two groups counts once in the whole', async () => {
  const both = { name: 'both', label: 'Both', groups: (rows: Job[]) => ['First', 'Second'].map((name) => ({ key: name, title: name, rows })) }
  await draw({ groupings: [both] })
  expect(whole()[0]).toBe('100')
})

test('a group\u2019s name takes the room up to the first total', async () => {
  const [name, planned, ...rest] = HOURS as [RecordColumn<Job>, RecordColumn<Job>, ...RecordColumn<Job>[]]
  await draw({ columns: [name, { name: 'yard', label: 'Yard', cell: (job) => job.yard }, planned, { name: 'note', label: 'Note', cell: () => 'x' }, ...rest] })
  const band = within(screen.getByLabelText('North')).getByTestId('group-totals')
  expect(within(band).getByRole('rowheader')).toHaveAttribute('colspan', '2')
  // A column without a total keeps its place.
  expect(said(band)).toEqual(['40', '', '35', '88%'])
})

test('picked rows take the place of both rows of headings', async () => {
  await draw({ columns: ALIKE, groupings: [noGroups()], picked: () => <button type="button">Archive</button> })
  await click(screen.getAllByTestId('pick')[0]!)
  expect(screen.getByTestId('selection-bar')).toHaveTextContent('1 selected')
  expect(screen.queryByTestId('over')).toBeNull()
  await click(screen.getByTestId('clear'))
  expect(screen.getAllByTestId('over')).toHaveLength(2)
})

test('a heading is shared only by columns next to each other, and by those that are shown', async () => {
  const [name, a, b, c] = ALIKE as [RecordColumn<Job>, RecordColumn<Job>, RecordColumn<Job>, RecordColumn<Job>]
  await draw({ columns: [name, a, { ...b, shows: () => false }, { ...c, over: undefined, name: 'x', label: 'Alone' }, { ...b, name: 'again' }], groupings: [noGroups()] })
  expect(screen.getAllByTestId('over').map((over) => [over.textContent, over.getAttribute('colspan')])).toEqual([['Hours', '1'], ['Hours', '1']])
  expect(screen.getByRole('columnheader', { name: 'Alone' })).toHaveAttribute('rowspan', '2')
})

test('with a first column that stays, the table is never narrower than its columns', async () => {
  await draw({ holdsFirst: '14rem' })
  expect(screen.getByTestId('table').style.minWidth).toBe('calc(32rem)')
})

test('the first column is marked as lying over the rest once the table is scrolled sideways', async () => {
  await draw({ holdsFirst: '14rem' })
  const scroller = screen.getByTestId('table').parentElement!
  await act(async () => { fireEvent.scroll(scroller, { target: { scrollLeft: 40 } }) })
  expect(scroller).toHaveAttribute('data-scrolled')
  await act(async () => { fireEvent.scroll(scroller, { target: { scrollLeft: 0 } }) })
  expect(scroller).not.toHaveAttribute('data-scrolled')
})
