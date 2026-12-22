// #1653: the UI kit's components in the Admin. They read through the Admin's own client with no provider (lib/api.ts
// names it for the kit), and what they hold is dropped when someone signs in or out. Made-up paths and words.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { usePlatform, usePlatformRead, type PlatformFile } from '@featherbase/ui-kit'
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

function Download({ got }: { got: (file: PlatformFile | Error) => void }) {
  const calls = usePlatform()
  return <button onClick={() => { calls.download('/api/print/shelves.bin/BIN-1').then(got, got) }}>PDF</button>
}

test("a kit component in the Admin fetches a file through the Admin's client: its sign-in, versions and the file's name", async () => {
  const calls = vi.fn(async (path: string, _init?: RequestInit) => path === '/api/runtime_app_versions' ? json(['shelves@2.0.0'])
    : new Response('%PDF-1.7', { headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="BIN-1.pdf"' } }))
  vi.stubGlobal('fetch', calls)
  setSession('meena-token', { row_id: 'meena', full_name: 'Meena' } as Parameters<typeof setSession>[1])
  const got = vi.fn()
  render(<Download got={got} />)
  fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
  await waitFor(() => expect(got).toHaveBeenCalled())
  const file = got.mock.calls[0][0] as PlatformFile
  expect([file.name, await file.blob.text()]).toEqual(['BIN-1.pdf', '%PDF-1.7'])
  const headers = new Headers(calls.mock.calls.at(-1)![1]?.headers)
  expect([headers.get('authorization'), headers.get('x-featherbase-app-version')]).toEqual(['Bearer meena-token', 'shelves@2.0.0'])
})

test("a file the Admin's client is refused rejects with the platform's words and status", async () => {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => path === '/api/runtime_app_versions' ? json([])
    : new Response(JSON.stringify({ error: { message: 'Not permitted to read shelves.bin', type: 'PermissionError' } }), { status: 403 })))
  setSession('meena-token', { row_id: 'meena', full_name: 'Meena' } as Parameters<typeof setSession>[1])
  const got = vi.fn()
  render(<Download got={got} />)
  fireEvent.click(screen.getByRole('button', { name: 'PDF' }))
  await waitFor(() => expect(got).toHaveBeenCalled())
  expect(got.mock.calls[0][0]).toMatchObject({ status: 403, message: 'Not permitted to read shelves.bin' })
})
