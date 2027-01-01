// #1702, from its audit: the Admin's form saves an open record through save_row with the updated_at it read. On a
// Table whose ids are typed, a colleague removing the record for good while the form is open must not let Save bring it back:
// Save says the record is not there, and nothing is made. Every record is made up.
import { tableSlug } from 'shared'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { test, expect, renderApp } from './pg-test'

test('the form open, the record removed for good elsewhere: Save says so and the record does not come back', async ({ admin }) => {
  const user = userEvent.setup()
  await admin.post('/api/table_def', { name: 'Fsd Job', id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' }] })
  const read = await admin.post<{ updated_at: string }>('/api/save_row', { table: 'Fsd Job', row: { row_id: 'JOB-1', title: 'Paint the hall' } })
  await renderApp(`/featherbase/admin/table/${tableSlug('Fsd Job')}/row/JOB-1`, admin)
  const title = await waitFor(() => {
    const el = screen.getByLabelText('Title') as HTMLInputElement
    expect(el).toHaveValue('Paint the hall')
    return el
  }, { timeout: 8000 })

  // a colleague removes it for good (#1966: a plain Delete would keep it)
  expect((await admin.fetch(`/api/table/${encodeURIComponent('Fsd Job')}/JOB-1?updated_at=${encodeURIComponent(read.updated_at)}&as_if_never=1`, { method: 'DELETE' })).status).toBe(200)

  vi.spyOn(console, 'error').mockImplementation(() => {})
  fireEvent.change(title, { target: { value: 'Paint the hall and the porch' } })
  await user.click(screen.getByTestId('form-save'))
  await waitFor(() => expect(screen.getByTestId('form-banner')).toHaveTextContent(/not found/i))
  expect(screen.getByTestId('form-status')).toHaveTextContent('Not saved')
  expect((await admin.fetch(`/api/table/${encodeURIComponent('Fsd Job')}/JOB-1`)).status).toBe(404)
})
