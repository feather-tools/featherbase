// dashboards-and-home-pages (#1664): numbers, charts and a whole dashboard on a package's page. The page is the kit's
// part mounted alone, with nothing declared, as a page of test-apps/other mounts it, against the in-process server.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach } from 'vitest'
import { rowHref } from 'shared'
import { Chart, Dashboard, NumberCard, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { grantRole, makeTable } from 'server/test/fixtures'
import type { TestClient } from 'feather-testing-postgres'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'dashboards-and-home-pages')
const LONG = { timeout: 15_000 }
const ERRAND = 'Pack Errand'

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** A package's page holding `parts`, signed in as the page's own client is (here, the tab's stored sign-in). */
function onThePage(as: TestClient, parts: ReactNode) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}>{parts}</PlatformProvider>)
}
/** A number once it is read, and a chart's bars once they are drawn, as `name: value`. */
const number = async (label: string) => {
  const value = await screen.findByTestId(`card-value-${label}`, {}, LONG)
  await waitFor(() => expect(value).toHaveTextContent(/\d/), LONG)
  return value.textContent
}
const bars = async (label: string) => {
  const chart = await screen.findByTestId(`chart-${label}`, {}, LONG)
  await within(chart).findAllByTestId(/^bar-value-/, {}, LONG)
  return within(chart).getAllByTestId(/^bar-(?!value-)/).map((bar) => `${bar.firstChild!.textContent}: ${bar.lastChild!.textContent}`)
}

async function tasks(admin: TestClient) {
  expect(await discoverPackages([join(resolve('../..'), 'test-apps/other')])).toEqual([])
  await admin.post('/api/install_app', { name: 'other' })
  for (const [row_id, quantity] of [['T-1', 3], ['T-2', 3], ['T-3', 5]] as const)
    await admin.post('/api/save_row', { table: 'other.task', row: { row_id, quantity } })
}
const save = (as: TestClient, row_id: string, more: object = {}) => as.post('/api/save_row', { table: ERRAND, row: { row_id, title: row_id, ...more } })

scenario("A dashboard on a package's page", async ({ admin }, step) => {
  await step(/^the dashboard "Shop floor"/, async () => {
    await tasks(admin)
    await admin.post('/api/save_row', { table: 'Dashboard', row: { row_id: 'Shop floor', label: 'Shop floor', config: {
      cards: [{ label: 'All tasks', table: 'other.task' }], charts: [{ label: 'Tasks by quantity', table: 'other.task', group_by: 'quantity' }] } } })
  })
  let page: unknown
  await step(/opens the package's page/, async () => {
    onThePage(admin, <Dashboard name="Shop floor" />)
    page = [await number('All tasks'), await bars('Tasks by quantity')]
    expect(page).toEqual(['3', ['3: 2', '5: 1']])
  })
  await step(/same number and the same bars as the Admin/, async () => {
    cleanup()
    await renderApp('/featherbase/admin/dashboard/Shop%20floor', admin)
    expect([await number('All tasks'), await bars('Tasks by quantity')]).toEqual(page)
  })
}, 90_000)

scenario('Two readers, two answers', async ({ admin, createUser }, step) => {
  let asha!: TestClient, ravi!: TestClient
  const sees = async (as: TestClient) => {
    onThePage(as, <>
      <NumberCard label="Errands" table={ERRAND} />
      <Chart label="By state" table={ERRAND} group_by="state" />
      <Chart label="Report by state" report="Pack errands" group_by="state" />
      <Chart label="Report minutes" report="Pack errands" label_field="title" value_field="minutes" />
    </>)
    return { number: await number('Errands'), table: await bars('By state'), count: await bars('Report by state'), values: (await bars('Report minutes')).sort() }
  }
  await step(/each read only their own errands/, async () => {
    await makeTable(admin, { name: ERRAND, id_pattern: 'prompt', columns: ['title', 'state', { column_name: 'minutes', column_type: 'Int' }] })
    await grantRole(admin, { role: 'Pack Runner', table: ERRAND, own_rows_only: true, can_read: true, can_write: true, can_create: true })
    await grantRole(admin, { role: 'Pack Runner', table: 'Report', can_read: true })
    await admin.post('/api/save_row', { table: 'Report', row: { row_id: 'Pack errands', ref_table: ERRAND, report_type: 'Report Builder', config: { columns: ['title', 'state', 'minutes'], filters: [] } } })
    asha = await createUser({ roles: ['Pack Runner'] })
    ravi = await createUser({ roles: ['Pack Runner'] })
  })
  await step('Asha has 2 errands and Ravi has 1', async () => {
    await save(asha, 'Milk', { state: 'Open', minutes: 10 })
    await save(asha, 'Paint', { state: 'Open', minutes: 20 })
    await save(ravi, 'Van', { state: 'Open', minutes: 40 })
  })
  await step(/^each opens a page/, async () => {})
  await step(/shows Asha her 2 errands/, async () => {
    expect(await sees(asha)).toEqual({ number: '2', table: ['Open: 2'], count: ['Open: 2'], values: ['Milk: 10', 'Paint: 20'] })
  })
  await step(/shows Ravi his 1 errand/, async () => {
    expect(await sees(ravi)).toEqual({ number: '1', table: ['Open: 1'], count: ['Open: 1'], values: ['Van: 40'] })
  })
}, 90_000)

scenario('A number the reader may not see', async ({ admin, createUser }, step) => {
  let reader!: TestClient
  const Page = () => <><NumberCard label="All errands" table={ERRAND} /><NumberCard label="All tasks" table="other.task" /></>
  await step(/a page shows the number "All errands"/, async () => {
    await tasks(admin)
    await makeTable(admin, { name: ERRAND, id_pattern: 'prompt', columns: ['title'] })
  })
  await step('the user may read tasks but not errands', async () => { reader = await createUser({}) })
  await step('the user opens the page', async () => { onThePage(reader, <Page />) })
  await step(/can't see it/, async () => {
    await waitFor(() => expect(screen.getByTestId('card-All errands')).toHaveTextContent('You can’t see this number'), LONG)
  })
  await step('"All tasks" shows its number', async () => { expect(await number('All tasks')).toBe('3') })
}, 90_000)

scenario('Errands by shop', async ({ admin }, step) => {
  await step(/errands at the shops/, async () => {
    await makeTable(admin, { name: 'Pack Shop', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    for (const [row_id, title] of [['S-1', 'Lakeside'], ['S-2', 'Hilltop']]) await admin.post('/api/save_row', { table: 'Pack Shop', row: { row_id, title } })
    await makeTable(admin, { name: ERRAND, id_pattern: 'prompt', columns: ['title', { column_name: 'shop', column_type: 'Reference', reference_table: 'Pack Shop' }] })
    await save(admin, 'Milk', { shop: 'S-1' }); await save(admin, 'Paint', { shop: 'S-1' }); await save(admin, 'Van', { shop: 'S-2' })
  })
  await step(/opens a chart of errands by shop/, async () => { onThePage(admin, <Chart label="By shop" table={ERRAND} group_by="shop" />) })
  await step(/the bars are named/, async () => { expect(await bars('By shop')).toEqual(['Lakeside: 2', 'Hilltop: 1']) })
  await step('each name leads to its shop', async () => {
    expect(screen.getByRole('link', { name: 'Lakeside' })).toHaveAttribute('href', rowHref('Pack Shop', 'S-1'))
    expect(screen.getByRole('link', { name: 'Hilltop' })).toHaveAttribute('href', rowHref('Pack Shop', 'S-2'))
  })
}, 90_000)
