// #1213: the page someone new is asked on. The waiting sign-in lives in a cookie no script reads, and jsdom's fetch carries
// none, so the server's answers are given here; what they do is the server's own test (first-sign-in-asks.test.ts).
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { routeTree } from '../src/router'
import { clearSession } from '../src/lib/api'
import { onScreen } from './pg-test'

afterEach(() => { vi.restoreAllMocks(); clearSession() })

const ONE = [{ key: 'stylehr', label: 'StyleHR' }]
const SIGNED_IN = [200, { token: 't', user: { row_id: 'Administrator', full_name: 'Administrator' }, landing: '/featherbase/account/sign-in-methods' }] as const
const refusal = (type: string, message: string) => [401, { error: { type, message } }] as const
function open(answers: Record<string, readonly [number, object]>) {
  const sent: [string, unknown][] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname
    if (init?.method === 'POST' && path.startsWith('/api/first_sign_in')) sent.push([path.split('/').at(-1)!, JSON.parse(String(init.body))])
    const [status, body] = answers[path] ?? [200, {}]
    return Response.json(body, { status })
  })
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/featherbase/first-sign-in'] }) })
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router as never} /></QueryClientProvider>)
  return { router, sent }
}
const waiting = (services = ONE) => [200, { email: 'meena@example.com', services }] as const

test('it asks, by the staff service\'s name; the ID and password go to it, a refusal is said, and a yes signs in', async () => {
  const answers: Record<string, readonly [number, object]> = { '/api/first_sign_in': waiting(), '/api/first_sign_in/staff': refusal('AuthenticationError', 'Invalid login credentials') }
  const { router, sent } = open(answers)
  await onScreen().assertText('Do you have a StyleHR ID?').assertText('meena@example.com')
  await onScreen().clickButton('Sign In and Connect').assertText('Enter your StyleHR ID and password.')
  expect(sent).toEqual([])
  // A refusal keeps them here: sent to the sign-in page, they would lose the question. jsdom says so when a page is left.
  const left = vi.spyOn(console, 'error').mockImplementation(() => {})
  await onScreen().fillIn('StyleHR ID', ' TT-1001 ').fillIn('Password', 'pw').clickButton('Sign In and Connect').assertText('Invalid login credentials')
  expect(left.mock.calls.flat().map(String).filter((words) => words.includes('navigation'))).toEqual([])
  answers['/api/first_sign_in/staff'] = SIGNED_IN
  await onScreen().clickButton('Sign In and Connect')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/featherbase/account/sign-in-methods'))
  expect(sent.at(-1)).toEqual(['staff', { usr: 'TT-1001', pwd: 'pw', method: 'stylehr' }])
})

test('without an ID they go on as new; with two services they choose which', async () => {
  const { router, sent } = open({ '/api/first_sign_in': waiting([...ONE, { key: 'two', label: 'HR Two' }]), '/api/first_sign_in/not_staff': SIGNED_IN })
  await onScreen().selectOption('Staff list', 'HR Two').assertText('Do you have a HR Two ID?').clickButton('I Don’t Have a HR Two ID')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/featherbase/account/sign-in-methods'))
  expect(sent).toEqual([['not_staff', {}]])
})

test('once it has waited too long, it says so and leads back to sign in', async () => {
  open({ '/api/first_sign_in': refusal('AuthenticationError', 'over') })
  await onScreen().assertText('This sign-in took too long. Please sign in again.').assertText('Back to Sign In')
})
