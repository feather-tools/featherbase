// #1759: the Admin's import when the connection drops part-way. What it says and what it remembers are the kit's
// (TableImport's own test is table-import.test.tsx); this is the wizard's use of them. The checks are the real server's;
// the import itself is answered here, so 500 rows need not be saved to lose the 501st.
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, vi } from 'vitest'
import { test, expect, renderApp } from './pg-test'
import { clearSession } from '../src/lib/import-session'
import { forgetPerson } from '@featherbase/ui-kit/tab-memory'
import { makeTable } from 'server/test/fixtures'

beforeEach(() => clearSession())
afterEach(() => vi.unstubAllGlobals())

async function upload(name: string, headers: string, rows: string[]) {
  const bytes = new TextEncoder().encode([headers, ...rows].join('\n')).buffer
  const file = new File([bytes], name, { type: 'text/csv' })
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes })
  fireEvent.change(await screen.findByTestId('iw-file-input'), { target: { files: [file] } })
  await waitFor(() => expect(screen.getByTestId('iw-file-name')).toHaveTextContent(name))
}

/** Answers each real import with `answer(part)`; everything else goes to the server. */
function answerImports(answer: (part: number, rows: number) => Response) {
  const server = globalThis.fetch
  const sent = vi.fn(answer)
  let part = 0
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = /:import$/.test(String(input)) && typeof init?.body === 'string' ? JSON.parse(init.body) as { rows: unknown[]; analyze_keys?: boolean; dry_run?: boolean } : null
    return body && !body.analyze_keys && !body.dry_run ? sent(++part, body.rows.length) : server(input, init)
  })
  return sent
}
/** Presses Import once the run before it is over. */
async function press(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => expect(screen.getByTestId('iw-import')).toBeEnabled())
  await user.click(screen.getByTestId('iw-import'))
}
const landed = (inserted: number) => Response.json({ inserted, failed: [], run_id: 'r' })

test('a connection lost part-way says how many rows were sent, and the next press asks before adding them again', async ({ admin }) => {
  await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  await renderApp('/featherbase/admin/import?table=Iws%20Zone', admin)
  const rows = Array.from({ length: 700 }, (_, i) => `Z${i},${i}`)
  const sent = answerImports((part, n) => { if (part === 2) throw new TypeError('Failed to fetch'); return landed(n) })
  await upload('zones-cut.csv', 'zone,pop', rows)
  const user = userEvent.setup()
  await press(user)
  expect(await screen.findByText(/The first 500 of 700 rows were already sent, and the next ones may have been/)).toBeInTheDocument()
  // 500 rows may be in, so nothing here says that none are.
  expect(await screen.findByTestId('iw-done')).toHaveTextContent('1 failed: Iws Zone.')
  expect(screen.queryByText(/Imported 0/)).toBeNull()

  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('Appending adds 700 more rows')
  expect(screen.queryByText(/Import choices changed while checking/)).toBeNull()
  expect(sent).toHaveBeenCalledTimes(2)

  // Nor is it forgotten when the same file is picked again.
  await upload('zones-cut.csv', 'zone,pop', rows)
  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('Appending adds 700 more rows')
  expect(sent).toHaveBeenCalledTimes(2)
}, 60_000)

test('a lost connection is remembered when the person leaves the import and comes back to it', async ({ admin }) => {
  await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  const first = await renderApp('/featherbase/admin/import?table=Iws%20Zone', admin)
  const sent = answerImports(() => { throw new TypeError('Failed to fetch') })
  await upload('zones-left.csv', 'zone,pop', ['Z1,1', 'Z2,2'])
  const user = userEvent.setup()
  await press(user)
  expect(await screen.findByText(/Some rows may have been imported/)).toBeInTheDocument()
  first.unmount()
  await renderApp('/featherbase/admin/import', admin)
  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('Appending adds 2 more rows')
  expect(sent).toHaveBeenCalledTimes(1)
}, 60_000)

test('an import cut short by leaving the page while rows were on their way is asked about too', async ({ admin }) => {
  await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  const first = await renderApp('/featherbase/admin/import?table=Iws%20Zone', admin)
  const sent = answerImports((() => new Promise(() => {})) as never)
  await upload('zones-reload.csv', 'zone,pop', ['Z1,1', 'Z2,2'])
  const user = userEvent.setup()
  await press(user)
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1))
  first.unmount()
  clearSession()
  await renderApp('/featherbase/admin/import?table=Iws%20Zone', admin)
  await upload('zones-reload.csv', 'zone,pop', ['Z1,1', 'Z2,2'])
  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('An import of this file did not finish, so some or all of its rows may be there already.')
  expect(sent).toHaveBeenCalledTimes(1)
}, 60_000)

/** Rows of a batch that are really saved. The page counts what it sent, so the rest make no difference to it. The server
 *  runs in this same thread, and a find*() that searches a large screen for text over and over leaves it little time:
 *  saving all 500 then took 10 s on a busy machine, as long as such a wait lasts. */
