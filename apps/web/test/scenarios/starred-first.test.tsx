// starred-records (#1910): the star on every row of an app's list, and the starred ones first, on a page of the app
// "planner" that names its Table of Jobs and nothing else, against the in-process server.
import { screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { RecordList, ToastProvider } from '@featherbase/ui-kit'
import { scenarioFor } from 'server/test/scenario'
import { test, expect, onScreen } from '../pg-test'
import { installApps, leaveApps, openPage } from '../saved-choice-page'

const scenario = scenarioFor(test, 'starred-records')
const JOBS = 'planner.job', LONG = { timeout: 15_000 }
const [FENCE, GATE, YARD] = ['Paint the fence', 'Fix the gate', 'Sweep the yard'] as const

beforeEach(() => sessionStorage.clear())
afterEach(leaveApps)

const planner = (createUser: CreateUserFn, name = 'asha') => createUser({ email: `${name}@example.test`, roles: ['Planner'] })
/** Jobs in the order the list has them: a Table's own order is the last changed first. */
async function jobs(admin: TestClient, ...titles: string[]) {
  await installApps(admin, 'planner')
  for (const [i, title] of [...titles.entries()].reverse()) await admin.post('/api/save_row', { table: JOBS, row: { row_id: `JOB-${i + 1}`, title, stage: 'Open' } })
}
const starIt = (as: TestClient, n: number) => as.put('/api/stars', { table: JOBS, row_id: `JOB-${n}` })
async function open(as: TestClient) {
  openPage('planner', as, { page: <ToastProvider><RecordList table={JOBS} opensFirst={false} /></ToastProvider> })
  await screen.findByTestId('record-list', {}, LONG)
  await waitFor(() => { for (const star of screen.getAllByTestId('star')) expect(star).toBeEnabled() }, LONG)
}
const rows = () => screen.getAllByTestId('row').map((row) => within(row).getAllByRole('link')[0]!.textContent)
const starred = () => screen.getAllByTestId('star').filter((star) => star.getAttribute('aria-pressed') === 'true').map((star) => star.getAttribute('aria-label'))
/** The rows of the list, from the top. */
const inOrder = (...titles: string[]) => onScreen().step(`the list is ${titles.join(', ')}`, () => waitFor(() => expect(rows()).toEqual(titles), LONG))
const starredFirst = () => onScreen().clickButton('Sort').click('Starred First')

scenario('Star a Job in an app that sets nothing up', async ({ admin, createUser }, step) => {
  let asha!: TestClient
  await step(/the app "planner", which only names its Table/, async () => { await jobs(admin, FENCE, GATE); asha = await planner(createUser); await open(asha) })
  await step('the user stars "Fix the gate" in its list', () => onScreen().clickButton(`Star: ${GATE}`))
  await step("\"Fix the gate\" is among the user's starred records", () => waitFor(async () =>
    expect((await asha.get<{ stars: { title: string }[] }>('/api/stars')).stars.map((star) => star.title)).toEqual([GATE]), LONG))
  await step('the list keeps its order, and no Job is opened by it', async () => {
    await inOrder(FENCE, GATE)
    expect(screen.queryByTestId('beside')).toBeNull()
    expect(starred()).toEqual([`Star: ${GATE}`])
  })
  await step('the Job opened beside the list shows it too', async () => {
    await onScreen().clickLink(GATE)
    const panel = within(await screen.findByTestId('record-panel', {}, LONG))
    expect(await panel.findByRole('button', { name: `Star: ${GATE}` }, LONG)).toHaveAttribute('aria-pressed', 'true')
  })
})

scenario('Put one Job on the top', async ({ admin, createUser }, step) => {
  let asha!: TestClient
  await step(/has starred "Sweep the yard", the last of three/, async () => {
    await jobs(admin, FENCE, GATE, YARD); asha = await planner(createUser); await starIt(asha, 3); await open(asha)
    await inOrder(FENCE, GATE, YARD)
  })
  await step('the user chooses "Starred First" from the Sort menu', () => starredFirst())
  await step('"Sweep the yard" is the first, and the others keep their order', () => inOrder(YARD, FENCE, GATE))
  await step('it is still so when the user opens the list again', async () => {
    await waitFor(async () => expect(JSON.stringify(await asha.get('/api/app_choices/planner'))).toContain('list.starredFirst'), LONG)
    // As on another device: only the server knows.
    sessionStorage.clear(); localStorage.clear()
    await open(asha)
    await inOrder(YARD, FENCE, GATE)
  })
})

scenario("The top is each person's own", async ({ admin, createUser }, step) => {
  await step('Asha has starred "Sweep the yard" and has chosen "Starred First"', async () => {
    await jobs(admin, FENCE, GATE, YARD)
    const asha = await planner(createUser)
    await starIt(asha, 3); await open(asha); await starredFirst()
    await inOrder(YARD, FENCE, GATE)
    await waitFor(async () => expect(JSON.stringify(await asha.get('/api/app_choices/planner'))).toContain('list.starredFirst'), LONG)
  })
  await step('Ravi opens the same list', async () => open(await planner(createUser, 'ravi')))
  await step("Ravi's list has its ordinary order, and no star", async () => { await inOrder(FENCE, GATE, YARD); expect(starred()).toEqual([]) })
})

scenario('Starred first within a sort', async ({ admin, createUser }, step) => {
  await step(/has starred "Sweep the yard" and "Fix the gate"/, async () => {
    await jobs(admin, FENCE, GATE, YARD)
    const asha = await planner(createUser)
    await starIt(asha, 2); await starIt(asha, 3); await open(asha); await starredFirst()
  })
  await step('the user sorts the Jobs by "Title"', () => onScreen().clickButton('Starred first. Sort').click('Title'))
  await step('the order is "Fix the gate", "Sweep the yard", "Paint the fence"', () => inOrder(GATE, YARD, FENCE))
})
