// #1665: the UI kit's list of a Table on its own, with a fake platform client: the columns the Table and the person
// give it, its sort, its filter boxes and its pages, all kept in the page's own address under the list's own names.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { DISPLAY_DEFAULTS, UNSEEN_ROW } from 'shared'
import { PlatformProvider, PlatformRefusal, TableList, FilterWords, forgetOpens, forgetPlatformReads, type PlatformCalls, type TableListShape } from '@featherbase/ui-kit'

const TABLE = 'pantry.item'
const column = (column_name: string, column_type: string, more: Record<string, unknown> = {}) => ({
  column_name, label: column_name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), column_type, reference_table: null, choices: null,
  hidden: false, in_list_view: true, ...more,
})
const META = {
  name: TABLE, label: 'Item', title_column: 'item_name', id_pattern: 'prompt', sort_column: 'quantity', sort_order: 'desc',
  columns: [column('item_name', 'Data'), column('shelf', 'Choice', { choices: 'Top\nBottom' }), column('quantity', 'Int'), column('note', 'Data', { in_list_view: false })],
}
const ROWS = Array.from({ length: 25 }, (_, i) => ({
  row_id: `ITEM-${String(i + 1).padStart(2, '0')}`, item_name: i === 0 ? 'Apricots' : i === 1 ? 'Beans' : `Item ${i + 1}`,
  shelf: i % 2 ? 'Top' : 'Bottom', quantity: i + 1, note: 'n', supplier: i === 24 ? 'SUP-1' : i === 23 ? 'SUP-2' : null, lead_source: 'Walk-in',
}))
/** An item no longer in use: retired, so a list leaves it out unless asked (#859). */
const RETIRED = { row_id: 'ITEM-26', item_name: 'Old Figs', shelf: 'Top', quantity: 0, note: 'n', supplier: null, lead_source: 'Walk-in', retired_at: '2026-12-01T00:00:00Z' }
/** The Items with a link to their supplier, a row of another Table. */
const WITH_SUPPLIER = { ...META, columns: [...META.columns, column('supplier', 'Reference', { reference_table: 'pantry.supplier' })] }

/** The suppliers the Items link to, as the platform's picker searches them. */
const SUPPLIERS = [{ row_id: 'SUP-1', supplier_name: 'Hillside Farm' }, { row_id: 'SUP-2', supplier_name: 'Riverbank Mill' }]
function answerSuppliers(path: string) {
  if (path === '/api/table/pantry.supplier:meta') return { ...META, name: 'pantry.supplier', label: 'Supplier', title_column: 'supplier_name', columns: [column('supplier_name', 'Data')] }
  const one = SUPPLIERS.find((s) => path === `/api/table/pantry.supplier/${s.row_id}`)
  if (one) return one
  const like = (JSON.parse(new URL(path, 'http://x').searchParams.get('filters') ?? '[]') as [string, string, string][])
    .find(([, op]) => op === 'like')?.[2].replace(/%/g, '').toLowerCase() ?? ''
  return { data: SUPPLIERS.filter((s) => s.supplier_name.toLowerCase().includes(like)) }
}

/** The rows a list read asks for, answered as the server would: filters, order and page. */
function answerRows(path: string) {
  const q = new URL(path, 'http://x').searchParams
  const filters = JSON.parse(q.get('filters') ?? '[]') as [string, string, string | null][]
  const stored: Record<string, unknown>[] = q.get('with_retired') === 'true' ? [...ROWS, RETIRED] : ROWS
  let rows = stored.filter((r) => filters.every(([c, op, v]) => op === '!=' && v === null ? r[c] != null
    : op === 'like'
    ? String(r[c]).toLowerCase().includes(String(v).replace(/%/g, '').toLowerCase())
    : op === '>' ? Number(r[c]) > Number(v)
    : op === 'in' ? (v as unknown as unknown[]).includes(r[c])
    // a link to a picked row of another Table
    : op === 'related' ? ((v as unknown as { filters: [string, string, string[]][] }).filters[0]?.[2] ?? [r[c]]).includes(String(r[c]))
    : String(r[c]) === String(v)))
  const [field, dir] = (q.get('order_by') ?? 'row_id asc').split(' ')
  rows = [...rows].sort((a, b) => {
    const x = (a[field as keyof typeof a] ?? "") as string | number, y = (b[field as keyof typeof b] ?? "") as string | number
    return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1)
  })
  const start = Number(q.get('limit_start') ?? 0)
  return { data: rows.slice(start, start + Number(q.get('limit_page_length') ?? 20)), total: rows.length, tagged: true }
}

let own: Record<string, unknown> | null = null
let refuseRows: PlatformRefusal | null = null
let refuseTotal = false
/** The Table's saved views, as the platform keeps them, and its default view. */
let views: { row_id: string; label: string; filters: unknown[]; shared: boolean; mine: boolean; layout?: string }[] = []
let tableDefault: { settings: Record<string, unknown> } | null = null
let meta: typeof META = META
/** The Tables linking to a Table, as the platform lists them for this person. */
let backlinks: { table: string; column: string; via: null }[] = []
/** The names the platform gives linked rows: only those the person may read. */
let titles: { table: string; row_id: string; title: string }[] = []

/** Quick Filter's counts: each list's values, under the filters asked with it. */
function answerNarrow(path: string) {
  const q = new URL(path, 'http://x').searchParams
  const lists = JSON.parse(q.get('lists')!) as { path: { column: string }[]; pick?: unknown }[]
  const count = (rows: Record<string, unknown>[], column: string) => {
    const by = new Map<string | null, number>()
    for (const row of rows) by.set((row[column] ?? null) as string | null, (by.get((row[column] ?? null) as string | null) ?? 0) + 1)
    return [...by].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count)
  }
  return { lists: lists.map((l) => ({ values: count(ROWS, l.path[0]?.column ?? 'row_id') })) }
}

