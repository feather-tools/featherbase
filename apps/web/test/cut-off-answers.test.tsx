// #1791: a page left while an answer was arriving took the cut-off answer as an empty, good one. The tab remembered it, and
// the next page of the Admin opened on "Something went wrong!".
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { appClient } from '@featherbase/sdk'
import { PlatformRefusal, pageClient } from '@featherbase/ui-kit'
import { standingError } from '../../../packages/ui-kit/src/platform-reads'
import { ApiError, api, askAgain, setSession } from '../src/lib/api'
import { warmFrame } from '../src/lib/frame-memory'

const WORDS = "The server's answer did not arrive whole. Check, then try again."
const HOME = { pages: [{ name: 'Home' }] }
/** An answer whose body stops partway, as it does when the person leaves the page. */
const cutOff = () => new Response(new ReadableStream({
  start(body) { body.enqueue(new TextEncoder().encode('{"pages":[')); body.error(new TypeError('network error')) },
}), { status: 200 })

beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
afterEach(() => vi.unstubAllGlobals())

test('a cut-off answer is not remembered: the next page starts from the last whole one', async () => {
  setSession('t', { row_id: 'asha', email: null, full_name: null })
  const homePages = { queryKey: ['home-pages'], queryFn: () => api.get('/api/home_pages'), retry: false }
  const page = () => { const client = new QueryClient(); return { client, leave: warmFrame(client, 'asha') } }
  const answer = vi.fn(async (path: string) => path === '/api/home_pages' ? Response.json(HOME) : Response.json([]))
  vi.stubGlobal('fetch', answer)

  const first = page()
  await first.client.fetchQuery(homePages)
  answer.mockImplementation(async (path: string) => path === '/api/home_pages' ? cutOff() : Response.json([]))
  await expect(first.client.fetchQuery(homePages)).rejects.toMatchObject({ message: "The server's answer did not arrive whole. Check, then try again." })
  first.leave()

  const next = page()
  expect(next.client.getQueryData(['home-pages'])).toEqual(HOME)
  next.leave()
})

test("in an app's page a cut-off answer is a failure too, not nothing", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/x' ? cutOff() : Response.json([])))
  await expect(pageClient().get('/api/x')).rejects.toMatchObject({ message: "The server's answer did not arrive whole. Check, then try again.", status: 200 })
})

test('an answer of null is still an answer', async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => Response.json(path === '/api/x' ? null : [])))
  expect(await api.get('/api/x')).toBeNull()
  expect(await pageClient().get('/api/x')).toBeNull()
})

test('the Admin recovers when the list of app versions was cut off once', async () => {
  setSession('t', { row_id: 'asha', email: null, full_name: null })
  let asked = 0
  vi.stubGlobal('fetch', vi.fn(async (path: string) =>
    path === '/api/runtime_app_versions' ? (asked++ === 0 ? cutOff() : Response.json([])) : Response.json(HOME)))
  await expect(api.get('/api/home_pages')).rejects.toMatchObject({ message: WORDS })
  expect(await api.get('/api/home_pages')).toEqual(HOME)
})

test('a read that was cut off is asked again, twice at most; a refusal is not', () => {
  const cut = new ApiError(200, 'CutOff', WORDS)
  expect([0, 1, 2].map((failures) => askAgain(failures, cut))).toEqual([true, true, false])
  expect(askAgain(0, new ApiError(500, 'InternalError', 'Down'))).toBe(true)
  expect(askAgain(0, new TypeError('Failed to fetch'))).toBe(true)
  expect(askAgain(0, new ApiError(403, 'PermissionError', 'No'))).toBe(false)
})

test("the apps' own client says so too, for every kind of call", async () => {
  vi.stubGlobal('fetch', vi.fn(async () => cutOff()))
  const app = appClient('shelves', '0.1.0'), bins = app.table('shelves.bin')
  const calls = [app.read('open'), app.act('ship', {}), bins.save({}), bins.rows(['qty']), bins.uploadPrivate(new File(['x'], 'x.txt'))]
  for (const call of calls) await expect(call).rejects.toMatchObject({ message: WORDS, status: 200 })
})

test('what a list already shows stays when a later read of it is cut off', () => {
  const at = (status: number) => new PlatformRefusal(WORDS, status)
  expect(standingError([1], at(200))).toBeUndefined()
  expect(standingError(undefined, at(200))).toMatchObject({ message: WORDS })
  expect(standingError([1], at(403))).toMatchObject({ status: 403 })
})
