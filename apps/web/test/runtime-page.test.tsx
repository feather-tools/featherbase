// A runtime page (#1410) in the Admin, past what its scenarios promise (scenarios/runtime-pages.test.tsx): what a
// page's script may ask of `fb`, its forms and buttons, a draft beside the published page, and the shell's own part.
// Made-up data: a shop that plans next month's reorder. page-frame.ts draws the page, as jsdom loads no frame.
import { resolve } from 'node:path'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { pageHref, rowHref } from 'shared'
import { forgetOpens, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverPackages } from 'server/src/runtime-packages'
import { grantRole, makeTable, patchDoc, tableRef } from 'server/test/fixtures'
import { test, expect, renderSession } from './pg-test'
import { drawFramesHere } from './page-frame'
import { bridgeRealtime } from './realtime-bridge'

const PAGE = 'reorder-plan'
const LINE = tableRef('Reorder Line')
type Row = Record<string, unknown> & { row_id: string }
/** `fb`, as a page's script finds it. */
interface Script {
  me: string
  list(table: string, options?: Record<string, unknown>): Promise<Row[] & { total: number }>
  get(table: string, row: string): Promise<Row>
  create(table: string, values: object): Promise<Row>
  run(action: string, payload?: object): Promise<unknown>
  read(read: string, payload?: object): Promise<unknown>
  open(table: string, row: string): void
  openPage(name: string): void
  onChange(table: string, heard: () => void): () => void
  param(name: string): string | null
  setParam(name: string, value: string | null): void
}
const fb = () => (globalThis as unknown as { fb: Script }).fb

const savePage = (admin: TestClient, html: string, more: Record<string, unknown> = {}) =>
  admin.post<Row>('/api/table/Page', { row_id: PAGE, title: 'Reorder Plan', module: 'Reorder', html, ...more })
const open = async (as: TestClient, address = pageHref(PAGE)) => {
  const opened = await renderSession(address, as)
  await screen.findByRole('heading', { name: 'Reorder Plan', level: 1 })
  return opened
}
/** The page as the frame has drawn it. */
const drawn = () => screen.findByRole('main', { name: 'Drawn: Reorder Plan' })

async function reorderLines(admin: TestClient): Promise<Record<string, string>> {
  await makeTable(admin, { name: 'Reorder Line', module: 'Reorder', title_column: 'item',
    columns: [{ column_name: 'item', column_type: 'Data', reqd: true }, 'category', 'planned_qty:Int', { column_name: 'code', column_type: 'Data', read_only: true }] })
  const ids: Record<string, string> = {}
  for (const [item, category, planned_qty] of [['Notebook A5', 'Stationery', 5], ['Gel Pen', 'Stationery', 20], ['Salted Crisps', 'Snacks', 10]] as const)
    ids[item] = (await admin.post<Row>(LINE.url, { item, category, planned_qty })).row_id
  return ids
}

let stop: (() => void)[] = []
let realtime: ReturnType<typeof bridgeRealtime>
beforeEach(() => { realtime = bridgeRealtime(); stop = [realtime, drawFramesHere('initials', 'missing')] })
afterEach(() => { stop.forEach((each) => each()); vi.unstubAllGlobals(); delete document.documentElement.dataset.theme })

