// The UI kit's board on its own (#1663), with a fake client: what a package's page shows for a Table it can read.
// Which cards may move is the server's to say (the list read's `writable`), a move is the ordinary save, and a
// refused move stays where it was with the server's words. jsdom has no layout, so where a pointer lands is stubbed.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { Board, PlatformProvider, PlatformRefusal, RecordPagesProvider, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(() => {
  cleanup()
  // @ts-expect-error jsdom has no elementFromPoint; a test that drops a card installs one
  delete document.elementFromPoint
})

const META = {
  name: 'planner.job',
  title_column: 'title',
  columns: [
    { column_name: 'title', column_type: 'Data' },
    { column_name: 'stage', column_type: 'Choice', choices: 'Open\nDoing\nDone' },
    { column_name: 'size', column_type: 'Choice', choices: 'Small\nLarge' },
  ],
}

type Row = { row_id: string; title: string; stage: string | null; size?: string }

function renderBoard({
  rows = [
    { row_id: 'J-1', title: 'Paint the fence', stage: 'Open' },
    { row_id: 'J-2', title: 'Fix the gate', stage: 'Doing' },
    { row_id: 'J-3', title: 'Order wood', stage: null },
  ] as Row[],
  movable = ['J-1', 'J-2', 'J-3'],
  saving = async (_path: string, body: Record<string, unknown>) => body,
  props = {},
  meta = META as Record<string, unknown>,
}: {
  rows?: Row[]
  movable?: string[]
  saving?: (path: string, body: Record<string, unknown>) => Promise<unknown>
  props?: Partial<Parameters<typeof Board>[0]>
  meta?: Record<string, unknown>
} = {}) {
  const reads: string[] = []
  const patch = vi.fn(async (path: string, body: Record<string, unknown>) => {
    const saved = await saving(path, body)
    const row = rows.find((r) => path.endsWith(`/${r.row_id}`))
    if (row) row.stage = String(body.stage)
    return saved
  })
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => {
      reads.push(path)
      if (path.endsWith(':meta')) return meta as T
      // Read again now, the row says it changed later than when the board read it.
      const one = rows.find((r) => path.endsWith(`/${r.row_id}`))
      if (one) return { ...one, updated_at: '2026-12-22 10:00:00' } as T
      const query = new URL(path, 'http://x').searchParams
      const field = JSON.parse(query.get('writable') ?? '["stage"]')[0]
      // A row has a change time only when it was asked for, as the server answers.
      const asked = (JSON.parse(query.get('fields') ?? '[]') as string[]).includes('updated_at')
      return { data: rows.map((r) => ({ ...r, ...(asked ? { updated_at: '2026-12-22 09:00:00' } : {}) })), writable: { [field]: movable } } as T
    },
    post: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    patch: patch as PlatformCalls['patch'], upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  render(
    <PlatformProvider calls={calls}>
      <RecordPagesProvider pageFor={(table, id) => (table === 'planner.job' ? `/planner/jobs/${id}` : undefined)}>
        <Board table="planner.job" {...props} />
      </RecordPagesProvider>
    </PlatformProvider>,
  )
  return { patch, reads }
}

const column = (stage: string) => screen.findByTestId(`kanban-column-${stage}`)
const cardOf = (id: string) => document.querySelector(`[data-card="${id}"]`) as HTMLElement

function drag(id: string, to: string) {
  document.elementFromPoint = () => screen.getByTestId(`kanban-column-${to}`)
  fireEvent.pointerDown(cardOf(id))
  fireEvent.pointerUp(screen.getByTestId('kanban-view'))
}

test("a package's board groups a Table's rows by its first choice, counts each column, and keeps a row with no value", async () => {
  renderBoard()
  expect(within(await column('Open')).getByText('Paint the fence')).toBeInTheDocument()
  expect(within(await column('Doing')).getByText('Fix the gate')).toBeInTheDocument()
  expect(within(await column('Done')).queryAllByTestId('kanban-card')).toHaveLength(0)
  expect(within(await column('empty')).getByText('Order wood')).toBeInTheDocument()
  expect(screen.getByTestId('kanban-count-Open')).toHaveTextContent('1')
  expect(screen.getByTestId('kanban-total')).toHaveTextContent('3 cards')
})

