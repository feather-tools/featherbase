// The UI kit's calendar and timeline on their own (#1663), with a fake client: what a package's page shows for a Table it
// can read. Which events and bars may change is the server's to say (the list read's `writable`), a change is the
// ordinary save as of what the view showed, and a refused change goes back with the server's words. jsdom has no
// layout, so where a pointer lands is stubbed.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Calendar, PlatformProvider, PlatformRefusal, RecordPagesProvider, Timeline, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(() => {
  cleanup()
  // @ts-expect-error jsdom has no elementFromPoint; a test that drops an event installs one
  delete document.elementFromPoint
})

const pad = (n: number) => String(n).padStart(2, '0')
const now = new Date()
/** A day of this month, as the API writes a Date. */
const day = (d: number) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(d)}`

const META = {
  name: 'planner.job',
  title_column: 'title',
  columns: [
    { column_name: 'title', column_type: 'Data' },
    { column_name: 'starts_on', column_type: 'Date' },
    { column_name: 'ends_on', column_type: 'Date' },
  ],
}

type Row = { row_id: string; title: string; starts_on: string | null; ends_on: string | null }

function client({
  rows = [
    { row_id: 'J-1', title: 'Paint the fence', starts_on: day(3), ends_on: day(5) },
    { row_id: 'J-2', title: 'Fix the gate', starts_on: day(9), ends_on: null },
  ] as Row[],
  movable = ['J-1', 'J-2'],
  saving = async (_path: string, body: Record<string, unknown>) => body,
  meta = META as Record<string, unknown>,
}: {
  rows?: Row[]
  movable?: string[]
  saving?: (path: string, body: Record<string, unknown>) => Promise<unknown>
  meta?: Record<string, unknown>
} = {}) {
  const reads: string[] = []
  const patch = vi.fn(async (path: string, body: Record<string, unknown>) => {
    const saved = await saving(path, body)
    const row = rows.find((r) => path.endsWith(`/${r.row_id}`))
    if (row) Object.assign(row, Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'updated_at')))
    return saved
  })
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => {
      reads.push(path)
      if (path.endsWith(':meta')) return meta as T
      const one = rows.find((r) => path.endsWith(`/${r.row_id}`))
      if (one) return { ...one, updated_at: '2026-12-22 10:00:00' } as T
      const columns = JSON.parse(new URL(path, 'http://x').searchParams.get('writable') ?? '[]') as string[]
      return { data: rows.map((r) => ({ ...r, updated_at: '2026-12-22 09:00:00' })), writable: Object.fromEntries(columns.map((c) => [c, movable])) } as T
    },
    post: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    patch: patch as PlatformCalls['patch'], upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  const pages = (children: React.ReactNode) => (
    <PlatformProvider calls={calls}>
      <RecordPagesProvider pageFor={(table, id) => (table === 'planner.job' ? `/planner/jobs/${id}` : undefined)}>{children}</RecordPagesProvider>
    </PlatformProvider>
  )
  return { patch, reads, pages }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 50))
const cell = (d: number) => screen.findByTestId(`cal-cell-${day(d)}`)
const onDay = (d: number) => waitFor(async () => expect(within(await cell(d)).getByText('Paint the fence')).toBeInTheDocument())
const eventOf = (id: string) => document.querySelector(`[data-event="${id}"]`) as HTMLElement

function dragEvent(id: string, to: number) {
  document.elementFromPoint = () => screen.getByTestId(`cal-cell-${day(to)}`)
  fireEvent.pointerDown(eventOf(id))
  fireEvent.pointerUp(screen.getByTestId('calendar-view'))
}

test("a package's calendar shows a Table's rows on their day this month, and pages by month", async () => {
  const { pages } = client()
  render(pages(<Calendar table="planner.job" />))
  expect(within(await cell(3)).getByText('Paint the fence')).toBeInTheDocument()
  expect(within(await cell(9)).getByText('Fix the gate')).toBeInTheDocument()
  const month = screen.getByTestId('cal-month').textContent
  fireEvent.click(screen.getByTestId('cal-next'))
  await waitFor(() => expect(screen.getByTestId('cal-month').textContent).not.toBe(month))
  expect(screen.queryByText('Paint the fence')).not.toBeInTheDocument()
})

test('it follows the date column the page names, and reads only the rows its filters keep', async () => {
  const { pages, reads } = client()
  render(pages(<Calendar table="planner.job" dateColumn="ends_on" filters={[['title', 'like', '%fence%']]} />))
  expect(within(await cell(5)).getByText('Paint the fence')).toBeInTheDocument()
  const query = new URL(reads.find((path) => path.startsWith('/api/table/planner.job?'))!, 'http://x').searchParams
  expect(JSON.parse(query.get('filters')!)).toEqual([['title', 'like', '%fence%']])
  expect(JSON.parse(query.get('writable')!)).toEqual(['ends_on'])
})

test('moving an event saves its new day, and its end as many days later, in one ordinary save as of when the calendar read the row (#1710)', async () => {
  const { pages, patch } = client()
  render(pages(<Calendar table="planner.job" />))
  await cell(3)
  dragEvent('J-1', 10)
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-1', { starts_on: day(10), ends_on: day(12), updated_at: '2026-12-22 09:00:00' }))
  expect(patch).toHaveBeenCalledTimes(1)
  await waitFor(async () => expect(within(await cell(10)).getByText('Paint the fence')).toBeInTheDocument())
})

test("a date that doesn't say it is the end stays where it is: a bill moves, its warranty doesn't", async () => {
  const meta = { name: 'shop.bill', title_column: 'title', columns: [
    { column_name: 'title', column_type: 'Data' },
    { column_name: 'bill_date', column_type: 'Date' },
    { column_name: 'warranty_until', column_type: 'Date' },
  ] }
  const nextYear = `${now.getFullYear() + 1}-${pad(now.getMonth() + 1)}-03`
  const rows = [{ row_id: 'J-1', title: 'Paint the fence', bill_date: day(3), warranty_until: nextYear }] as unknown as Row[]
  const { pages, patch } = client({ meta, rows })
  render(pages(<Calendar table="shop.bill" />))
  await onDay(3)
  dragEvent('J-1', 10)
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/shop.bill/J-1', { bill_date: day(10), updated_at: '2026-12-22 09:00:00' }))
})

test('the end column the page names moves with the start, whatever its name', async () => {
  const meta = { name: 'shop.bill', title_column: 'title', columns: [
    { column_name: 'title', column_type: 'Data' },
    { column_name: 'bill_date', column_type: 'Date' },
    { column_name: 'warranty_until', column_type: 'Date' },
  ] }
  const rows = [{ row_id: 'J-1', title: 'Paint the fence', bill_date: day(3), warranty_until: day(5) }] as unknown as Row[]
  const { pages, patch } = client({ meta, rows })
  render(pages(<Calendar table="shop.bill" endColumn="warranty_until" />))
  await onDay(3)
  dragEvent('J-1', 10)
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/shop.bill/J-1', { bill_date: day(10), warranty_until: day(12), updated_at: '2026-12-22 09:00:00' }))
})

test('an event with no end moves only its start', async () => {
  const { pages, patch } = client()
  render(pages(<Calendar table="planner.job" />))
  await cell(9)
  dragEvent('J-2', 11)
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-2', { starts_on: day(11), updated_at: '2026-12-22 09:00:00' }))
})

test('a move keeps the time of day where the start or end holds one', async () => {
  const { pages, patch } = client({ rows: [{ row_id: 'J-1', title: 'Paint the fence', starts_on: `${day(3)}T09:30:00`, ends_on: `${day(5)}T17:00:00` }] })
  render(pages(<Calendar table="planner.job" />))
  await onDay(3)
  dragEvent('J-1', 10)
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-1',
    { starts_on: `${day(10)}T09:30:00`, ends_on: `${day(12)}T17:00:00`, updated_at: '2026-12-22 09:00:00' }))
})

test('an end pushed past the month lands on the right day of the next', async () => {
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
  const { pages, patch } = client({ rows: [{ row_id: 'J-1', title: 'Paint the fence', starts_on: day(3), ends_on: day(last) }] })
  render(pages(<Calendar table="planner.job" />))
  await onDay(3)
  dragEvent('J-1', 5)
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 2)
  const nextDay = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-1', { starts_on: day(5), ends_on: nextDay, updated_at: '2026-12-22 09:00:00' }))
})

test("a move the server refuses because the person may not change the end leaves both where they were, with the server's words", async () => {
  const { pages } = client({ saving: async () => { throw new PlatformRefusal('You may not change Ends on', 403, 'PermissionError') } })
  render(pages(<Calendar table="planner.job" />))
  await cell(3)
  dragEvent('J-1', 10)
  expect(await screen.findByTestId('calendar-error')).toHaveTextContent('You may not change Ends on')
  expect(within(await cell(3)).getByText('Paint the fence')).toBeInTheDocument()
})

test("an event whose row the server says this person may not change can't be dragged", async () => {
  const { pages, patch } = client({ movable: ['J-2'] })
  render(pages(<Calendar table="planner.job" />))
  await cell(3)
  expect(eventOf('J-1')).toHaveAttribute('data-movable', 'false')
  expect(eventOf('J-2')).toHaveAttribute('data-movable', 'true')
  dragEvent('J-1', 10)
  await settle()
  expect(patch).not.toHaveBeenCalled()
})

test("a refused move stays on its day and says why, in the platform's words", async () => {
  const { pages } = client({ saving: async () => { throw new PlatformRefusal('Someone else changed this Job', 409, 'ConflictError') } })
  render(pages(<Calendar table="planner.job" />))
  await cell(3)
  dragEvent('J-1', 10)
  expect(await screen.findByTestId('calendar-error')).toHaveTextContent('Someone else changed this Job')
  expect(within(await cell(3)).getByText('Paint the fence')).toBeInTheDocument()
})

test('an event opens its record where the page opens records, and its moves sit where View as guards', async () => {
  const { pages } = client()
  render(pages(<Calendar table="planner.job" />))
  await cell(3)
  expect(within(eventOf('J-1')).getByRole('link', { name: 'Paint the fence' })).toHaveAttribute('href', '/planner/jobs/J-1')
  expect(eventOf('J-1').closest('[data-writes]')).not.toBeNull()
})

test("a calendar offers only dates this person can read, and says so when there are none", async () => {
  const { pages } = client({ meta: { ...META, readable_columns: ['title'] } })
  render(pages(<Calendar table="planner.job" />))
  expect(await screen.findByTestId('calendar-no-date')).toHaveTextContent('This Table has no Date column.')
})

const barOf = (id: string) => screen.findByTestId(`gantt-bar-${id}`)

test("a package's timeline draws a bar for each row with both dates, from its start to its end", async () => {
  const { pages } = client()
  render(pages(<Timeline table="planner.job" />))
  const bar = await barOf('J-1')
  expect(bar).toHaveAttribute('data-start', day(3))
  expect(bar).toHaveAttribute('data-end', day(5))
  expect(screen.queryByTestId('gantt-bar-J-2')).not.toBeInTheDocument()
})

test('stretching a bar saves its new end through the ordinary save, as of when the timeline read the row', async () => {
  const { pages, patch } = client()
  render(pages(<Timeline table="planner.job" />))
  await barOf('J-1')
  fireEvent.pointerDown(screen.getByTestId('gantt-resize-J-1'), { clientX: 0 })
  fireEvent.pointerMove(screen.getByTestId('gantt-view'), { clientX: 120 })
  fireEvent.pointerUp(screen.getByTestId('gantt-view'))
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-1', { ends_on: day(8), updated_at: '2026-12-22 09:00:00' }))
  await waitFor(async () => expect(await barOf('J-1')).toHaveAttribute('data-end', day(8)))
})

test("a bar whose row the server says this person may not change has no handle to stretch it", async () => {
  const { pages } = client({ movable: [] })
  render(pages(<Timeline table="planner.job" />))
  expect(await barOf('J-1')).toHaveAttribute('data-movable', 'false')
  expect(screen.queryByTestId('gantt-resize-J-1')).not.toBeInTheDocument()
})

test("a refused stretch goes back and says why, in the platform's words", async () => {
  const { pages } = client({ saving: async () => { throw new PlatformRefusal('Someone else changed this Job', 409, 'ConflictError') } })
  render(pages(<Timeline table="planner.job" />))
  await barOf('J-1')
  fireEvent.pointerDown(screen.getByTestId('gantt-resize-J-1'), { clientX: 0 })
  fireEvent.pointerMove(screen.getByTestId('gantt-view'), { clientX: 120 })
  fireEvent.pointerUp(screen.getByTestId('gantt-view'))
  expect(await screen.findByTestId('gantt-error')).toHaveTextContent('Someone else changed this Job')
  expect(await barOf('J-1')).toHaveAttribute('data-end', day(5))
})

test("a row's name on the timeline opens its record where the page opens records", async () => {
  const { pages } = client()
  render(pages(<Timeline table="planner.job" />))
  const row = await screen.findByTestId('gantt-row-J-1')
  expect(within(row).getByRole('link', { name: 'Paint the fence' })).toHaveAttribute('href', '/planner/jobs/J-1')
  expect((await barOf('J-1')).closest('[data-writes]')).not.toBeNull()
})

/** A fake that keeps each row's change time as the server does: a save as of an older one is refused. */
function live(rows: (Row & { updated_at: string })[]) {
  const patch = vi.fn(async (path: string, body: Record<string, unknown>) => {
    const row = rows.find((r) => path.endsWith(`/${r.row_id}`))!
    if (body.updated_at !== row.updated_at) throw new PlatformRefusal('Someone else changed this Job', 409, 'TimestampMismatchError')
    const { updated_at: _, ...changes } = body
    Object.assign(row, changes, { updated_at: '2026-12-22 11:00:00' })
    return row
  })
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => {
      if (path.endsWith(':meta')) return META as T
      if (!path.includes('?')) return { ...rows.find((r) => path.endsWith(`/${r.row_id}`)) } as T
      const columns = JSON.parse(new URL(path, 'http://x').searchParams.get('writable') ?? '[]') as string[]
      return { data: rows.map((r) => ({ ...r })), writable: Object.fromEntries(columns.map((c) => [c, rows.map((r) => r.row_id)])) } as T
    },
    post: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    patch: patch as PlatformCalls['patch'], upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { patch, pages: (children: React.ReactNode) => <PlatformProvider calls={calls}>{children}</PlatformProvider> }
}

test('a move refused because the row changed elsewhere redraws the event on its real day, keeps the words, and the next move saves', async () => {
  const rows = [{ row_id: 'J-1', title: 'Paint the fence', starts_on: day(3), ends_on: day(5), updated_at: '2026-12-22 09:00:00' }]
  const { pages, patch } = live(rows)
  render(pages(<Calendar table="planner.job" />))
  await onDay(3)
  Object.assign(rows[0], { starts_on: day(7), updated_at: '2026-12-22 10:00:00' })
  dragEvent('J-1', 10)
  expect(await screen.findByTestId('calendar-error')).toHaveTextContent('Someone else changed this Job')
  await onDay(7)
  expect(screen.getByTestId('calendar-error')).toHaveTextContent('Someone else changed this Job')
  dragEvent('J-1', 10)
  await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/api/table/planner.job/J-1', { starts_on: day(10), ends_on: day(8), updated_at: '2026-12-22 10:00:00' }))
  await onDay(10)
})

test('a stretch refused because the row changed elsewhere redraws the bar as it really is, and the next stretch saves', async () => {
  const rows = [{ row_id: 'J-1', title: 'Paint the fence', starts_on: day(3), ends_on: day(5), updated_at: '2026-12-22 09:00:00' }]
  const { pages, patch } = live(rows)
  render(pages(<Timeline table="planner.job" />))
  await barOf('J-1')
  Object.assign(rows[0], { ends_on: day(6), updated_at: '2026-12-22 10:00:00' })
  const stretch = () => {
    fireEvent.pointerDown(screen.getByTestId('gantt-resize-J-1'), { clientX: 0 })
    fireEvent.pointerMove(screen.getByTestId('gantt-view'), { clientX: 80 })
    fireEvent.pointerUp(screen.getByTestId('gantt-view'))
  }
  stretch()
  expect(await screen.findByTestId('gantt-error')).toHaveTextContent('Someone else changed this Job')
  await waitFor(async () => expect(await barOf('J-1')).toHaveAttribute('data-end', day(6)))
  stretch()
  await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/api/table/planner.job/J-1', { ends_on: day(8), updated_at: '2026-12-22 10:00:00' }))
})

const META3 = { ...META, columns: [...META.columns, { column_name: 'invoiced_on', column_type: 'Date' }] }

test("a calendar told to follow a date column this person can't read says it has none, rather than following another", async () => {
  const { pages } = client({ meta: { ...META3, readable_columns: ['title', 'starts_on', 'invoiced_on'] } })
  render(pages(<Calendar table="planner.job" dateColumn="ends_on" />))
  expect(await screen.findByTestId('calendar-no-date')).toBeInTheDocument()
})

test("a timeline told to end on a column this person can't read says it needs two, rather than ending on another", async () => {
  const { pages } = client({ meta: { ...META3, readable_columns: ['title', 'starts_on', 'invoiced_on'] } })
  render(pages(<Timeline table="planner.job" startColumn="starts_on" endColumn="ends_on" />))
  expect(await screen.findByTestId('gantt-no-dates')).toBeInTheDocument()
})

test('a timeline told only its end column starts on another one', async () => {
  const { pages, reads } = client()
  render(pages(<Timeline table="planner.job" endColumn="starts_on" />))
  await barOf('J-1')
  const query = new URL(reads.find((path) => path.startsWith('/api/table/planner.job?'))!, 'http://x').searchParams
  expect(query.get('order_by')).toBe('ends_on')
  expect(JSON.parse(query.get('writable')!)).toEqual(['starts_on'])
})

for (const [name, View] of [['calendar', Calendar], ['timeline', Timeline]] as const) test(`a ${name} of a Table the platform refuses to describe says it could not be read`, async () => {
  const calls = { get: async (path: string) => { throw new PlatformRefusal(`You may not read ${path}`, 403, 'PermissionError') } } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><View table="planner.job" /></PlatformProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('This Table could not be read.')
})