describe('what a page\'s script asks of fb', () => {
  test('rows by a written condition or the list API\'s filters, in the order asked, with how many there are', async ({ admin }) => {
    await reorderLines(admin)
    await savePage(admin, '<p>Plan</p>')
    await open(admin)
    await within(await drawn()).findByText('Plan')
    const stationery = await fb().list('Reorder Line', { where: 'category = Stationery', columns: ['item'], sort: 'planned_qty', limit: 1 })
    expect(stationery.map((row) => row.item)).toEqual(['Notebook A5'])
    expect(stationery.total).toBe(2)
    expect((await fb().list('Reorder Line', { where: [['planned_qty', '>', 5]], sort: 'planned_qty desc' })).map((row) => row.item)).toEqual(['Gel Pen', 'Salted Crisps'])
  })

  test('one row, a new row, and a word when a Table\'s rows change', async ({ admin }) => {
    const ids = await reorderLines(admin)
    await savePage(admin, '<fb-list table="Reorder Line" columns="item"></fb-list>')
    await (await open(admin)).session.assertText('Notebook A5')
    expect(await fb().get('Reorder Line', ids['Gel Pen']!)).toMatchObject({ item: 'Gel Pen', planned_qty: 20 })
    const heard = vi.fn()
    const off = fb().onChange('Reorder Line', heard)
    const { row_id } = await fb().create('Reorder Line', { item: 'Stapler' })
    expect(await admin.get<Row>(LINE.rowUrl(row_id))).toMatchObject({ item: 'Stapler' })
    await waitFor(() => expect(heard).toHaveBeenCalled())
    off()
  })

  /** A page beside the apps whose action and read it calls. */
  async function besideApps(admin: TestClient) {
    const apps = ['test-apps/action-proof', 'test-apps/fixtures/bar-proof', 'test-apps/fixtures/place-roster'].map((app) => resolve('../..', app))
    expect(await discoverPackages(apps)).toEqual([])
    for (const name of ['actionproof', 'placeroster', 'barproof']) await admin.post('/api/install_app', { name })
    // A page starts in a new document, so its client asks for the apps' versions again.
    signPageCallsAs({})
    await savePage(admin, '<p>Plan</p>')
    await open(admin)
    await within(await drawn()).findByText('Plan')
  }

  test('an installed app\'s own action', async ({ admin }) => {
    await besideApps(admin)
    const { row_id, updated_at } = await fb().create('actionproof.work', { row_id: 'plan', title: 'Plan' })
    const answered = await fb().run('actionproof/transform', { source: row_id, updatedAt: updated_at })
    const [destination] = await fb().list('actionproof.destination')
    expect(destination).toMatchObject({ title: 'Plan / destination' })
    expect(answered).toEqual({ destination: destination!.row_id, source: 'plan', marker: 37 })
  })

  test('an installed app\'s own read, as the page guide writes it: the app is given the payload and its answer comes back as it was', async ({ admin }) => {
    await besideApps(admin)
    expect(await fb().read('barproof/malformed')).toEqual([{ value: 'N1' }])
    expect(await fb().read('barproof/by_report', { report: 'Stock' })).toEqual([{ value: 'Stock', label: '{"report":"Stock"}' }])
  })

  test('a choice kept in the page\'s address, there again when it is opened from it', async ({ admin }) => {
    await savePage(admin, '<p>Plan</p>')
    const { router } = await open(admin, `${pageHref(PAGE)}?month=January`)
    await within(await drawn()).findByText('Plan')
    const address = () => (router as { state: { location: { href: string } } }).state.location.href
    expect(fb().param('month')).toBe('January')
    fb().setParam('month', 'February')
    await waitFor(() => expect(address()).toBe(`${pageHref(PAGE)}?month=February`))
    fb().setParam('month', null)
    await waitFor(() => expect(address()).toBe(pageHref(PAGE)))
    expect(fb().param('month')).toBeNull()
  })

  test('another page, or a record, opened in the Admin', async ({ admin }) => {
    const ids = await reorderLines(admin)
    await savePage(admin, '<p>Plan</p>')
    await admin.post('/api/table/Page', { row_id: 'stock-count', title: 'Stock Count', module: 'Reorder', html: '<p>Counted</p>' })
    const { router } = await open(admin)
    await within(await drawn()).findByText('Plan')
    fb().openPage('stock-count')
    await screen.findByRole('heading', { name: 'Stock Count', level: 1 })
    await within(await screen.findByRole('main', { name: 'Drawn: Stock Count' })).findByText('Counted')
    fb().open('Reorder Line', ids['Gel Pen']!)
    await waitFor(() => expect((router as { state: { location: { pathname: string } } }).state.location.pathname).toBe(rowHref('Reorder Line', ids['Gel Pen']!)))
  })
})