function renderList() {
  // Merged into what is saved, as the server merges it.
  const put = vi.fn(async <T,>(_path?: string, change?: unknown) => { own = { ...own, ...(change as Record<string, unknown>) }; return {} as T })
  const get = vi.fn(async <T,>(path: string): Promise<T> => {
    if (path === `/api/table/${TABLE}:meta`) return meta as T
    if (path === '/api/settings') return DISPLAY_DEFAULTS as T
    if (path === `/api/user_settings/${TABLE}`) return { settings: own } as T
    if (path === `/api/table_view_default/${TABLE}`) return { default: tableDefault } as T
    if (path === '/api/whoami') return { row_id: 'asha' } as T
    if (path === '/api/user_settings/__navigation') return { settings: null } as T
    if (path.startsWith('/api/saved_views?')) return { views: [...views] } as T
    if (path.endsWith(':backlinks')) return { backlinks: path === `/api/table/${TABLE}:backlinks` ? backlinks : [], holders: [] } as T
    if (path.startsWith('/api/table/pantry.supplier')) return answerSuppliers(path) as T
    if (path.startsWith(`/api/table/${TABLE}:narrow?`)) return answerNarrow(path) as T
    if (path.startsWith(`/api/table/${TABLE}:aggregate?`)) {
      if (refuseTotal) throw new PlatformRefusal('unavailable', 500)
      const all = answerRows(path.replace(':aggregate', '') + '&limit_page_length=1000').data
      const sum = new URL(path, 'http://x').searchParams.get('sum')!
      return { count: all.length, sum: String(all.reduce((n, row) => n + Number(row[sum] ?? 0), 0)) } as T
    }
    if (path.startsWith(`/api/table/${TABLE}?`)) {
      if (refuseRows) throw refuseRows
      return answerRows(path) as T
    }
    throw new PlatformRefusal(`No answer for ${path}`, 404)
  })
  const post = vi.fn(async <T,>(path: string, body?: unknown): Promise<T> => {
    if (path === '/api/saved_views') { views.push({ row_id: `v${views.length + 1}`, shared: false, mine: true, ...(body as { label: string; filters: unknown[] }) }); return {} as T }
    if (path === `/api/user_settings/${TABLE}/reset`) {
      const { filters, ...cleared } = own ?? {}
      void cleared
      own = filters ? { filters } : null
      return {} as T
    }
    if (path === '/api/row_titles') return { titles } as T
    if (path === '/api/dashboard/count') return { count: 1 } as T
    if (path === '/api/dashboard/chart') return { data: [{ label: 'SUP-1', value: 1 }] } as T
    return {} as T
  })
  const calls: PlatformCalls = {
    get: get as PlatformCalls['get'], put: put as PlatformCalls['put'],
    post: post as PlatformCalls['post'], patch: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  const list = (table: string, shape: TableListShape = {}) => <PlatformProvider calls={calls}><TableList table={table} {...shape} /></PlatformProvider>
  const place = () => render(list(TABLE))
  const { rerender } = place()
  return { get, put, post, place, show: (table: string) => rerender(list(table)),
    /** The list as a page shapes it. */
    page: (shape: TableListShape) => render(list(TABLE, shape)) }
}

/** Each row's name, as its first cell's record link reads (a retired row's badge stands beside it). */
const names = () => within(screen.getByTestId('list-rows')).queryAllByRole('row').map((row) => (row.querySelector('td [data-row]') ?? row.querySelector('td'))?.textContent)
const rowsShown = (expected: string[]) => waitFor(() => expect(names().slice(0, expected.length)).toEqual(expected))
const address = () => new URLSearchParams(location.search)

beforeEach(() => {
  own = null
  refuseRows = null
  refuseTotal = false
  views = []
  tableDefault = null
  localStorage.clear()
  meta = META
  titles = []
  backlinks = []
  history.replaceState(null, '', '/pantry/?shelfView=wide')
  forgetOpens()
  // The platform's own list of the Tables this person may open (RecordLink asks it once a page).
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ tables: [TABLE, 'pantry.supplier'] }), { status: 200 })))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

test("shows the Table's list columns, led by the row's name", async () => {
  renderList()
  await rowsShown(['Item 25'])
  const headings = screen.getAllByRole('columnheader').map((h) => h.textContent).filter(Boolean)
  expect(headings).toEqual(['Item name', 'Shelf', 'Quantity'])
})

test("adds the columns the person switched on for themselves", async () => {
  own = { shownCols: ['note'], hiddenCols: ['shelf'] }
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.getAllByRole('columnheader').map((h) => h.textContent).filter(Boolean)).toEqual(['Item name', 'Quantity', 'Note'])
})

test("each row's name is a link to the row", async () => {
  renderList()
  await rowsShown(['Item 25'])
  const link = await within(screen.getByTestId('list-rows')).findByRole('link', { name: 'Item 25' })
  expect(link).toHaveAttribute('href', expect.stringContaining('ITEM-25'))
})

test('a click on a heading sorts by that column', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('col-item_name'))
  await rowsShown(['Apricots', 'Beans'])
})

test('a second click on the heading reverses the order', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('col-quantity'))
  await rowsShown(['Apricots'])
  await userEvent.click(screen.getByTestId('col-quantity'))
  await rowsShown(['Item 25'])
})

