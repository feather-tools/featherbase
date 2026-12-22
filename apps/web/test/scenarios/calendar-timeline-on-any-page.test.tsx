// #1663: the platform's calendar and timeline on a package's page and in the Admin, on the same Table. The package's
// page is the kit's Calendar or Timeline mounted alone, with no provider of its own and nothing declared, as the page
// of test-apps/planner mounts them; the Admin is the real Admin's view. Both against the in-process server, as a person
// with the app's roles. jsdom has no layout, so where a dragged event lands is stubbed.
import { join, resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { ReactElement } from 'react'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { Calendar, PlatformProvider, Timeline, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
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

const pad = (n: number) => String(n).padStart(2, '0')
const now = new Date()
/** A day of this month, as the API writes a Date. */
const day = (d: number) => `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(d)}`

/** The app's page: one kit view alone, signed in as the page's own client is (here, the tab's stored sign-in). */
async function onThePage(as: Client, view: ReactElement, shown: string) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}>{view}</PlatformProvider>)
  return screen.findByTestId(shown, {}, LONG)
}

async function inTheAdmin(as: Client, view: 'calendar' | 'gantt', shown: string) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(JOBS)}/view/${view}`, as as Parameters<typeof renderApp>[1])
  return screen.findByTestId(shown, {}, LONG)
}

const onDay = async (d: number, title: string) =>
  waitFor(() => expect(within(screen.getByTestId(`cal-cell-${day(d)}`)).getByText(title)).toBeInTheDocument(), LONG)

const eventOf = (id: string) => document.querySelector(`[data-event="${id}"]`) as HTMLElement

async function moveEvent(id: string, to: number) {
  await waitFor(() => expect(eventOf(id)).toHaveAttribute('data-movable', 'true'), LONG)
  document.elementFromPoint = () => screen.getByTestId(`cal-cell-${day(to)}`)
  fireEvent.pointerDown(eventOf(id))
  fireEvent.pointerUp(screen.getByTestId('calendar-view'))
}

async function aJob(admin: Client, row: Record<string, unknown>) {
  expect(await discoverPackages([PLANNER])).toEqual([])
  await admin.post('/api/install_app', { name: 'planner' })
  await admin.post('/api/save_row', { table: JOBS, row: { row_id: 'JOB-FENCE', title: 'Paint the fence', ...row } })
}

scenario('An event moved on a package\'s page shows moved in the Admin, and the other way round', async ({ admin, createUser }, step) => {
  let planner: Client
  await step('a Job of the app "planner" that starts on the 3rd of this month', async () => {
    await aJob(admin, { starts_on: day(3) })
    planner = await createUser({ email: 'planner@example.test', roles: ['Planner'] })
  })
  await step('a planner moves the Job to the 10th on the app\'s page', async () => {
    await onThePage(planner, <Calendar table={JOBS} />, 'calendar-view')
    await onDay(3, 'Paint the fence')
    await moveEvent('JOB-FENCE', 10)
    await onDay(10, 'Paint the fence')
  })
  await step('the Admin\'s calendar shows the Job on the 10th', async () => {
    await inTheAdmin(planner, 'calendar', 'calendar-view')
    await onDay(10, 'Paint the fence')
  })
  await step('the planner moves the Job to the 12th in the Admin', async () => {
    await moveEvent('JOB-FENCE', 12)
    await onDay(12, 'Paint the fence')
  })
  await step('the app\'s page shows the Job on the 12th', async () => {
    await onThePage(planner, <Calendar table={JOBS} />, 'calendar-view')
    await onDay(12, 'Paint the fence')
  })
}, 90_000)

scenario('A bar stretched on a package\'s page shows stretched in the Admin', async ({ admin, createUser }, step) => {
  let planner: Client
  await step('a Job of the app "planner" from the 3rd to the 5th of this month', async () => {
    await aJob(admin, { starts_on: day(3), ends_on: day(5) })
    planner = await createUser({ email: 'planner@example.test', roles: ['Planner'] })
  })
  await step('a planner stretches the Job\'s bar to end on the 8th on the app\'s page', async () => {
    await onThePage(planner, <Timeline table={JOBS} />, 'gantt-view')
    const handle = await screen.findByTestId('gantt-resize-JOB-FENCE', {}, LONG)
    // Three days of 40 pixels to the right.
    fireEvent.pointerDown(handle, { clientX: 0 })
    fireEvent.pointerMove(screen.getByTestId('gantt-view'), { clientX: 120 })
    fireEvent.pointerUp(screen.getByTestId('gantt-view'))
    await waitFor(() => expect(screen.getByTestId('gantt-bar-JOB-FENCE')).toHaveAttribute('data-end', day(8)), LONG)
  })
  await step('the Admin\'s timeline shows the Job from the 3rd to the 8th', async () => {
    await inTheAdmin(planner, 'gantt', 'gantt-view')
    const bar = await screen.findByTestId('gantt-bar-JOB-FENCE', {}, LONG)
    await waitFor(() => expect(bar).toHaveAttribute('data-start', day(3)), LONG)
    expect(screen.getByTestId('gantt-bar-JOB-FENCE')).toHaveAttribute('data-end', day(8))
  })
}, 90_000)

scenario("Someone who may only read can't move an event", async ({ admin, createUser }, step) => {
  let reader: Client
  await step('a Job of the app "planner" that starts on the 3rd of this month', () => aJob(admin, { starts_on: day(3) }))
  await step("a person who may read the app's Jobs but not change them", async () => {
    reader = await createUser({ email: 'reader@example.test', roles: [] })
  })
  await step("that person opens the app's calendar", async () => { await onThePage(reader, <Calendar table={JOBS} />, 'calendar-view') })
  await step('the Job is shown on the 3rd', () => onDay(3, 'Paint the fence'))
  await step("its event can't be dragged", async () => {
    expect(eventOf('JOB-FENCE')).toHaveAttribute('data-movable', 'false')
    document.elementFromPoint = () => screen.getByTestId(`cal-cell-${day(10)}`)
    fireEvent.pointerDown(eventOf('JOB-FENCE'))
    fireEvent.pointerUp(screen.getByTestId('calendar-view'))
    await new Promise((settle) => setTimeout(settle, 300))
    await onDay(3, 'Paint the fence')
    expect((await admin.get<{ starts_on: string }>(`/api/table/${JOBS}/JOB-FENCE`)).starts_on.slice(0, 10)).toBe(day(3))
  })
}, 90_000)
