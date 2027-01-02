// #1653: how a UI kit component gets the platform's data, on its own: the page client a package's page uses with
// nothing declared, and the reads every place in a window shares. Made-up paths and words.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import {
  PlatformProvider, PlatformRefusal, appVersionsOfThisPage, forgetPlatformReads, onPlatformChange, pageCalls, pageClient, platformCallsOf, signPageCallsAs, usePlatformChange,
  usePlatformRead, type PlatformCalls,
} from '@featherbase/ui-kit'
import { readRowTitles } from '../../../packages/ui-kit/src/platform-reads'
import { appClient } from '@featherbase/sdk'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.removeItem('fc_token'); signPageCallsAs({}) })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const VERSIONS = '/api/runtime_app_versions'

// ---- the page client ----

const pdf = (name: string) => new Response('%PDF-1.7 BIN-1', { status: 200, headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${name}"` } })

test("a file comes as the person may read it: with the page's sign-in and versions, its bytes and the name the platform gave it", async () => {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS ? json(['shelves@2.0.0']) : pdf('BIN-1.pdf'))
  vi.stubGlobal('fetch', fetch)
  localStorage.setItem('fc_token', 'tab-token')
  const file = await pageClient({ storedSignIn: true }).download('/api/print/shelves.bin/BIN-1')
  expect(fetch.mock.calls[1][0]).toBe('/api/print/shelves.bin/BIN-1')
  expect(fetch.mock.calls[1][1]).toMatchObject({ credentials: 'same-origin', headers: { Authorization: 'Bearer tab-token', 'X-Featherbase-App-Version': 'shelves@2.0.0' } })
  expect([file.name, file.blob.type, await file.blob.text()]).toEqual(['BIN-1.pdf', 'application/pdf', '%PDF-1.7 BIN-1'])
})

test("a file the platform refuses says why, in its words and status, and is not taken for the file", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === VERSIONS ? json([]) : json({ error: { message: 'Not permitted to read shelves.bin', type: 'PermissionError' } }, 403)))
  const refused = await pageClient().download('/api/print/shelves.bin/BIN-1').then(() => null, (e: PlatformRefusal) => e)
  expect([refused?.message, refused?.status, refused?.type]).toEqual(['Not permitted to read shelves.bin', 403, 'PermissionError'])
})

test('a file named in any script keeps its name: the UTF-8 name is taken over the plain one', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === VERSIONS ? json([]) : new Response('x', {
    headers: { 'content-disposition': `attachment; filename="Bill - Chennai.pdf"; filename*=UTF-8''${encodeURIComponent('Bill – சென்னை.pdf')}` } })))
  expect((await pageClient().download('/api/file/bill')).name).toBe('Bill – சென்னை.pdf')
})

test("a file the platform names nothing for has no name, and the page's shared client fetches files too", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === VERSIONS ? json([]) : new Response('x')))
  expect((await pageCalls.download('/api/file/plan')).name).toBeNull()
})

