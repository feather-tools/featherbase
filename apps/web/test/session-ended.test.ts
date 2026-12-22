// An expired session is refused on every request the page has out, and those the kit asks again without it: the
// sign-in page says the session has ended whichever is answered last (#1665). A visitor who never had one is not told so.
import { afterEach, expect, test, vi } from 'vitest'
import { api, clearSession, setSession } from '../src/lib/api'

const real = window.location
const gone: string[] = []
function away() {
  gone.length = 0
  Object.defineProperty(window, 'location', { configurable: true, value: {
    pathname: '/featherbase/admin/table/item', search: '', hash: '', reload() {}, set href(to: string) { gone.push(to) },
  } })
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ error: { type: 'AuthenticationError', message: 'Sign in' } }), { status: 401 }))
}
afterEach(() => {
  vi.unstubAllGlobals()
  Object.defineProperty(window, 'location', { configurable: true, value: real })
  clearSession()
})

test('every request refused after the session ended still says so', async () => {
  setSession('expired', { row_id: 'asha' } as never)
  away()
  await expect(api.get('/api/whoami')).rejects.toMatchObject({ status: 401 })
  await expect(api.get('/api/whoami')).rejects.toMatchObject({ status: 401 })
  expect(gone.length).toBeGreaterThanOrEqual(2)
  expect(gone.every((to) => to.endsWith('&ended=1'))).toBe(true)
  setSession('new', { row_id: 'asha' } as never)
  clearSession()
  gone.length = 0
  await expect(api.get('/api/whoami')).rejects.toMatchObject({ status: 401 })
  expect(gone[0]).not.toContain('ended=1')
})
