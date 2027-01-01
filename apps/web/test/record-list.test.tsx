// #1819: what the shared list does with an app's own pieces, on made-up rows and with no platform behind it: its second
// click, its divider, a list within a list, and a link to something that is gone.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { FullPageButton, PlatformProvider, RecordList, ToastProvider, groupedBy, installFinishKeys, noGroups, type ListPlace, type PlatformCalls, type RecordListPieces } from '@featherbase/ui-kit'

type Job = { row_id: string; title: string; stage: string }
const JOBS: Job[] = [['J-1', 'Paint the fence', 'Open'], ['J-2', 'Fix the gate', 'Done'], ['J-3', 'Sweep the yard', 'Open']].map(([row_id, title, stage]) => ({ row_id, title, stage }) as Job)
const calls = { get: async () => { throw Object.assign(new Error('Not found'), { status: 404 }) } } as unknown as PlatformCalls
const pieces = (more: Partial<RecordListPieces<Job>> = {}): RecordListPieces<Job> => ({
  name: 'jobs', table: 'planner.job', label: 'Jobs', rows: JOBS, nameOf: (job) => job.title, search: (job) => [job.title], empty: { title: 'No jobs', body: 'None.' },
  columns: [{ name: 'title', label: 'Job', sort: (job) => job.title, cell: (job) => job.title }], card: (job) => job.title,
  record: (job, at) => <><h2>{job.title}</h2><button onClick={at.close}>Close it</button></>, ...more,
})
async function draw(page: React.ReactNode) { render(<PlatformProvider calls={calls}><ToastProvider>{page}</ToastProvider></PlatformProvider>); await screen.findAllByTestId('record-list') }
const click = (at: Element, detail = 1) => act(async () => { fireEvent.click(at, { detail }) })
const press = (key: string) => act(async () => { fireEvent.keyDown(document.body, { key }) })
const row = (title: string) => screen.getAllByTestId('row').find((row) => row.textContent!.includes(title))!
const titles = () => screen.getAllByTestId('row').map((row) => row.textContent)
const wide = window.matchMedia
const phone = (on: boolean) => { window.matchMedia = ((query: string) => ({ matches: on, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia }
afterEach(() => { cleanup(); vi.useRealTimers(); window.matchMedia = wide })

test('the second of two clicks gives the record the page, also where the first one put the record under the pointer', async () => {
  await draw(<RecordList {...pieces({ start: { beside: false } })} />)
  await click(row('Fix the gate'))
  await click(screen.getByRole('button', { name: 'Close it' }), 2)
  expect(screen.getByTestId('full-page')).toHaveTextContent('Fix the gate')
})

test('a click on something in the open record later on is a click on that', async () => {
  await draw(<RecordList {...pieces({ start: { beside: false } })} />)
  vi.useFakeTimers({ toFake: ['Date'] })
  await click(row('Fix the gate'))
  vi.setSystemTime(Date.now() + 2000)
  await click(screen.getByRole('button', { name: 'Close it' }), 2)
  expect(screen.queryByTestId('beside')).toBeNull()
  expect(screen.queryByTestId('full-page')).toBeNull()
})

test('the divider moves with the arrow keys within its bounds, and two clicks put it back', async () => {
  await draw(<RecordList {...pieces({ start: { width: 60 } })} />)
  const divider = screen.getByRole('separator', { name: 'Width of the open record' }), width = () => screen.getByTestId('beside').style.width
  expect(width()).toBe('60%')
  await act(async () => { fireEvent.keyDown(divider, { key: 'ArrowLeft' }) })
  expect(width()).toBe('62%')
  for (let i = 0; i < 6; i++) await act(async () => { fireEvent.keyDown(divider, { key: 'ArrowLeft' }) })
  expect(width()).toBe('70%')
  await act(async () => { fireEvent.doubleClick(divider) })
  expect(width()).toBe('60%')
})

test('a third click on a heading goes back to the order of the list, and a search keeps the sort', async () => {
  await draw(<RecordList {...pieces()} />)
  const sort = () => click(screen.getByRole('button', { name: 'Job' }))
  await sort()
  expect(titles()).toEqual(['Fix the gate', 'Paint the fence', 'Sweep the yard'])
  await sort()
  await press('/')
  await act(async () => { fireEvent.change(screen.getByTestId('search-box'), { target: { value: 'the a' } }) })
  expect(titles()).toEqual(['Sweep the yard', 'Paint the fence', 'Fix the gate'])
  await act(async () => { fireEvent.keyDown(screen.getByTestId('search-box'), { key: 'Escape' }) })
  await sort()
  expect(titles()).toEqual(JOBS.map((job) => job.title))
})

test('a record found by a search may stay open though the search now hides it', async () => {
  await draw(<RecordList {...pieces()} />)
  await press('/')
  await act(async () => { fireEvent.change(screen.getByTestId('search-box'), { target: { value: 'gate' } }) })
  expect(titles()).toEqual(['Fix the gate'])
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Paint the fence')
})

test('a link to a record that is not here says so, and can be closed', async () => {
  function Page() {
    const [place, setPlace] = useState<ListPlace>({ open: 'J-9', full: false, layout: null, group: null })
    return <RecordList {...pieces({ place, onMove: (to) => setPlace((now) => ({ ...now, ...to })), missing: { title: 'This job is not here', body: 'It was archived.' } })} />
  }
  await draw(<Page />)
  expect(within(screen.getByTestId('beside')).getByText('This job is not here')).toBeInTheDocument()
  await click(screen.getByTestId('close'))
  expect(screen.queryByTestId('beside')).toBeNull()
})

test('a list within a list: the outer one steps aside and leaves the keys to the inner one', async () => {
  function Page() {
    const [inner, setInner] = useState<ListPlace>({ open: null, full: false, layout: null, group: null })
    return <RecordList {...pieces({ name: 'yards', testid: 'outer', layouts: ['cards'], opensFirst: false, aside: Boolean(inner.open),
      record: () => <RecordList {...pieces({ opensFirst: false, place: inner, onMove: (to) => setInner((now) => ({ ...now, ...to })) })} /> })} />
  }
  render(<PlatformProvider calls={calls}><ToastProvider><Page /></ToastProvider></PlatformProvider>)
  await click(within(await screen.findByTestId('outer')).getByText('Fix the gate'))
  await click(within(await screen.findByTestId('table')).getByText('Paint the fence'))
  expect(screen.queryByTestId('outer')).toBeNull()
  await press('ArrowDown')
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Fix the gate')
  await press('Escape')
  expect(within(screen.getByTestId('outer')).getAllByTestId('row')).toHaveLength(3)
  await press('Escape')
  expect(screen.queryByTestId('record-list')).toBeNull()
})

test('nobody is moved on to the next record while they are writing in one that has left the list', async () => {
  let writing = true
  function Page() {
    const [rows, setRows] = useState(JOBS)
    return <><button onClick={() => setRows((now) => now.slice(1))}>Archive the first</button><RecordList {...pieces({ rows, find: (id) => JOBS.find((job) => job.row_id === id), writing: () => writing })} /></>
  }
  await draw(<Page />)
  const beside = () => within(screen.getByTestId('beside')).getByRole('heading')
  await click(screen.getByRole('button', { name: 'Archive the first' }))
  expect(beside()).toHaveTextContent('Paint the fence')
  await click(row('Fix the gate'))
  writing = false
  await click(screen.getByRole('button', { name: 'Archive the first' }))
  expect(beside()).toHaveTextContent('Sweep the yard')
})

test('a form in place of the open record: no row is marked, a click on one opens it, and what the form made is shown', async () => {
  function Page() {
    const [adding, setAdding] = useState(false), [place, setPlace] = useState<ListPlace>({ open: 'J-1', full: false, layout: null, group: null })
    const move = (to: Partial<ListPlace>) => { setAdding(false); setPlace((now) => ({ ...now, ...to })) }
    return <><button onClick={() => setAdding(true)}>Add</button>
      <RecordList {...pieces({ place, onMove: move, instead: adding && ((show) => <button onClick={() => show('J-3')}>Save it</button>) })} /></>
  }
  await draw(<Page />)
  await click(screen.getByRole('button', { name: 'Add' }))
  expect(row('Paint the fence')).not.toHaveAttribute('aria-current')
  await click(row('Paint the fence'))
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Paint the fence')
  await press('/')
  await act(async () => { fireEvent.change(screen.getByTestId('search-box'), { target: { value: 'gate' } }) })
  await click(screen.getByRole('button', { name: 'Add' }))
  await click(screen.getByRole('button', { name: 'Save it' }))
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Sweep the yard')
  expect(titles()).toHaveLength(3)
})

const chosen = () => screen.getAllByTestId('pick').map((box) => (box as HTMLInputElement).checked)
test('the Sort button offers the columns to sort by, both ways round, and the list\'s own order, as the headings do', async () => {
  await draw(<RecordList {...pieces({ start: { layout: 'cards' }, columns: [{ name: 'title', label: 'Job', sort: (job) => job.title, cell: (job) => job.title }, { name: 'stage', label: 'Stage', cell: (job) => job.stage },
    { name: 'number', label: 'Number', sort: (job) => job.row_id, newestFirst: true, shows: (room) => room.width > 900, cell: (job) => job.row_id }, { name: 'never', label: 'Never Here', sort: () => 0, shows: () => false, cell: () => null }] })} />)
  const by = async (name: string) => { await click(screen.getByRole('button', { name: /^Sort/ })); await click(screen.getByRole('menuitem', { name })) }
  await click(screen.getByRole('button', { name: 'Sort' }))
  expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['Starred First', 'Job', 'Number'])
  await click(screen.getByRole('menuitem', { name: 'Job' }))
  expect(titles()).toEqual(['Fix the gate', 'Paint the fence', 'Sweep the yard'])
  expect(screen.getByRole('button', { name: 'Sorted by Job, ascending' })).toBeInTheDocument()
  await click(screen.getByRole('button', { name: /^Sort/ }))
  expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['Starred First', 'Job', 'Number', 'A To Z', 'Z To A', 'The List’s Own Order'])
  await click(screen.getByRole('menuitem', { name: 'Z To A' }))
  expect(titles()).toEqual(['Sweep the yard', 'Paint the fence', 'Fix the gate'])
  // Closed, the same choice stands over the table's headings.
  await click(screen.getByRole('button', { name: 'Close it' }))
  expect(screen.getByRole('columnheader', { name: 'Job' })).toHaveAttribute('aria-sort', 'descending')
  await click(row('Paint the fence'))
  await by('The List’s Own Order')
  expect(titles()).toEqual(['Paint the fence', 'Fix the gate', 'Sweep the yard'])
  await by('Number')
  expect(titles()).toEqual(['Sweep the yard', 'Fix the gate', 'Paint the fence'])
})

// #1902: one Sort button for every layout.
type Dated = Job & { created_at: string; size: number }
const dated: Dated[] = [['2026-12-01T09:00:00Z', 3], ['2026-12-03T09:00:00Z', 1], ['2026-12-02T09:00:00Z', 2]].map(([created_at, size], i) => ({ ...JOBS[i]!, created_at, size }) as Dated)
const datedPieces = (more = {}) => ({ ...pieces(), rows: dated, columns: [{ name: 'title', label: 'Job', sort: (job: Dated) => job.title, cell: (job: Dated) => job.title }, { name: 'size', label: 'Size', kind: 'count', sort: (job: Dated) => job.size, cell: () => null }], ...more }) as unknown as RecordListPieces<Job>
const sortBy = async (...names: string[]) => { for (const name of names) { await click(screen.getByRole('button', { name: /^Sort/ })); await click(screen.getByRole('menuitem', { name })) } }
const NEWEST = ['Fix the gate', 'Sweep the yard', 'Paint the fence']

test.each([['table', false], ['cards', false], ['table', true]] as const)('the newest is first by the created date, no column of the list: as %s, on a phone: %s', async (layout, onPhone) => {
  phone(onPhone)
  await draw(<RecordList {...datedPieces({ start: { layout } })} />)
  await sortBy('Created')
  expect(titles()).toEqual(NEWEST)
  await sortBy('Oldest First')
  expect(titles()).toEqual([...NEWEST].reverse())
})

test('groups stay, each sorted inside, also as a board; the grouping itself is not offered to sort by', async () => {
  const stage = { name: 'stage', label: 'Stage', sort: (job: Dated) => job.stage, cell: () => null }
  await draw(<RecordList {...datedPieces({ start: { layout: 'board', group: 'stage' }, columns: [...(datedPieces().columns), stage], groupings: [noGroups(), groupedBy<Job>({ name: 'stage', label: 'Stage', by: (job) => job.stage, order: ['Open', 'Done'] })] })} />)
  await click(screen.getByRole('button', { name: 'Sort' }))
  expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['Starred First', 'Job', 'Size', 'Created'])
  await click(screen.getByRole('menuitem', { name: 'Created' }))
  const inOpen = screen.getAllByText(/Paint the fence|Sweep the yard/).map((x) => x.textContent)
  expect(inOpen).toEqual(['Sweep the yard', 'Paint the fence'])
  await sortBy('Size', 'Largest First')
  expect(screen.getAllByText(/Paint the fence|Sweep the yard/).map((x) => x.textContent)).toEqual(['Paint the fence', 'Sweep the yard'])
})