describe('a page\'s form', () => {
  const field = async (name: string) => within(await drawn()).findByRole<HTMLInputElement>('textbox', { name: new RegExp(name) })

  test('adds a row with the values the page gives every one, and tells the page\'s script', async ({ admin }) => {
    await reorderLines(admin)
    await savePage(admin, `<fb-form table="Reorder Line" without="planned_qty" set="category = Snacks" label="Plan It"></fb-form><p id="made"></p>
      <script>document.addEventListener('fb-saved', (event) => { document.getElementById('made').textContent = 'Made ' + event.detail.row.item })</script>`)
    const { session } = await open(admin)
    expect(await field('Category')).toHaveValue('Snacks')
    // A field the person may not fill, and one the page took off, are not asked for.
    expect(within(await drawn()).queryByText('Code')).toBeNull()
    expect(within(await drawn()).queryByText('Planned Qty')).toBeNull()
    await userEvent.type(await field('Item'), 'Rice Cakes')
    const leave = () => { const event = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(event); return event.defaultPrevented }
    await waitFor(() => expect(leave()).toBe(true))
    await userEvent.click(within(await drawn()).getByRole('button', { name: 'Plan It' }))
    await session.assertText('Made Rice Cakes').assertText('Added')
    expect(await field('Item')).toHaveValue('')
    await waitFor(() => expect(leave()).toBe(false))
    const { data } = await admin.get<{ data: Row[] }>(`${LINE.url}?fields=["item","category"]&filters=[["item","=","Rice Cakes"]]`)
    expect(data).toMatchObject([{ item: 'Rice Cakes', category: 'Snacks' }])
  })

  test('says what is wrong by the field, in full when the field is not on the form, and until it is put right', async ({ admin }) => {
    await reorderLines(admin)
    await savePage(admin, '<fb-form table="Reorder Line" columns="category, item"></fb-form><section><fb-form table="Reorder Line" columns="category"></fb-form></section>')
    await open(admin)
    await field('Item')
    const [whole, short] = within(await drawn()).getAllByRole('button', { name: 'Add' })
    await userEvent.click(whole!)
    const wrong = await screen.findByTestId('error-item')
    expect(wrong).not.toBeEmptyDOMElement()
    await userEvent.type(await field('Item'), 'R')
    expect(screen.queryByTestId('error-item')).toBeNull()
    await userEvent.click(short!)
    expect(await within(await drawn()).findByRole('alert')).toHaveTextContent(`item: ${wrong.textContent}`)
  })

  test('tells a viewer who may not add a row so', async ({ admin, createUser }) => {
    await reorderLines(admin)
    await grantRole(admin, { role: 'Shop Floor', table: 'Reorder Line', can_read: true })
    await savePage(admin, '<fb-form table="Reorder Line"></fb-form>')
    await open(await createUser({ roles: ['Shop Floor'] }))
    await userEvent.type(await field('Item'), 'Rice Cakes')
    await userEvent.click(within(await drawn()).getByRole('button', { name: 'Add' }))
    expect(await within(await drawn()).findByRole('alert')).toHaveTextContent('You don\'t have create permission on Reorder Line')
  })

  test('changes the row it names, and says when there is none', async ({ admin }) => {
    const ids = await reorderLines(admin)
    await savePage(admin, `<fb-form table="Reorder Line" row="${ids['Gel Pen']}" columns="item, code"></fb-form><section><fb-form table="Reorder Line" row="nothing-here"></fb-form></section>`)
    await open(admin)
    await waitFor(async () => expect(await field('Item')).toHaveValue('Gel Pen'))
    await within(await drawn()).findByText(/nothing-here/)
    await userEvent.type(await field('Item'), ' Blue')
    await userEvent.click(within(await drawn()).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect(await admin.get<Row>(LINE.rowUrl(ids['Gel Pen']!))).toMatchObject({ item: 'Gel Pen Blue' }))
    await within(await drawn()).findByTestId('form-banner')
  })

  // #1850: as the Admin's form does (scenarios/needs-column.test.tsx), by the one rule in the UI kit.
  test('greys a field that waits for another, says what to fill first, and empties it with that one', async ({ admin }) => {
    await makeTable(admin, { name: 'Reorder Line', module: 'Reorder', title_column: 'item', columns: [
      { column_name: 'item', column_type: 'Data' },
      { column_name: 'aisle', label: 'Aisle', column_type: 'Choice', choices: 'North\nSouth' },
      { column_name: 'shelf', label: 'Shelf', column_type: 'Data', needs_column: 'aisle' },
      { column_name: 'bin', label: 'Bin', column_type: 'Data', needs_column: 'shelf' },
    ] })
    const kept = (await admin.post<Row>(LINE.url, { item: 'Gel Pen', aisle: 'South', shelf: 'S2', bin: '7' })).row_id
    await savePage(admin, `<fb-form table="Reorder Line"></fb-form><section><fb-form table="Reorder Line" row="${kept}"></fb-form></section>`)
    await open(admin)
    const [fresh, saved] = await waitFor(() => { const forms = [...document.querySelectorAll('fb-form')] as HTMLElement[]; expect(forms).toHaveLength(2); return forms })
    const box = (form: HTMLElement, name: string) => form.querySelector<HTMLInputElement>(`[data-field=${name}]`)!
    await waitFor(() => expect(box(fresh!, 'shelf')).toBeDisabled())
    expect(within(fresh!).getByTestId('waits-shelf')).toHaveTextContent('Pick an aisle first')
    expect(box(fresh!, 'bin')).toBeDisabled()
    await userEvent.selectOptions(box(fresh!, 'aisle'), 'North')
    expect(box(fresh!, 'shelf')).toBeEnabled()
    expect(within(fresh!).queryByTestId('waits-shelf')).toBeNull()
    await userEvent.type(box(fresh!, 'shelf'), 'N1')
    await userEvent.type(box(fresh!, 'bin'), '4')
    await userEvent.selectOptions(box(fresh!, 'aisle'), '')
    expect(box(fresh!, 'shelf')).toHaveValue('')
    expect(box(fresh!, 'bin')).toHaveValue('')
    expect(box(fresh!, 'bin')).toBeDisabled()
    // A row that exists: emptying the aisle empties what waits for it, and the save keeps that.
    await waitFor(() => expect(box(saved!, 'shelf')).toHaveValue('S2'))
    await userEvent.selectOptions(box(saved!, 'aisle'), '')
    expect(box(saved!, 'shelf')).toHaveValue('')
    expect(box(saved!, 'shelf')).toBeDisabled()
    await userEvent.click(within(saved!).getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect(await admin.get<Row>(LINE.rowUrl(kept))).toMatchObject({ aisle: null, shelf: null, bin: null }))
  })

  test('says why the Table\'s fields cannot be read', async ({ admin }) => {
    await savePage(admin, '<p>Plan</p>')
    await open(admin)
    const page = await drawn()
    await within(page).findByText('Plan')
    const form = document.createElement('fb-form')
    form.setAttribute('table', 'No Such Table')
    page.append(form)
    await within(page).findByText(/No Such Table/)
  })
})

