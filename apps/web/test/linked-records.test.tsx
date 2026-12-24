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

interface World { meta: Record<string, unknown>; record: Record<string, unknown>; connections: { table: string; count: number }[]; rows: Record<string, Record<string, unknown>[]>; titles?: Record<string, string>; people?: Record<string, unknown>; refused?: RegExp; status?: number }
function show(world: World, props: Partial<Parameters<typeof LinkedRecords>[0]> = {}, children?: React.ReactNode) {
  // Each answer is a new one, as from a server.
  const get = vi.fn(async (path: string) => {
    if (world.refused?.test(path)) throw Object.assign(new Error('Not permitted'), { status: world.status ?? 403 })
    const url = new URL(path, 'http://made.up')
    const [, name, id] = /^\/api\/table\/([^/:]+)(?:\/([^:]+))?/.exec(url.pathname) ?? []
    if (url.pathname.endsWith(':connections')) return structuredClone({ connections: world.connections })
    if (url.pathname.endsWith(':meta')) return structuredClone(world.meta[name!])
    if (id) return structuredClone(world.record)
    if (name === undefined) return { date_format: 'dd-mon-yyyy', currency: 'INR', currency_precision: 2, float_precision: 2 }
    const rows = world.rows[name] ?? []
    // As the server does: only the fields asked for come back.
    const fields = JSON.parse(url.searchParams.get('fields') ?? '[]') as string[]
    const asked = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => fields.includes(k))))
    return { data: asked.slice(0, Number(url.searchParams.get('limit_page_length'))), total: rows.length }
  })
  const heard = new Map<string, (event: { channel: string }) => void>()
  const listen = (channels: string[], hear: (event: { channel: string }) => void) => { for (const c of channels) heard.set(c, hear); return () => {} }
  const post = vi.fn(async (path: string, body: { rows: { table: string; row_id: string }[] }) => path === '/api/people/labels' ? { people: world.people ?? {} } : ({
    titles: body.rows.filter((r) => world.titles?.[r.row_id]).map((r) => ({ ...r, title: world.titles![r.row_id] })),
  }))
  const calls = { get, post, patch: vi.fn(), put: vi.fn(), delete: vi.fn(), upload: vi.fn(), download: vi.fn(), listen } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><RecordPagesProvider pageFor={(t, id) => `#${t}/${id}`}>
    <LinkedRecords table="Site" row="BAY" {...props} />{children}
  </RecordPagesProvider></PlatformProvider>)
  return { get, world, heard }
}
/** The window regains focus: every shown read is read again. */
const focus = () => act(async () => { window.dispatchEvent(new Event('focus')) })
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

