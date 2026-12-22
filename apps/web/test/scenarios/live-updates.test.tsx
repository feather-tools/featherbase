// #1672: a package's page stays current. The page is the app's own small component reading a Task through the kit,
// with `live`, beside the kit's Tags; its reads are signed in as the page's own client is (the tab's stored sign-in).
// In-process server. The socket is the realtime bridge, carrying the server's own events: it signs nothing in and
// checks no one, so who is told what, and the socket's sign-in by the cookie, are proven over real sockets in
// apps/server/test/realtime.test.ts.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach } from 'vitest'
import { PlatformProvider, Tags, pageCalls, signPageCallsAs, usePlatformRead } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { createUserWithRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { bridgeRealtime } from '../realtime-bridge'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'live-updates')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }
const TASK = `/api/table/${encodeURIComponent('other.task')}/TASK-LIVE`
let stopBridge: ReturnType<typeof bridgeRealtime> | undefined

afterEach(async () => {
  cleanup()
  stopBridge?.()
  stopBridge = undefined
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** The app's own page: the Task's quantity, kept current, and its tags. */
function TaskPage() {
  const task = usePlatformRead<{ quantity?: number }>(TASK, { live: { table: 'other.task', row: 'TASK-LIVE' } })
  return (
    <div>
      <p data-testid="task-quantity">{task.data?.quantity ?? ''}</p>
      <Tags table="other.task" row="TASK-LIVE" />
    </div>
  )
}

scenario("A Task kept current on a package's page", async ({ admin, createUser }, step) => {
  const setQuantity = async (quantity: number) => {
    const row = await admin.get<Record<string, unknown>>(TASK)
    await admin.post('/api/save_row', { table: 'other.task', row: { ...row, quantity } })
  }
  const quantity = () => screen.getByTestId('task-quantity')

  await step('a Task of the app "other" open on the app\'s page, with its tags', async () => {
    expect(await discoverPackages([OTHER])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    await admin.post('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-LIVE', quantity: 1 } })
    const reader = await createUserWithRole(admin, createUser, { role: 'Live Task Reader', table: 'other.task', can_read: true })
    stopBridge = bridgeRealtime()
    localStorage.setItem('fc_token', reader.token!)
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={pageCalls}><TaskPage /></PlatformProvider>)
    await waitFor(() => expect(quantity()).toHaveTextContent('1'), LONG)
    await screen.findByTestId('tags-panel', {}, LONG)
    // watching for real: the server has the page's channels
    await waitFor(() => expect(JSON.parse(document.documentElement.dataset.realtimeChannels ?? '[]')).toContain('row:other.task:TASK-LIVE'), LONG)
  })
  await step("someone else changes the Task's quantity", () => setQuantity(2))
  await step('the page shows the new quantity without a reload', async () => {
    await waitFor(() => expect(quantity()).toHaveTextContent('2'), LONG)
  })
  await step('someone else tags the Task', async () => {
    await admin.post('/api/tags', { table: 'other.task', row_id: 'TASK-LIVE', tag: 'urgent' })
  })
  await step('the page shows the tag without a reload', async () => {
    await waitFor(() => expect(within(screen.getByTestId('tags-panel')).getAllByTestId('tag-chip').map((c) => c.firstChild?.textContent)).toEqual(['urgent']), LONG)
  })
  await step("the page's connection drops and the Task changes meanwhile", async () => {
    stopBridge!.cut()
    await setQuantity(3)
  })
  await step('once the page is connected again it shows the newest quantity', async () => {
    await waitFor(() => expect(quantity()).toHaveTextContent('3'), LONG)
  })
}, 90_000)
