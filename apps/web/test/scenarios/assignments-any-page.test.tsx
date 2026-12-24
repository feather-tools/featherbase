// #1658: who a record is assigned to, on an app's page and in the Admin. The page is the kit's Assignments mounted
// alone, with nothing declared, as a page of test-apps/other mounts it; the Admin is the real Admin's form.
import { join, resolve } from 'node:path'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { Assignments, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { assignTo } from '../pick-person'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'assignments-tags-and-rules')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }
type Admin = Parameters<typeof renderApp>[1]

afterEach(async () => {
  cleanup()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** A Task of the app "other", which everyone signed in may read, on a Table that offers assigning. */
async function aTask(admin: Admin) {
  expect(await discoverPackages([OTHER])).toEqual([])
  await admin.post('/api/install_app', { name: 'other' })
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'other.task', property: 'enable_assignments', value: 'true' } })
  return (await admin.post<{ row_id: string }>('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-COLD', quantity: 3 } })).row_id
}

/** The app's page, signed in as the page's own client is (here, the tab's stored sign-in). */
async function onThePage(as: Admin, row: string) {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  // pageCalls named: this test process also loads the Admin's client module, which makes the Admin's the default
  render(<PlatformProvider calls={pageCalls}><Assignments table="other.task" row={row} /></PlatformProvider>)
  return screen.findByTestId('assignments-panel', {}, LONG)
}

async function inTheAdmin(as: Admin, row: string) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug('other.task')}/row/${row}`, as)
  await screen.findByTestId('form-view', {}, LONG)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  return screen.findByTestId('assignments-panel', {}, LONG)
}

/** Each assignee's name; who they are beside it (#1810) depends on the viewer. */
const names = (panel: HTMLElement) => within(panel).queryAllByTestId('assignee').map((a) =>
  a.textContent.slice(0, a.textContent.length - (within(a).queryByTestId('person-meta')?.textContent.length ?? 0)))
/** What the bell tells a person. */
const told = async (person: Admin) => (await person.get<{ count: number }>('/api/unread_count')).count

scenario("A row assigned on an app's page is assigned in the Admin too", async ({ admin, createUser }, step) => {
  let row = ''
  const priya = await createUser({ email: 'priya-aap@example.com', fullName: 'Priya Aap', roles: [] })
  const alex = await createUser({ email: 'alex-aap@example.com', fullName: 'Alex Aap', roles: [] })
  await step('a Task of the app "other", whose Table offers assigning', async () => { row = await aTask(admin) })
  // No role of the app's gives this: what an administrator grants so that an ordinary person may assign.
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Aap Assigner' } })
  await grantRole(admin, { table: 'ToDo', role: 'Aap Assigner', can_create: true })
  const user = await createUser({ email: 'user-aap@example.com', fullName: 'User Aap', roles: ['Aap Assigner'] })

  await step("the user assigns the Task to Priya on the app's page", async () => {
    // Nobody is assigned yet: the part shows once the server has said this person may assign.
    const panel = await onThePage(user, row)
    await assignTo(panel, 'Priya')
    await waitFor(() => expect(names(panel)).toEqual(['Priya Aap']), LONG)
    expect(within(panel).getByTestId('assign-to')).toHaveValue('')
  })
  await step("the Admin's form for the Task shows it is assigned to Priya", async () => {
    const panel = await inTheAdmin(admin, row)
    await waitFor(() => expect(names(panel)).toEqual(['Priya Aap']), LONG)
    expect(within(panel).getByRole('link', { name: /^Priya Aap/ })).toHaveAttribute('href', expect.stringContaining(priya.user!))
  })
  await step('Priya is told', async () => { expect(await told(priya)).toBe(1) })
  await step('the user assigns the Task to Alex in the Admin', async () => {
    const panel = screen.getByTestId('assignments-panel')
    await assignTo(panel, 'alex-aap@example.com')
    await waitFor(() => expect(names(panel)).toEqual(['Priya Aap', 'Alex Aap']), LONG)
  })
  await step("the app's page shows Priya and Alex", async () => {
    const panel = await onThePage(user, row)
    await waitFor(() => expect(names(panel)).toEqual(['Priya Aap', 'Alex Aap']), LONG)
  })
  await step('Alex is told', async () => { expect(await told(alex)).toBe(1) })
}, 90_000)

scenario('Assign by name', async ({ admin, createUser }, step) => {
  let row = '', user!: Admin, panel!: HTMLElement
  const priya = await createUser({ email: 'priya-aap3@example.com', fullName: 'Priya Aap', roles: [] })
  await step("a user who may assign Tasks but may not read people's records", async () => {
    row = await aTask(admin)
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Aap Assigner' } })
    await grantRole(admin, { table: 'ToDo', role: 'Aap Assigner', can_create: true })
    user = await createUser({ email: 'user-aap3@example.com', fullName: 'User Aap', roles: ['Aap Assigner'] })
    expect((await user.fetch(`/api/table/Person/${priya.user}`)).ok).toBe(false)
  })
  await step('the user looks for "priya" in the assign box, chooses Priya and assigns', async () => {
    panel = await onThePage(user, row)
    await assignTo(panel, 'priya')
  })
  await step("the Task is on Priya's own list of assignments", async () => {
    await waitFor(async () => expect((await admin.get<{ data: unknown[] }>('/api/table/ToDo?fields=["reference_name","allocated_to"]')).data)
      .toMatchObject([{ reference_name: row, allocated_to: priya.user }]), LONG)
  })
  await step('the Task shows the user it is assigned to Priya by name', async () => {
    await waitFor(() => expect(names(panel)).toEqual(['Priya Aap']), LONG)
    expect(within(panel).queryByRole('link')).toBeNull()
  })
}, 90_000)

scenario('Someone who may not assign only sees the names', async ({ admin, createUser }, step) => {
  let row = '', user!: Admin, panel!: HTMLElement
  await step('a Task of the app "other" assigned to Priya', async () => {
    row = await aTask(admin)
    const priya = await createUser({ email: 'priya-aap2@example.com', fullName: 'Priya Aap', roles: [] })
    await admin.post('/api/assign', { table: 'other.task', row_id: row, assign_to: priya.user })
  })
  await step('a user who can open the Task but whose role does not let them assign', async () => {
    user = await createUser({ email: 'looker-aap@example.com', fullName: 'Looker Aap', roles: [] })
    expect(await user.get(`/api/table/other.task/${row}:capabilities`)).toMatchObject({ assign: false })
  })
  await step("the user opens the Task on the app's page", async () => { panel = await onThePage(user, row) })
  await step("the user sees Priya's name and no way to assign the Task", async () => {
    await waitFor(() => expect(names(panel)).toEqual(['Priya Aap']), LONG)
    // Priya's own record is not theirs to open.
    expect(within(panel).queryByRole('link')).toBeNull()
    expect(screen.queryByTestId('assign-to')).toBeNull()
    expect(screen.queryByTestId('assign-submit')).toBeNull()
  })
}, 90_000)