// #1810: who someone is, is told to everyone signed in; only opening their record is not.
test('a person the reader may not open is named by their full line, and is no link', async () => {
  const [lead, gone] = ['psn_aaaaaaaaaaaaaaaaaaaa', 'psn_bbbbbbbbbbbbbbbbbbbb']
  const TASK = described('Task', [column('title'), link('lead', 'Person', 'Lead'), link('helper', 'Person', 'Helper')], titled)
  show({ meta: { Site: TASK }, record: { row_id: 'BAY', title: 'Count shelf 4', lead, helper: gone }, connections: [], rows: {},
    people: { [lead]: { id: lead, name: 'Arun Prakash', can_open: false, label: { code: 'KL-RR-0001', role: 'Staff', place: 'Lakeside' } } } })
  expect(await screen.findByText('Arun Prakash')).toBeInTheDocument()
  expect(screen.getByTestId('person-label')).toHaveTextContent('Arun Prakash · KL-RR-0001 · Staff at Lakeside')
  expect(screen.queryByRole('link', { name: /Arun/ })).not.toBeInTheDocument()
  // Nobody the platform can name: as any record the reader may not read.
  expect(screen.getByText('Not visible to you')).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent(/psn_/)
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

test('the first record linked while the page is open shows, whoever links it', async () => {
  const visits: Record<string, unknown>[] = []
  const connections = [from('Visit', 0)]
  const { heard } = show({ meta: { Site: SITE, Visit: VISIT }, record: bayside, connections, rows: { Visit: visits } })
  expect(await screen.findByText('Nothing points at this site yet.')).toBeInTheDocument()
  visits.push({ row_id: 'V-1', title: 'Gate', site: 'BAY' }); connections[0]!.count = 1
  const channel = [...heard.keys()].find((c) => c.includes('Visit'))!
  await act(async () => heard.get(channel)!({ channel }))
  expect(await screen.findByRole('link', { name: 'Gate' })).toBeInTheDocument()
  expect(screen.queryByText('Nothing points at this site yet.')).toBeNull()
})

test('what points at the record could not be read: what it points to still shows', async () => {
  show({ meta: { Site: SITE, Region: REGION }, record: { ...bayside, region: 'S' }, connections: [], rows: {}, titles: { S: 'South' }, refused: /:connections$/, status: 502 })
  expect(await screen.findByRole('link', { name: 'South' })).toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('What points at this record could not be read.')
  expect(screen.queryByText(/Nothing points/)).toBeNull()
})

test('a read that fails for a moment keeps what is shown; one refused takes it away', async () => {
  const { world, get } = show({ meta: { Site: SITE, Visit: VISIT }, record: bayside, connections: [from('Visit', 1)], rows: { Visit: [{ row_id: 'V-1', title: 'Gate', site: 'BAY' }] } })
  expect(await screen.findByRole('link', { name: 'Gate' })).toBeInTheDocument()
  Object.assign(world, { refused: /./, status: 502 })
  const before = get.mock.calls.length
  await focus()
  expect(get.mock.calls.length).toBeGreaterThan(before)
  expect(screen.getByRole('link', { name: 'Gate' })).toBeInTheDocument()
  world.status = 403
  await focus()
  await waitFor(() => expect(screen.queryByRole('link', { name: 'Gate' })).toBeNull())
  // A failure after the refusal does not bring it back.
  world.status = 502
  await focus()
  expect(screen.queryByRole('link', { name: 'Gate' })).toBeNull()
  world.refused = undefined
  await focus()
  expect(await screen.findByRole('link', { name: 'Gate' })).toBeInTheDocument()
})

test.each([401, 403, 404, 417])('a group refused (%i) while it shows loses its rows and its number', async (status) => {
  const { world } = show({ meta: { Site: SITE, Visit: VISIT }, record: bayside, connections: [from('Visit', 1)], rows: { Visit: [{ row_id: 'V-1', title: 'Gate', site: 'BAY' }] } })
  expect(await screen.findByRole('link', { name: 'Gate' })).toBeInTheDocument()
  Object.assign(world, { refused: /Visit\?/, status })
  await focus()
  expect(await screen.findByRole('alert')).toHaveTextContent('These records could not be read.')
  expect(screen.queryByRole('link', { name: 'Gate' })).toBeNull()
  expect(screen.getByRole('heading', { name: 'Visit' })).toBeInTheDocument()
})

test("a Table whose description could not be read says so, and does not load for ever", async () => {
  show({ meta: { Site: SITE }, record: bayside, connections: [from('Visit', 1)], rows: {}, refused: /Visit:meta$/, status: 502 })
  expect(await screen.findByRole('alert')).toHaveTextContent('These records could not be read.')
  expect(screen.queryByText('Loading…')).toBeNull()
})

test("records whose title the reader may not see are still listed, in an order the server takes", async () => {
  const { get } = show({ meta: { Site: SITE, Visit: { ...VISIT, readable_columns: ['site'] } }, record: bayside, connections: [from('Visit', 1)], rows: { Visit: [{ row_id: 'V-1', site: 'BAY' }] } })
  // Told by what it is and its code, never by the id its link holds.
  expect(within(await screen.findByTestId('linked-row')).getByRole('link')).toHaveTextContent(/^Visit$/)
  expect(screen.getByTestId('linked-row')).not.toHaveTextContent('BAY')
  expect(get.mock.calls.map(([path]) => decodeURIComponent(path)).filter((path) => /Visit\?/.test(path) && /title/.test(path))).toEqual([])
})

test("a record titled by a link reads by that record's name, never its id", async () => {
  const posting = described('Posting', [link('site', 'Site'), link('person', 'Person'), column('note')], { title_column: 'person' })
  show({ meta: { Site: SITE, Posting: posting, Person: described('Person', [], titled) }, record: bayside, connections: [from('Posting', 1)],
    rows: { Posting: [{ row_id: 'P-1', site: 'BAY', person: 'psn_krfsb4bekjnt36wjxtus', note: 'Nights' }, { row_id: 'P-2', site: 'BAY', person: 'psn_aljzl2ydxfyd4l5ox25o', note: 'Days' }, { row_id: 'P-3', site: 'BAY', person: 'psn_aljzl2ydxfyd4l5ox25o' }] }, titles: { psn_krfsb4bekjnt36wjxtus: 'Asha' } })
  expect(await screen.findByRole('link', { name: 'Asha' })).toHaveAttribute('href', '#Posting/P-1')
  // One the reader may not read: the row's own words.
  expect(screen.getByRole('link', { name: 'Days' })).toHaveAttribute('href', '#Posting/P-2')
  expect(screen.getByRole('link', { name: 'Posting' })).toHaveAttribute('href', '#Posting/P-3')
  expect(document.body.innerHTML).not.toMatch(/psn_/)
  for (const row of screen.getAllByTestId('linked-row')) expect(row).not.toHaveTextContent('BAY')
})

test('the rest of a long group, asked for by keyboard: focus goes on to the first of them, and a failure can be tried again', async () => {
  const visits = Array.from({ length: 12 }, (_, i) => ({ row_id: `V-${i + 1}`, title: `Visit ${i + 1}`, site: 'BAY' }))
  const { world } = show({ meta: { Site: SITE, Visit: VISIT }, record: bayside, connections: [from('Visit', 12)], rows: { Visit: visits } })
  const all = await screen.findByRole('button', { name: 'Show all 12' })
  Object.assign(world, { refused: /limit_page_length=500/, status: 502 })
  all.focus()
  await userEvent.keyboard('{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('The rest could not be read.')
  expect(screen.getAllByTestId('linked-row')).toHaveLength(10)
  expect(all).toHaveFocus()
  world.refused = undefined
  await userEvent.keyboard('{Enter}')
  expect(await screen.findByRole('link', { name: 'Visit 11' })).toHaveFocus()
  expect(screen.queryByRole('button', { name: 'Show all 12' })).toBeNull()
  // Only once: a later refresh leaves focus where the reader has taken it.
  screen.getByRole('link', { name: 'Visit 2' }).focus()
  await focus()
  expect(screen.getByRole('link', { name: 'Visit 2' })).toHaveFocus()
})

test('the rest of a group whose rows read by what they link to: focus goes to the first of them, its name in or not', async () => {
  const posting = described('Posting', [link('site', 'Site'), link('person', 'Person')])
  const rows = Array.from({ length: 12 }, (_, i) => ({ row_id: `P-${i + 1}`, site: 'BAY', person: `E-${i + 1}` }))
  show({ meta: { Site: SITE, Posting: posting, Person: described('Person', [], titled) }, record: bayside, connections: [from('Posting', 12)], rows: { Posting: rows },
    titles: Object.fromEntries(rows.map((r, i) => [r.person, `Person ${i + 1}`])) })
  ;(await screen.findByRole('button', { name: 'Show all 12' })).focus()
  await userEvent.keyboard('{Enter}')
  await waitFor(() => expect(screen.getAllByTestId('linked-row')).toHaveLength(12))
  await waitFor(() => expect(screen.getAllByTestId('linked-row')[10]!.contains(document.activeElement)).toBe(true))
})

test.each([
  ['with no title', null],
  ['titled by its own id', 'row_id'],
])('records %s and no words of their own are told apart by their code, after the label of their kind', async (_, title_column) => {
  const bin = described('stock.bin', [link('site', 'Site')], { label: 'Bin', id_pattern: 'prompt', title_column })
  show({ meta: { Site: SITE, 'stock.bin': bin }, record: bayside, connections: [from('stock.bin', 1)], rows: { 'stock.bin': [{ row_id: 'B-01', site: 'BAY' }] } })
  expect(await screen.findByRole('link', { name: 'Bin · B-01' })).toBeInTheDocument()
})

test('a record titled by a link to any Table never reads by the id it holds', async () => {
  const note = described('Note', [column('about', 'Reference', { table_column: 'about_table' }), column('text')], { title_column: 'about' })
  show({ meta: { Site: SITE, Note: note }, record: bayside, connections: [from('Note', 1, 'about')], rows: { Note: [{ row_id: 'N-1', about: 'BAY', text: 'Call first' }] } })
  expect(await screen.findByRole('link', { name: 'Call first' })).toBeInTheDocument()
  expect(screen.getByTestId('linked-row')).not.toHaveTextContent('BAY')
})

test('two links through one sub-table are told apart by their own labels, which the sub-table holds', async () => {
  const line = described('Order Line', [link('site', 'Site', 'Ship to'), link('backup', 'Site', 'Bill to')])
  show({ meta: { Site: SITE, Order: described('Order', [column('title')], titled), 'Order Line': line, 'Order%20Line': line }, record: bayside,
    connections: [from('Order', 1, 'site', 'Order Line'), from('Order', 1, 'backup', 'Order Line')], rows: { Order: [{ row_id: 'O-1', title: 'Posts' }] } })
  expect(await screen.findByRole('region', { name: 'Order · Ship to' })).toBeInTheDocument()
  expect(screen.getByRole('region', { name: 'Order · Bill to' })).toBeInTheDocument()
})
