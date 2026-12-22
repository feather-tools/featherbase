// #1653: the UI kit's components in the Admin. They read through the Admin's own client with no provider (lib/api.ts
// names it for the kit), and what they hold is dropped when someone signs in or out. Made-up paths and words.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { usePlatformRead } from '@featherbase/ui-kit'
import { clearSession, setSession } from '../src/lib/api'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); clearSession() })

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })

function Note() {
  const read = usePlatformRead<string[]>('/api/notes/shelves.bin/BIN-1')
  return <p data-testid="note">{read.data?.join(', ')}</p>
}

/** The server, answering as whoever the call signs in as. */
function server() {
  const calls = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/runtime_app_versions') return json(['shelves@2.0.0'])
    const who = new Headers(init?.headers).get('authorization')
    return json([who === 'Bearer priya-token' ? "Priya's note" : who === 'Bearer meena-token' ? "Meena's note" : 'nobody'])
  })
  vi.stubGlobal('fetch', calls)
  return calls
}

test("a kit component in the Admin, with no provider, reads through the Admin's client: its sign-in and versions", async () => {
  const calls = server()
  setSession('meena-token', { row_id: 'meena', full_name: 'Meena' } as Parameters<typeof setSession>[1])
  render(<Note />)
  await waitFor(() => expect(screen.getByTestId('note')).toHaveTextContent("Meena's note"))
  const read = calls.mock.calls.find(([path]) => path === '/api/notes/shelves.bin/BIN-1')!
  expect(new Headers(read[1]?.headers).get('x-featherbase-app-version')).toBe('shelves@2.0.0')
})

test('signing in as someone else drops what the last person read, and reads it again as the new one', async () => {
  server()
  setSession('meena-token', { row_id: 'meena', full_name: 'Meena' } as Parameters<typeof setSession>[1])
  render(<Note />)
  await waitFor(() => expect(screen.getByTestId('note')).toHaveTextContent("Meena's note"))
  act(() => setSession('priya-token', { row_id: 'priya', full_name: 'Priya' } as Parameters<typeof setSession>[1]))
  expect(screen.getByTestId('note')).not.toHaveTextContent("Meena's note")
  await waitFor(() => expect(screen.getByTestId('note')).toHaveTextContent("Priya's note"))
})

test('signing out drops what the person read', async () => {
  server()
  setSession('meena-token', { row_id: 'meena', full_name: 'Meena' } as Parameters<typeof setSession>[1])
  render(<Note />)
  await waitFor(() => expect(screen.getByTestId('note')).toHaveTextContent("Meena's note"))
  act(() => clearSession())
  expect(screen.getByTestId('note')).not.toHaveTextContent("Meena's note")
})
