// The visit page of test-apps/visits, for the scenarios of #1670. Its form is a copy of the page's (client/main.js imports
// the kit and React by bare name, which only the platform's import map resolves); change both together. Mounted with the
// page's own client and nothing declared, against the in-process server, as a person with the app's role.
import { join, resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useEffect, useState } from 'react'
import { afterEach, expect, vi } from 'vitest'
import { tableSlug } from 'shared'
import { PersonPicker, PlatformProvider, RecordPicker, forgetOpens, pageCalls, signPageCallsAs, usePlatform, usePlatformRead } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import type { TestClient } from 'feather-testing-postgres'
import { renderApp } from '../pg-test'

export const VISITS = join(resolve('../..'), 'test-apps/visits')
export const LONG = { timeout: 15_000 }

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
export function VisitForm({ id }: { id: string }) {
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

export async function onThePage(as: TestClient) {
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

export const offered = () => screen.queryAllByTestId('link-option').map((option) => option.textContent)

export function typeInto(picker: number, text: string) {
  const input = screen.getAllByRole('combobox')[picker]
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
}

export async function savedAndShownInTheAdmin(as: TestClient, column: string, name: string) {
  fireEvent.click(screen.getByTestId('visit-save'))
  await screen.findByTestId('visit-said', {}, LONG)
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug('visits.visit')}/row/VIS-1`, as as Parameters<typeof renderApp>[1])
  await waitFor(() => expect(document.querySelector<HTMLInputElement>(`[data-field=${column}]`)).toHaveValue(name), LONG)
}

/** A role that may read people's names and nothing else of them, as a directory reader would hold. */
export async function mayReadNames(admin: TestClient) {
  const person = await admin.get<{ columns: { row_id: string; column_name: string }[] }>('/api/table/Table/Person')
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Name Reader' } })
  await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Person', role: 'Name Reader', operation: 'read', column_rule: 'listed',
    columns: [{ target_column: person.columns.find((c) => c.column_name === 'full_name')!.row_id }] } })
}

export async function theApp(admin: TestClient) {
  expect(await discoverPackages([VISITS])).toEqual([])
  await admin.post('/api/install_app', { name: 'visits' })
  await admin.post('/api/save_row', { table: 'visits.visit', row: { row_id: 'VIS-1', title: 'Check the gate' } })
}