test("the sort is the person's own: it is saved for them, as the Admin's list saves it", async () => {
  const { put } = renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('col-quantity'))
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/user_settings/${TABLE}`, { sort: { field: 'quantity', dir: 'asc' } }))
})

test('the sort lives in the address, beside the page\'s own parameters', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('col-quantity'))
  await waitFor(() => expect(address().get('list.sort')).toBe('quantity asc'))
  expect(address().get('shelfView')).toBe('wide')
  expect(location.pathname).toBe('/pantry/')
})

test('Next shows the next page of rows', async () => {
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.getByTestId('page-info')).toHaveTextContent('1–20 of 25')
  await userEvent.click(screen.getByTestId('next-page'))
  await rowsShown(['Item 5'])
  expect(screen.getByTestId('page-info')).toHaveTextContent('21–25 of 25')
})

test('the page lives in the address', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('next-page'))
  await waitFor(() => expect(address().get('list.page')).toBe('2'))
})

test('a list opened from an address shows its filters, sort and page', async () => {
  history.replaceState(null, '', `/pantry/?list.filters=${encodeURIComponent(JSON.stringify([['shelf', '=', 'Top']]))}&list.sort=quantity+asc&list.page=1`)
  renderList()
  await rowsShown(['Beans', 'Item 4'])
  expect(screen.getByTestId('std-filter-shelf')).toHaveValue('Top')
})

test('Search narrows the list by the row\'s name', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.type(screen.getByTestId('list-search'), 'apri{Enter}')
  await waitFor(() => expect(names()).toEqual(['Apricots']))
  expect(JSON.parse(address().get('list.filters')!)).toEqual([['item_name', 'like', '%apri%']])
})

test('a field box narrows the list to its choice', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await rowsShown(['Item 24'])
  expect(screen.getByTestId('list-total')).toHaveTextContent('12 total')
})

test('a change of filters starts the list again at its first page', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('next-page'))
  await rowsShown(['Item 5'])
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await rowsShown(['Item 24'])
  expect(address().get('list.page')).toBeNull()
})

test('the filters are remembered for the person, as the Admin remembers them', async () => {
  const { put } = renderList()
  await rowsShown(['Item 25'])
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/user_settings/${TABLE}`, { filters: [['shelf', '=', 'Top']] }))
})

test('a bare open shows the filters the person last left on', async () => {
  own = { filters: [['shelf', '=', 'Top']] }
  renderList()
  await rowsShown(['Item 24'])
  expect(JSON.parse(address().get('list.filters')!)).toEqual([['shelf', '=', 'Top']])
})

test("a refused list says why, in the platform's words", async () => {
  refuseRows = new PlatformRefusal('You may not read Items', 403, 'PermissionError')
  renderList()
  expect(await screen.findByTestId('list-rows-error')).toHaveTextContent('You may not read Items')
})

test('an address with a later page opens that page', async () => {
  history.replaceState(null, '', '/pantry/?list.page=2')
  renderList()
  await rowsShown(['Item 5'])
  expect(screen.getByTestId('page-info')).toHaveTextContent('21–25 of 25')
})

test('a page past the last row goes back to the last page', async () => {
  history.replaceState(null, '', '/pantry/?list.page=3')
  renderList()
  await rowsShown(['Item 5'])
  expect(address().get('list.page')).toBe('2')
})

test('a page that is not a whole number of one or more opens the first page', async () => {
  history.replaceState(null, '', '/pantry/?list.page=1e400')
  const { get } = renderList()
  await rowsShown(['Item 25'])
  expect(get.mock.calls.map(([path]) => path).filter((p) => p.includes('limit_start=Infinity'))).toEqual([])
})

test('Back after a change of filters shows the earlier filters', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await rowsShown(['Item 24'])
  history.back()
  await rowsShown(['Item 25'])
  expect(screen.getByTestId('std-filter-shelf')).toHaveValue('')
})

test('a linked row the platform names is a link to it', async () => {
  meta = WITH_SUPPLIER
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  renderList()
  await rowsShown(['Item 25'])
  const link = await within(screen.getByTestId('list-rows')).findByRole('link', { name: 'Hillside Farm' })
  expect(link).toHaveAttribute('href', expect.stringContaining('SUP-1'))
})

test('a linked row the platform does not name is plain words, never its id', async () => {
  meta = WITH_SUPPLIER
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  renderList()
  await rowsShown(['Item 25'])
  await within(screen.getByTestId('list-rows')).findByRole('link', { name: 'Hillside Farm' })
  const unnamed = screen.getByTestId('list-rows').querySelector('[data-row="SUP-2"]')!
  expect(unnamed.tagName).not.toBe('A')
  // the Admin's own words for it
  expect(unnamed).toHaveTextContent('A row you cannot see')
  // and an item with no supplier says nothing, as in the Admin
  expect(screen.getByTestId('list-rows').querySelectorAll('tr')[2]!.querySelectorAll('td')[4]).toHaveTextContent(/^$/)
  expect(screen.getByTestId('list-rows')).not.toHaveTextContent('SUP-2')
})

test('a remembered filter the list has no box for shows as a chip', async () => {
  own = { filters: [['quantity', '>', 20], ['shelf', '=', 'Top']] }
  renderList()
  await rowsShown(['Item 24'])
  expect(screen.getAllByTestId('filter-chip').map((chip) => chip.textContent)).toEqual(['Quantity > 20✕'])
})

test('a filter value no text can stand for shows as written, and the page still draws', async () => {
  history.replaceState(null, '', `/pantry/?list.filters=${encodeURIComponent('[["quantity","=",{"toString":1}]]')}`)
  renderList()
  await waitFor(() => expect(screen.getAllByTestId('filter-chip').map((chip) => chip.textContent)).toEqual(['Quantity: {"toString":1}✕']))
})

test("a chip's ✕ takes its filter off, and keeps the rest", async () => {
  own = { filters: [['quantity', '>', 20], ['shelf', '=', 'Top']] }
  renderList()
  await rowsShown(['Item 24'])
  await userEvent.click(screen.getByRole('button', { name: 'Remove Quantity filter' }))
  await waitFor(() => expect(JSON.parse(address().get('list.filters')!)).toEqual([['shelf', '=', 'Top']]))
})

test('Clear All Filters takes every filter off', async () => {
  own = { filters: [['quantity', '>', 20], ['shelf', '=', 'Top']] }
  renderList()
  await rowsShown(['Item 24'])
  await userEvent.click(screen.getByTestId('filter-clear-all'))
  await waitFor(() => expect(JSON.parse(address().get('list.filters')!)).toEqual([]))
})

