// #1728: a file column says in a Table's settings whether its files are public or private. It is the platform's or
// an app's to say, so the Admin shows it beside the column's type and offers no way to change it.
import { tableHref } from 'shared'
import { screen } from '@testing-library/react'
import { test, expect, renderApp } from './pg-test'

type Admin = Parameters<typeof renderApp>[1]
const W = { timeout: 10_000 }

async function settingsOf(admin: Admin, table: string) {
  await renderApp(`${tableHref(table)}/settings`, admin)
  await screen.findByTestId('table-settings', {}, W)
}

test("a glossary term's picture says its files are public", async ({ admin }) => {
  await settingsOf(admin, 'Glossary Term')
  const files = await screen.findByTestId('column-files-picture', {}, W)
  expect(files).toHaveTextContent('Public files')
  expect(files).toHaveAttribute('title', "Anyone with a file's link opens it, even before signing in. Set by the platform or the app.")
  expect(screen.queryByTestId('column-files-term')).not.toBeInTheDocument()
})

test("a file column of a Table built in the Admin says its files open for whoever may open the record", async ({ admin }) => {
  await admin.post('/api/table_def', { name: 'Ui Files Shown', columns: [{ column_name: 'title', column_type: 'Data' }, { column_name: 'photo', column_type: 'Attach Image', label: 'Photo' }] })
  await settingsOf(admin, 'Ui Files Shown')
  const files = await screen.findByTestId('column-files-photo', {}, W)
  expect(files).toHaveTextContent('Private files')
  expect(files).toHaveAttribute('title', 'A file opens for whoever may open its record.')
})
