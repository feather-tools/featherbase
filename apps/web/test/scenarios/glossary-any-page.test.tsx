// #1674: the kit's "?" beside a word on an app's page, mounted alone as a page of the made-up app "shelves" mounts it,
// against the in-process server. The Admin's "?" is the same component (apps/web/test/glossary.test.tsx).
import { resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { GlossaryHelp, PlatformProvider, pageCalls, signPageCallsAs, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { test, expect } from '../pg-test'
import { barOver, closeBar, noRecordOpen, recordOpen } from '../app-with-bar'

const scenario = scenarioFor(test, 'glossary')
const SHELVES = resolve('../..', 'test-apps/fixtures/shelves-v1')

afterEach(async () => {
  closeBar()
  cleanup()
  window.history.replaceState(null, '', '/')
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  thisPageIsTheAdmin()
  vi.restoreAllMocks()
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** The app's page, signed in as the page's own client is (here, the tab's stored sign-in). */
function openPage(as: TestClient) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  thisPageIsTheAdmin(false)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  render(
    <PlatformProvider calls={pageCalls}>
      <p data-testid="job">Job <GlossaryHelp table="shelves.assignment" column="job" /></p>
      <p data-testid="coverage">Coverage <GlossaryHelp word="coverage" /></p>
      <p data-testid="rota">Rota <GlossaryHelp word="Rota" /></p>
    </PlatformProvider>,
  )
}
const ask = async () => {
  await userEvent.click(await within(screen.getByTestId('job')).findByRole('button', { name: 'What is Shelf Lead?' }))
  return screen.findByRole('dialog', { name: 'Shelf Lead' })
}

scenario("A word's meaning on an app's page", async ({ admin, createUser }, step) => {
  let asha!: TestClient
  await step('a shelf-planning app that defines "Shelf Lead" for a shelf assignment\'s job, and "Coverage"', async () => {
    expect(await discoverPackages([SHELVES])).toEqual([])
    await admin.post('/api/install_app', { name: 'shelves' })
  })
  await step('its page offers help beside "Job", "Coverage" and "Rota"', () => {})
  await step('Asha, who cannot use the Admin, opens the page', async () => {
    asha = await createUser({ email: 'asha@example.test', roles: [] })
    expect(await asha.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
    window.history.replaceState(null, '', '/shelves/')
    barOver({ name: 'shelves', title: 'Shelves' }, asha)
    openPage(asha)
  })
  await step('there is help beside "Job" and "Coverage", and none beside "Rota"', async () => {
    await within(screen.getByTestId('job')).findByRole('button', { name: 'What is Shelf Lead?' })
    expect(within(screen.getByTestId('coverage')).getByRole('button', { name: 'What is Coverage?' })).toBeInTheDocument()
    expect(within(screen.getByTestId('rota')).queryByRole('button')).toBeNull()
  })
  await step('she asks what "Job" means', ask)
  await step('the meaning of "Shelf Lead" opens on the page, with no link to the glossary', async () => {
    const help = screen.getByRole('dialog', { name: 'Shelf Lead' })
    expect(help).toHaveTextContent("The person who keeps one aisle's shelves full and tidy for a shift.")
    expect(help).toHaveTextContent('Asha is Shelf Lead for aisle 4 on the morning shift.')
    // Once the page has asked whether she can use the Admin.
    await pageCalls.get('/api/whoami')
    expect(within(help).queryByRole('link', { name: 'Open in the glossary' })).toBeNull()
  })
  await step('"Shelf Lead" there is a link', () => {
    // The only one: nothing here leads to the glossary or the Admin.
    expect(within(screen.getByRole('dialog', { name: 'Shelf Lead' })).getAllByRole('link').map((link) => link.textContent)).toEqual(['Shelf Lead'])
  })
  await step('she opens it', async () => {
    const elsewhere = vi.spyOn(window, 'open').mockReturnValue(null)
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Shelf Lead' })).getByRole('link', { name: 'Shelf Lead' }))
    expect(elsewhere).not.toHaveBeenCalled()
  })
  await step("the term's record is shown inside the app, and the help is closed", async () => {
    const record = await recordOpen(/^Shelf Lead/)
    expect(window.location.pathname).toBe('/shelves/')
    expect(screen.queryByTestId('glossary-help-panel')).toBeNull()
    // Closing the record leaves her on the word she asked about.
    await userEvent.click(record.getByRole('button', { name: 'Close' }))
    await noRecordOpen()
    await waitFor(() => expect(screen.getByRole('button', { name: 'What is Shelf Lead?' })).toHaveFocus())
    closeBar()
  })
  await step('a System Manager asks the same', async () => { openPage(admin); await ask() })
  await step('the help links to "Shelf Lead" in the glossary, which opens in a new tab', async () => {
    const link = await waitFor(() => within(screen.getByRole('dialog')).getByRole('link', { name: 'Open in the glossary' }))
    const { terms } = await admin.get<{ terms: { id: string; term: string }[] }>('/api/glossary')
    expect(link).toHaveAttribute('href', `/featherbase/admin/glossary#term-${terms.find((t) => t.term === 'Shelf Lead')!.id}`)
    expect(link).toHaveAttribute('target', '_blank')
  })
})