describe('a page\'s own buttons and columns', () => {
  test('a row\'s button the page did not give values to is handed to its script, with the row', async ({ admin }) => {
    await reorderLines(admin)
    await savePage(admin, `<fb-list table="Reorder Line" columns="item"><fb-action label="Look" name="look"></fb-action></fb-list><p id="seen"></p>
      <script>document.addEventListener('fb-action', (event) => { document.getElementById('seen').textContent = event.detail.name + ' at ' + event.detail.row.item })</script>`)
    const { session } = await open(admin)
    await userEvent.click(within(await screen.findByRole('row', { name: /Gel Pen/ })).getByRole('button', { name: 'Look' }))
    await session.assertText('look at Gel Pen')
  })

  test('a column may be an element the page made, and a column naming no function is told', async ({ admin }) => {
    await reorderLines(admin)
    await savePage(admin, `<fb-list table="Reorder Line" columns="item"><fb-column label="Initials" value="initials"></fb-column></fb-list>
      <script>window.initials = (row) => { const mark = document.createElement('mark'); mark.textContent = row.item.slice(0, 2); return mark }</script>`)
    const { session } = await open(admin)
    await waitFor(async () => expect((await screen.findByRole('row', { name: /Gel Pen/ })).querySelector('mark')).toHaveTextContent('Ge'))
    const { updated_at } = await admin.get<Row>(`/api/pages/${PAGE}`)
    await patchDoc(admin, `/api/table/Page/${PAGE}`, { updated_at, html: '<fb-list table="Reorder Line"><fb-column label="Left" value="missing"></fb-column></fb-list>' })
    await session.assertText('This page has a mistake.').assertText('the column "Left" names the function missing, which the page does not have. Write window.missing = (row) => …')
  })

  test('a record the page names is a link to it', async ({ admin }) => {
    const ids = await reorderLines(admin)
    await savePage(admin, `<p>Start with <fb-record table="Reorder Line" row="${ids['Gel Pen']}">the pens</fb-record></p>`)
    // The frame's own requests carry the sign-in cookie, which the in-process server is not sent.
    const bridge = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => (input === '/api/navigable_tables' ? admin.fetch(input) : bridge(input, init)))
    forgetOpens()
    await open(admin)
    expect(await within(await drawn()).findByRole('link', { name: 'the pens' })).toHaveAttribute('href', rowHref('Reorder Line', ids['Gel Pen']!))
  })

  test('a row of a page\'s list links to its record in the Admin, and a click opens it there', async ({ admin }) => {
    const ids = await reorderLines(admin)
    await savePage(admin, '<fb-list table="Reorder Line" columns="item"></fb-list>')
    const { router } = await open(admin, `${pageHref(PAGE)}?month=January`)
    const pens = await within(await drawn()).findByRole('link', { name: 'Gel Pen' })
    const record = rowHref('Reorder Line', ids['Gel Pen']!)
    expect(pens).toHaveAttribute('href', record)
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    fireEvent.click(pens, { metaKey: true })
    // The new tab is told to stay in the Admin (#1954); without those words it would go on to the record's app.
    await waitFor(() => expect(opened).toHaveBeenCalledWith(`${location.origin}${record}?in_admin=1`, '_blank', 'noopener'))
    fireEvent.click(pens)
    await waitFor(() => expect((router as { state: { location: { pathname: string } } }).state.location.pathname).toBe(record))
  })

  test('a button the page marks is drawn in the header and pressed there', async ({ admin }) => {
    await savePage(admin, `<button data-header>Plan All</button><p id="done"></p>
      <script>document.querySelector('[data-header]').onclick = () => { document.getElementById('done').textContent = 'All planned' }</script>`)
    const { session } = await open(admin)
    const header = await waitFor(() => {
      const outside = screen.getAllByRole('button', { name: 'Plan All' }).filter((button) => !button.closest('[aria-label^="Drawn"]'))
      expect(outside).toHaveLength(1)
      return outside[0]!
    })
    await userEvent.click(header)
    await session.assertText('All planned')
  })
})

