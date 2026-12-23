// #1676: the UI kit's LinkedRecords alone, with a made-up client: what it says while names come, for a record the
// reader may not read, when a read is refused, and when a record is changed elsewhere on the page.
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { LinkedRecords, PlatformProvider, RecordPagesProvider, usePlatformChange, type PlatformCalls } from '@featherbase/ui-kit'

const column = (column_name: string, column_type = 'Data', extra = {}) => ({ column_name, label: null, column_type, reference_table: null, choices: null, hidden: false, in_list_view: false, ...extra })
const link = (name: string, table: string, label: string | null = null) => column(name, 'Reference', { reference_table: table, label })
const described = (name: string, columns: unknown[], extra = {}) => ({ name, label: name, title_column: null, id_pattern: 'hash', columns, ...extra })
const titled = { title_column: 'title' }

interface World { meta: Record<string, unknown>; record: Record<string, unknown>; connections: unknown[]; rows: Record<string, Record<string, unknown>[]>; titles?: Record<string, string>; refused?: RegExp }
function show(world: World, props: Partial<Parameters<typeof LinkedRecords>[0]> = {}, children?: React.ReactNode) {
  const get = vi.fn(async (path: string) => {
    if (world.refused?.test(path)) throw Object.assign(new Error('Not permitted'), { status: 403 })
    const url = new URL(path, 'http://made.up')
    const [, name, id] = /^\/api\/table\/([^/:]+)(?:\/([^:]+))?/.exec(url.pathname) ?? []
    if (url.pathname.endsWith(':connections')) return { connections: world.connections }
    if (url.pathname.endsWith(':meta')) return world.meta[name!]
    if (id) return world.record
    if (name === undefined) return { date_format: 'dd-mon-yyyy', currency: 'INR', currency_precision: 2, float_precision: 2 }
    const rows = world.rows[name] ?? []
    return { data: rows.slice(0, Number(url.searchParams.get('limit_page_length'))), total: rows.length }
  })
  const post = vi.fn(async (_path: string, body: { rows: { table: string; row_id: string }[] }) => ({
    titles: body.rows.filter((r) => world.titles?.[r.row_id]).map((r) => ({ ...r, title: world.titles![r.row_id] })),
  }))
  const calls = { get, post, patch: vi.fn(), put: vi.fn(), delete: vi.fn(), upload: vi.fn(), download: vi.fn() } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><RecordPagesProvider pageFor={(t, id) => `#${t}/${id}`}>
    <LinkedRecords table="Site" row="BAY" {...props} />{children}
  </RecordPagesProvider></PlatformProvider>)
  return { get, world }
}
const from = (table: string, count: number, column = 'site', via: string | null = null) => ({ table, column, via, count, filters: [[column, '=', 'BAY']] })
const SITE = described('Site', [column('title'), link('region', 'Region', 'Region')], titled)
const VISIT = described('Visit', [column('title'), link('site', 'Site', 'Site'), link('backup', 'Site', 'Backup site')], titled)
const REGION = described('Region', [column('title')], titled)
const bayside = { row_id: 'BAY', title: 'Bayside' }

test('a record the reader may not read is never named, nor its id drawn', async () => {
  const STAFF = described('Posting', [link('site', 'Site'), link('person', 'Person')])
  show({ meta: { Site: SITE, Region: REGION, Posting: STAFF, Person: described('Person', [], titled) }, record: { ...bayside, region: 'REG-HIDDEN' },
    connections: [from('Posting', 2)], rows: { Posting: [{ row_id: 'P-1', site: 'BAY', person: 'E-HIDDEN' }, { row_id: 'P-2', site: 'BAY', person: 'E-7' }] }, titles: { 'E-7': 'Asha' } })
  // A row that only links others reads by what it points to.
  expect(await screen.findByRole('link', { name: 'Asha' })).toHaveAttribute('href', '#Person/E-7')
  expect(screen.getByText('A row you cannot see')).toBeInTheDocument()
  expect(screen.getByText('Not visible to you')).toBeInTheDocument()
  expect(document.body.innerHTML).not.toMatch(/HIDDEN/)
})

