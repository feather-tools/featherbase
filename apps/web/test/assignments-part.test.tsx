// Who a row is assigned to, the UI kit's component on its own (#1658): what it offers is the server's to say, and
// nothing is offered before it has.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { Assignments, PlatformProvider, PlatformRefusal, assignmentsPath, rowCapabilitiesPath, type PlatformCalls } from '@featherbase/ui-kit'
import { assignTo } from './pick-person'

afterEach(cleanup)

const MEENA = { id: 'psn_meena', name: 'Meena Raman', can_open: false }

function renderPart({ may = async () => ({ assign: true }), read = async () => ({ assignees: [MEENA] }), assigning = async () => ({}), readOnly = false }:
  { may?: () => Promise<unknown>; read?: () => Promise<unknown>; assigning?: () => Promise<unknown>; readOnly?: boolean } = {}) {
  const get = vi.fn((path: string) => path.startsWith('/api/people/pick') ? Promise.resolve({ people: [{ row_id: 'psn_meena', label: 'Meena Raman · meena@example.test' }] })
    : path === rowCapabilitiesPath('Customer', 'C/1') ? may() : read())
  const post = vi.fn(assigning)
  const none = async <T,>() => ({}) as T
  const calls = { get, post, patch: none, put: none, delete: none, upload: none, download: none } as unknown as PlatformCalls
  const { container } = render(<PlatformProvider calls={calls}><Assignments table="Customer" row="C/1" readOnly={readOnly} /></PlatformProvider>)
  return { get, post, container }
}

test('the box appears only once the server has said this person may assign', async () => {
  let answer!: (caps: unknown) => void
  renderPart({ may: () => new Promise((resolve) => { answer = resolve }) })
  expect(await screen.findByTestId('assignee')).toHaveTextContent('Meena Raman')
  expect(screen.queryByTestId('assign-to')).toBeNull()
  answer({ assign: true })
  expect((await screen.findByTestId('assign-to')).closest('[data-writes]')).not.toBeNull()
  expect(screen.getByTestId('assign-submit').closest('[data-writes]')).not.toBeNull()
})

test('someone who may not assign a row nobody is assigned to is shown nothing', async () => {
  const { container } = renderPart({ may: async () => ({ assign: false }), read: async () => ({ assignees: [] }) })
  await waitFor(() => expect(container).toBeEmptyDOMElement())
})

test('a Table that does not offer assigning shows the names and asks nothing about what the person may do', async () => {
  const { get } = renderPart({ readOnly: true })
  await screen.findByTestId('assignee')
  expect(screen.queryByTestId('assign-to')).toBeNull()
  expect(get.mock.calls.map(([path]) => path)).toEqual([assignmentsPath('Customer', 'C/1')])
})

test("a refusal says why in the platform's words, and keeps whom was chosen", async () => {
  const { post } = renderPart({ assigning: async () => { throw new PlatformRefusal('Person psn_meena not found', 404) } })
  await screen.findByTestId('assign-to')
  await assignTo(screen.getByTestId('assignments-panel'), 'mee')
  expect(await screen.findByTestId('assign-error')).toHaveTextContent('Person psn_meena not found')
  expect(post).toHaveBeenCalledWith('/api/assign', { table: 'Customer', row_id: 'C/1', assign_to: 'psn_meena' })
  expect(screen.getByTestId('assign-to')).toHaveValue('Meena Raman · meena@example.test')
})

test('names that could not be read say so', async () => {
  renderPart({ read: async () => { throw new Error('no answer') } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Assignments could not be read.')
})