test('a list that sorts by nothing and has nothing to star keeps its own order, and has no button for it', async () => {
  await draw(<RecordList {...datedPieces({ table: undefined, columns: [{ name: 'title', label: 'Job', cell: (job: Dated) => job.title }] })} />)
  expect(screen.queryByRole('button', { name: /^Sort/ })).toBeNull()
})

test('the arrow keys go through the sort menu, past its headings', async () => {
  await draw(<RecordList {...datedPieces()} />)
  await sortBy('Job')
  await click(screen.getByRole('button', { name: /^Sort/ }))
  const menu = screen.getByRole('menu')
  for (let i = 0; i < 4; i++) await act(async () => { fireEvent.keyDown(menu, { key: 'ArrowDown' }) })
  expect(screen.getByRole('menuitem', { name: 'A To Z' })).toHaveFocus()
})

test('cards with nothing to pick have no line for it', async () => {
  await draw(<RecordList {...pieces({ start: { layout: 'cards' }, columns: [{ name: 'title', label: 'Job', cell: (job) => job.title }] })} />)
  expect(screen.queryByTestId('cards-line')).toBeNull()
  expect(screen.queryByTestId('pick')).toBeNull()
})

test('picked rows stay picked while a record opens beside the cards and closes again', async () => {
  await draw(<RecordList {...pieces({ start: { layout: 'cards', beside: false }, picked: ({ rows }) => <button>Archive {rows.length}</button> })} />)
  await click(screen.getByRole('checkbox', { name: 'Select Fix the gate' }))
  await click(row('Paint the fence'))
  expect(screen.getByTestId('cards')).toBeInTheDocument()
  expect(chosen()).toEqual([false, true, false])
  expect(screen.getByTestId('selection-bar')).toHaveTextContent('1 selected')
  await click(screen.getByRole('button', { name: 'Close it' }))
  expect(chosen()).toEqual([false, true, false])
  await click(row('Sweep the yard'))
  await click(screen.getByRole('button', { name: 'Clear the selection' }))
  await click(screen.getByRole('checkbox', { name: 'Select all rows' }))
  expect(screen.getByRole('button', { name: 'Archive 3' })).toBeInTheDocument()
})

