// The page an agent starts from, drawn: what the guide teaches is what works. The real frame and the platform's
// modules are checked in e2e-served/runtime-pages.spec.ts.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { PAGE_STARTER, pageHref } from 'shared'
import { drawFramesHere } from './page-frame'
import { expect, renderApp, test } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'

let stop: (() => void)[] = []
beforeEach(() => { stop = [bridgeRealtime(), drawFramesHere()] })
afterEach(() => stop.forEach((each) => each()))

test('the page to start from lists, counts, saves from a row and narrows to the person looking', async ({ admin }) => {
  await admin.post('/api/table_def', { name: 'Task', module: 'To Do', title_column: 'title', columns: [
    { column_name: 'title', label: 'Title', column_type: 'Data', reqd: true },
    { column_name: 'status', label: 'Status', column_type: 'Choice', choices: 'Open\nDone' },
    { column_name: 'assigned_to', label: 'Assigned To', column_type: 'Reference', reference_table: 'Person' },
    { column_name: 'due_on', label: 'Due On', column_type: 'Date' },
  ] })
  const today = new Date().toLocaleDateString('en-CA')
  await admin.post('/api/table/Task', { title: 'Order new price tags', status: 'Open', due_on: today })
  await admin.post('/api/table/Task', { title: 'Call the electrician', status: 'Open', due_on: today, assigned_to: 'Administrator' })
  await admin.post('/api/table/Page', { row_id: 'to-do', title: 'To Do', module: 'To Do', draft_source: PAGE_STARTER })
  await renderApp(pageHref('to-do'), admin)

  const row = (title: string) => screen.findByRole('row', { name: new RegExp(title) }, { timeout: 8000 })
  expect(await screen.findByRole('heading', { name: 'To Do' }, { timeout: 8000 })).toBeInTheDocument()
  expect(await row('Order new price tags')).toHaveTextContent('0')
  expect(screen.getByRole('columnheader', { name: 'Days Left' })).toBeInTheDocument()
  // Pieces taken off: no tick boxes.
  expect(within(await row('Call the electrician')).queryByRole('checkbox')).toBeNull()
  await waitFor(() => expect(document.getElementById('week')).toHaveTextContent('2'))

  await userEvent.click(screen.getByRole('button', { name: 'Only Mine' }))
  await waitFor(() => expect(screen.queryByRole('row', { name: /Order new price tags/ })).toBeNull(), { timeout: 8000 })
  expect(await row('Call the electrician')).toBeInTheDocument()

  await userEvent.click(within(await row('Call the electrician')).getByRole('button', { name: 'Mark Done' }))
  await waitFor(() => expect(screen.queryByRole('row', { name: /Call the electrician/ })).toBeNull(), { timeout: 8000 })
  await waitFor(() => expect(document.getElementById('week')).toHaveTextContent('1'))
})
