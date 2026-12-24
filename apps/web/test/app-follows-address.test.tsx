// #1768: an app may say its page follows its address, so the platform moves it with no page load: from Recently Opened,
// the command bar or a link in the sidebar, even where the address also names a record. What the platform then does is
// history.pushState and `popstate` (src/lib/app-moves.ts); this checks an app's side of it, on Repairs' page.
import { act, waitFor, within } from '@testing-library/react'
import { readSidebarRows } from '@featherbase/ui-kit/sidebar'
import { REPAIRS } from 'server/test/made-up-app'
import { Repairs } from 'server/test/repairs-world'
import { test as base, expect } from './pg-test'
import { openRepairs, repairOpens, sidebar } from './repairs-page'

const test = base.extend(REPAIRS.pinning)
const openView = () => within(sidebar()).getAllByRole('link').filter((row) => row.getAttribute('aria-current') === 'page').map((row) => row.textContent)
const moveTo = (address: string) => act(() => {
  window.history.pushState(null, '', address)
  window.dispatchEvent(new PopStateEvent('popstate', { state: null }))
})

test('an app says it follows its address, and shows the view and the record an address names', async ({ admin, createUser }) => {
  const { row_id } = await new Repairs(admin, createUser).report()
  await openRepairs(admin, '#view=mine')
  await waitFor(() => expect(readSidebarRows()).toMatchObject({ followsAddress: true }))
  expect(openView()).toEqual([expect.stringContaining('Reported By Me')])
  moveTo(`/repairs/?repair=${row_id}#view=all`)
  await repairOpens(row_id)
  expect(openView()).toEqual([expect.stringContaining('All Repairs')])
})

test('an address that names no record keeps the open one, and is given its name', async ({ admin, createUser }) => {
  const { row_id } = await new Repairs(admin, createUser).report()
  await openRepairs(admin, `?repair=${row_id}#view=all`)
  await repairOpens(row_id)
  moveTo('/repairs/#view=all')
  await waitFor(() => expect(window.location.search).toBe(`?repair=${row_id}`))
  await repairOpens(row_id)
})