describe('a draft beside the published page', () => {
  const withDraft = async (admin: TestClient) => {
    const { updated_at } = await savePage(admin, '<p>What everyone sees</p>')
    await patchDoc(admin, `/api/table/Page/${PAGE}`, { draft_html: '<p>What comes next</p>', updated_at })
  }

  test('a builder looks at either, and publishes the draft', async ({ admin }) => {
    await withDraft(admin)
    const { session } = await open(admin)
    await session.assertText('What comes next').assertText('You are looking at your draft.')
      .clickButton('See Published Page').assertText('What everyone sees').assertText('A draft is waiting.')
      .clickButton('See Draft').assertText('What comes next')
      .clickButton('Publish')
    await waitFor(() => expect(screen.queryByTestId('page-draft-bar')).toBeNull())
    await session.assertText('What comes next')
    expect(await admin.get(`/api/pages/${PAGE}`)).toMatchObject({ html: '<p>What comes next</p>', draft: false, has_draft: false })
  })

  test('publishing over a change made meanwhile is refused, and the changed page is shown', async ({ admin }) => {
    // The window hears of no change by itself.
    realtime()
    await withDraft(admin)
    const { session } = await open(admin)
    await session.assertText('What comes next')
    const { updated_at } = await admin.get<Row>(`/api/pages/${PAGE}`)
    await patchDoc(admin, `/api/table/Page/${PAGE}`, { draft_html: '<p>Changed again</p>', updated_at })
    await session.clickButton('Publish').assertText('has been modified after you loaded it').assertText('Changed again')
    expect(await admin.get(`/api/pages/${PAGE}?live=1`)).toMatchObject({ html: '<p>What everyone sees</p>' })
  })
})