test('Add filter narrows the list by the filter it makes', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('filter-toggle'))
  await userEvent.selectOptions(screen.getByTestId('filter-field'), 'quantity')
  await userEvent.selectOptions(screen.getByTestId('filter-op'), '>')
  await userEvent.type(screen.getByTestId('filter-value'), '23')
  await userEvent.click(screen.getByTestId('filter-add'))
  await waitFor(() => expect(names()).toEqual(['Item 25', 'Item 24']))
  expect(screen.getByTestId('filter-chip')).toHaveTextContent('Quantity > 23')
})

test("a chip names the linked row it filters by, as a link to it", async () => {
  meta = { ...WITH_SUPPLIER, columns: WITH_SUPPLIER.columns.map((c) => (c.column_name === 'supplier' ? { ...c, in_list_view: false } : c)) }
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  own = { filters: [['supplier', '=', 'SUP-1']] }
  renderList()
  await rowsShown(['Item 25'])
  const link = await within(screen.getByTestId('filter-chip')).findByRole('link', { name: 'Hillside Farm' })
  expect(link).toHaveAttribute('href', expect.stringContaining('SUP-1'))
})

test('a filter its field box shows has no chip', async () => {
  own = { filters: [['shelf', '=', 'Top']] }
  renderList()
  await rowsShown(['Item 24'])
  expect(screen.queryByTestId('filter-chip')).not.toBeInTheDocument()
})

test('a page the address names as no whole number is written back as the page shown', async () => {
  history.replaceState(null, '', '/pantry/?list.page=2.5')
  renderList()
  await rowsShown(['Item 5'])
  await waitFor(() => expect(address().get('list.page')).toBe('2'))
})

test("a Choice value is a chip, as in the Admin's list", async () => {
  renderList()
  await rowsShown(['Item 25'])
  const row = screen.getByTestId('list-rows').querySelector('[data-row-id="ITEM-25"]')!
  expect(row.querySelector('[data-chip]')).toHaveTextContent('Bottom')
})

test("a source column's value is a plain tag, never a tinted chip", async () => {
  meta = { ...META, columns: [...META.columns, column('lead_source', 'Choice', { choices: 'Walk-in\nPhone' })] }
  renderList()
  await rowsShown(['Item 25'])
  const row = screen.getByTestId('list-rows').querySelector('[data-row-id="ITEM-25"]')!
  const tag = within(row as HTMLElement).getByText('Walk-in')
  expect(tag.closest('[data-chip]')).toBeNull()
  expect(tag.className).toMatch(/\bbg-tag\b/)
})

test("the list sits on the page's white panel, as the Admin's list does", async () => {
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.getByTestId('table-list').className).toMatch(/\bbg-surface\b/)
})

test('Status Retired shows only the retired rows', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Retired' }))
  await waitFor(() => expect(names()).toEqual(['Old Figs']))
})

test('Status All shows the retired rows beside the rest', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All' }))
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('26 total'))
})

test('a retired row is marked Retired', async () => {
  own = { status: 'retired' }
  renderList()
  await rowsShown(['Old Figs'])
  expect(within(screen.getByTestId('list-rows')).getByTestId('retired-badge')).toHaveTextContent('Retired')
})

test("Status is the person's own: it is saved for them, as the Admin's list saves it", async () => {
  const { put } = renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Retired' }))
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/user_settings/${TABLE}`, { status: 'retired' }))
})

test('a bare open shows the Status the person last chose', async () => {
  own = { status: 'retired' }
  renderList()
  await rowsShown(['Old Figs'])
  expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'Retired' })).toHaveAttribute('aria-pressed', 'true')
})

test("a Table whose rows can't be retired offers no Status", async () => {
  meta = { ...META, data_source: 'warehouse' } as typeof META
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.queryByRole('group', { name: 'Status' })).not.toBeInTheDocument()
})

test('a connected Table, whose rows live in another database, has no Tags button', async () => {
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.getByRole('button', { name: 'Tags' })).toBeInTheDocument()
  cleanup()
  forgetPlatformReads()
  meta = { ...META, data_source: 'warehouse' } as typeof META
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.queryByRole('button', { name: 'Tags' })).not.toBeInTheDocument()
})

test("a link column's field box narrows the list to the row picked in it", async () => {
  meta = WITH_SUPPLIER
  renderList()
  await rowsShown(['Item 25'])
  fireEvent.focus(screen.getByTestId('std-filter-supplier'))
  const list = await screen.findByTestId('link-options-supplier')
  fireEvent.mouseDown(await within(list).findByText('Hillside Farm'))
  await waitFor(() => expect(names()).toEqual(['Item 25']))
  expect(JSON.parse(address().get('list.filters')!)).toEqual([['supplier', '=', 'SUP-1']])
})

test('a link filter its field box shows has no chip', async () => {
  meta = WITH_SUPPLIER
  own = { filters: [['supplier', '=', 'SUP-1']] }
  renderList()
  await rowsShown(['Item 25'])
  await waitFor(() => expect(screen.getByTestId('std-filter-supplier')).toHaveValue('Hillside Farm'))
  expect(screen.queryByTestId('filter-chip')).not.toBeInTheDocument()
})

test("Add filter picks a link column's row in the platform's picker", async () => {
  meta = WITH_SUPPLIER
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('filter-toggle'))
  await userEvent.selectOptions(screen.getByTestId('filter-field'), 'supplier')
  fireEvent.focus(screen.getByTestId('filter-value'))
  const list = await screen.findByTestId('link-options-supplier')
  fireEvent.mouseDown(await within(list).findByText('Riverbank Mill'))
  await userEvent.click(screen.getByTestId('filter-add'))
  await waitFor(() => expect(names()).toEqual(['Item 24']))
})

// ---- Quick Filter, Linked to…, Views and the total: the Admin's parts, on a package's page ----

const quickFilter = () => screen.findByTestId('narrow-panel')
const openQuickFilter = async () => { await userEvent.click(await screen.findByTestId('narrow-toggle')); return quickFilter() }
const openViews = async () => userEvent.click(screen.getByRole('button', { name: 'Views' }))

test('Quick Filter starts closed, and opens from its button', async () => {
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.queryByTestId('narrow-panel')).not.toBeInTheDocument()
  const panel = await openQuickFilter()
  expect(await within(panel).findByRole('button', { name: 'Top 12' })).toBeInTheDocument()
})

test("a value picked in Quick Filter narrows the list, and shows as the list's own chip", async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(await within(await openQuickFilter()).findByRole('button', { name: 'Top 12' }))
  await rowsShown(['Item 24', 'Item 22'])
  expect(JSON.parse(address().get('list.filters')!)).toEqual([['shelf', 'in', ['Top']]])
  expect(screen.getByTestId('filter-chip')).toHaveTextContent('Shelf: Top')
})

test('picks in Quick Filter narrow in place: Back leaves the list rather than undoing one pick', async () => {
  renderList()
  await rowsShown(['Item 25'])
  const steps = history.length
  await userEvent.click(await within(await openQuickFilter()).findByRole('button', { name: 'Top 12' }))
  await rowsShown(['Item 24', 'Item 22'])
  expect(history.length).toBe(steps)
})

test('Quick Filter opens as the person last left it, and is saved as the Admin saves it', async () => {
  own = { narrowOpen: true }
  const { put } = renderList()
  await rowsShown(['Item 25'])
  await quickFilter()
  await userEvent.click(screen.getByTestId('narrow-toggle'))
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/user_settings/${TABLE}`, { narrowOpen: false }))
  expect(screen.queryByTestId('narrow-panel')).not.toBeInTheDocument()
})

