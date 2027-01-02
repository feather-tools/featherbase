// #1977 (Option A, issue #1977's checklist): a dataset's own page in the
// Admin: when it loads, why its last try failed, its past loads and the two
// ways to load it. The dataset is the made-up warehouse's daily sales, which
// has no new-run check, or its forecast lines, which has one.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { sql } from 'server/src/db'
import { runOneJob } from 'server/src/jobs'
import { APP, LINES, SALES, Warehouse, dailySales, forecastLines, install, load, removeFolders, writeApp } from 'server/test/read-only-copy-app'
import { test, expect, renderApp } from './pg-test'

const warehouse = new Warehouse('dataset_page')
beforeAll(() => warehouse.create())
afterAll(() => warehouse.drop())
afterEach(removeFolders)

const WAIT = { timeout: 8000 }
const page = (key: string) => `/featherbase/admin/table/dataset/row/${key}`

test('a dataset with no new-run check says each load brings all its rows, loads now and lists the load', async ({ admin }) => {
  await install(admin, await writeApp([dailySales(warehouse.schema)]))
  await warehouse.sales([['N1', '2027-01-01', '10.00'], ['N2', '2027-01-01', '20.00']])
  await renderApp(page(SALES), admin)
  const loads = await screen.findByTestId('dataset-loads', {}, WAIT)
  expect(loads).toHaveTextContent('Not loaded yet. This dataset has no new-run check, so each load brings every row again.')
  expect(screen.getByTestId('dataset-past-loads')).toHaveTextContent('No loads yet')
  expect(within(loads).queryByRole('button', { name: 'Check For A New Run' })).not.toBeInTheDocument()
  await userEvent.click(within(loads).getByRole('button', { name: 'Load Now' }))
  await waitFor(() => expect(screen.getByTestId('dataset-loads')).toHaveTextContent('A load is running. People see the last good load until it finishes.'), WAIT)
  await sql`update background_job set run_at = now() where method = 'load_dataset'`
  expect(await runOneJob()).toBe(true)
  await waitFor(() => expect(screen.getByTestId('dataset-loads')).toHaveTextContent('Holds 2 rows, loaded'), WAIT)
  expect(within(screen.getByTestId('dataset-past-loads')).getByRole('table')).toHaveTextContent(/Loaded2/)
  // The fields follow the load, and a time chosen now is saved, not refused as somebody else's change.
  await waitFor(() => expect(screen.getByLabelText('Rows')).toHaveValue(2), WAIT)
  await userEvent.selectOptions(screen.getByRole('combobox', { name: /^Loads/ }), 'Every Hour')
  await userEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(async () => expect((await sql`select loads from dataset where row_id = ${SALES}`)[0].loads).toBe('Every Hour'), WAIT)
}, 30_000)

test('a refused load says why, above the past loads, and the last good load is kept', async ({ admin }) => {
  await install(admin, await writeApp([forecastLines(warehouse.schema, { guard: [{ kind: 'min_rows', value: 1 }, { kind: 'keeps_values', column: 'store_code' }] })]))
  await warehouse.publish('Dec-1', [['Dec-1', 'N1', 'GJ01', '2026-12-01', '1.00'], ['Dec-1', 'N2', 'GJ01', '2026-12-01', '1.00']])
  await load(LINES)
  await warehouse.publish('Dec-2', [['Dec-2', 'N1', 'GJ01', '2026-12-01', '1.00']])
  expect(await load(LINES)).toMatchObject({ status: 'refused' })
  await renderApp(page(LINES), admin)
  const loads = await screen.findByTestId('dataset-loads', {}, WAIT)
  expect(within(loads).getByRole('button', { name: 'Check For A New Run' })).toBeEnabled()
  expect(within(loads).getByRole('alert')).toHaveTextContent(/did not load: store_code N2 is missing from the new load\. The last good load is kept\.$/)
  expect(within(screen.getByTestId('dataset-past-loads')).getByRole('table')).toHaveTextContent('Refused or failed')
}, 30_000)

test('the list shows every dataset and offers no New, since an app adds them', async ({ admin }) => {
  await install(admin, await writeApp([dailySales(warehouse.schema), forecastLines(warehouse.schema)]))
  await renderApp('/featherbase/admin/table/dataset', admin)
  await waitFor(() => expect(screen.getByTestId('list-rows')).toHaveTextContent(/Forecast Line Day.*Sales Day/), WAIT)
  expect(screen.queryByTestId('list-new')).not.toBeInTheDocument()
}, 30_000)

test('#2031: datasets that belong together link each other', async ({ admin }) => {
  await install(admin, await writeApp([dailySales(warehouse.schema, { set: 'daily' }), forecastLines(warehouse.schema, { set: 'daily' })]))
  await renderApp(`/featherbase/admin/table/dataset/row/${APP}.sales_day`, admin)
  const together = await screen.findByTestId('dataset-together', {}, WAIT)
  expect(together).toHaveTextContent('Loads and switches together with Forecast Line Day.')
  expect(within(together).getByRole('link', { name: 'Forecast Line Day' })).toHaveAttribute('href', `/featherbase/admin/table/dataset/row/${APP}.forecast_line_day`)
}, 30_000)

test('a look that finds no new run says so', async ({ admin }) => {
  await install(admin, await writeApp([forecastLines(warehouse.schema)]))
  await warehouse.publish('Dec-1', [['Dec-1', 'N1', 'GJ01', '2026-12-01', '1.00']])
  await load(LINES)
  expect(await load(LINES)).toMatchObject({ status: 'unchanged' })
  await renderApp(page(LINES), admin)
  expect(await screen.findByTestId('dataset-loads', {}, WAIT)).toHaveTextContent(/Checked .+: no new run\./)
}, 30_000)
