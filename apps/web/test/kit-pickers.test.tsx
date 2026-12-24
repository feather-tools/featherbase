// The UI kit's record and person picker on their own (#1670), with a fake client: what a package's page offers for a
// field that links to another Table's rows. Everything offered is what the server's search answered for this person;
// a chosen row is named by its title, a chosen person by their name, and a row the person can't read neutrally.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { rowHref, withOpenRecord } from 'shared'
import { PersonById, PersonPicker, PlatformProvider, PlatformRefusal, RecordPagesProvider, RecordPicker, forgetOpens, thisPageIsTheAdmin, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(() => { cleanup(); vi.restoreAllMocks(); forgetOpens() })

/** The Tables the platform says this person may open (/api/navigable_tables). */
const mayOpen = (...tables: string[]) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ tables }))

const SITE_META = {
  name: 'planner.site',
  title_column: 'site_name',
  columns: [{ column_name: 'site_name', column_type: 'Data' }, { column_name: 'region', column_type: 'Data' }],
}
const SITES = [
  { row_id: 'S-1', site_name: 'North Yard' },
  { row_id: 'S-2', site_name: 'South Dock' },
]
const PEOPLE = [
  { row_id: 'psn_aaaaaaaaaaaaaaaaaaaa', label: 'Asha Rao' },
  { row_id: 'psn_bbbbbbbbbbbbbbbbbbbb', label: 'Ben Ortiz' },
]

function client({ meta = SITE_META as Record<string, unknown>, listing = 'ok' as 'ok' | 'refused', readRow = 'ok' as 'ok' | 'refused' | 'forbidden' | 'server', people = 'ok' as 'ok' | 'refused' | 'broken' | 'server', admin = false } = {}) {
  const reads: string[] = []
  const posts: [string, unknown][] = []
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => {
      reads.push(path)
      if (path.endsWith(':meta')) return meta as T
      if (path === '/api/whoami') return { capabilities: { admin } } as T
      if (path.startsWith('/api/people/pick')) {
        if (people === 'refused') throw new PlatformRefusal('You may not read Person', 403, 'PermissionError')
        if (people === 'broken') throw new Error('Failed to fetch')
        if (people === 'server') throw new PlatformRefusal('Internal server error', 500, 'ServerError')
        const q = new URL(path, 'http://x').searchParams.get('q') ?? ''
        return { people: PEOPLE.filter((p) => p.label.toLowerCase().includes(q.toLowerCase())) } as T
      }
      if (path.startsWith('/api/table/planner.site?')) {
        if (listing === 'refused') throw new PlatformRefusal('You may not read planner.site', 403, 'PermissionError')
        const filters = JSON.parse(new URL(path, 'http://x').searchParams.get('filters') ?? '[]') as [string, string, string][]
        const like = filters.find(([, op]) => op === 'like')?.[2].replaceAll('%', '').toLowerCase() ?? ''
        return { data: SITES.filter((s) => s.site_name.toLowerCase().includes(like)) } as T
      }
      const one = SITES.find((s) => path === `/api/table/planner.site/${s.row_id}`)
      if (one && readRow === 'ok') return one as T
      if (one && readRow === 'forbidden') throw new PlatformRefusal('You may not read planner.site', 403, 'PermissionError')
      if (one && readRow === 'server') throw new PlatformRefusal('Internal server error', 500, 'ServerError')
      throw new PlatformRefusal('Not found', 404, 'DoesNotExistError')
    },
    post: async <T,>(path: string, body: unknown) => {
      posts.push([path, body])
      if (path === '/api/people/labels') return { people: Object.fromEntries(PEOPLE.map((p) => [p.row_id, { id: p.row_id, name: p.label, can_open: true, ...(p.label === 'Ben Ortiz' ? { label: { code: 'KL-7', role: 'Staff', place: 'North Yard' } } : {}) }])) } as T
      return {} as T
    },
    put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { calls, reads, posts }
}

/** A picker holding its own value, as a page's form would. */
function Held({ start = null as string | null, picked = vi.fn(), person = false, ...props }: Record<string, unknown> & { start?: string | null; picked?: (value: string | null, label?: string) => void; person?: boolean }) {
  const [value, setValue] = useState<string | null>(start)
  const onChange = (next: string | null, label?: string) => { setValue(next); picked(next, label) }
  return person
    ? <PersonPicker value={value} onChange={onChange} {...props} />
    : <RecordPicker table="planner.site" name="site" label="Site" value={value} onChange={onChange} {...props} />
}

