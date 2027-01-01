// #2009: the shared list as a grid, a list too long to draw line by line, and closer rows. On made-up rows, with no
// platform behind it.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { scenarioFor } from 'server/test/scenario'
import { PlatformProvider, RecordList, ToastProvider, noGroups, type PlatformCalls, type RecordGrid, type RecordListPieces } from '@featherbase/ui-kit'

const scenario = scenarioFor(test, 'shared-list')
type Job = { row_id: string; title: string; yard: string; trade: string; planned: number; worked: number }
const JOBS: Job[] = ([['Paint the fence', 'North', 'Paint', 10, 5], ['Paint the door', 'North', 'Paint', 30, 30], ['Fix the gate', 'North', 'Repair', 20, 20], ['Paint the shed', 'South', 'Paint', 40, 38]] as const)
  .map(([title, yard, trade, planned, worked], i) => ({ row_id: `J-${i + 1}`, title, yard, trade, planned, worked }))
const share = (rows: Job[]) => Math.round((rows.reduce((all, job) => all + job.worked, 0) / rows.reduce((all, job) => all + job.planned, 0)) * 100)
const grid: RecordGrid<Job> = { down: { label: 'Yard', by: (job) => job.yard }, across: { label: 'Trade', by: (job) => job.trade, order: ['Repair', 'Paint'] }, says: (rows) => `${share(rows)}%`, tone: (rows) => (share(rows) >= 100 ? 'positive' : share(rows) >= 90 ? 'caution' : 'negative'), total: 'All' }

const calls = { get: async () => { throw Object.assign(new Error('Not found'), { status: 404 }) } } as unknown as PlatformCalls
async function draw(more: Partial<RecordListPieces<Job>> = {}) {
  render(<PlatformProvider calls={calls}><ToastProvider><RecordList<Job> name="jobs" label="Jobs" rows={JOBS} columns={[{ name: 'title', label: 'Job', sort: (job) => job.title, cell: (job) => job.title }]} groupings={[noGroups()]} record={false}
    nameOf={(job) => job.title} search={(job) => [job.title]} card={(job) => job.title} empty={{ title: 'No jobs', body: 'None.' }} {...more} /></ToastProvider></PlatformProvider>)
  await screen.findAllByTestId('record-list')
}
const click = (at: Element) => act(async () => { fireEvent.click(at) })
async function seek(words: string) {
  await act(async () => { fireEvent.keyDown(document.body, { key: '/' }) })
  await act(async () => { fireEvent.change(screen.getByTestId('search-box'), { target: { value: words } }) })
}
const line = (name: string) => within(within(screen.getByTestId('grid')).getByRole('rowheader', { name }).closest('tr')!).getAllByTestId('box').map((box) => box.textContent!.replace(/^.*: /, ''))
afterEach(cleanup)

scenario('Each box says what its rows come to', async (_, step) => {
  await step(/a list of Jobs by yard and trade/)
  await step('the user chooses the grid', async () => { await draw({ grid }); await click(screen.getByTestId('layout-grid')) })
  await step(/"North" has/, () => expect(line('North')).toEqual(['100%', '88%', '92%']))
  await step(/"South" has/, () => expect(line('South')).toEqual(['—', '95%', '95%']))
  await step(/all yards together/, () => expect(line('All')).toEqual(['100%', '91%', '93%']))
  // A grid has no lines to sort or group, and its colours are only beside the words.
  expect(screen.queryByTestId('sort-menu')).toBeNull()
  expect(within(screen.getByTestId('grid')).getAllByTestId('box').slice(0, 3).map((box) => box.dataset.tone)).toEqual(['positive', 'negative', 'caution'])
})
scenario('A list too long to draw asks for fewer', async (_, step) => {
  await step(/more Jobs than/)
  await step('the user opens the list', () => draw({ grid, most: { rows: 3, instead: { title: 'Choose a yard', body: 'Four jobs are too many.' } } }))
  await step(/asks the user/, () => { expect(screen.getByText('Choose a yard')).toBeTruthy(); expect(screen.queryAllByTestId('row')).toHaveLength(0) })
  await step(/searches/, () => seek('gate'))
  await step(/"Fix the gate" is listed/, () => expect(screen.getAllByTestId('row').map((row) => row.textContent)).toEqual(['Fix the gate']))
  await step(/the grid shows every Job/, async () => { await seek(''); await click(screen.getByTestId('layout-grid')); expect(line('All')).toEqual(['100%', '91%', '93%']) })
})
test('a box, a side and a heading each say what was pressed; an empty box and the whole are no buttons', async () => {
  const onPick = vi.fn(); await draw({ grid: { ...grid, onPick }, start: { layout: 'grid' } })
  const at = within(screen.getByTestId('grid'))
  await click(at.getByRole('button', { name: /^North, Paint:\s*88%$/ })); await click(at.getByRole('button', { name: 'South' })); await click(at.getByRole('button', { name: 'Repair' })); await click(at.getByRole('button', { name: /^All, Paint:\s*91%$/ }))
  expect(onPick.mock.calls.map(([to]) => to)).toEqual([{ down: 'North', across: 'Paint' }, { down: 'South' }, { across: 'Repair' }, { across: 'Paint' }])
  expect(at.queryByRole('button', { name: /South, Repair/ })).toBeNull(); expect(at.queryByRole('button', { name: /^All, All/ })).toBeNull()
})
test('a list that describes no grid does not offer one', async () => { await draw({ groupings: [noGroups()] }); expect(screen.queryByTestId('layout-grid')).toBeNull() })
test('rows are closer together only where asked', async () => {
  await draw(); expect(screen.getAllByTestId('row')[0]!.querySelector('td')!.className).toContain('h-[2.375rem]'); cleanup()
  await draw({ closeRows: true }); expect(screen.getAllByTestId('row')[0]!.querySelector('td')!.className).toContain('h-[1.875rem]')
})
