// #1672 review: a page whose socket is closed as signed out (4001) does not knock again, so that close is kept for a
// real refusal. A token check that fails for another reason (the database, say) closes as a server error (1011),
// and the page tries again.
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, vi } from 'vitest'
import WebSocket from 'ws'
import { attachRealtime } from '../src/realtime'

vi.mock('../src/auth', async (load) => ({
  ...await load<typeof import('../src/auth')>(),
  resolveToken: async () => { throw new Error('the database is not answering') },
}))

test('a token check that fails for want of the database closes as a server error, not as signed out', async () => {
  const server = createServer()
  attachRealtime(server)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  try {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`, { headers: { cookie: 'sid=whatever' } })
    const code = await new Promise<number>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('socket was not closed')), 5_000)
      socket.on('close', (c) => { clearTimeout(timer); resolve(c) })
    })
    expect(code).toBe(1011)
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