const options = () => screen.queryAllByTestId('link-option').map((o) => o.textContent)
const listRead = (reads: string[]) => new URL(reads.filter((path) => path.startsWith('/api/table/planner.site?')).at(-1)!, 'http://x').searchParams

test("a package's picker finds rows by their title as the person types, and offers just what the server's search answered", async () => {
  const { calls, reads } = client()
  render(<PlatformProvider calls={calls}><Held /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  await waitFor(() => expect(options()).toEqual(['North Yard', 'South Dock']))
  fireEvent.change(box, { target: { value: 'Yard' } })
  await waitFor(() => expect(options()).toEqual(['North Yard']))
  const query = listRead(reads)
  expect(JSON.parse(query.get('filters')!)).toEqual([['site_name', 'like', '%Yard%']])
  expect(JSON.parse(query.get('fields')!)).toEqual(['row_id', 'site_name'])
  expect(query.get('order_by')).toBe('site_name asc')
})

test("picking a row hands the page its id and name, and the box shows it by its title", async () => {
  const picked = vi.fn()
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held picked={picked} /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  fireEvent.mouseDown(await screen.findByText('North Yard'))
  expect(picked).toHaveBeenCalledWith('S-1', 'North Yard')
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('North Yard'))
})

test("the page's own filters go with every search", async () => {
  const { calls, reads } = client()
  render(<PlatformProvider calls={calls}><Held filters={[['region', '=', 'North']]} /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  await waitFor(() => expect(options().length).toBeGreaterThan(0))
  expect(JSON.parse(listRead(reads).get('filters')!)).toEqual([['region', '=', 'North']])
})

test('a Table whose title this person may not read is searched and shown by its row ids', async () => {
  const { calls, reads } = client({ meta: { ...SITE_META, readable_columns: ['region'] } })
  render(<PlatformProvider calls={calls}><Held /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  await waitFor(() => expect(reads.some((path) => path.startsWith('/api/table/planner.site?'))).toBe(true))
  expect(JSON.parse(listRead(reads).get('fields')!)).toEqual(['row_id'])
})

test('a search the server refuses offers nothing', async () => {
  const { calls, reads } = client({ listing: 'refused' })
  render(<PlatformProvider calls={calls}><Held /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  await waitFor(() => expect(reads.some((path) => path.startsWith('/api/table/planner.site?'))).toBe(true))
  await new Promise((settle) => setTimeout(settle, 50))
  expect(options()).toEqual([])
  expect(screen.queryByTestId('link-options-site')).not.toBeInTheDocument()
})

test('a chosen row is shown by its title', async () => {
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held start="S-2" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('South Dock'))
})

test("a chosen row this person can't read is named neutrally, never by its id, with no box to change it", async () => {
  const { calls } = client({ readRow: 'refused' })
  render(<PlatformProvider calls={calls}><Held start="S-2" /></PlatformProvider>)
  expect(await screen.findByTestId('link-unseen-site')).toHaveTextContent('A row you cannot see')
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByText('S-2')).not.toBeInTheDocument()
})

test("the page's own ways to a chosen row sit beside it, and its own way to make one at the end of the list", async () => {
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held start="S-2" ends={<button data-testid="go-to-site">↗</button>} createNew={<a data-testid="make-site" href="/new">+ New site</a>} /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('South Dock'))
  expect(screen.getByTestId('go-to-site')).toBeInTheDocument()
  fireEvent.focus(screen.getByRole('combobox'))
  expect(await screen.findByTestId('make-site')).toBeInTheDocument()
})

test("the person picker finds people by what people know them by, through the people search, and shows them by name", async () => {
  const { calls, reads } = client()
  render(<PlatformProvider calls={calls}><Held person /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'Asha' } })
  await waitFor(() => expect(options()).toEqual(['Asha Rao']))
  expect(reads.some((path) => path === '/api/people/pick?q=Asha')).toBe(true)
  expect(reads.some((path) => path.startsWith('/api/table/Person'))).toBe(false)
})

