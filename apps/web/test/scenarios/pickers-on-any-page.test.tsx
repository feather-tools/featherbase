// #1670: the platform's record and person picker on a package's page. The page half is a copy of the visit form of
// test-apps/visits (its client/main.js, which imports the kit and React by bare name, as only the platform's import
// map resolves them): the kit's RecordPicker and PersonPicker with a save, mounted with the page's own client and
// nothing declared. The real page is checked in a browser. The Admin half is the real Admin form. Both against the in-process server, as a
// person with the app's role.
import { join, resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, vi } from 'vitest'
import { rowHref, tableSlug } from 'shared'
import { PersonPicker, PlatformProvider, RecordPicker, forgetOpens, pageCalls, signPageCallsAs, usePlatform, usePlatformRead } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import type { TestClient } from 'feather-testing-postgres'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'core-forms')
const VISITS = join(resolve('../..'), 'test-apps/visits')
const LONG = { timeout: 15_000 }

afterEach(async () => {
  cleanup()
  vi.restoreAllMocks()
  forgetOpens()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})


/** A copy of the visit form of test-apps/visits' page (client/main.js); change both together. */
function VisitForm({ id }: { id: string }) {
  const calls = usePlatform()
  const at = `/api/table/visits.visit/${id}`
  const visit = usePlatformRead<{ title: string; site: string | null; lead: string | null; updated_at: string }>(at)
  const [site, setSite] = useState<string | null>(null)
  const [lead, setLead] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  useEffect(() => { if (visit.data) { setSite(visit.data.site); setLead(visit.data.lead) } }, [visit.data])
  if (!visit.data) return <p>Loading…</p>
  const save = async () => { await calls.patch(at, { site, lead, updated_at: visit.data!.updated_at }); setSaid('Saved') }
  return (
    <section data-testid="visit-form">
      <RecordPicker table="visits.site" name="site" label="Site" value={site} onChange={setSite} />
      <PersonPicker name="lead" label="Lead" value={lead} onChange={setLead} />
      <button type="button" onClick={save} data-testid="visit-save">Save</button>
      {said && <p data-testid="visit-said">{said}</p>}
    </section>
  )
}

async function onThePage(as: TestClient) {
  cleanup()
  // Which Tables the person may open is asked by the page's sign-in cookie, which a browser sends on its own; the test
  // server carries no cookies, so the page's own sign-in goes with that one question here.
  forgetOpens()
  const bridged = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => String(input) === '/api/navigable_tables'
    ? bridged(input, { ...init, headers: { Authorization: `Bearer ${as.token}` } })
    : bridged(input, init))
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><VisitForm id="VIS-1" /></PlatformProvider>)
  await screen.findByTestId('visit-form', {}, LONG)
}

const offered = () => screen.queryAllByTestId('link-option').map((option) => option.textContent)

function typeInto(picker: number, text: string) {
  const input = screen.getAllByRole('combobox')[picker]
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
}