describe('the shell around a page', () => {
  test('a link the page has opens where it leads: in the Admin, on this site, or in a window of its own', async ({ admin }) => {
    await savePage(admin, `<a href="/files/plan.pdf">The file</a> <a href="https://example.test/prices">Prices</a> <a href="/featherbase/admin/all-tables">Tables</a>`)
    const { router } = await open(admin)
    const page = within(await drawn())
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    await userEvent.click(await page.findByText('The file'))
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`${window.location.origin}/files/plan.pdf`))
    await userEvent.click(page.getByText('Prices'))
    await waitFor(() => expect(opened).toHaveBeenCalledWith('https://example.test/prices', '_blank', 'noopener'))
    await userEvent.click(page.getByText('Tables'))
    await waitFor(() => expect((router as { state: { location: { pathname: string } } }).state.location.pathname).toBe('/featherbase/admin/all-tables'))
  })

  test('the page takes the Admin\'s theme, and a mistake that cannot be kept is still shown', async ({ admin }) => {
    const real = globalThis.fetch
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
      String(input).endsWith('/problem') ? Response.json({ error: { type: 'InternalError', message: 'down' } }, { status: 500 }) : real(input, init))
    await savePage(admin, '<script>throw new Error("The plan has no month")</script><p>Plan</p>')
    const { session } = await open(admin)
    await session.assertText('The plan has no month')
    await within(await drawn()).findByText('Plan')
    const told = vi.spyOn(MessagePort.prototype, 'postMessage')
    document.documentElement.dataset.theme = 'dark'
    await waitFor(() => expect(told).toHaveBeenCalledWith({ say: 'theme', theme: 'dark' }))
    expect(await admin.get(`/api/pages/${PAGE}`)).toMatchObject({ problem: null })
  })

  test('a frame whose code never comes says the page could not be drawn, until it does', async ({ admin }) => {
    stop.pop()!()
    await savePage(admin, '<p>Plan</p>')
    const { session } = await open(admin)
    fireEvent.load(await screen.findByTestId('page-frame'))
    await session.assertText('This page could not be drawn.')
    window.dispatchEvent(new MessageEvent('message', { data: 'something else' }))
    stop.push(drawFramesHere())
    document.body.append(document.createElement('i'))
    await within(await drawn()).findByText('Plan')
    await waitFor(() => expect(screen.queryByText(/could not be drawn/)).toBeNull())
  })

  test('a page that cannot be read is asked for again', async ({ admin }) => {
    await savePage(admin, '<p>Plan</p>')
    const real = globalThis.fetch
    let down = true
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
      down && String(input).includes(`/api/pages/${PAGE}`) ? Response.json({ error: { type: 'InternalError', message: 'down' } }, { status: 500 }) : real(input, init))
    const { session } = await renderSession(pageHref(PAGE), admin)
    const again = await screen.findByRole('button', { name: /try again|retry/i }, { timeout: 9000 })
    down = false
    await userEvent.click(again)
    await session.assertText('Plan')
  })
})