for (const layout of ['cards', 'table'] as const) test(`picked rows are still picked after a record had the whole page (${layout})`, async () => {
  await draw(<RecordList {...pieces({ start: { layout }, picked: () => null })} />)
  await click(screen.getByRole('checkbox', { name: 'Select Fix the gate' }))
  await press('Enter')
  expect(screen.getByTestId('full-page')).toBeInTheDocument()
  await press('Escape')
  expect(chosen()).toEqual([false, true, false])
})

test('closing a record on a phone does not stop a wide list from opening its first one', async () => {
  function Page() { const [narrow, setNarrow] = useState(true); phone(narrow); return <><button onClick={() => setNarrow(false)}>Turn wide</button><RecordList key={String(narrow)} {...pieces()} /></> }
  await draw(<Page />)
  await click(row('Fix the gate'))
  await click(screen.getByRole('button', { name: 'Close it' }))
  expect(screen.queryByTestId('beside')).toBeNull()
  await click(screen.getByRole('button', { name: 'Turn wide' }))
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Paint the fence')
})

test('a list given its rows shows them all, however many', async () => {
  const many = Array.from({ length: 620 }, (_, i) => ({ row_id: `J-${i}`, title: `Job number ${i}`, stage: 'Open' }))
  await draw(<RecordList {...pieces({ rows: many, start: { beside: false } })} />)
  expect(screen.getAllByTestId('row')).toHaveLength(620)
  expect(screen.queryByText(/Only the first/)).toBeNull()
})