test('a linked row picked in Quick Filter is named by its chip, as a link to it', async () => {
  meta = WITH_SUPPLIER
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  own = { narrowOpen: true }
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(await within(await quickFilter()).findByRole('button', { name: 'Hillside Farm 1' }))
  await waitFor(() => expect(names()).toEqual(['Item 25']))
  expect(await within(screen.getByTestId('filter-chip')).findByRole('link', { name: 'Hillside Farm' })).toHaveAttribute('href', expect.stringContaining('SUP-1'))
})

test('Add filter offers Linked to…, which keeps the rows linked to the ones picked', async () => {
  meta = WITH_SUPPLIER
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }, { table: 'pantry.supplier', row_id: 'SUP-2', title: 'Riverbank Mill' }]
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('filter-toggle'))
  await screen.findByRole('option', { name: 'Linked to…' })
  await userEvent.selectOptions(screen.getByTestId('filter-field'), 'Linked to…')
  await userEvent.selectOptions(screen.getByTestId('linked-table'), await within(screen.getByTestId('linked-table')).findByRole('option', { name: 'Supplier' }))
  await userEvent.click(await screen.findByRole('checkbox', { name: /Hillside Farm/ }))
  await userEvent.click(screen.getByTestId('linked-add'))
  await waitFor(() => expect(names()).toEqual(['Item 25']))
  // What Quick Filter could have picked reads as its pick does, as in the Admin.
  await waitFor(() => expect(screen.getByTestId('filter-chip')).toHaveTextContent('Supplier: Hillside Farm'))
  // Added: the Add filter row closes, as in the Admin.
  expect(screen.queryByTestId('filter-field')).not.toBeInTheDocument()
})

test('a chip words a filter that follows links as its steps, never as its raw value', async () => {
  meta = WITH_SUPPLIER
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  own = { filters: [['supplier', 'not related', { table: 'pantry.supplier', filters: [['row_id', 'in', ['SUP-1']]] }]] }
  renderList()
  await waitFor(() => expect(screen.getByTestId('filter-chip')).toHaveTextContent('Not linked to Supplier: Hillside Farm'))
})

