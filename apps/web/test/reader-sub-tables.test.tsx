// #1755: a person whose role may only read a Table sees a record's lists of rows as rows, with nothing to change them.
import { screen, within } from '@testing-library/react'
import { tableSlug } from 'shared'
import { grantRole } from 'server/test/fixtures'
import { test, expect, renderApp } from './pg-test'

test('a reader sees the rows of a sub-table under their column names, by type, and can change none', async ({ admin, createUser }) => {
  await admin.post('/api/table_def', { name: 'Rst Shelf', title_column: 'title', columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' }] })
  const shelf = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Rst Shelf', row: { title: 'Top shelf' } })
  await admin.post('/api/table_def', { name: 'Rst Line', kind: 'sub_table', columns: [
    { column_name: 'item', column_type: 'Data', label: 'Item' }, { column_name: 'shelf', column_type: 'Reference', reference_table: 'Rst Shelf', label: 'Shelf' },
    { column_name: 'cost', column_type: 'Currency', label: 'Cost', tier: 'restricted' }] })
  await admin.post('/api/table_def', { name: 'Rst Order', columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' },
    { column_name: 'lines', column_type: 'Sub-table', row_table: 'Rst Line', label: 'Lines' }] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Rst Reader' } })
  for (const table of ['Rst Order', 'Rst Shelf']) await grantRole(admin, { table, role: 'Rst Reader', can_read: true })
  const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Rst Order', row: { title: 'June', lines: [{ item: 'Rice', shelf: shelf.row_id, cost: 40 }, { item: 'Salt' }] } })
  const reader = await createUser({ email: 'rst.reader@example.com', roles: ['Rst Reader'] })

  await renderApp(`/featherbase/admin/table/${tableSlug('Rst Order')}/row/${row_id}`, reader)
  const lines = await screen.findByRole('table', { name: 'Lines' }, { timeout: 8000 })
  expect(within(lines).getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Item', 'Shelf'])
  expect(within(lines).getAllByRole('row')).toHaveLength(3)
  expect(within(lines).getByRole('cell', { name: 'Rice' })).toBeInTheDocument()
  expect(await within(lines).findByRole('link', { name: /Top shelf/ })).toBeInTheDocument()
  expect(within(lines).queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByTestId('add-row-lines')).not.toBeInTheDocument()
  expect(document.body).not.toHaveTextContent('[object Object]')
})