test('it groups by the choice the page names, and reads only the rows its filters keep', async () => {
  const { reads } = renderBoard({ props: { groupBy: 'size', filters: [['stage', '=', 'Open']] } })
  await column('Small')
  const list = reads.find((path) => path.startsWith('/api/table/planner.job?'))!
  const query = new URL(list, 'http://x').searchParams
  expect(JSON.parse(query.get('filters')!)).toEqual([['stage', '=', 'Open']])
  expect(JSON.parse(query.get('writable')!)).toEqual(['size'])
})

test('moving a card saves the new choice through the ordinary save, as of when the board read the row, and the card shows moved', async () => {
  const { patch } = renderBoard()
  await column('Open')
  drag('J-1', 'Done')
  // The row as the board showed it: someone else's change since then is refused, not overwritten.
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-1', { stage: 'Done', updated_at: '2026-12-22 09:00:00' }))
  await waitFor(async () => expect(within(await column('Done')).getByText('Paint the fence')).toBeInTheDocument())
})

test('a card dropped where it started is not saved', async () => {
  const { patch } = renderBoard()
  await column('Open')
  drag('J-1', 'Open')
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(patch).not.toHaveBeenCalled()
})

test('a card dropped on the column for rows with no value is not saved', async () => {
  const { patch } = renderBoard()
  await column('Open')
  drag('J-1', 'empty')
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(patch).not.toHaveBeenCalled()
  expect(within(await column('Open')).getByText('Paint the fence')).toBeInTheDocument()
})

test("someone who can't read the first choice or the title column gets a board of the columns they can read", async () => {
  const { reads } = renderBoard({ meta: { ...META, readable_columns: ['size'] }, rows: [{ row_id: 'J-1', title: 'Paint the fence', stage: null, size: 'Small' }] })
  expect(within(await column('Small')).getByText('J-1')).toBeInTheDocument()
  const fields = JSON.parse(new URL(reads.find((path) => path.startsWith('/api/table/planner.job?'))!, 'http://x').searchParams.get('fields')!)
  expect(fields).not.toContain('stage')
  expect(fields).not.toContain('title')
})

test("a card whose row the server says this person may not change can't be dragged", async () => {
  const { patch } = renderBoard({ movable: ['J-2'] })
  await column('Open')
  expect(cardOf('J-1')).toHaveAttribute('data-movable', 'false')
  expect(cardOf('J-2')).toHaveAttribute('data-movable', 'true')
  drag('J-1', 'Done')
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(patch).not.toHaveBeenCalled()
  expect(within(await column('Open')).getByText('Paint the fence')).toBeInTheDocument()
})

test("a refused move stays where it was and says why, in the platform's words", async () => {
  renderBoard({ saving: async () => { throw new PlatformRefusal('Someone else changed this Job', 409, 'TimestampMismatchError') } })
  await column('Open')
  drag('J-1', 'Done')
  expect(await screen.findByTestId('kanban-error')).toHaveTextContent('Someone else changed this Job')
  expect(within(await column('Open')).getByText('Paint the fence')).toBeInTheDocument()
})

test("a card opens its record where the page opens records, and its moves sit where View as guards", async () => {
  renderBoard()
  await column('Open')
  const link = within(cardOf('J-1')).getByRole('link', { name: 'Paint the fence' })
  expect(link).toHaveAttribute('href', '/planner/jobs/J-1')
  expect(cardOf('J-1').closest('[data-writes]')).not.toBeNull()
})