const SAVED = 30
/** The real server saves each batch, up to the one `cut` answers itself. */
function cutAt(batch: number, cut: (saved: () => Promise<Response>) => Promise<Response>) {
  const server = globalThis.fetch
  let part = 0
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const body = /:import$/.test(String(input)) && typeof init?.body === 'string' ? JSON.parse(init.body) as { rows: unknown[]; analyze_keys?: boolean; dry_run?: boolean } : null
    if (!body || body.analyze_keys || body.dry_run) return server(input, init)
    const save = () => server(input, { ...init, body: JSON.stringify({ ...body, rows: body.rows.slice(0, SAVED) }) })
    return ++part === batch ? cut(save) : save()
  })
}
/** Signed out and in again, on a page opened anew: this browser remembers nothing of the import. */
async function comeBack(admin: Parameters<typeof renderApp>[1], open: { unmount: () => void }, address: string) {
  open.unmount()
  clearSession()
  forgetPerson()
  sessionStorage.clear()
  return renderApp(address, admin)
}
const ZONES = '/featherbase/admin/import?table=Iws%20Zone'
const many = Array.from({ length: 700 }, (_, i) => `Z${i},${i}`)
const zonesHeld = async (admin: { get<T>(path: string): Promise<T> }) => (await admin.get<{ count: number }>('/api/table/Iws%20Zone:count')).count

test('the session ends part-way: after signing in again, the same file is asked about', async ({ admin }) => {
  await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  const first = await renderApp(ZONES, admin)
  cutAt(2, async () => Response.json({ error: { type: 'PermissionError', message: 'No longer allowed' } }, { status: 403 }))
  const user = userEvent.setup()
  await upload('zones-signed-out.csv', 'zone,pop', many)
  await press(user)
  await screen.findByText(/The first 500 of 700 rows were already sent/)
  await comeBack(admin, first, ZONES)
  await upload('zones-signed-out.csv', 'zone,pop', many)
  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent(/You imported zones-signed-out\.csv into Iws Zone on .*, and it added 30 rows\. Appending adds 700 more rows/)
  expect(await zonesHeld(admin)).toBe(SAVED)
}, 60_000)

test('a batch the server saved, whose answer was cut off half-way, is asked about', async ({ admin }) => {
  await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  await renderApp(ZONES, admin)
  cutAt(1, async (saved) => { await saved(); return new Response('{"inserted": 2, "fai', { status: 200, headers: { 'content-type': 'application/json' } }) })
  const user = userEvent.setup()
  // One of them is refused, so not every row is there.
  await upload('zones-half.csv', 'zone,pop', ['Z1,1', 'Z2,2', 'Z3,many'])
  await press(user)
  expect(await screen.findByText(/Some rows may have been imported/)).toBeInTheDocument()
  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent(/and it added 2 rows/)
  expect(await zonesHeld(admin)).toBe(2)
}, 60_000)

test('an import that made its Table and stopped part-way is asked about when its file is picked again', async ({ admin }) => {
  const NEW = '/featherbase/admin/import'
  const first = await renderApp(NEW, admin)
  cutAt(2, async () => { throw new TypeError('Failed to fetch') })
  const user = userEvent.setup()
  await upload('Iws Zone.csv', 'zone,pop', many)
  await press(user)
  await waitFor(async () => expect(await zonesHeld(admin)).toBe(SAVED))
  await screen.findByTestId('iw-done')
  await comeBack(admin, first, ZONES)
  await upload('Iws Zone.csv', 'zone,pop', many)
  await press(user)
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent(/and it added 30 rows/)
  expect(await zonesHeld(admin)).toBe(SAVED)
}, 60_000)

test('a file imported but for its refused rows is asked about, as it was and once corrected', async ({ admin }) => {
  await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  const zones = (first: string) => Array.from({ length: 30 }, (_, i) => `Z${i},${i < 3 ? first : i}`)
  const user = userEvent.setup()
  let open = await renderApp(ZONES, admin)
  await upload('zones-bad.csv', 'zone,pop', zones('many'))
  await press(user)
  expect(await screen.findByTestId('iw-result-0')).toHaveTextContent(/27/)
  for (const rows of [zones('many'), zones('9')]) {
    open = await comeBack(admin, open, ZONES)
    await upload('zones-bad.csv', 'zone,pop', rows)
    await press(user)
    expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent(/You imported zones-bad\.csv .*, and it added 27 rows/)
  }
  expect(await zonesHeld(admin)).toBe(27)
}, 60_000)

test('rows that are there twice already are warned about like rows that are there once', async ({ admin }) => {
  const { url } = await makeTable(admin, { name: 'Iws Zone', columns: ['zone', 'pop:Int'] })
  for (let i = 0; i < 2; i++) await admin.post(`${url}:import`, { rows: [{ zone: 'A', pop: 1 }, { zone: 'B', pop: 2 }] })
  await renderApp('/featherbase/admin/import?table=Iws%20Zone', admin)
  const sent = answerImports((_part, n) => landed(n))
  await upload('zones-third.csv', 'zone,pop', ['A,1', 'B,2'])
  await press(userEvent.setup())
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('Appending adds 2 more rows')
  expect(sent).not.toHaveBeenCalled()
}, 60_000)