test('Choose Columns, under Views, switches a column on for the person, as the Admin saves it', async () => {
  const { put } = renderList()
  await rowsShown(['Item 25'])
  await openViews()
  await userEvent.click(screen.getByTestId('list-columns'))
  await userEvent.click(screen.getByTestId('list-col-toggle-note'))
  await waitFor(() => expect(screen.getAllByRole('columnheader').map((h) => h.textContent).filter(Boolean)).toEqual(['Item name', 'Shelf', 'Quantity', 'Note']))
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/user_settings/${TABLE}`, { shownCols: ['note'], hiddenCols: [] }))
})

test('Choose Columns closes on Escape and on a click outside it', async () => {
  renderList()
  await rowsShown(['Item 25'])
  const open = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Views' }))
    await userEvent.click(screen.getByTestId('list-columns'))
    expect(screen.getByRole('group', { name: 'Choose Columns' })).toBeInTheDocument()
  }
  await open()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: 'Choose Columns' })).not.toBeInTheDocument()
  await open()
  await userEvent.click(screen.getByTestId('list-col-toggle-shelf'))
  expect(screen.getByRole('group', { name: 'Choose Columns' })).toBeInTheDocument()
  await userEvent.click(screen.getByTestId('list-total'))
  expect(screen.queryByRole('group', { name: 'Choose Columns' })).not.toBeInTheDocument()
})

test('Compact Rows, under Views, draws the rows close together and is saved for the person', async () => {
  const { put } = renderList()
  await rowsShown(['Item 25'])
  const cell = () => screen.getByTestId('list-rows').querySelector('td')!
  expect(cell().className).toMatch(/\bh-11\b/)
  await openViews()
  await userEvent.click(screen.getByRole('button', { name: 'Compact Rows' }))
  expect(cell().className).toMatch(/\bh-8\b/)
  await waitFor(() => expect(put).toHaveBeenCalledWith(`/api/user_settings/${TABLE}`, { compact: true }))
})

test('a bare open draws the rows as the person last chose', async () => {
  own = { compact: true }
  renderList()
  await rowsShown(['Item 25'])
  expect(screen.getByTestId('list-rows').querySelector('td')!.className).toMatch(/\bh-8\b/)
})

test("the list's total adds up every row its filters keep, not the page shown", async () => {
  renderList()
  await rowsShown(['Item 25'])
  expect(await screen.findByTestId('list-sum')).toHaveTextContent('Σ Quantity: 325')
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await waitFor(() => expect(screen.getByTestId('list-sum')).toHaveTextContent('Σ Quantity: 156'))
})

test('no total while retired rows show, as in the Admin', async () => {
  own = { status: 'all' }
  renderList()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('26 total'))
  expect(screen.queryByTestId('list-sum')).not.toBeInTheDocument()
})

test("a total that can't be read is not drawn: never the last filters' total beside these rows", async () => {
  renderList()
  await waitFor(() => expect(screen.getByTestId('list-sum')).toHaveTextContent('Σ Quantity: 325'))
  refuseTotal = true
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('12 total'))
  await waitFor(() => expect(screen.queryByTestId('list-sum')).not.toBeInTheDocument())
})

test('a list left and opened again in the same visit shows the filters and columns last chosen, never the ones before', async () => {
  const { place, put } = renderList()
  await rowsShown(['Item 25'])
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await userEvent.click(screen.getByRole('button', { name: 'Views' }))
  await userEvent.click(screen.getByTestId('list-columns'))
  await userEvent.click(screen.getByTestId('list-col-toggle-quantity'))
  await waitFor(() => expect(put).toHaveBeenCalledTimes(2))
  cleanup()
  history.replaceState(null, '', '/pantry/')
  place()
  await waitFor(() => expect(address().get('list.filters')).toBe(JSON.stringify([['shelf', '=', 'Top']])))
  expect(screen.queryByTestId('col-quantity')).not.toBeInTheDocument()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('12 total'))
})

test("the window's focus reads the rows again, not every linked Table's description", async () => {
  meta = WITH_SUPPLIER
  backlinks = [{ table: 'pantry.supplier', column: 'item', via: null }]
  const { get } = renderList()
  await rowsShown(['Item 25'])
  await waitFor(() => expect(get).toHaveBeenCalledWith('/api/table/pantry.supplier:meta'))
  get.mockClear()
  fireEvent.focus(window)
  await waitFor(() => expect(get.mock.calls.some(([path]) => path.startsWith(`/api/table/${TABLE}?`))).toBe(true))
  expect(get.mock.calls.map(([path]) => path).filter((path) => /:(meta|backlinks)$/.test(path))).toEqual([])
})

const TOP = [['shelf', '=', 'Top']]

test('a saved view shows above the list, and opening it puts its filters in place of the ones on', async () => {
  views = [{ row_id: 'v1', label: 'Top shelf', filters: TOP, shared: false, mine: true, layout: 'split' }]
  history.replaceState(null, '', `/pantry/?list.filters=${encodeURIComponent(JSON.stringify([['quantity', '>', 20]]))}`)
  renderList()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('5 total'))
  await userEvent.click(await screen.findByRole('button', { name: 'Top shelf' }))
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('12 total'))
  expect(address().get('list.filters')).toBe(JSON.stringify(TOP))
  expect(screen.getByRole('button', { name: 'Top shelf' })).toHaveAttribute('aria-pressed', 'true')
})

test('Save View…, under Views, names the filters on now and saves them as a view', async () => {
  history.replaceState(null, '', `/pantry/?list.filters=${encodeURIComponent(JSON.stringify(TOP))}`)
  const { post } = renderList()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('12 total'))
  await userEvent.click(screen.getByRole('button', { name: 'Views' }))
  await userEvent.click(screen.getByRole('button', { name: 'Save View…' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'View name' }), 'Top shelf')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('button', { name: 'Top shelf' })).toBeInTheDocument()
  // No layout: this list has one, so the Admin opens the view as the person reads the Table there.
  expect(post).toHaveBeenCalledWith('/api/saved_views', { table: TABLE, label: 'Top shelf', filters: TOP })
})

test('with no filters on, there is no view to save', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByRole('button', { name: 'Views' }))
  expect(screen.queryByRole('button', { name: 'Save View…' })).not.toBeInTheDocument()
})

test("Reset to the Table's Default takes the person's own choices off, and is offered only where there are some", async () => {
  own = { hiddenCols: ['shelf'], compact: true, filters: TOP }
  history.replaceState(null, '', '/pantry/?list.sort=item_name+asc')
  const { post } = renderList()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('12 total'))
  expect(screen.queryByTestId('col-shelf')).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Views' }))
  await userEvent.click(screen.getByRole('button', { name: "Reset to the Table's Default" }))
  expect(await screen.findByTestId('col-shelf')).toBeInTheDocument()
  expect(post).toHaveBeenCalledWith(`/api/user_settings/${TABLE}/reset`, {})
  expect(address().get('list.sort')).toBeNull()
  expect(address().get('list.filters')).toBe(JSON.stringify(TOP))
  await userEvent.click(screen.getByRole('button', { name: 'Views' }))
  expect(screen.queryByRole('button', { name: "Reset to the Table's Default" })).not.toBeInTheDocument()
})


test("a page that turns to another Table shows that Table's list as the person left it, with nothing of the first's", async () => {
  own = { compact: true }
  const { show, get } = renderList()
  await rowsShown(['Item 25'])
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await userEvent.click(screen.getByTestId('col-quantity'))
  const answer = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => {
    if (path === '/api/user_settings/pantry.supplier') return { settings: { filters: [['supplier_name', 'like', 'mill']] } } as never
    if (path === '/api/table_view_default/pantry.supplier') return { default: null } as never
    if (path.startsWith('/api/table/pantry.supplier?')) return { data: [{ row_id: 'SUP-2', supplier_name: 'Riverbank Mill' }], total: 1 } as never
    return answer(path) as never
  })
  show('pantry.supplier')
  await rowsShown(['Riverbank Mill'])
  expect(address().get('list.filters')).toBe(JSON.stringify([['supplier_name', 'like', 'mill']]))
  expect(address().get('list.sort')).toBeNull()
  expect(address().get('shelfView')).toBe('wide')
  const asked = get.mock.calls.map(([path]) => path).filter((path) => path.startsWith('/api/table/pantry.supplier?'))
  expect(asked.every((path) => !path.includes('shelf') && !path.includes('quantity+asc'))).toBe(true)
  // The first list's own choices stay its own.
  await userEvent.click(screen.getByRole('button', { name: 'Views' }))
  expect(screen.getByRole('button', { name: 'Comfortable' })).toHaveAttribute('aria-pressed', 'true')
})

test('the rows picked are let go once the list shows other rows, and none can be picked on a Table nobody may change here', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select all rows' }))
  expect(screen.getByTestId('bulk-count')).toHaveTextContent('20 selected')
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item 25' }))
  expect(screen.getByTestId('bulk-count')).toHaveTextContent('19 selected')
  // This person may neither change nor delete any of them: nothing is offered but to let them go.
  expect(screen.queryByTestId('bulk-delete')).not.toBeInTheDocument()
  expect(screen.queryByTestId('bulk-edit-field')).not.toBeInTheDocument()
  await userEvent.selectOptions(screen.getByTestId('std-filter-shelf'), 'Top')
  await waitFor(() => expect(screen.queryByTestId('bulk-bar')).not.toBeInTheDocument())
  cleanup()
  meta = { ...META, system_written: true } as typeof META
  renderList()
  await rowsShown(['Item 24'])
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
})

test('a picked row that a sort moves off the page is let go, so nothing is done to a row the person no longer sees', async () => {
  renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item 25' }))
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item 20' }))
  expect(screen.getByTestId('bulk-count')).toHaveTextContent('2 selected')
  // Smallest quantity first: Item 25 is now on the second page, Item 20 still on this one.
  await userEvent.click(screen.getByTestId('col-quantity'))
  await rowsShown(['Apricots'])
  expect(screen.getByTestId('bulk-count')).toHaveTextContent('1 selected')
  expect(screen.getByRole('checkbox', { name: 'Select Item 20' })).toBeChecked()
  await userEvent.click(screen.getByTestId('col-quantity'))
  await rowsShown(['Item 25'])
  expect(screen.getByRole('checkbox', { name: 'Select Item 25' })).not.toBeChecked()
})

/** The list for a person who may delete any Item, with Item 25 and Item 24 picked. */
async function twoPicked() {
  const list = renderList()
  const answer = list.get.getMockImplementation()!
  list.get.mockImplementation(async (path: string) => (path.endsWith(':capabilities') ? { delete: true, update: true } : answer(path)) as never)
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item 25' }))
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item 24' }))
  await screen.findByTestId('bulk-delete')
  return list
}
/** How often the rows themselves were asked for. */
const rowReads = (get: { mock: { calls: string[][] } }) => get.mock.calls.filter(([path]) => path.startsWith(`/api/table/${TABLE}?`)).length

test('a delete whose answer never came is said, and the list is read again to show what is there', async () => {
  const { get, post } = await twoPicked()
  post.mockImplementation(async () => { throw new Error('Failed to fetch') })
  const before = rowReads(get)
  await userEvent.click(screen.getByTestId('bulk-delete'))
  await userEvent.click(screen.getByTestId('bulk-delete-confirm'))
  expect(await screen.findByTestId('bulk-error')).toHaveTextContent('Bulk delete failed')
  await waitFor(() => expect(rowReads(get)).toBeGreaterThan(before))
})

test('the question before a delete goes with the rows it was about, and does not come back with the next pick', async () => {
  const { get, post } = await twoPicked()
  await userEvent.click(screen.getByTestId('bulk-delete'))
  expect(screen.getByTestId('bulk-delete-dialog')).toHaveTextContent('2 rows')
  // Someone else deletes both, and the window's focus reads the list again.
  const answer = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => {
    const said = await answer(path) as { data: { row_id: string }[] }
    return (path.startsWith(`/api/table/${TABLE}?`) ? { ...said, data: said.data.filter((r) => !['ITEM-25', 'ITEM-24'].includes(r.row_id)) } : said) as never
  })
  fireEvent.focus(window)
  await waitFor(() => expect(screen.queryByTestId('bulk-delete-dialog')).not.toBeInTheDocument())
  await userEvent.click(screen.getByRole('checkbox', { name: 'Select Item 23' }))
  expect(screen.getByTestId('bulk-count')).toHaveTextContent('1 selected')
  expect(screen.queryByTestId('bulk-delete-dialog')).not.toBeInTheDocument()
  expect(post.mock.calls.some(([path]) => path.includes('bulk-delete'))).toBe(false)
})

test('a read of the list that fails lets no picked row go: they are back with the rows', async () => {
  await twoPicked()
  refuseRows = new PlatformRefusal('unavailable', 500)
  fireEvent.focus(window)
  await waitFor(() => expect(screen.queryByTestId('bulk-bar')).not.toBeInTheDocument())
  refuseRows = null
  fireEvent.focus(window)
  expect(await screen.findByTestId('bulk-count')).toHaveTextContent('2 selected')
})

test('nothing more is asked about the rows a delete is done with', async () => {
  const { get, post } = await twoPicked()
  post.mockImplementation(async <T,>() => ({ deleted: 2 }) as T)
  const before = rowReads(get)
  const asked = () => get.mock.calls.filter(([path]) => path.endsWith(':capabilities')).length
  const askedBefore = asked()
  await userEvent.click(screen.getByTestId('bulk-delete'))
  await userEvent.click(screen.getByTestId('bulk-delete-confirm'))
  await waitFor(() => expect(rowReads(get)).toBeGreaterThan(before))
  await waitFor(() => expect(screen.queryByTestId('bulk-bar')).not.toBeInTheDocument())
  expect(asked()).toBe(askedBefore)
})

test('a sort that could not be kept is said, until one is', async () => {
  const { put } = renderList()
  await rowsShown(['Item 25'])
  put.mockRejectedValueOnce(new PlatformRefusal('unavailable', 500))
  await userEvent.click(screen.getByTestId('col-quantity'))
  expect(await screen.findByTestId('list-settings-error')).toHaveTextContent("Couldn't save how this list is sorted")
  await userEvent.click(screen.getByTestId('col-quantity'))
  await waitFor(() => expect(screen.queryByTestId('list-settings-error')).not.toBeInTheDocument())
})

test("until the person's saved settings are here, a Status or a density pressed is not taken over them", async () => {
  own = { status: 'all' }
  const { get, put, place } = renderList()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('26 total'))
  cleanup()
  forgetPlatformReads()
  let answer!: () => void
  const waiting = new Promise<void>((resolve) => { answer = resolve })
  const answered = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => { if (path === `/api/user_settings/${TABLE}`) await waiting; return answered(path) as never })
  place()
  await userEvent.click(within(await screen.findByRole('group', { name: 'Status' })).getByRole('button', { name: 'Retired' }))
  await openViews()
  await userEvent.click(screen.getByRole('button', { name: 'Compact Rows' }))
  answer()
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('26 total'))
  expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
  expect(put).not.toHaveBeenCalled()
})

test('a choice made here goes with a reset, and a reset that could not be kept is said', async () => {
  const { post } = renderList()
  await rowsShown(['Item 25'])
  await openViews()
  await userEvent.click(screen.getByRole('button', { name: 'Compact Rows' }))
  expect(screen.getByTestId('list-rows').querySelector('td')!.className).toMatch(/\bh-8\b/)
  post.mockRejectedValueOnce(new PlatformRefusal('unavailable', 500))
  own = null
  await userEvent.click(await screen.findByRole('button', { name: "Reset to the Table's Default" }))
  await screen.findByTestId('list-settings-error')
})

test("a list a page has shaped keeps nothing for the person, and a reset puts it back as the page shaped it", async () => {
  const { put, post, page } = renderList()
  await rowsShown(['Item 25'])
  cleanup()
  put.mockClear()
  page({ columns: ['item_name', 'quantity'], sort: { field: 'quantity', dir: 'asc' } })
  await rowsShown(['Apricots'])
  await userEvent.click(screen.getByTestId('col-quantity'))
  await rowsShown(['Item 25'])
  await openViews()
  await userEvent.click(screen.getByRole('button', { name: "Reset to the Table's Default" }))
  await rowsShown(['Apricots'])
  expect(address().get('list.sort')).toBeNull()
  expect(put).not.toHaveBeenCalled()
  expect(post).not.toHaveBeenCalledWith(`/api/user_settings/${TABLE}/reset`, {})
})

test('a row with nothing in its first column is named by its Row ID', async () => {
  const { get } = renderList()
  const answered = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => (path.startsWith(`/api/table/${TABLE}?`) ? { data: [{ ...ROWS[0], item_name: '' }], total: 1 } : await answered(path)) as never)
  await userEvent.click(await screen.findByTestId('col-quantity'))
  await rowsShown(['ITEM-01'])
})

test("a link to a row of any Table leads to the Table its row names, and to none where it names none", async () => {
  meta = { ...META, columns: [...META.columns, column('about_table', 'Data', { in_list_view: false }), column('about', 'Reference', { table_column: 'about_table' })] } as typeof META
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  const { get } = renderList()
  const answered = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => (path.startsWith(`/api/table/${TABLE}?`)
    ? { data: [{ ...ROWS[0], about_table: 'pantry.supplier', about: 'SUP-1' }, { ...ROWS[1], about_table: null, about: 'SUP-2' }], total: 2 } : await answered(path)) as never)
  await userEvent.click(await screen.findByTestId('col-quantity'))
  expect(await screen.findByRole('link', { name: 'Hillside Farm' })).toHaveAttribute('href', expect.stringContaining('SUP-1'))
  expect(within(screen.getByTestId('list-rows')).getByText('SUP-2').closest('a')).toBeNull()
})

test('a list its filters leave empty says so, and offers to take them off', async () => {
  history.replaceState(null, '', `/pantry/?list.filters=${encodeURIComponent('[["item_name","=","Nothing"]]')}`)
  renderList()
  expect(await screen.findByText('No Rows Match These Filters')).toBeInTheDocument()
  await userEvent.click(screen.getByTestId('list-empty-clear'))
  await rowsShown(['Item 25'])
})

test('Save As View, beside the chips, names the filters on now', async () => {
  history.replaceState(null, '', `/pantry/?list.filters=${encodeURIComponent('[["quantity",">",20]]')}`)
  const { post } = renderList()
  await rowsShown(['Item 25'])
  await userEvent.click(screen.getByTestId('filter-save-view'))
  await userEvent.type(await screen.findByRole('textbox', { name: /name/i }), 'Plenty{Enter}')
  await waitFor(() => expect(post).toHaveBeenCalledWith('/api/saved_views', expect.objectContaining({ label: 'Plenty', filters: [['quantity', '>', 20]] })))
})

test('a filter inside another control names its linked row in plain words, and one with no name to give as unseen', async () => {
  titles = [{ table: 'pantry.supplier', row_id: 'SUP-1', title: 'Hillside Farm' }]
  const { get, post } = renderList()
  render(<PlatformProvider calls={{ get, post } as unknown as PlatformCalls}>
    <button><FilterWords meta={WITH_SUPPLIER as never} filter={['supplier', '=', 'SUP-1']} /></button><button><FilterWords meta={WITH_SUPPLIER as never} filter={['supplier', '=', 'SUP-9']} /></button>
  </PlatformProvider>)
  const button = await screen.findByRole('button', { name: 'Supplier: Hillside Farm' })
  expect(button.querySelector('a')).toBeNull()
  await screen.findByRole('button', { name: `Supplier: ${UNSEEN_ROW}` })
})