test('the person picker leaves out the people the page has already chosen', async () => {
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held person exclude={['psn_aaaaaaaaaaaaaaaaaaaa']} /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  await waitFor(() => expect(options()).toEqual(['Ben Ortiz']))
})

test('chosen people read who they are, as the list did and never by their id, all of them asked for at once; a list filter keeps the name', async () => {
  const { calls, posts } = client()
  render(<PlatformProvider calls={calls}>
    <Held person start="psn_bbbbbbbbbbbbbbbbbbbb" /><Held person start="psn_aaaaaaaaaaaaaaaaaaaa" /><Held person start="psn_bbbbbbbbbbbbbbbbbbbb" forFilter /><Held person start="Administrator" />
  </PlatformProvider>)
  await waitFor(() => expect(screen.getAllByRole('combobox').map((box) => (box as HTMLInputElement).value)).toEqual(['Ben Ortiz · KL-7 · Staff at North Yard', 'Asha Rao', 'Ben Ortiz', 'Administrator']))
  expect(screen.getAllByRole('combobox')[0]).toHaveAttribute('title', 'Ben Ortiz · KL-7 · Staff at North Yard')
  expect(posts).toEqual([['/api/people/labels', { ids: ['psn_bbbbbbbbbbbbbbbbbbbb', 'psn_aaaaaaaaaaaaaaaaaaaa'] }]])
})

test('a chosen person shows their email only where someone else would read the same', async () => {
  const { calls } = client()
  const post = calls.post
  calls.post = async <T,>(path: string, body: unknown) => path === '/api/people/labels'
    ? { people: { psn_aaaaaaaaaaaaaaaaaaaa: { id: 'psn_aaaaaaaaaaaaaaaaaaaa', name: 'Asha Rao', can_open: false, label: { role: 'Staff', email: 'asha.1@example.test', alike: true } } } } as T : post<T>(path, body)
  render(<PlatformProvider calls={calls}><Held person start="psn_aaaaaaaaaaaaaaaaaaaa" /><PersonById id="psn_aaaaaaaaaaaaaaaaaaaa" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Asha Rao · Staff · asha.1@example.test'))
  expect(screen.getByTestId('person-label')).toHaveTextContent('Asha Rao · Staff · asha.1@example.test')
})

test('a floating picker shows who the chosen person is too, cut with an ellipsis where its box is narrow', async () => {
  const { calls } = client()
  const post = calls.post
  calls.post = async <T,>(path: string, body: unknown) => path === '/api/people/labels'
    ? { people: { psn_aaaaaaaaaaaaaaaaaaaa: { id: 'psn_aaaaaaaaaaaaaaaaaaaa', name: 'Asha Rao', can_open: false, label: { code: 'KL-RR-0005', role: 'Cashier', place: 'Lakeside' } } } } as T : post<T>(path, body)
  render(<PlatformProvider calls={calls}><PersonPicker floating value="psn_aaaaaaaaaaaaaaaaaaaa" onChange={() => {}} /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  await waitFor(() => expect(box).toHaveValue('Asha Rao · KL-RR-0005 · Cashier at Lakeside'))
  expect(box).toHaveClass('text-ellipsis')
})

test('the box a person was just picked in keeps the words they were picked by', async () => {
  const { calls } = client()
  const get = calls.get
  calls.get = async <T,>(path: string) => path.startsWith('/api/people/pick')
    ? { people: [{ row_id: 'psn_aaaaaaaaaaaaaaaaaaaa', label: 'Asha Rao · Staff · asha.1@example.test' }, { row_id: 'psn_bbbbbbbbbbbbbbbbbbbb', label: 'Asha Rao · Staff · asha.2@example.test' }] } as T : get<T>(path)
  render(<PlatformProvider calls={calls}><Held person /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'Asha' } })
  fireEvent.mouseDown(await screen.findByText('Asha Rao · Staff · asha.1@example.test'))
  await new Promise((settle) => setTimeout(settle, 50))
  expect(box).toHaveValue('Asha Rao · Staff · asha.1@example.test')
})

test('picking a person hands the page their id and name', async () => {
  const picked = vi.fn()
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held person picked={picked} /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'Ben' } })
  fireEvent.mouseDown(await screen.findByText('Ben Ortiz'))
  expect(picked).toHaveBeenCalledWith('psn_bbbbbbbbbbbbbbbbbbbb', 'Ben Ortiz')
})