test('a Table with no choice says so', async () => {
  const calls: PlatformCalls = {
    get: async <T,>() => ({ name: 'plain', columns: [{ column_name: 'title', column_type: 'Data' }] }) as T,
    post: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    patch: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  render(<PlatformProvider calls={calls}><Board table="plain" /></PlatformProvider>)
  expect(await screen.findByTestId('kanban-no-select')).toHaveTextContent('This Table has no Choice column to group by.')
})

test("a Table from an outside source that keeps no change time is read without one, and its cards still move", async () => {
  const { reads, patch } = renderBoard({ meta: { ...META, data_source: 'warehouse', external_modified: null } })
  await column('Open')
  const fields = JSON.parse(new URL(reads.find((path) => path.startsWith('/api/table/planner.job?'))!, 'http://x').searchParams.get('fields')!)
  expect(fields).not.toContain('updated_at')
  drag('J-1', 'Done')
  await waitFor(() => expect(patch).toHaveBeenCalledWith('/api/table/planner.job/J-1', { stage: 'Done' }))
})

test('a Table from an outside source that names its change time is read with it', async () => {
  const { reads } = renderBoard({ meta: { ...META, data_source: 'warehouse', external_modified: 'modified_at' } })
  await column('Open')
  const fields = JSON.parse(new URL(reads.find((path) => path.startsWith('/api/table/planner.job?'))!, 'http://x').searchParams.get('fields')!)
  expect(fields).toContain('updated_at')
})

/** A fake that keeps each row's change time as the server does: a save as of an older one is refused. */
function renderLiveBoard(rows: (Row & { updated_at: string })[]) {
  const patch = vi.fn(async (path: string, body: Record<string, unknown>) => {
    const row = rows.find((r) => path.endsWith(`/${r.row_id}`))
    if (!row) throw new PlatformRefusal('planner.job J-1 not found', 404, 'DoesNotExistError')
    if (body.updated_at !== row.updated_at) throw new PlatformRefusal('Someone else changed this Job', 409, 'TimestampMismatchError')
    Object.assign(row, { stage: body.stage, updated_at: '2026-12-22 11:00:00' })
    return row
  })
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => {
      if (path.endsWith(':meta')) return META as T
      if (!path.includes('?')) {
        const one = rows.find((r) => path.endsWith(`/${r.row_id}`))
        if (!one) throw new PlatformRefusal('planner.job J-1 not found', 404, 'DoesNotExistError')
        return { ...one } as T
      }
      return { data: rows.map((r) => ({ ...r })), writable: { stage: rows.map((r) => r.row_id) } } as T
    },
    post: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    patch: patch as PlatformCalls['patch'], upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  render(<PlatformProvider calls={calls}><Board table="planner.job" /></PlatformProvider>)
  return { patch }
}

test('a move refused because the row changed elsewhere redraws the card where it really is, keeps the words, and the next move saves', async () => {
  const rows = [{ row_id: 'J-1', title: 'Paint the fence', stage: 'Open', updated_at: '2026-12-22 09:00:00' }]
  const { patch } = renderLiveBoard(rows)
  await waitFor(async () => expect(within(await column('Open')).getByText('Paint the fence')).toBeInTheDocument())
  // Someone else moves it to Doing meanwhile.
  Object.assign(rows[0], { stage: 'Doing', updated_at: '2026-12-22 10:00:00' })
  drag('J-1', 'Done')
  expect(await screen.findByTestId('kanban-error')).toHaveTextContent('Someone else changed this Job')
  await waitFor(async () => expect(within(await column('Doing')).getByText('Paint the fence')).toBeInTheDocument())
  expect(screen.getByTestId('kanban-error')).toHaveTextContent('Someone else changed this Job')
  drag('J-1', 'Done')
  await waitFor(() => expect(patch).toHaveBeenLastCalledWith('/api/table/planner.job/J-1', { stage: 'Done', updated_at: '2026-12-22 10:00:00' }))
  await waitFor(async () => expect(within(await column('Done')).getByText('Paint the fence')).toBeInTheDocument())
})

test('a move refused because the row was deleted meanwhile takes its card off the board', async () => {
  const rows = [{ row_id: 'J-1', title: 'Paint the fence', stage: 'Open', updated_at: '2026-12-22 09:00:00' }]
  renderLiveBoard(rows)
  await waitFor(async () => expect(within(await column('Open')).getByText('Paint the fence')).toBeInTheDocument())
  rows.splice(0, 1)
  drag('J-1', 'Done')
  expect(await screen.findByTestId('kanban-error')).toHaveTextContent('not found')
  await waitFor(() => expect(screen.queryByText('Paint the fence')).not.toBeInTheDocument())
})

test('a Table the platform refuses to describe says it could not be read', async () => {
  const calls = { get: async (path: string) => { throw new PlatformRefusal(`You may not read ${path}`, 403, 'PermissionError') } } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><Board table="planner.job" /></PlatformProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('This Table could not be read.')
})