test("the page client names every installed app at the version of the page's first call, once, on every kind of call", async () => {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS ? json(['shelves@2.0.0', 'orders@1.4.0']) : json({ ok: true }))
  vi.stubGlobal('fetch', fetch)
  const calls = pageClient()
  await calls.get('/api/tags/shelves.bin/BIN-1')
  await calls.post('/api/tags', { table: 'shelves.bin', row_id: 'BIN-1', tag: 'cold' })
  await calls.patch('/api/board/shelves.bin', { moved: 'BIN-1' })
  await calls.put('/api/board/shelves.bin', { lanes: [] })
  await calls.delete('/api/tags/shelves.bin/BIN-1/cold')
  await calls.upload({ file: new Blob(['x']), name: 'x.txt', table: 'shelves.bin', row: 'BIN-1' })
  expect(fetch.mock.calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`)).toEqual([
    `GET ${VERSIONS}`, 'GET /api/tags/shelves.bin/BIN-1', 'POST /api/tags', 'PATCH /api/board/shelves.bin', 'PUT /api/board/shelves.bin',
    'DELETE /api/tags/shelves.bin/BIN-1/cold', 'POST /api/upload_file',
  ])
  for (const [, init] of fetch.mock.calls.slice(1)) {
    expect(init?.headers).toMatchObject({ 'X-Featherbase-App-Version': 'shelves@2.0.0, orders@1.4.0' })
    expect(init?.credentials).toBe('same-origin')
  }
  // a file goes as a form, with the browser's own content type, attached to its row and private
  const upload = fetch.mock.calls.at(-1)![1]!
  expect(upload.headers).not.toHaveProperty('Content-Type')
  const form = upload.body as FormData
  expect([form.get('is_private'), form.get('ref_table'), form.get('ref_name'), (form.get('file') as File).name]).toEqual(['1', 'shelves.bin', 'BIN-1', 'x.txt'])
})

test('an upload is private unless the caller says otherwise in words, through the Admin\'s client too', async () => {
  const forms: FormData[] = []
  const admin = platformCallsOf({
    get: async <T,>() => ({}) as T, post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
    delete: async <T,>() => ({}) as T, upload: async <T,>(form: FormData) => { forms.push(form); return ({}) as T }, download: async () => new Response(''),
  })
  await admin.upload({ file: new Blob(['x']), name: 'plan.pdf' })
  await admin.upload({ file: new Blob(['x']), name: 'poster.png', private: false })
  expect(forms.map((f) => [(f.get('file') as File).name, f.get('is_private')])).toEqual([['plan.pdf', '1'], ['poster.png', '0']])
})

test("the page's own app is sent at the version its code was built for, not the version the instance moved to", async () => {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS ? json(['shelves@2.0.0', 'orders@1.4.0']) : json({}))
  vi.stubGlobal('fetch', fetch)
  await pageClient({ app: 'shelves@1.0.0' }).get('/api/table/shelves.bin')
  expect(fetch.mock.calls[1][1]?.headers).toMatchObject({ 'X-Featherbase-App-Version': 'shelves@1.0.0, orders@1.4.0' })
})

test("the SDK's client tells the kit how the page signs in and which version the page is", async () => {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS ? json(['shelves@2.0.0', 'orders@1.4.0']) : json({}))
  vi.stubGlobal('fetch', fetch)
  localStorage.setItem('fc_token', 'tab-token')
  appClient('shelves', '1.0.0', { storedSignIn: true })
  await pageCalls.get('/api/tags/shelves.bin/BIN-1')
  expect(fetch.mock.calls.at(-1)![1]?.headers).toMatchObject({ Authorization: 'Bearer tab-token', 'X-Featherbase-App-Version': 'shelves@1.0.0, orders@1.4.0' })
})

test("when the versions can't be read the call fails, nothing is sent without them, and the next call asks again", async () => {
  let versionsUp = false
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS
    ? (versionsUp ? json(['shelves@2.0.0']) : json({ error: { message: 'Service unavailable' } }, 503))
    : json({ tags: [] }))
  vi.stubGlobal('fetch', fetch)
  const calls = pageClient()
  await expect(calls.get('/api/tags/shelves.bin/BIN-1')).rejects.toMatchObject({ status: 503 })
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([VERSIONS])
  versionsUp = true
  await calls.get('/api/tags/shelves.bin/BIN-1')
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([VERSIONS, VERSIONS, '/api/tags/shelves.bin/BIN-1'])
  expect(fetch.mock.calls[2][1]?.headers).toMatchObject({ 'X-Featherbase-App-Version': 'shelves@2.0.0' })
})

// #2026: one load of a page asks which app versions run once, whoever on it needs them.

test("a second client on the page takes the versions the page already has, and each still names its own app", async () => {
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS ? json(['shelves@2.0.0', 'orders@1.4.0']) : json({}))
  vi.stubGlobal('fetch', fetch)
  await Promise.all([pageClient({ app: 'shelves@1.0.0' }).get('/api/table/shelves.bin'), pageClient().get('/api/table/orders.order')])
  await pageClient({ app: 'orders@1.0.0' }).get('/api/table/orders.order')
  expect(fetch.mock.calls.filter(([path]) => path === VERSIONS)).toHaveLength(1)
  expect(fetch.mock.calls.filter(([path]) => path !== VERSIONS).map(([, init]) => (init?.headers as Record<string, string>)['X-Featherbase-App-Version']))
    .toEqual(['shelves@1.0.0, orders@1.4.0', 'shelves@2.0.0, orders@1.4.0', 'orders@1.0.0, shelves@2.0.0'])
})

test("the versions another part of the page asked for (the platform's bar, the SDK) are the page client's too", async () => {
  const fetch = vi.fn(async (_path: string, _init?: RequestInit) => json({}))
  vi.stubGlobal('fetch', fetch)
  expect(await appVersionsOfThisPage(async () => ['shelves@2.0.0'])).toEqual(['shelves@2.0.0'])
  await pageClient().get('/api/table/shelves.bin')
  expect(fetch.mock.calls.map(([path, init]) => [path, (init?.headers as Record<string, string>)['X-Featherbase-App-Version']])).toEqual([['/api/table/shelves.bin', 'shelves@2.0.0']])
})

test("an ask that failed is told to its own caller only: whoever was waiting asks in their own way, and that answer is the page's", async () => {
  let fail!: (error: Error) => void
  const first = appVersionsOfThisPage(() => new Promise<string[]>((_, reject) => { fail = reject }))
  const fetch = vi.fn(async (path: string, _init?: RequestInit) => path === VERSIONS ? json(['shelves@2.0.0']) : json({}))
  vi.stubGlobal('fetch', fetch)
  const waiting = pageClient().get('/api/table/shelves.bin')
  fail(new Error('the bar was signed out'))
  await expect(first).rejects.toThrow('the bar was signed out')
  await waiting
  expect(fetch.mock.calls.map(([path]) => path)).toEqual([VERSIONS, '/api/table/shelves.bin'])
  expect(await appVersionsOfThisPage(async () => { throw new Error('not asked') })).toEqual(['shelves@2.0.0'])
})

test("the versions are held for the page's person only: after the person changes in place they are asked again", async () => {
  expect(await appVersionsOfThisPage(async () => ['shelves@2.0.0'])).toEqual(['shelves@2.0.0'])
  forgetPlatformReads()
  expect(await appVersionsOfThisPage(async () => ['shelves@3.0.0'])).toEqual(['shelves@3.0.0'])
})

test("the versions are held in memory only: nothing of them is in the browser's storage for a later load of the page to read", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === VERSIONS ? json(['shelves@2.0.0']) : json({})))
  await pageClient().get('/api/table/shelves.bin')
  expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie])).not.toContain('shelves@')
})

test("a refusal carries the platform's own words, its status, its type and the words for each field", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === VERSIONS ? json([])
    : json({ error: { type: 'ValidationError', message: 'Check the highlighted fields', fields: { quantity: 'Must be at least 1' } } }, 417)))
  const refused = await pageClient().post('/api/save_row', {}).catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(PlatformRefusal)
  expect(refused).toMatchObject({ message: 'Check the highlighted fields', status: 417, type: 'ValidationError', fields: { quantity: 'Must be at least 1' } })
})

/** location.reload, which jsdom can't do, watched. */
function watchReloads() {
  const reload = vi.fn()
  vi.stubGlobal('location', { ...window.location, reload })
  return reload
}

test('the page reloads when View as has ended, as the Admin does, so it never shows two people', async () => {
  const reload = watchReloads()
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === VERSIONS ? json([]) : json({ error: { type: 'ConflictError', message: 'View as has ended. Reload to see your own view' } }, 409)))
  await expect(pageClient().get('/api/tags/shelves.bin/BIN-1')).rejects.toMatchObject({ status: 409 })
  expect(reload).toHaveBeenCalledTimes(1)
})

test('another tab changing the signed-in account reloads the page; another key does not', () => {
  const reload = watchReloads()
  window.dispatchEvent(new StorageEvent('storage', { key: 'theme', oldValue: 'light', newValue: 'dark' }))
  expect(reload).not.toHaveBeenCalled()
  window.dispatchEvent(new StorageEvent('storage', { key: 'fc_token', oldValue: 'meena', newValue: 'priya' }))
  expect(reload).toHaveBeenCalledTimes(1)
})

test("the page client signs in as the page's own client: the tab's stored sign-in only when the page uses it", async () => {
  const fetch = vi.fn(async (_path: string, _init?: RequestInit) => json([]))
  vi.stubGlobal('fetch', fetch)
  localStorage.setItem('fc_token', 'tab-token')
  await pageClient().get('/api/tags/shelves.bin/BIN-1')
  await pageClient({ storedSignIn: true }).get('/api/tags/shelves.bin/BIN-1')
  const signedWith = fetch.mock.calls.filter(([path]) => path !== VERSIONS).map(([, init]) => (init?.headers as Record<string, string>).Authorization)
  expect(signedWith).toEqual([undefined, 'Bearer tab-token'])
})

// ---- reads that stay fresh ----

/** A client whose answers the test sets per path, counting each read. */
function fakeServer(answers: Record<string, unknown>) {
  const reads = vi.fn()
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => { reads(path); return structuredClone(answers[path]) as T },
    post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
    delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { calls, reads, answers }
}

/** A client whose every read waits until the test answers it, in any order. */
function slowServer() {
  const waiting: Array<(answer: unknown) => void> = []
  const calls: PlatformCalls = {
    get: <T,>() => new Promise<T>((resolve) => { waiting.push(resolve as (answer: unknown) => void) }),
    post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
    delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { calls, waiting }
}

const THREAD = '/api/comments/shelves.bin/BIN-1'
const COUNT = '/api/comment_counts'
function Thread({ name = 'thread' }: { name?: string }) {
  const read = usePlatformRead<string[]>(THREAD, { topics: ['comments'] })
  return <p data-testid={name}>{read.data?.join(', ')}</p>
}
function Count({ name = 'count' }: { name?: string }) {
  const read = usePlatformRead<number>(COUNT, { topics: ['comments'] })
  return <p data-testid={name}>{read.data}</p>
}
function Answer({ topics = ['comments'] }: { topics?: string[] }) {
  const changed = usePlatformChange()
  return <button onClick={() => void changed(...topics)}>Answer</button>
}

test('every component showing one read shares one call, across providers of one client, and a change redraws them all', async () => {
  const server = fakeServer({ [THREAD]: ['Is BIN-1 cold?'] })
  // The Admin wraps each moved component in its own provider; they still share one store.
  render(<>
    <PlatformProvider calls={server.calls}><Thread name="form" /></PlatformProvider>
    <PlatformProvider calls={server.calls}><Thread name="side" /></PlatformProvider>
    <PlatformProvider calls={server.calls}><Answer /></PlatformProvider>
  </>)
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent('Is BIN-1 cold?'))
  expect(screen.getByTestId('side')).toHaveTextContent('Is BIN-1 cold?')
  expect(server.reads).toHaveBeenCalledTimes(1)
  server.answers[THREAD] = ['Is BIN-1 cold?', 'Yes, 4°']
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent('Yes, 4°'))
  expect(screen.getByTestId('side')).toHaveTextContent('Yes, 4°')
  expect(server.reads).toHaveBeenCalledTimes(2)
})

test('a change of a topic redraws every read about it: the panel, the page and the count, even through another client', async () => {
  const page = fakeServer({ [THREAD]: ['Is BIN-1 cold?'], [COUNT]: 1 })
  // the platform's bar: its own copy of the kit, through the Admin's client
  const bar = fakeServer({ [COUNT]: 1 })
  render(<>
    <PlatformProvider calls={page.calls}><Thread /><Count name="page-count" /><Answer /></PlatformProvider>
    <PlatformProvider calls={bar.calls}><Count name="bar-count" /></PlatformProvider>
  </>)
  await waitFor(() => expect(screen.getByTestId('bar-count')).toHaveTextContent('1'))
  page.answers[THREAD] = ['Is BIN-1 cold?', 'Yes, 4°']; page.answers[COUNT] = 2; bar.answers[COUNT] = 2
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent('Yes, 4°'))
  await waitFor(() => expect(screen.getByTestId('page-count')).toHaveTextContent('2'))
  await waitFor(() => expect(screen.getByTestId('bar-count')).toHaveTextContent('2'))
})

test('a screen keeping the same data elsewhere hears each change', () => {
  const heard = vi.fn()
  const stop = onPlatformChange(heard)
  const server = fakeServer({})
  render(<PlatformProvider calls={server.calls}><Answer topics={['comments', 'questions']} /></PlatformProvider>)
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
  stop()
  expect(heard).toHaveBeenCalledWith(['comments', 'questions'])
})

test('a read nobody shows when it changes is read again when shown, never left with the old answer', async () => {
  const server = fakeServer({ [THREAD]: ['Is BIN-1 cold?'] })
  const page = (shown: boolean) => <PlatformProvider calls={server.calls}>{shown && <Thread />}<Answer /></PlatformProvider>
  const { rerender } = render(page(true))
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent('Is BIN-1 cold?'))
  rerender(page(false))
  server.answers[THREAD] = ['Is BIN-1 cold?', 'Yes, 4°']
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
  expect(server.reads).toHaveBeenCalledTimes(1)
  rerender(page(true))
  // the last answer shows at once, then the new one
  expect(screen.getByTestId('thread')).toHaveTextContent('Is BIN-1 cold?')
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent('Yes, 4°'))
  expect(server.reads).toHaveBeenCalledTimes(2)
})

test("the window regaining focus reads again, once for the page, so another person's change shows", async () => {
  const server = fakeServer({ [THREAD]: ['Is BIN-1 cold?'] })
  render(<PlatformProvider calls={server.calls}><Thread name="form" /><Thread name="side" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent('Is BIN-1 cold?'))
  server.answers[THREAD] = []
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent(/^$/))
  expect(screen.getByTestId('side')).toHaveTextContent(/^$/)
  expect(server.reads).toHaveBeenCalledTimes(2)
})

test("when the person changes, every answer held is dropped and what is shown is read again as the new one", async () => {
  const server = fakeServer({ [THREAD]: ["Meena's note"] })
  render(<PlatformProvider calls={server.calls}><Thread /></PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent("Meena's note"))
  server.answers[THREAD] = ["Priya's note"]
  act(() => forgetPlatformReads())
  expect(screen.getByTestId('thread')).not.toHaveTextContent("Meena's note")
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent("Priya's note"))
})

test("on a package's page, the SDK changing how the page signs in drops what was read by the cookie", async () => {
  localStorage.setItem('fc_token', 'priya-token')
  vi.stubGlobal('fetch', vi.fn(async (path: string, init?: RequestInit) => {
    if (path === VERSIONS) return json([])
    const signedIn = (init?.headers as Record<string, string>).Authorization
    return json(signedIn ? ["Priya's note"] : ["Meena's note"])
  }))
  // no provider: the kit's own page client, by the cookie until the SDK says otherwise
  render(<Thread />)
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent("Meena's note"))
  act(() => signPageCallsAs({ storedSignIn: true }))
  expect(screen.getByTestId('thread')).not.toHaveTextContent("Meena's note")
  await waitFor(() => expect(screen.getByTestId('thread')).toHaveTextContent("Priya's note"))
})

test('an answer sent before a change and arriving after it is never drawn over the newer one', async () => {
  const server = slowServer()
  const page = () => <PlatformProvider calls={server.calls}><Thread /><Answer /></PlatformProvider>
  const { rerender } = render(page())
  await waitFor(() => expect(server.waiting).toHaveLength(1))
  fireEvent.click(screen.getByRole('button', { name: 'Answer' }))
  await waitFor(() => expect(server.waiting).toHaveLength(2))
  await act(async () => { server.waiting[1](['Is BIN-1 cold?', 'Yes, 4°']) })
  await act(async () => { server.waiting[0](['Is BIN-1 cold?']) })
  rerender(page()) // whatever draws next draws what the read holds
  expect(screen.getByTestId('thread')).toHaveTextContent('Yes, 4°')
})

test('a change is answered only when the newest answer is drawn, though another change overtook its read', async () => {
  const server = slowServer()
  const answered: string[] = []
  function Two() {
    const changed = usePlatformChange()
    return <>{['first', 'second'].map((name) => <button key={name} onClick={() => void changed('comments').then(() => answered.push(name))}>{name}</button>)}</>
  }
  render(<PlatformProvider calls={server.calls}><Thread /><Two /></PlatformProvider>)
  await act(async () => { server.waiting[0](['Is BIN-1 cold?']) })
  fireEvent.click(screen.getByRole('button', { name: 'first' }))
  fireEvent.click(screen.getByRole('button', { name: 'second' }))
  await act(async () => { server.waiting[1](['Is BIN-1 cold?']) })
  expect(answered).toEqual([])
  await act(async () => { server.waiting[2](['Is BIN-1 cold?', 'Yes, 4°']) })
  expect(answered.sort()).toEqual(['first', 'second'])
})

test("a read still on its way when the person changes is never drawn: only the new person's answer is", async () => {
  const server = slowServer()
  const page = () => <PlatformProvider calls={server.calls}><Thread /></PlatformProvider>
  const { rerender } = render(page())
  await waitFor(() => expect(server.waiting).toHaveLength(1))
  act(() => forgetPlatformReads())
  await waitFor(() => expect(server.waiting).toHaveLength(2))
  await act(async () => { server.waiting[1](["Priya's note"]) })
  await act(async () => { server.waiting[0](["Meena's note"]) })
  rerender(page())
  expect(screen.getByTestId('thread')).toHaveTextContent("Priya's note")
})

// #1672: a bulk edit or an undo publishes one event per row, so a page watching the list must not read once per event.
test('a burst of changes heard by a live read gives two reads in all, and the last answer is drawn', async () => {
  const server = slowServer()
  const heard: Array<(event: { channel: string; event: string }) => void> = []
  const calls: PlatformCalls = { ...server.calls, listen: (_channels, handler) => { heard.push(handler); return () => {} } }
  function Bins() {
    const read = usePlatformRead<string[]>('/api/bins', { live: { table: 'shelves.bin' } })
    return <p data-testid="bins">{read.data?.join(', ')}</p>
  }
  render(<PlatformProvider calls={calls}><Bins /></PlatformProvider>)
  await act(async () => { server.waiting[0](['BIN-1']) })
  act(() => { heard[0]({ channel: 'list:shelves.bin', event: 'updated' }) })
  expect(server.waiting).toHaveLength(2)
  act(() => { for (let i = 0; i < 200; i++) heard[0]({ channel: 'list:shelves.bin', event: 'updated' }) })
  expect(server.waiting).toHaveLength(2)
  await act(async () => { server.waiting[1](['BIN-1', 'BIN-2']) })
  await waitFor(() => expect(server.waiting).toHaveLength(3))
  await act(async () => { server.waiting[2](['BIN-1', 'BIN-2', 'BIN-3']) })
  expect(screen.getByTestId('bins')).toHaveTextContent('BIN-1, BIN-2, BIN-3')
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(server.waiting).toHaveLength(3)
})

test('versions that are not a list stop the call, a refusal with no words says its number, and an empty answer is a failure', async () => {
  const answers: Record<string, Response> = { [VERSIONS]: json({ apps: [] }) }
  vi.stubGlobal('fetch', vi.fn(async (path: string) => answers[path].clone()))
  await expect(pageClient().get('/api/tags/shelves.bin/BIN-1')).rejects.toThrow('The platform did not say which app versions it runs')
  answers[VERSIONS] = json([])
  // A proxy's own page, and a call that is answered with nothing.
  answers['/api/tags/shelves.bin/BIN-1'] = new Response('<h1>Bad gateway</h1>', { status: 502 })
  answers['/api/tags/shelves.bin/BIN-2'] = new Response('', { status: 200 })
  await expect(pageClient().get('/api/tags/shelves.bin/BIN-1')).rejects.toMatchObject({ status: 502, message: 'Request failed (502)' })
  await expect(pageClient().get('/api/tags/shelves.bin/BIN-2')).rejects.toMatchObject({ status: 200, message: "The server's answer did not arrive whole. Check, then try again." })
})

test('titles asked for a file fail together when the platform refuses them', async () => {
  const post = vi.fn(async () => { throw new PlatformRefusal('Internal server error', 500, 'ServerError') })
  const refs = [{ table: 'shelves.bin', row_id: 'BIN-1' }, { table: 'shelves.bin', row_id: 'BIN-2' }]
  await expect(readRowTitles({ post } as unknown as PlatformCalls, refs)).rejects.toThrow('Internal server error')
  expect(post).toHaveBeenCalledExactlyOnceWith('/api/row_titles', { rows: refs })
})
