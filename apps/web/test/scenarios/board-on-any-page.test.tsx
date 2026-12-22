// #1663: the platform's board on a package's page and in the Admin, on the same Table. The package's page is the
// kit's Board mounted alone, with no provider of its own and nothing declared, as a page of test-apps/planner would
// mount it; the Admin is the real Admin's board. Both against the in-process server, as a person with the app's roles.
// jsdom has no layout, so where a dragged card lands is stubbed.
import { join, resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { Board, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'board-calendar-and-timeline-views')
const PLANNER = join(resolve('../..'), 'test-apps/planner')
const JOBS = 'planner.job'
const LONG = { timeout: 15_000 }

afterEach(async () => {
  cleanup()
  // @ts-expect-error jsdom has no elementFromPoint; a drop installs one
  delete document.elementFromPoint
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

type Client = { token?: string; post<T>(path: string, body: unknown): Promise<T>; get<T>(path: string): Promise<T> }

/** The app's page: the kit's Board alone, signed in as the page's own client is (here, the tab's stored sign-in). */
async function onThePage(as: Client) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><Board table={JOBS} /></PlatformProvider>)
  return screen.findByTestId('kanban-view', {}, LONG)
}

async function inTheAdmin(as: Client) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(JOBS)}/view/kanban`, as as Parameters<typeof renderApp>[1])
  return screen.findByTestId('kanban-view', {}, LONG)
}

const under = async (stage: string, title: string) =>
  waitFor(() => expect(within(screen.getByTestId(`kanban-column-${stage}`)).getByText(title)).toBeInTheDocument(), LONG)

async function move(title: string, to: string) {
  const card = (await screen.findByText(title, {}, LONG)).closest('[data-testid="kanban-card"]') as HTMLElement
  await waitFor(() => expect(card).toHaveAttribute('data-movable', 'true'), LONG)
  document.elementFromPoint = () => screen.getByTestId(`kanban-column-${to}`)
  fireEvent.pointerDown(card)
  fireEvent.pointerUp(screen.getByTestId('kanban-view'))
}

async function aJob(admin: Client) {
  expect(await discoverPackages([PLANNER])).toEqual([])
  await admin.post('/api/install_app', { name: 'planner' })
  await admin.post('/api/save_row', { table: JOBS, row: { row_id: 'JOB-FENCE', title: 'Paint the fence', stage: 'Open' } })
}

scenario('A card moved on a package\'s page shows moved in the Admin, and the other way round', async ({ admin, createUser }, step) => {
  let planner: Client
  await step('a Job of the app "planner" in the stage "Open"', async () => {
    await aJob(admin)
    planner = await createUser({ email: 'planner@example.test', roles: ['Planner'] })
  })
  await step('a planner moves the Job to "Doing" on the app\'s page', async () => {
    await onThePage(planner)
    await under('Open', 'Paint the fence')
    await move('Paint the fence', 'Doing')
    await under('Doing', 'Paint the fence')
  })
  await step('the Admin\'s board shows the Job under "Doing"', async () => {
    await inTheAdmin(planner)
    await under('Doing', 'Paint the fence')
  })
  await step('the planner moves the Job to "Done" in the Admin', async () => {
    await move('Paint the fence', 'Done')
    await under('Done', 'Paint the fence')
  })
  await step('the app\'s page shows the Job under "Done"', async () => {
    await onThePage(planner)
    await under('Done', 'Paint the fence')
  })
}, 90_000)

scenario("Someone who may only read sees cards they can't move", async ({ admin, createUser }, step) => {
  let reader: Client
  await step('a Job of the app "planner" in the stage "Open"', () => aJob(admin))
  await step("a person who may read the app's Jobs but not change them", async () => {
    reader = await createUser({ email: 'reader@example.test', roles: [] })
  })
  await step("that person opens the app's board", async () => { await onThePage(reader) })
  await step('the Job is shown under "Open"', () => under('Open', 'Paint the fence'))
  await step("its card can't be dragged", async () => {
    const card = screen.getByText('Paint the fence').closest('[data-testid="kanban-card"]') as HTMLElement
    expect(card).toHaveAttribute('data-movable', 'false')
    document.elementFromPoint = () => screen.getByTestId('kanban-column-Done')
    fireEvent.pointerDown(card)
    fireEvent.pointerUp(screen.getByTestId('kanban-view'))
    await new Promise((settle) => setTimeout(settle, 300))
    await under('Open', 'Paint the fence')
    expect((await admin.get<{ stage: string }>(`/api/table/${JOBS}/JOB-FENCE`)).stage).toBe('Open')
  })
}, 90_000)