test("a person search the server refuses says so, rather than offering an empty list", async () => {
  const { calls } = client({ people: 'refused' })
  render(<PlatformProvider calls={calls}><Held person /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  expect(await screen.findByRole('alert')).toHaveTextContent('People could not be read.')
  expect(options()).toEqual([])
})

test("the page's own words say what a refusal, a failure and finding nobody mean there", async () => {
  const words = { refused: "You can't choose anyone to share with.", failed: 'People could not be read.', none: 'Nobody found, or they have it already.' }
  for (const [people, said] of [['refused', words.refused], ['broken', words.failed]] as const) {
    const { calls } = client({ people })
    render(<PlatformProvider calls={calls}><Held person words={words} /></PlatformProvider>)
    fireEvent.focus(screen.getByRole('combobox'))
    expect(await screen.findByRole('alert')).toHaveTextContent(said)
    cleanup()
  }
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held person words={words} /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'Zed' } })
  expect(await screen.findByText('Nobody found, or they have it already.')).toBeInTheDocument()
})

test('a person search the server fails to answer says it failed', async () => {
  const { calls } = client({ people: 'server' })
  render(<PlatformProvider calls={calls}><Held person /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  expect(await screen.findByRole('alert')).toHaveTextContent('People could not be read.')
})

test("a chosen row the person is refused is named neutrally too", async () => {
  const { calls } = client({ readRow: 'forbidden' })
  render(<PlatformProvider calls={calls}><Held start="S-2" /></PlatformProvider>)
  expect(await screen.findByTestId('link-unseen-site')).toHaveTextContent('A row you cannot see')
})

test("a chosen row the server fails to read keeps its box, so the person can still pick again", async () => {
  const { calls, reads } = client({ readRow: 'server' })
  render(<PlatformProvider calls={calls}><Held start="S-2" /></PlatformProvider>)
  await waitFor(() => expect(reads).toContain('/api/table/planner.site/S-2'))
  await new Promise((settle) => setTimeout(settle, 50))
  expect(screen.queryByTestId('link-unseen-site')).not.toBeInTheDocument()
  expect(screen.getByRole('combobox')).toBeInTheDocument()
})

test("the rows the page has already chosen are left out by the server's search, so the ten offered are all new", async () => {
  const { calls, reads } = client()
  render(<PlatformProvider calls={calls}><Held exclude={['S-1']} /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  await waitFor(() => expect(options()).toEqual(['South Dock']))
  expect(JSON.parse(listRead(reads).get('filters') ?? '[]')).toContainEqual(['row_id', 'not in', ['S-1']])
})

test("a picker told the chosen row's name and whether the person may read it doesn't read the row again", async () => {
  const { calls, reads } = client()
  render(<PlatformProvider calls={calls}><Held start="S-2" valueLabel="South Dock" unseen={false} /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('South Dock'))
  await new Promise((settle) => setTimeout(settle, 50))
  expect(reads).not.toContain('/api/table/planner.site/S-2')
})

test("a chosen row the person may open has a way to it beside the box: the app's own page for it, where there is one", async () => {
  mayOpen('planner.site')
  const { calls } = client()
  render(<PlatformProvider calls={calls}><RecordPagesProvider pageFor={(table, id) => table === 'planner.site' ? `/planner/#site=${id}` : undefined}>
    <Held start="S-2" />
  </RecordPagesProvider></PlatformProvider>)
  const way = await screen.findByTestId('link-open-site')
  expect(way).toHaveAttribute('href', '/planner/#site=S-2')
  expect(way).toHaveAccessibleName('Open South Dock')
})

test('a chosen person has a way to their record, named by their name', async () => {
  mayOpen('Person')
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held person start="psn_bbbbbbbbbbbbbbbbbbbb" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('link-open-person')).toHaveAccessibleName('Open Ben Ortiz'))
})

test('a chosen row whose Table the person may not open has no way to it', async () => {
  mayOpen()
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held start="S-2" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('South Dock'))
  await new Promise((settle) => setTimeout(settle, 50))
  expect(screen.queryByTestId('link-open-site')).not.toBeInTheDocument()
})

