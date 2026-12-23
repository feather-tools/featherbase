// #1744: the pane's own code is loaded when a record is first opened, and an app's page left open while the platform was
// updated may ask for code that is gone. The bar around it, with search and signing out, stays.
import { afterEach, vi } from 'vitest'
import { withOpenRecord } from 'shared'
import { clearSession } from '../src/lib/api'
import { test, expect } from './pg-test'
import { barOver, closeBar, recordOpen } from './app-with-bar'

vi.mock('../src/components/OpenRecord', () => { throw new Error('Failed to fetch dynamically imported module') })
afterEach(() => { closeBar(); clearSession(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/') })

test("a record whose code can't be loaded says so in its own pane, and the bar stays", async ({ admin }) => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  window.history.replaceState(null, '', withOpenRecord('/planner/', { table: 'Person', row: 'Administrator' }))
  const { sidebar } = barOver({ name: 'planner', title: 'Planner' }, admin)
  const pane = await recordOpen('Not Loaded')
  expect(pane.getByRole('button', { name: 'Load Again' })).toBeInTheDocument()
  expect(await sidebar.findByTestId('command-field')).toBeInTheDocument()
}, 30_000)
