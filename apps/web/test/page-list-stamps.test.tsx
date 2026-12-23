// #1410: a page's list may show when a row was made, or by whom: no Table lists these among its columns, and the
// check on save lets a page name them. They were once left out of the list without a word.
import { screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import { pageHref } from 'shared'
import { drawFramesHere } from './page-frame'
import { expect, renderApp, test } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'
import { makeTable, tableRef } from 'server/test/fixtures'

let stop: (() => void)[] = []
beforeEach(() => { stop = [bridgeRealtime(), drawFramesHere()] })
afterEach(() => stop.forEach((each) => each()))

test('a page lists when each row was made, and by whom, where it says so', async ({ admin }) => {
  await makeTable(admin, { name: 'Shift Note', module: 'Shop', columns: ['note'] })
  await admin.post(tableRef('Shift Note').url, { note: 'Till counted' })
  await admin.post('/api/table/Page', { row_id: 'shift-notes', title: 'Shift Notes', module: 'Shop', html: '<fb-list table="Shift Note" columns="note, created_at, created_by"></fb-list>' })
  await renderApp(pageHref('shift-notes'), admin)

  const row = await screen.findByRole('row', { name: /Till counted/ }, { timeout: 8000 })
  expect(screen.getAllByRole('columnheader').map((heading) => heading.textContent).filter(Boolean)).toEqual(expect.arrayContaining(['Note', 'Created', 'Created By']))
  expect(row).toHaveTextContent(String(new Date().getFullYear()))
  await waitFor(() => expect(row).toHaveTextContent('Administrator'))
})