test('two links from one kind of record are two groups, each told by its link', async () => {
  show({ meta: { Site: SITE, Region: REGION, Visit: VISIT }, record: bayside, connections: [from('Visit', 1), from('Visit', 1, 'backup')], rows: { Visit: [{ row_id: 'V-1', title: 'Gate', site: 'BAY' }] } })
  expect(await screen.findByRole('region', { name: 'Visit · Site' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Visit · Backup site' })).toBeInTheDocument()
})

test("a group through a sub-table does not ask for the sub-table's description, which its reader may be refused", async () => {
  const { get } = show({ meta: { Site: SITE, Order: described('Order', [column('title')], titled) }, record: bayside, connections: [from('Order', 1, 'site', 'Order Line')], rows: { Order: [{ row_id: 'O-1', title: 'Posts' }] } })
  expect(await screen.findByRole('link', { name: 'Posts' })).toBeInTheDocument()
  expect(get.mock.calls.map(([path]) => path).filter((path) => path.includes('Line'))).toEqual([])
})

test('a record nothing can point to, and that points to nothing, draws nothing', async () => {
  const { get } = show({ meta: { Site: SITE }, record: bayside, connections: [], rows: {} })
  await waitFor(() => expect(get).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(document.body).toHaveTextContent(/^$/))
})

test('a refusal is said, and one group refused leaves the others', async () => {
  show({ meta: { Site: SITE, Visit: VISIT, Order: described('Order', [column('title')], titled) }, record: bayside, connections: [from('Order', 1), from('Visit', 1)],
    rows: { Order: [{ row_id: 'O-1', title: 'Posts' }] }, refused: /Visit\?/ })
  expect(await screen.findByRole('alert')).toHaveTextContent('These records could not be read.')
  expect(await screen.findByRole('link', { name: 'Posts' })).toBeInTheDocument()
})

test('a record that could not be read says so', async () => {
  show({ meta: { Site: SITE }, record: bayside, connections: [], rows: {}, refused: /BAY$/ })
  expect(await screen.findByRole('alert')).toHaveTextContent('What is linked to this record could not be read.')
})

test('a record added elsewhere on the page shows, counted', async () => {
  const visits = [{ row_id: 'V-1', title: 'Gate', site: 'BAY', done: true }]
  function Add() { const changed = usePlatformChange(); return <button onClick={() => { visits.push({ row_id: 'V-2', title: 'Fence', site: 'BAY', done: false }); void changed('/api/table/Visit') }}>Add</button> }
  show({ meta: { Site: SITE, Visit: described('Visit', [column('title'), link('site', 'Site'), column('done', 'Check')], titled) }, record: bayside, connections: [from('Visit', 1)], rows: { Visit: visits } }, {}, <Add />)
  const group = await screen.findByRole('region', { name: 'Visit' })
  expect(await within(group).findByText('done ✓')).toBeInTheDocument()
  await act(async () => { await userEvent.click(screen.getByRole('button', { name: 'Add' })) })
  expect(await within(group).findByRole('link', { name: 'Fence' })).toBeInTheDocument()
  expect(within(group).getByRole('heading')).toHaveTextContent('Visit 2')
})

test('a page with a pane opens a linked record in it, and adds its own ways on', async () => {
  const onOpen = vi.fn()
  show({ meta: { Site: SITE, Region: REGION, Visit: VISIT }, record: { ...bayside, region: 'S' }, connections: [from('Visit', 1)], rows: { Visit: [{ row_id: 'V-1', title: 'Gate', site: 'BAY' }] }, titles: { S: 'South' } },
    { onOpen, extras: (group, { total, rows }) => ({ below: <p>{`${group.label}: ${rows} of ${total}`}</p> }) })
  await userEvent.click(await screen.findByRole('link', { name: 'Gate' }))
  await userEvent.click(await screen.findByRole('link', { name: 'South' }))
  expect(onOpen.mock.calls).toEqual([['Visit', 'V-1'], ['Region', 'S']])
  expect(screen.getByText('Visit: 1 of 1')).toBeInTheDocument()
})