async function savedAndShownInTheAdmin(as: TestClient, column: string, name: string) {
  fireEvent.click(screen.getByTestId('visit-save'))
  await screen.findByTestId('visit-said', {}, LONG)
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug('visits.visit')}/row/VIS-1`, as as Parameters<typeof renderApp>[1])
  await waitFor(() => expect(document.querySelector<HTMLInputElement>(`[data-field=${column}]`)).toHaveValue(name), LONG)
}

/** A role that may read people's names and nothing else of them, as a directory reader would hold. */
async function mayReadNames(admin: TestClient) {
  const person = await admin.get<{ columns: { row_id: string; column_name: string }[] }>('/api/table/Table/Person')
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Name Reader' } })
  await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'Name Reader', operation: 'read', column_rule: 'listed',
    columns: [{ target_column: person.columns.find((c) => c.column_name === 'full_name')!.row_id }] } })
}

async function theApp(admin: TestClient) {
  expect(await discoverPackages([VISITS])).toEqual([])
  await admin.post('/api/install_app', { name: 'visits' })
  await admin.post('/api/save_row', { table: 'visits.visit', row: { row_id: 'VIS-1', title: 'Check the gate' } })
}

scenario('A visit\'s site is picked by a few letters on the app\'s page', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the app "visits" with the sites "North Yard" and "South Dock"', async () => {
    await theApp(admin)
    await admin.post('/api/save_row', { table: 'visits.site', row: { row_id: 'S-NORTH', site_name: 'North Yard' } })
    await admin.post('/api/save_row', { table: 'visits.site', row: { row_id: 'S-SOUTH', site_name: 'South Dock' } })
  })
  await step('a visit planner on the app\'s page for the visit "VIS-1"', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
    await onThePage(planner)
  })
  await step('the visit planner types "Yard" into the site picker', () => typeInto(0, 'Yard'))
  await step('the visit planner is offered only "North Yard"', () => waitFor(() => expect(offered()).toEqual(['North Yard']), LONG))
  await step('the visit planner picks "North Yard" and saves the visit', () => { fireEvent.mouseDown(screen.getByText('North Yard')) })
  await step('the visit\'s site is "North Yard" in the Admin', () => savedAndShownInTheAdmin(planner, 'site', 'North Yard'))
}, 90_000)

scenario('A visit\'s chosen site opens from beside its box', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the app "visits" with the site "North Yard"', async () => {
    expect(await discoverPackages([VISITS])).toEqual([])
    await admin.post('/api/install_app', { name: 'visits' })
    await admin.post('/api/save_row', { table: 'visits.site', row: { row_id: 'S-NORTH', site_name: 'North Yard' } })
  })
  await step('the visit "VIS-1" at "North Yard"', async () => {
    await admin.post('/api/save_row', { table: 'visits.visit', row: { row_id: 'VIS-1', title: 'Check the gate', site: 'S-NORTH' } })
  })
  await step('a visit planner opens the app\'s page for the visit "VIS-1"', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
    await onThePage(planner)
  })
  await step('beside the site picker is a way to open "North Yard"', async () => {
    const way = await screen.findByTestId('link-open-site', {}, LONG)
    await waitFor(() => expect(way).toHaveAccessibleName('Open North Yard'), LONG)
    expect(way).toHaveAttribute('href', rowHref('visits.site', 'S-NORTH'))
  })
}, 90_000)

scenario('A visit\'s lead is picked by name on the app\'s page', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the people "Asha Rao" and "Ben Ortiz"', async () => {
    await theApp(admin)
    await createUser({ email: 'asha@example.test', fullName: 'Asha Rao' })
    await createUser({ email: 'ben@example.test', fullName: 'Ben Ortiz' })
  })
  await step('a visit planner who may read people\'s names', async () => {
    await mayReadNames(admin)
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner', 'Name Reader'] })
  })
  await step('the visit planner on the app\'s page for the visit "VIS-1"', () => onThePage(planner))
  await step('the visit planner types "Asha" into the lead picker', () => typeInto(1, 'Asha'))
  await step('the visit planner is offered "Asha Rao" by name', () => waitFor(() => expect(offered()).toEqual(['Asha Rao']), LONG))
  await step('the visit planner picks "Asha Rao" and saves the visit', () => { fireEvent.mouseDown(screen.getByText('Asha Rao')) })
  await step('the visit\'s lead is "Asha Rao" in the Admin', () => savedAndShownInTheAdmin(planner, 'lead', 'Asha Rao'))
}, 90_000)

scenario('Someone who may not look people up is told so', async ({ admin, createUser }, step) => {
  let planner: TestClient
  await step('the people "Asha Rao" and "Ben Ortiz"', async () => {
    await theApp(admin)
    await createUser({ email: 'asha@example.test', fullName: 'Asha Rao' })
    await createUser({ email: 'ben@example.test', fullName: 'Ben Ortiz' })
  })
  await step('a visit planner who may not read people', async () => {
    planner = await createUser({ email: 'planner@example.test', roles: ['Visit Planner'] })
  })
  await step('the visit planner on the app\'s page for the visit "VIS-1"', () => onThePage(planner))
  await step('the visit planner types "Asha" into the lead picker', () => typeInto(1, 'Asha'))
  await step('the visit planner is told they can\'t look people up here', async () => {
    expect(await screen.findByRole('alert', {}, LONG)).toHaveTextContent("You can't look people up here.")
  })
  await step('no one is offered', () => { expect(offered()).toEqual([]) })
}, 90_000)
