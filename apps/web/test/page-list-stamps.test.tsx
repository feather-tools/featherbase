// #1410: a page's list may show when a row was made, or by whom: no Table lists these among its columns, and the
// check on save lets a page name them. They were once left out of the list without a word.
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { pageHref } from 'shared'
import { drawFramesHere } from './page-frame'

const LIST = (table: string, columns: string[]) => `import { TableList } from '@featherbase/ui-kit'\nexport default function Page() {\n  return <TableList plain table="${table}" columns={${JSON.stringify(columns)}} />\n}\n`
import { expect, renderApp, test } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'
import { grantRole, makeTable, tableRef } from 'server/test/fixtures'

let stop: (() => void)[] = []
beforeEach(() => { stop = [bridgeRealtime(), drawFramesHere()] })
afterEach(() => stop.forEach((each) => each()))

test('a page lists when each row was made, and by whom, where it says so', async ({ admin }) => {
  await makeTable(admin, { name: 'Shift Note', module: 'Shop', columns: ['note'] })
  await admin.post(tableRef('Shift Note').url, { note: 'Till counted' })
  await admin.post('/api/table/Page', { row_id: 'shift-notes', title: 'Shift Notes', module: 'Shop', source: LIST('Shift Note', ['note', 'created_at', 'created_by']) })
  await renderApp(pageHref('shift-notes'), admin)

  const row = await screen.findByRole('row', { name: /Till counted/ }, { timeout: 8000 })
  expect(screen.getAllByRole('columnheader').map((heading) => heading.textContent).filter(Boolean)).toEqual(expect.arrayContaining(['Note', 'Created', 'Created By']))
  expect(row).toHaveTextContent(String(new Date().getFullYear()))
  await waitFor(() => expect(row).toHaveTextContent('Administrator'))
})

// A list led by a person said the row's own words, "End Day", under the heading Person to staff who can't read People.
test('a list led by a link the person may not follow says so, never another column\'s value', async ({ admin, createUser }) => {
  await admin.post('/api/table_def', { name: 'Shift Press', module: 'Shop', columns: [
    { column_name: 'event', column_type: 'Data' },
    { column_name: 'person', column_type: 'Reference', reference_table: 'Person' },
  ] })
  await grantRole(admin, { role: 'Shop Floor', table: 'Shift Press', can_read: true })
  await grantRole(admin, { role: 'Shop Floor', table: 'Page', can_read: true })
  const staff = await createUser({ roles: ['Shop Floor'] })
  await admin.post(tableRef('Shift Press').url, { event: 'End Day', person: 'Administrator' })
  await admin.post('/api/table/Page', { row_id: 'presses', title: 'Presses', module: 'Shop', source: LIST('Shift Press', ['person', 'event']) })
  await renderApp(pageHref('presses'), staff)

  const press = await screen.findByRole('row', { name: /End Day/ }, { timeout: 8000 })
  await waitFor(() => expect(within(press).getAllByRole('cell').map((cell) => cell.textContent).filter(Boolean)).toEqual(['A row you cannot see', 'End Day']))
})
