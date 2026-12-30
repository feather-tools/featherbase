// #1213: the page someone new is asked on. The waiting sign-in lives in a cookie no script reads, and jsdom's fetch carries
// none, so the server's answers are given here; what they do is the server's own test (first-sign-in-asks.test.ts).
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router'
import { afterEach, expect, test, vi } from 'vitest'
import { routeTree } from '../src/router'
import { clearSession } from '../src/lib/api'
import { onScreen } from './pg-test'

afterEach(() => { vi.restoreAllMocks(); clearSession() })

const ONE = [{ key: 'stylehr', label: 'StyleHR' }]
const SIGNED_IN = [200, { token: 't', user: { row_id: 'Administrator', full_name: 'Administrator' }, landing: '/featherbase/account/sign-in-methods' }] as const
const DETAILS = [200, { correctable: true, details: [{ name: 'full_name', label: 'Name', value: 'Meena Das', correctable: true }, { name: 'code', label: 'Code', value: 'TT-1001', correctable: false },
  { name: 'role', label: 'Job', value: 'Store Manager', correctable: true }, { name: 'place', label: 'Place', value: 'Lakeside', correctable: true }] }] as const
const refusal = (type: string, message: string) => [401, { error: { type, message } }] as const
function open(answers: Record<string, readonly [number, object]>) {
  const sent: [string, unknown][] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname
    if (init?.method === 'POST' && /^\/api\/(first_sign_in|my_details)/.test(path)) sent.push([path.split('/').at(-1)!, JSON.parse(String(init.body))])
    const [status, body] = answers[path] ?? [200, {}]
    return Response.json(body, { status })
  })
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/featherbase/first-sign-in'] }) })
  render(<QueryClientProvider client={new QueryClient()}><RouterProvider router={router as never} /></QueryClientProvider>)
  return { router, sent }
}
const waiting = (services = ONE) => [200, { email: 'meena@example.com', services }] as const

test('it asks, by the staff service\'s name; the ID and password go to it, a refusal is said, and a yes signs in', async () => {
  const answers: Record<string, readonly [number, object]> = { '/api/first_sign_in': waiting(), '/api/my_details': DETAILS, '/api/first_sign_in/staff': refusal('AuthenticationError', 'Invalid login credentials') }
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
  await onScreen().assertText('Is This You, and Is It Right?').assertText('Store Manager').clickButton('Yes, It Is Right')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/featherbase/account/sign-in-methods'))
  expect(sent.at(-1)).toEqual(['staff', { usr: 'TT-1001', pwd: 'pw', method: 'stylehr' }])
})

test('without an ID they say who they are, with a company somebody wrote and people found by name, and go on as new', async () => {
  const { router, sent } = open({ '/api/first_sign_in': waiting([...ONE, { key: 'two', label: 'HR Two' }]), '/api/first_sign_in/not_staff': SIGNED_IN,
    '/api/first_sign_in/companies': [200, { companies: ['Outside Example'] }],
    '/api/first_sign_in/people': [200, { people: [{ id: 'p1', name: 'Ravi Nair', does: 'Store Manager at Lakeside' }, { id: 'p2', name: 'Ravindra K', does: '' }] }] })
  await onScreen().selectOption('Staff list', 'HR Two').assertText('Do you have a HR Two ID?').clickButton('I Don’t Have a HR Two ID').assertText('Tell Us Who You Are')
  await onScreen().clickButton('Send and Continue').assertText('Say what you do.')
  expect(sent).toEqual([])
  await onScreen().fillIn('What you do', ' Data engineer ').fillIn('Your company', 'out')
  await userEvent.click(await screen.findByRole('option', { name: 'Outside Example' }))
  await onScreen().fillIn('Store or office you work with', 'Lakeside').fillIn('People who should know about your account', 'rav')
  for (const name of [/Ravi Nair/, /Ravindra K/]) await userEvent.click(await screen.findByRole('option', { name }))
  // Picked twice is not picked: the chip lets go of one again.
  await userEvent.click(within(screen.getByTestId('told')).getByRole('button', { name: 'Ravindra K' }))
  await onScreen().clickButton('Send and Continue')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/featherbase/account/sign-in-methods'))
  expect(sent).toEqual([['not_staff', { they_are: 'Consultant', what_they_do: 'Data engineer', company: 'Outside Example', place: 'Lakeside', told: ['p1'] }]])
})

test('a new joiner is not asked for a company, and Back returns to the question', async () => {
  const { sent } = open({ '/api/first_sign_in': waiting(), '/api/first_sign_in/not_staff': refusal('AuthenticationError', 'This sign-in took too long. Please sign in again.') })
  await onScreen().clickButton('I Don’t Have a StyleHR ID').clickButton('Back').assertText('Do you have a StyleHR ID?').clickButton('I Don’t Have a StyleHR ID').clickButton('New Joiner')
  expect(screen.queryByLabelText('Your company')).not.toBeInTheDocument()
  await onScreen().fillIn('What you do', 'Cashier').clickButton('Send and Continue').assertText('This sign-in took too long. Please sign in again.')
  expect(sent).toEqual([['not_staff', { they_are: 'New Joiner', what_they_do: 'Cashier', place: '', told: [] }]])
})

test('what is not right is corrected in place, and only that is sent; the code is not theirs to change', async () => {
  const { router, sent } = open({ '/api/first_sign_in': waiting(), '/api/first_sign_in/staff': SIGNED_IN, '/api/my_details': DETAILS, '/api/my_details/corrections': [200, { ticket: 'FT-00009' }] })
  await onScreen().assertText('Do you have a StyleHR ID?').fillIn('StyleHR ID', 'TT-1001').fillIn('Password', 'pw').clickButton('Sign In and Connect').clickButton('Something Is Not Right')
  expect(screen.getByRole('button', { name: 'Send to HR and Continue' })).toBeDisabled()
  expect(screen.queryByRole('textbox', { name: 'Code' })).not.toBeInTheDocument()
  await userEvent.clear(screen.getByRole('textbox', { name: 'Place' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Place' }), 'Hill Road')
  await onScreen().clickButton('Send to HR and Continue').assertText('FT-00009')
  expect(sent.at(-1)).toEqual(['corrections', { changes: { place: 'Hill Road' } }])
  await onScreen().clickButton('Continue')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/featherbase/account/sign-in-methods'))
})

test('details that cannot be read hold nobody up', async () => {
  const { router } = open({ '/api/first_sign_in': waiting(), '/api/first_sign_in/staff': SIGNED_IN, '/api/my_details': [500, { error: { type: 'InternalError', message: 'no' } }] })
  await onScreen().assertText('Do you have a StyleHR ID?').fillIn('StyleHR ID', 'TT-1001').fillIn('Password', 'pw').clickButton('Sign In and Connect')
  await vi.waitFor(() => expect(router.state.location.pathname).toBe('/featherbase/account/sign-in-methods'))
})

test('once it has waited too long, it says so and leads back to sign in', async () => {
  open({ '/api/first_sign_in': refusal('AuthenticationError', 'over') })
  await onScreen().assertText('This sign-in took too long. Please sign in again.').assertText('Back to Sign In')
})