test('a group with words of its own for having no rows says them, on a phone and with no row at all too', async () => {
  const groupings = [{ name: 'yard', label: 'Yard', groups: (rows: Job[]) => ['North', 'South'].map((title) => ({ key: title, title, rows: rows.filter((job) => job.stage === title), empty: <p>{title} has no jobs</p> })) }]
  await draw(<RecordList {...pieces({ groupings, rows: [] })} />)
  expect(screen.getByText('North has no jobs')).toBeInTheDocument()
  expect(screen.getByText('South has no jobs')).toBeInTheDocument()
  expect(screen.queryByText('No jobs')).toBeNull()
  cleanup()
  phone(true)
  await draw(<RecordList {...pieces({ groupings, rows: [{ ...JOBS[0]!, stage: 'North' }] })} />)
  expect(screen.queryByText('North has no jobs')).toBeNull()
  expect(screen.getByText('South has no jobs')).toBeInTheDocument()
})

test('the second of two clicks is for the row the first one was on, also where that row has moved away under the pointer', async () => {
  await draw(<RecordList {...pieces({ start: { beside: false } })} />)
  await click(row('Fix the gate'))
  await click(row('Sweep the yard'), 2)
  expect(screen.getByTestId('full-page')).toHaveTextContent('Fix the gate')
})

