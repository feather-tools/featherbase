// #1793: a record's history read by day, with real rows moved back in time.
process.env.TZ = 'Asia/Kolkata'

import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { tableSlug } from 'shared'
import { fmtDate, timelineDayKey } from '@featherbase/ui-kit'
import { sql } from 'server/src/db'
import { tableRelation } from 'server/src/table-engine'
import { makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'comments-and-history')
const STORE = 'Day Store'
const LONG = { timeout: 15_000 }
const OLD = new Date('2025-12-30T10:50:00Z')
const yesterday = (hour: number) => { const day = new Date(); day.setDate(day.getDate() - 1); day.setHours(hour, 0, 0, 0); return day }

// The test page has no layout to scroll.
beforeEach(() => { Element.prototype.scrollIntoView = () => {} })
afterEach(() => { cleanup(); Reflect.deleteProperty(Element.prototype, 'scrollIntoView'); history.replaceState(null, '', location.pathname) })

async function world(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: STORE, title_column: 'title', columns: ['title', 'status', 'city'] })
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: STORE, property: 'enable_discussion', value: 'true' } })
  const person = (name: string) => createUser({ email: `${name.split(' ')[0]!.toLowerCase()}-1793@example.test`, fullName: name, roles: ['System Manager'] })
  return { meena: await person('Meena Joseph'), ravi: await person('Ravi Nair') }
}
type Saved = { row_id: string; updated_at: string }
const raise = (as: TestClient, title = 'Lakeside') => as.post<Saved>('/api/save_row', { table: STORE, row: { title, status: 'Open', city: 'Kochi' } })
const change = (as: TestClient, { row_id, updated_at }: Saved, values: object) => as.post<Saved>('/api/save_row', { table: STORE, row: { row_id, updated_at, ...values } })
const say = (as: TestClient, { row_id }: Saved, content: string, more: object = {}) => as.post<Saved>('/api/save_row', { table: 'Comment', row: { ref_table: STORE, ref_name: row_id, content, ...more } })
const commentedOn = (id: string, at: Date) => sql`update comment set created_at = ${at} where row_id = ${id}`

