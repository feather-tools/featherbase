// starred-records (#1683): the star on an app's own page, proved in the real Repairs page, and where a starred
// record opens for someone who can't use the Admin. The Admin's own screens are in starred-records.test.tsx.
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, vi } from 'vitest'
import { STARRED_PATH } from 'shared'
import { REPAIRS } from 'server/test/made-up-app'
import { Repairs } from 'server/test/repairs-world'
import { grantRole, makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { api } from '../../src/lib/api'
import { onPlatformChange, STARS_TOPIC, pageCalls, platformCallsForThisPage, platformCallsOf } from '@featherbase/ui-kit'
import { test as base, renderApp } from '../pg-test'
import { chooseRepair, listed, openRepair, openRepairs, repairOpens } from '../repairs-page'
import { barOver, closeBar, left, recordOpen } from '../app-with-bar'

configure({ asyncUtilTimeout: 10_000 })
const test = base.extend(REPAIRS.pinning)
const scenario = scenarioFor(test, 'starred-records')
const ALARM = 'Freezer alarm'
const CALL = 'Call the electrician'

beforeEach(() => { vi.stubGlobal('scrollTo', () => {}) })
// This process also loads the Admin's client, which would be the default: Repairs gets its own page's, as in a browser.
const asAPackagePage = () => platformCallsForThisPage(pageCalls)
afterEach(() => { closeBar(); cleanup(); platformCallsForThisPage(platformCallsOf(api)); vi.unstubAllGlobals(); vi.restoreAllMocks() })

const titles = async (r: Repairs) => (await r.people.Anjali!.get<{ stars: { title: string }[] }>('/api/stars')).stars.map((s) => s.title)

scenario('Star a repair in Repairs', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step(/in the user's list in Repairs/, async () => {
    await r.report(ALARM)
    asAPackagePage()
    await openRepairs(r.people.Anjali!)
    await screen.findByRole('list', { name: 'Repairs' })
    await waitFor(() => expect(document.querySelector('[data-repair]')).not.toBeNull())
  })
  await step('the user stars it there', async () => {
    const star = await listed(r.repair.row_id).findByRole('button', { name: `Star: ${ALARM}` })
    await waitFor(() => expect(star).toBeEnabled())
    const sent = vi.spyOn(globalThis, 'fetch')
    fireEvent.click(star)
    // It goes out as the tab's own sign-in, from the version of Repairs this page was built for.
    await waitFor(() => expect(sent.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]?.headers).toMatchObject({
      Authorization: `Bearer ${r.people.Anjali!.token}`, 'X-Featherbase-App-Version': expect.stringContaining(`repairs@${REPAIRS.version}`) }))
  })
  await step(/both show it as starred/, async () => {
    await waitFor(() => expect(listed(r.repair.row_id).getByRole('button', { name: `Star: ${ALARM}` })).toHaveAttribute('aria-pressed', 'true'))
    chooseRepair(r.repair.row_id)
    await repairOpens(r.repair.row_id)
    const page = within(openRepair()!)
    await waitFor(() => expect(page.getByRole('button', { name: `Star: ${ALARM}` })).toHaveAttribute('aria-pressed', 'true'))
  })
  await step(/among the user's starred records/, async () => { await waitFor(async () => expect(await titles(r)).toEqual([ALARM])) })
})

scenario('Someone without the Admin opens a starred repair', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step("the user can't use the Admin", async () => {
    await r.setup()
    expect(await r.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step(/has starred the repair/, async () => {
    await r.report(ALARM)
    await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
    await grantRole(admin, { table: 'Star Errand', role: 'All', can_read: true })
    await r.people.Anjali!.put('/api/stars', { table: 'repairs.repair', row_id: r.repair.row_id })
    await r.people.Anjali!.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  })
  await step('the user opens their starred records', async () => { await renderApp(STARRED_PATH, r.people.Anjali!) })
  await step('"Freezer alarm" leads to its page in Repairs', async () => {
    const page = within(await screen.findByTestId('starred-page'))
    expect(await page.findByRole('link', { name: ALARM })).toHaveAttribute('href', `/repairs/?repair=${r.repair.row_id}`)
  })
  await step(/is plain text/, async () => {
    const page = within(await screen.findByTestId('starred-page'))
    expect(await page.findByText(CALL)).toBeInTheDocument()
    expect(page.queryByRole('link', { name: CALL })).toBeNull()
  })
})

scenario('Open a starred errand while in an app', async ({ admin, createUser }, step) => {
  const r = new Repairs(admin, createUser)
  await step("the user can't use the Admin", async () => {
    await r.setup()
    expect(await r.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: false } })
  })
  await step(/has starred the errand/, async () => {
    await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
    await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
    await grantRole(admin, { table: 'Star Errand', role: 'All', can_read: true })
    await r.people.Anjali!.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  })
  await step('the user opens it from the sidebar of an app', async () => {
    await openRepairs(r.people.Anjali!)
    const { sidebar } = barOver({ name: 'repairs', title: 'Repairs' }, r.people.Anjali!)
    const unfold = await sidebar.findByRole('button', { name: /starred records$/ })
    if (unfold.getAttribute('aria-expanded') !== 'true') fireEvent.click(unfold)
    fireEvent.click(await sidebar.findByRole('link', { name: CALL }))
  })
  await step('the errand is shown, still in that app', async () => {
    await recordOpen(new RegExp(`^${CALL}`))
    expect(window.location.pathname).toBe('/repairs/')
    expect(left).toEqual([])
  })
}, 60_000)

test('a row shared with someone does not send their starred repair to the Admin', async ({ admin, createUser }) => {
  const r = new Repairs(admin, createUser)
  await r.report(ALARM)
  await makeTable(admin, { name: 'Star Errand', id_pattern: 'prompt', title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: 'Star Errand', row: { row_id: 'E-1', title: CALL } })
  await grantRole(admin, { table: 'Star Errand', role: 'All', can_read: true })
  await admin.post('/api/save_row', { table: 'Share', row: { share_table: 'Star Errand', share_name: 'E-1', person: r.people.Anjali!.user, read: true } })
  // Any shared row lets a person into the Admin; an app may share rows itself, as Repairs does.
  expect(await r.people.Anjali!.get('/api/whoami')).toMatchObject({ capabilities: { admin: true, manage: false } })
  await r.people.Anjali!.put('/api/stars', { table: 'repairs.repair', row_id: r.repair.row_id })
  await r.people.Anjali!.put('/api/stars', { table: 'Star Errand', row_id: 'E-1' })
  await renderApp(STARRED_PATH, r.people.Anjali!)
  const page = within(await screen.findByTestId('starred-page'))
  await waitFor(() => expect(page.getByRole('link', { name: ALARM })).toHaveAttribute('href', `/repairs/?repair=${r.repair.row_id}`))
  expect(page.getByRole('link', { name: CALL })).toHaveAttribute('href', expect.stringContaining('/admin/table/'))
})

test("a repair changed in Repairs has the page's sidebar read its stars again", async ({ admin, createUser }) => {
  const r = new Repairs(admin, createUser)
  await r.report(ALARM)
  asAPackagePage()
  await openRepairs(r.people.Farida!, `?repair=${r.repair.row_id}`)
  await repairOpens(r.repair.row_id)
  const heard: string[] = []
  const stop = onPlatformChange((topics) => heard.push(...topics))
  fireEvent.click(await screen.findByRole('button', { name: 'Start' }))
  await waitFor(() => expect(heard).toContain(STARS_TOPIC))
  stop()
})
