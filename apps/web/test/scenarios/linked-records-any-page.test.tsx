// #1676: a record's linked records on an app's page and in the Admin. The app is test-apps/visits: its page is the kit's
// LinkedRecords mounted alone, with nothing declared, as the page itself mounts it (client/main.js); the Admin is the
// real Admin's page for a person. Both against the in-process server.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { TestClient } from 'feather-testing-postgres'
import { rowHref } from 'shared'
import { LinkedRecords, PlatformProvider, RecordPagesProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { sql } from 'server/src/db'
import { scenarioFor } from 'server/test/scenario'
import { grantRole } from 'server/test/fixtures'
import { test, expect, renderApp } from '../pg-test'
import { LONG, theApp } from './visits-page'

const scenario = scenarioFor(test, 'record-workspace')
const SITE = 'visits.site', VISIT = 'visits.visit'
const GATE = 'Check the gate', FENCE = 'Mend the fence'

const save = (admin: TestClient, table: string, row: Record<string, unknown>) => admin.post('/api/save_row', { table, row })
// The app comes with VIS-1, a visit to nowhere.
/** The visits "Check the gate" and "Mend the fence", both to Bayside, each with `more`. */
async function twoVisits(admin: TestClient, more: Record<string, unknown> = {}) {
  await save(admin, SITE, { row_id: 'BAY', site_name: 'Bayside' })
  await save(admin, VISIT, { row_id: 'VIS-2', title: GATE, site: 'BAY', ...more })
  await save(admin, VISIT, { row_id: 'VIS-3', title: FENCE, site: 'BAY', ...more })
}
/** Narrows the visits one person may read to one of them. */
const mayReadOnly = (admin: TestClient, person: TestClient, visit: string) =>
  save(admin, 'Data Scope', { person: person.user, allow_table: VISIT, for_value: visit })

/** The app's page for one record, signed in as the page's own client is (here, the tab's stored sign-in). A visit opens
 *  on the page itself. */
async function onThePage(as: TestClient, table: string, row: string) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}>
    <RecordPagesProvider pageFor={(t, id) => (t === VISIT ? `#${id}` : undefined)}><LinkedRecords table={table} row={row} /></RecordPagesProvider>
  </PlatformProvider>)
  return screen.findByTestId('connections-list', {}, LONG)
}

/** The group of visits: its heading with its count, and each visit's name. */
async function visitsIn(panel: HTMLElement) {
  const group = await within(panel).findByRole('region', { name: 'Visit' }, LONG)
  await within(group).findAllByTestId('linked-row', {}, LONG)
  return [within(group).getByRole('heading').textContent, ...within(group).getAllByTestId('linked-row').map((row) => within(row).getByRole('link').textContent)]
}

scenario("A person's visits on an app's page and in the Admin", async ({ admin, createUser }, step) => {
  const priya = await createUser({ email: 'priya-1676@example.com', fullName: 'Priya Lead' })
  let panel!: HTMLElement
  await step("an app whose page shows a person's linked records", () => theApp(admin))
  await step(`Priya leads the visits "${GATE}" and "${FENCE}"`, () => twoVisits(admin, { lead: priya.user }))
  await step("the user opens Priya on the app's page", async () => { panel = await onThePage(admin, 'Person', priya.user!) })
  await step(`the linked records show two visits, "${GATE}" and "${FENCE}"`, async () => {
    expect(await visitsIn(panel)).toEqual(['Visit 2', GATE, FENCE])
    // A visit opens where the app's page opens visits.
    expect(within(panel).getByRole('link', { name: GATE })).toHaveAttribute('href', '#VIS-2')
  })
  await step("Priya's page in the Admin shows the same two visits", async () => {
    cleanup()
    await renderApp(rowHref('Person', priya.user!), admin as Parameters<typeof renderApp>[1])
    const theirs = await screen.findByTestId('connections-list', {}, LONG)
    expect(await visitsIn(theirs)).toEqual(['Visit 2', GATE, FENCE])
    expect(within(theirs).getByRole('link', { name: GATE })).toHaveAttribute('href', rowHref(VISIT, 'VIS-2'))
    // The Admin's own way to the group as a list stays.
    expect(within(theirs).getByRole('link', { name: 'Open as list' })).toBeInTheDocument()
  })
}, 90_000)

scenario('A long group opens in place', async ({ admin }, step) => {
  let panel!: HTMLElement
  const shown = async () => (await visitsIn(panel)).length - 1
  await step('twelve visits to Bayside', async () => {
    await theApp(admin)
    await twoVisits(admin)
    for (let i = 4; i <= 13; i++) await save(admin, VISIT, { row_id: `VIS-${i}`, title: `Visit number ${i}`, site: 'BAY' })
  })
  await step("the user opens Bayside on the app's page", async () => { panel = await onThePage(admin, SITE, 'BAY') })
  await step('ten of the twelve visits show', async () => {
    expect((await visitsIn(panel))[0]).toBe('Visit 12')
    expect(await shown()).toBe(10)
  })
  await step('the user asks for all twelve', () => userEvent.click(within(panel).getByRole('button', { name: 'Show all 12' })))
  await step('all twelve visits show on the same page', async () => {
    await waitFor(async () => expect(await shown()).toBe(12), LONG)
  })
}, 90_000)

