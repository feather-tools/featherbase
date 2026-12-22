// #1653: how a UI kit component gets the platform's data, on its own: the page client a package's page uses with
// nothing declared, and the reads every component on a page shares. Made-up paths and words.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { PlatformProvider, PlatformRefusal, pageClient, usePlatformRead, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

test("the page client names every installed app at the version of the page's first call, once", async () => {
  const fetch = vi.fn(async (path: string) => path === '/api/runtime_app_versions' ? json(['shelves@2.0.0', 'orders@1.4.0']) : json({ ok: true }))
  vi.stubGlobal('fetch', fetch)
  const calls = pageClient()
  await calls.get('/api/tags/shelves.bin/BIN-1')
  await calls.post('/api/tags', { table: 'shelves.bin', row_id: 'BIN-1', tag: 'cold' })
  await calls.delete('/api/tags/shelves.bin/BIN-1/cold')
  expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/runtime_app_versions', '/api/tags/shelves.bin/BIN-1', '/api/tags', '/api/tags/shelves.bin/BIN-1/cold'])
  for (const [, init] of fetch.mock.calls.slice(1)) {
    expect((init as RequestInit).headers).toMatchObject({ 'X-Featherbase-App-Version': 'shelves@2.0.0, orders@1.4.0' })
    expect((init as RequestInit).credentials).toBe('same-origin')
  }
  expect(fetch.mock.calls.map(([, init]) => (init as RequestInit | undefined)?.method)).toEqual([undefined, 'GET', 'POST', 'DELETE'])
})

test("a refusal carries the platform's own words and its status", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/runtime_app_versions' ? json([]) : json({ error: { message: 'App shelves was upgraded. Reload its current client' } }, 409)))
  const refused = await pageClient().get('/api/tags/shelves.bin/BIN-1').catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(PlatformRefusal)
  expect(refused).toMatchObject({ message: 'App shelves was upgraded. Reload its current client', status: 409 })
})

/** A client whose tags answer from a list the test changes, counting each read. */
function fakeTags() {
  let tags = ['cold']
  const reads = vi.fn()
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => { reads(path); return { tags: [...tags] } as T },
    post: async <T,>() => ({}) as T,
    delete: async <T,>() => ({}) as T,
  }
  return { calls, reads, set: (next: string[]) => { tags = next } }
}

function Shown({ name, path }: { name: string; path: string }) {
  const read = usePlatformRead<{ tags: string[] }>(path)
  return <p data-testid={name}>{read.loading && !read.data ? '…' : read.data?.tags.join(', ')}</p>
}
function Refresher({ path }: { path: string }) {
  const read = usePlatformRead<{ tags: string[] }>(path)
  return <button onClick={() => void read.refresh()}>Refresh</button>
}

test('every component showing one read shares one call, and a refresh after a write redraws them all', async () => {
  const tags = fakeTags()
  render(<PlatformProvider calls={tags.calls}>
    <Shown name="form" path="/api/tags/shelves.bin/BIN-1" />
    <Shown name="side" path="/api/tags/shelves.bin/BIN-1" />
    <Refresher path="/api/tags/shelves.bin/BIN-1" />
  </PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent('cold'))
  expect(screen.getByTestId('side')).toHaveTextContent('cold')
  expect(tags.reads).toHaveBeenCalledTimes(1)
  tags.set(['cold', 'fragile'])
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent('cold, fragile'))
  expect(screen.getByTestId('side')).toHaveTextContent('cold, fragile')
  expect(tags.reads).toHaveBeenCalledTimes(2)
})

test("the window regaining focus reads again, once for the page, so another person's change shows", async () => {
  const tags = fakeTags()
  render(<PlatformProvider calls={tags.calls}>
    <Shown name="form" path="/api/tags/shelves.bin/BIN-1" />
    <Shown name="side" path="/api/tags/shelves.bin/BIN-1" />
  </PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent('cold'))
  tags.set([])
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  await waitFor(() => expect(screen.getByTestId('form')).toHaveTextContent(/^$/))
  expect(screen.getByTestId('side')).toHaveTextContent(/^$/)
  expect(tags.reads).toHaveBeenCalledTimes(2)
})