test('an app groups its rows by a word of theirs in a line', async () => {
  await draw(<RecordList {...pieces({ groupings: [noGroups(), groupedBy<Job>({ name: 'stage', label: 'Stage', by: (job) => (job.row_id === 'J-3' ? null : job.stage), order: ['Open', 'Done'], none: 'No stage' })], start: { group: 'stage' } })} />)
  expect(screen.getAllByRole('rowgroup').map((group) => group.getAttribute('aria-label')).filter(Boolean)).toEqual(['Open', 'Done', 'No stage'])
  await click(screen.getByTestId('group-by'))
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['None', 'Stage'])
})

test('a list with no record beside it opens nothing: not by itself, on a click, by the keys or by a link', async () => {
  await draw(<RecordList {...pieces({ record: false, table: undefined, place: { open: 'J-2', full: true, layout: null, group: null }, onMove: () => { throw new Error('nothing moves') } })} />)
  const nothing = () => { expect(screen.queryByTestId('beside')).toBeNull(); expect(screen.queryByTestId('full-page')).toBeNull(); expect(titles()).toEqual(JOBS.map((job) => job.title)) }
  nothing()
  expect(row('Fix the gate')).not.toHaveAttribute('aria-current')
  expect(row('Fix the gate')).not.toHaveClass('cursor-pointer')
  await click(row('Fix the gate'))
  await click(row('Fix the gate'), 2)
  await press('ArrowDown')
  await press('Enter')
  nothing()
  // Cards are for the record beside them.
  expect(screen.queryByTestId('layout-cards')).toBeNull()
})

test('of several lists on a page, one opens its search on /', async () => {
  await draw(<>{['mine', 'theirs'].map((name) => <RecordList key={name} {...pieces({ name, record: false })} />)}</>)
  await press('/')
  expect(screen.getAllByTestId('search-box')).toHaveLength(1)
})

