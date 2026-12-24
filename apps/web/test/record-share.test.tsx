// The Share panel's own choices (#1661), on the Admin's form: another person, an end day, editing, and what it says
// when a change is refused or not answered. Who may share and what a share opens are the server's tests; the panel on
// an app's page is scenarios/record-sharing.test.tsx.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { RecordShares } from 'shared'
import { rowHref } from 'shared'
import { makeTable } from 'server/test/fixtures'
import { test, expect, renderApp } from './pg-test'

test('a record is shared to edit until a day, changed to view, and a change that fails is said', async ({ admin, createUser }) => {
  const NOTE = await makeTable(admin, { name: 'Shop Note', module: 'Shop', columns: ['note'] })
  const { row_id } = await admin.post<{ row_id: string }>(NOTE.url, { note: 'Order more tape' })
  const suresh = await createUser({ fullName: 'Suresh Example', roles: [] })
  await createUser({ fullName: 'Surya Example', roles: [] })
  const shares = async () => (await admin.get<RecordShares>(`/api/shares/Shop Note/${row_id}`)).shares
  await renderApp(rowHref('Shop Note', row_id), admin)
  await userEvent.click(await screen.findByTestId('share-button'))
  const box = within(await screen.findByRole('dialog', { name: 'Share this record' }))

  await userEvent.type(box.getByLabelText('Person'), 'Sur')
  await userEvent.click(await box.findByRole('button', { name: /Surya Example/ }))
  await userEvent.click(box.getByRole('button', { name: 'Choose someone else' }))
  await userEvent.type(box.getByLabelText('Person'), 'Suresh')
  await userEvent.click(await box.findByRole('button', { name: /Suresh Example/ }))
  await userEvent.click(box.getByRole('button', { name: 'May Edit' }))
  fireEvent.change(box.getByLabelText('Until (optional)'), { target: { value: '2099-01-31' } })
  await userEvent.click(box.getByTestId('share-give'))
  await box.findByText(/Shared with Suresh Example\./)
  expect(await box.findByTestId('share-row')).toHaveTextContent('ends 31-Jan-2099')
  expect(await shares()).toMatchObject([{ person: suresh.user, may: 'edit', ends_on: '2099-01-31' }])

  // One change at a time: the last one is done when it can be taken back.
  const settled = () => waitFor(() => expect(box.getByRole('button', { name: 'Take Back: Suresh Example' })).toBeEnabled())
  const may = () => within(box.getByRole('group', { name: 'What Suresh Example may do' }))
  await settled()
  await userEvent.click(may().getByRole('button', { name: 'View Only' }))
  await box.findByText('Suresh Example can view this record, not change it.')
  expect(await shares()).toMatchObject([{ may: 'view' }])

  const real = globalThis.fetch
  let answer = async () => Response.json({ error: { type: 'PermissionError', message: 'You may only let someone view this' } }, { status: 403 })
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (init?.method === 'PATCH' ? answer() : real(input, init)))
  await settled()
  await userEvent.click(may().getByRole('button', { name: 'May Edit' }))
  await box.findByText('You may only let someone view this')
  answer = async () => { throw new TypeError('Failed to fetch') }
  await settled()
  await userEvent.click(may().getByRole('button', { name: 'May Edit' }))
  await box.findByText('The platform did not answer. Try again.')
})