async function open(as: TestClient, { row_id }: Saved, at = '') {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(STORE)}/row/${row_id}${at}`, as)
  await screen.findByTestId('form-view', {}, LONG)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  return screen.findByTestId('activity-timeline', {}, LONG)
}
const day = (name: RegExp) => screen.getByRole('region', { name })
const daysShown = () => within(screen.getByTestId('activity-timeline')).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent!)
async function view(group: string, choice: string) {
  await userEvent.click(screen.getByRole('button', { name: 'View' }))
  await userEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: choice }))
  await userEvent.click(screen.getByRole('button', { name: 'View' }))
}

scenario('What happened on a certain day', async ({ admin, createUser }, step) => {
  let store!: Saved
  await step('Meena raised the store "Lakeside" on 30-Dec-2025, and changed its status and then its city on the day before today', async () => {
    const { meena } = await world(admin, createUser)
    store = await raise(meena)
    await change(meena, await change(meena, store, { status: 'Closed' }), { city: 'Kollam' })
    await sql`update ${sql(await tableRelation(STORE))} set created_at = ${OLD} where row_id = ${store.row_id}`
    await sql`update version set created_at = case when data::text like '%Kollam%' then ${yesterday(11)}::timestamptz else ${yesterday(10)}::timestamptz end where ref_name = ${store.row_id}`
  })
  await step('the user reads its history', () => open(admin, store))
  await step('the day before today is headed "Yesterday" and comes before "Tuesday, 30-Dec-2025"', async () => {
    const short = fmtDate(timelineDayKey(yesterday(10)))
    await waitFor(() => expect(daysShown()).toHaveLength(2))
    expect(daysShown()[0]).toMatch(new RegExp(`^Yesterday, ${short.slice(0, 6)}`))
    expect(daysShown()[1]).toBe('Tuesday, 30-Dec-2025')
  })
  await step('under "Yesterday" Meena is named once, above both changes, the city first', () => {
    expect(within(day(/^Yesterday/)).getAllByRole('link', { name: 'Meena Joseph' })).toHaveLength(1)
    expect(within(day(/^Yesterday/)).getAllByTestId('activity-version').map((line) => line.textContent)).toEqual(['Meena JosephCityKochi → Kollam11:00 am', 'StatusOpen → Closed10:00 am'])
  })
  await step('each change has its time beside it, and no date', () => expect(within(day(/^Yesterday/)).getAllByTestId('activity-time').map((time) => time.textContent)).toEqual(['11:00 am', '10:00 am']))
}, 90_000)

scenario('Fold the days that are over', async ({ admin, createUser }, step) => {
  let ravi!: TestClient, store!: Saved
  await step('the store "Lakeside" has a question to Ravi from 30-Dec-2025, still open, and a change made today', async () => {
    const people = await world(admin, createUser)
    ravi = people.ravi
    store = await raise(people.meena)
    await commentedOn((await say(people.meena, store, 'Who has the key?', { kind: 'Question', asked_of: ravi.user })).row_id, OLD)
    await change(people.meena, store, { city: 'Kollam' })
  })
  await step('the user folds the days', async () => { await open(ravi, store); await waitFor(() => expect(daysShown()).toHaveLength(2)); await view('Days', 'Folded') })
  await step('today stays open', () => expect(within(day(/^Today/)).getByText('Kollam')).toBeVisible())
  await step('"Tuesday, 30-Dec-2025" shows "1 question waiting" and not the question', () => {
    expect(day(/^Tuesday, 30-Dec-2025/)).toHaveTextContent('1 question waiting')
    expect(screen.queryByRole('article')).toBeNull()
  })
  await step('opening that day shows the question, and Ravi can still answer it', async () => {
    await userEvent.click(screen.getByRole('button', { name: /^Tuesday, 30-Dec-2025/ }))
    const question = within(screen.getByRole('article', { name: /^Question/ }))
    expect(question.getByText('Who has the key?')).toBeVisible()
    await userEvent.click(await question.findByRole('button', { name: 'Reply' }, LONG))
    await userEvent.type(question.getByRole('textbox'), 'I do.')
    await userEvent.click(question.getByRole('button', { name: 'Reply' }))
    await waitFor(() => expect(question.getAllByTestId('comment-content').map((words) => words.textContent)).toEqual(['Who has the key?', 'I do.']), LONG)
  })
}, 90_000)

scenario('The choice is remembered', async ({ admin, createUser }, step) => {
  let meena!: TestClient, other!: Saved
  await step('the user chose to read the oldest first', async () => {
    ({ meena } = await world(admin, createUser))
    other = await raise(meena, 'Hilltop')
    await commentedOn((await say(meena, other, 'It jams')).row_id, OLD)
    await open(meena, await raise(meena))
    await view('Order', 'Oldest first')
    await waitFor(async () => expect((await meena.get<{ choices: unknown }>('/api/app_choices/featherbase')).choices).toMatchObject({ 'comments.order': 'Oldest first' }))
  })
  await step('the user opens the history of another record', async () => { await open(meena, other) })
  await step('the oldest day comes first, and the box to write in is at the end', async () => {
    await waitFor(() => expect(daysShown()).toEqual(['Tuesday, 30-Dec-2025', expect.stringMatching(/^Today/)]))
    const box = await screen.findByRole('region', { name: 'Write' })
    expect(day(/^Today/).compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
}, 90_000)

scenario('Only the questions', async ({ admin, createUser }, step) => {
  let store!: Saved, meena!: TestClient
  const words = () => screen.queryAllByRole('article').map((entry) => within(entry).getAllByTestId('comment-content')[0]!.textContent)
  await step('the store "Lakeside" has a comment "It jams" and a question "Since when?"', async () => {
    const people = await world(admin, createUser)
    meena = people.meena
    store = await raise(meena)
    await say(meena, store, 'It jams')
    await say(meena, store, 'Since when?', { kind: 'Question', asked_of: people.ravi.user })
  })
  await step('the user looks at its questions alone', async () => { await open(meena, store); await waitFor(() => expect(words()).toHaveLength(2)); await view('Show', 'Questions') })
  await step('the history says it shows only questions, and "It jams" is not in it', () => {
    expect(screen.getByText('Showing only questions')).toBeVisible()
    expect(words()).toEqual(['Since when?'])
  })
  await step('the user opens the history again', async () => { await open(meena, store) })
  await step('it shows everything', async () => {
    await waitFor(() => expect(words()).toEqual(['Since when?', 'It jams']))
    expect(screen.queryByText(/Showing only/)).toBeNull()
  })
}, 90_000)

scenario('A link into a folded day', async ({ admin, createUser }, step) => {
  let store!: Saved, meena!: TestClient, comment = ''
  await step('the user keeps the days folded, and the store "Lakeside" has a comment "It jams" from 30-Dec-2025 and a change made today', async () => {
    ({ meena } = await world(admin, createUser))
    await meena.put('/api/app_choices/featherbase/comments.days', { value: 'Folded' })
    store = await raise(meena)
    comment = (await say(meena, store, 'It jams')).row_id
    await commentedOn(comment, OLD)
    await change(meena, store, { city: 'Kollam' })
  })
  await step('the user follows a link to "It jams"', async () => { history.replaceState(null, '', `#comment-${comment}`); await open(meena, store, `#comment-${comment}`) })
  await step('"Tuesday, 30-Dec-2025" is open and shows "It jams"', async () => {
    await waitFor(() => expect(within(day(/^Tuesday, 30-Dec-2025/)).getByText('It jams')).toBeVisible(), LONG)
    expect(screen.getByRole('button', { name: /^Tuesday, 30-Dec-2025/ })).toHaveAttribute('aria-expanded', 'true')
  })
}, 90_000)

scenario('Meena looks at what she did', async ({ admin, createUser }, step) => {
  let store!: Saved, as!: TestClient
  await step('Ravi changed the city of the store "Lakeside", and Meena commented "It jams" on it', async () => {
    const { meena, ravi } = await world(admin, createUser)
    as = meena
    store = await raise(admin)
    await change(ravi, store, { city: 'Kollam' })
    await say(meena, store, 'It jams')
  })
  await step('Meena looks at what she did there', async () => { await open(as, store); await view('By', 'Me') })
  await step('the history says it shows only what she did, with "It jams" and without the change', () => {
    expect(screen.getByText('Showing only what you did')).toBeVisible()
    expect(screen.getByText('It jams')).toBeVisible()
    expect(screen.queryByText('Kollam', { selector: '[data-testid=activity-diff] *' })).toBeNull()
  })
  await step('she shows everything again', () => userEvent.click(screen.getByRole('button', { name: 'Show everything' })))
  await step('the change is there too', () => expect(screen.getByText('Kollam', { selector: '[data-testid=activity-diff] *' })).toBeVisible())
}, 60_000)