test('a page words its search box, and a number\'s heading is on the side of its values', async () => {
  await draw(<RecordList {...pieces({ searchLabel: 'Search name or code', columns: [...pieces().columns, { name: 'hours', label: 'Hours', kind: 'count', sort: () => 1, cell: () => '1' }] })} />)
  expect(screen.getByRole('button', { name: 'Hours' })).toHaveClass('ml-auto')
  expect(screen.getByRole('button', { name: 'Job' })).not.toHaveClass('ml-auto')
  await click(screen.getByRole('button', { name: 'Search name or code' }))
  expect(screen.getByRole('textbox', { name: 'Search name or code' })).toHaveAttribute('placeholder', 'Search name or code')
})

/** A page of jobs with its own address, where the open job is finished from its panel and leaves the list. `Back` is the browser's. */
function Finishing(more: Partial<RecordListPieces<Job>>) {
  const [jobs, setJobs] = useState(JOBS), [steps, setSteps] = useState<ListPlace[]>([{ open: null, full: false, layout: null, group: null }]), place = steps.at(-1)!
  return <>
    <button onClick={() => setSteps((all) => all.slice(0, -1))}>Back</button>
    <RecordList {...pieces({ start: { beside: false }, rows: jobs, place, onMove: (to, replace) => setSteps((all) => [...(replace ? all.slice(0, -1) : all), { ...all.at(-1)!, ...to }]),
      record: (job, at) => <><h2>{job.title}</h2><button onClick={() => at.setFull(true)}>Whole page</button><button onClick={() => setJobs((all) => all.filter((j) => j !== job))}>Finish</button></>, ...more })} />
  </>
}
const pressed = async (name: string) => { const button = screen.getByRole('button', { name }); button.focus(); await click(button) }

test('a list can close the open record once it leaves, instead of opening the next: the focus is on the list, and Back does not bring it up again', async () => {
  await draw(<Finishing whenGone="close" />)
  await click(row('Paint the fence'))
  await pressed('Finish')
  expect(titles()).toEqual(['Fix the gate', 'Sweep the yard'])
  expect(screen.queryByTestId('beside')).toBeNull()
  expect(screen.getByTestId('record-list')).toHaveFocus()
  await press('ArrowDown')
  expect(screen.queryByTestId('beside')).toBeNull()
  // Clicking a row and Enter work from there as from anywhere.
  await click(row('Sweep the yard'))
  await act(async () => { fireEvent.keyDown(document.activeElement!, { key: 'Enter' }) })
  expect(within(screen.getByTestId('full-page')).getByRole('heading')).toHaveTextContent('Sweep the yard')
  await click(screen.getByRole('button', { name: 'Back' }))
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Sweep the yard')
  for (let i = 0; i < 2; i++) await click(screen.getByRole('button', { name: 'Back' }))
  expect(screen.queryByTestId('beside')).toBeNull()
  expect(titles()).toHaveLength(2)
})

test('a list that closes a record that leaves does so from the whole page too, and leaves the focus where somebody has moved it', async () => {
  await draw(<Finishing whenGone="close" header={{ controls: <input aria-label="Note" /> }} />)
  await click(row('Paint the fence'))
  await pressed('Whole page')
  await pressed('Finish')
  expect(screen.queryByTestId('full-page')).toBeNull()
  expect(screen.queryByTestId('beside')).toBeNull()
  expect(screen.getByTestId('record-list')).toHaveFocus()
  await click(row('Fix the gate'))
  screen.getByLabelText('Note').focus()
  await click(screen.getByRole('button', { name: 'Finish' }))
  expect(screen.queryByTestId('beside')).toBeNull()
  expect(screen.getByLabelText('Note')).toHaveFocus()
})

test('unless a list says so, the next record opens and nothing takes the focus', async () => {
  await draw(<Finishing />)
  await click(row('Paint the fence'))
  await pressed('Finish')
  expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Fix the gate')
  expect(document.body).toHaveFocus()
  expect(screen.getByTestId('record-list')).not.toHaveAttribute('tabindex')
})

test('Cmd+Enter in the search of a list presses nothing of the record open beside it', async () => {
  installFinishKeys(document)
  const done = vi.fn()
  await draw(<RecordList {...pieces({ record: (job) => <><h2>{job.title}</h2><button className="primary" onClick={done}>Mark Done</button></> })} />)
  await press('/')
  await act(async () => { fireEvent.keyDown(screen.getByTestId('search-box'), { key: 'Enter', metaKey: true }) })
  expect(done).not.toHaveBeenCalled()
})