// #1744: the way to a chosen row follows a record link's rule: it opens inside the app, whoever may read it.
test("on an app's page with no page for the row, a chosen row opens inside the app", async () => {
  thisPageIsTheAdmin(false)
  mayOpen('planner.site')
  const { calls, reads } = client({ admin: false })
  render(<PlatformProvider calls={calls}><Held start="S-2" /></PlatformProvider>)
  expect(await screen.findByTestId('link-open-site')).toHaveAttribute('href', withOpenRecord(window.location.pathname, { table: 'planner.site', row: 'S-2' }))
  expect(reads).not.toContain('/api/whoami')
})

test("the page's own ways to a chosen row take the place of the platform's", async () => {
  mayOpen('planner.site')
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held start="S-2" ends={<button data-testid="go-to-site">↗</button>} /></PlatformProvider>)
  expect(await screen.findByTestId('go-to-site')).toBeInTheDocument()
  await new Promise((settle) => setTimeout(settle, 50))
  expect(screen.queryByTestId('link-open-site')).not.toBeInTheDocument()
})

test('one person from their id: who they are, linked where they open; the words the page has until that is known', async () => {
  const { calls } = client()
  render(<PlatformProvider calls={calls}>
    <PersonById id="psn_bbbbbbbbbbbbbbbbbbbb" /><PersonById id="psn_aaaaaaaaaaaaaaaaaaaa" given="Asha Rao · asha@example.test" /><PersonById id="psn_cccccccccccccccccccc" />
  </PlatformProvider>)
  const shown = () => screen.getAllByTestId('person-label').map((p) => p.textContent)
  expect(shown()).toEqual(['…', 'Asha Rao · asha@example.test', '…'])
  await waitFor(() => expect(shown()).toEqual(['Ben Ortiz · KL-7 · Staff at North Yard', 'Asha Rao', 'Unnamed person']))
  expect(screen.getByRole('link', { name: /Ben Ortiz/ })).toHaveAttribute('href', rowHref('Person', 'psn_bbbbbbbbbbbbbbbbbbbb'))
})

test("a person's name the page can't get is a neutral one, and the platform's own actor goes by its name", async () => {
  const { calls } = client()
  const refused = { ...calls, post: async () => { throw new PlatformRefusal('Internal server error', 500, 'ServerError') } } as PlatformCalls
  render(<PlatformProvider calls={refused}><Held person start="psn_bbbbbbbbbbbbbbbbbbbb" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Unnamed person'))
  cleanup()
  render(<PlatformProvider calls={calls}><Held person start="Administrator" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('Administrator'))
})

test("an app's own search decides who is offered, with what tells two of a name apart", async () => {
  const { calls, reads } = client(), picked = vi.fn()
  const find = vi.fn(async (typed: string) => typed.length < 2 ? null
    : [{ id: 'psn_aaaaaaaaaaaaaaaaaaaa', name: 'Asha Rao', detail: 'E1 · Cashier' }, { id: 'psn_cccccccccccccccccccc', name: 'Asha Rao' }].filter((each) => each.name.toLowerCase().includes(typed)))
  render(<PlatformProvider calls={calls}><Held person find={find} picked={picked} words={{ start: 'Type a name', none: 'Nobody in your team' }} /></PlatformProvider>)
  const box = screen.getByRole('combobox')
  fireEvent.focus(box)
  await screen.findByText('Type a name')
  fireEvent.change(box, { target: { value: 'zz' } })
  await screen.findByText('Nobody in your team')
  fireEvent.change(box, { target: { value: 'asha' } })
  await waitFor(() => expect(options()).toEqual(['Asha Rao · E1 · Cashier', 'Asha Rao']))
  expect(reads.filter((path) => path.startsWith('/api/people/pick'))).toEqual([])
  fireEvent.mouseDown(screen.getAllByTestId('link-option')[0]!)
  expect(picked).toHaveBeenCalledWith('psn_aaaaaaaaaaaaaaaaaaaa', 'Asha Rao')
})

test("an app's own search that is refused says so", async () => {
  const { calls } = client()
  render(<PlatformProvider calls={calls}><Held person find={async () => { throw new PlatformRefusal('No', 403, 'PermissionError') }} /></PlatformProvider>)
  fireEvent.focus(screen.getByRole('combobox'))
  expect(await screen.findByRole('alert')).toHaveTextContent('People could not be read.')
})