scenario('Two people see their own visits to one site', async ({ admin, createUser }, step) => {
  const meena = await createUser({ email: 'meena-1676@example.com', roles: [] })
  const ravi = await createUser({ email: 'ravi-1676@example.com', roles: [] })
  let panel!: HTMLElement
  await step(`Meena may read the visits "${GATE}" and "${FENCE}" to Bayside`, async () => {
    await theApp(admin)
    await twoVisits(admin)
  })
  await step(`Ravi may read only "${FENCE}"`, () => mayReadOnly(admin, ravi, 'VIS-3'))
  await step("Meena opens Bayside on the app's page", async () => { panel = await onThePage(meena, SITE, 'BAY') })
  await step(`she sees two visits, "${GATE}" and "${FENCE}"`, async () => expect(await visitsIn(panel)).toEqual(['Visit 2', GATE, FENCE]))
  await step("Ravi opens Bayside on the app's page", async () => { panel = await onThePage(ravi, SITE, 'BAY') })
  await step(`he sees one visit, "${FENCE}"`, async () => {
    expect(await visitsIn(panel)).toEqual(['Visit 1', FENCE])
    expect(document.body.innerHTML).not.toMatch(/VIS-2|Check the gate/)
  })
}, 90_000)

scenario('Someone who may read none of the visits', async ({ admin, createUser }, step) => {
  const kiran = await createUser({ email: 'kiran-1676@example.com', roles: [] })
  let panel!: HTMLElement
  await step('two visits to Bayside', async () => {
    await theApp(admin)
    await twoVisits(admin)
  })
  await step('Kiran may read visits, but neither of these two', async () => {
    await save(admin, VISIT, { row_id: 'VIS-9', title: 'Another site' })
    await mayReadOnly(admin, kiran, 'VIS-9')
    expect((await kiran.get<{ data: { row_id: string }[] }>(`/api/table/${VISIT}`)).data.map((r) => r.row_id)).toEqual(['VIS-9'])
  })
  await step("Kiran opens Bayside on the app's page", async () => { panel = await onThePage(kiran, SITE, 'BAY') })
  await step('visits are among the kinds with none', async () => {
    expect(await within(panel).findByText('Nothing points at this site yet.', {}, LONG)).toBeInTheDocument()
    await userEvent.click(await within(panel).findByRole('button', { name: '+ 1 table with none' }, LONG))
    const visits = await within(panel).findByRole('region', { name: 'Visit' }, LONG)
    expect(within(visits).getByRole('heading')).toHaveTextContent('Visit 0')
    expect(visits).toHaveTextContent('No rows')
  })
  await step('nothing tells Kiran that Bayside has visits', async () => {
    expect(document.body.innerHTML).not.toMatch(/VIS-2|VIS-3|Check the gate|Mend the fence/)
  })
}, 90_000)

scenario('A link the reader may not see', async ({ admin, createUser }, step) => {
  const ROLE = 'Lrp Reader'
  let panel!: HTMLElement
  await step('a visit and a delivery to Bayside', async () => {
    await theApp(admin)
    await twoVisits(admin)
    await admin.post('/api/table_def', { name: 'Lrp Delivery', id_pattern: 'prompt', title_column: 'what',
      columns: [{ column_name: 'what', column_type: 'Data' }, { column_name: 'site', column_type: 'Reference', reference_table: SITE }] })
    await save(admin, 'Lrp Delivery', { row_id: 'D-1', what: 'Six posts', site: 'BAY' })
  })
  await step('Asha may read visits, but not which site a visit is to', async () => {
    await save(admin, 'Role', { row_id: ROLE })
    await grantRole(admin, { table: 'Lrp Delivery', role: ROLE, can_read: true })
    // The app lets everyone read a visit whole; here its site is left out of what they may read.
    const { columns } = await admin.get<{ columns: { row_id: string; column_name: string }[] }>(`/api/table/Table/${VISIT}`)
    await sql`delete from permission where ref_table = ${VISIT} and role = 'All'`
    await save(admin, 'Permission', { ref_table: VISIT, role: ROLE, operation: 'read', column_rule: 'listed',
      columns: [{ target_column: columns.find((c) => c.column_name === 'title')!.row_id }] })
  })
  const asha = await createUser({ email: 'asha-1676@example.com', roles: [ROLE] })
  await step("Asha opens Bayside on the app's page", async () => {
    expect((await asha.get<{ total: number }>(`/api/table/${VISIT}`)).total).toBe(3)
    panel = await onThePage(asha, SITE, 'BAY')
  })
  await step('she sees the delivery', async () => {
    expect(await within(panel).findByTestId('linked-row', {}, LONG)).toHaveTextContent('Six posts')
  })
  await step('visits are not mentioned', () => {
    expect(panel).not.toHaveTextContent(/visit/i)
    expect(within(panel).queryByTestId('none-fold')).toBeNull()
  })
}, 90_000)