test('says which record somebody opened, and not the one it opened by itself (#1937)', async () => {
  const said: string[] = [], hear = (event: Event) => { const { table, row, name } = (event as CustomEvent).detail; said.push(`${table}/${row} ${name}`) }
  window.addEventListener('featherbase:record-opened', hear)
  const soon = () => act(() => new Promise((done) => setTimeout(done, 20)))
  await draw(<RecordList {...pieces({ start: { beside: true } })} />)
  await soon()
  expect(screen.getByTestId('beside')).toHaveTextContent('Paint the fence')
  await press('ArrowDown')
  await soon()
  expect([screen.getByTestId('beside').textContent, said]).toEqual([expect.stringContaining('Fix the gate'), []])
  // Clicked where it is open already, it is asked for.
  await click(row('Fix the gate'))
  await soon()
  await click(row('Sweep the yard'))
  await soon()
  expect(said).toEqual(['planner.job/J-2 Fix the gate', 'planner.job/J-3 Sweep the yard'])
  // Cards open the first record by themselves: nobody asked for it.
  await click(row('Sweep the yard'))
  await click(screen.getByText('Close it'))
  await click(screen.getByTestId('layout-cards'))
  await soon()
  expect([screen.getByRole('heading', { name: 'Paint the fence' }).textContent, said.length]).toEqual(['Paint the fence', 2])
  cleanup()
  // By its address.
  await draw(<RecordList {...pieces({ place: { open: 'J-1', full: false, layout: null, group: null } })} />)
  await soon()
  expect(said.at(-1)).toBe('planner.job/J-1 Paint the fence')
  window.removeEventListener('featherbase:record-opened', hear)
})

test('one button gives the record the page and takes it back (#1937)', async () => {
  const at = { full: false, setFull: vi.fn() }
  const { rerender } = render(<FullPageButton at={at} />)
  fireEvent.click(screen.getByRole('button', { name: 'Open Full Page' }))
  rerender(<FullPageButton at={{ ...at, full: true }} />)
  fireEvent.click(screen.getByRole('button', { name: 'Back To The List' }))
  expect(at.setFull.mock.calls).toEqual([[true], [false]])
})

// Found by the second independent check of #1944.
test('a list that has stepped aside for the list inside it does not say that its own record was opened', async () => {
  const said: string[] = [], hear = (event: Event) => { const { row, here } = (event as CustomEvent).detail; said.push(`${row} ${here}`) }
  window.addEventListener('featherbase:record-opened', hear)
  const at = (open: string): ListPlace => ({ open, full: false, layout: null, group: null })
  // One address for both, loaded anew: a project with one of its tasks open.
  render(<PlatformProvider calls={calls}><ToastProvider>
    <RecordList {...pieces({ name: 'yards', testid: 'outer', opensFirst: false, aside: true, place: at('J-2'), onMove: () => {},
      record: () => <RecordList {...pieces({ opensFirst: false, place: at('J-1'), onMove: () => {} })} /> })} />
  </ToastProvider></PlatformProvider>)
  await screen.findByRole('heading', { name: 'Paint the fence' })
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(said).toEqual(['J-1 true'])
  window.removeEventListener('featherbase:record-opened', hear)
})

test('a row is said under the Table its name links to, so a click on the name is one visit and not two', async () => {
  const said: string[] = [], hear = (event: Event) => { said.push((event as CustomEvent).detail.table) }
  window.addEventListener('featherbase:record-opened', hear)
  // A list over a view: its stars are its base Table's, its records open as the view's.
  await draw(<RecordList {...pieces({ opensFirst: false, table: 'planner.open_jobs', starTable: 'planner.job' })} />)
  await click(row('Fix the gate'))
  await act(() => new Promise((done) => setTimeout(done, 20)))
  expect(said).toEqual(['planner.open_jobs'])
  window.removeEventListener('featherbase:record-opened', hear)
})
