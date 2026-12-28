// #1826: a question says where it stands to whoever reads it, on its record in the Admin.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach } from 'vitest'
import { tableSlug } from 'shared'
import { makeTable } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'comments-and-history')
const ORDER = 'Standing Order'
const LONG = { timeout: 15_000 }
afterEach(cleanup)

type Saved = { row_id: string }
const say = (as: TestClient, ref_name: string, content: string, more: object = {}) => as.post<Saved>('/api/save_row', { table: 'Comment', row: { ref_table: ORDER, ref_name, content, ...more } })
async function world(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: ORDER, title_column: 'title', columns: ['title'] })
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property: 'enable_discussion', value: 'true' } })
  const person = (name: string) => createUser({ email: `${name.split(' ')[0]!.toLowerCase()}-1826@example.test`, fullName: name, roles: ['System Manager'] })
  const asha = await person('Asha Pillai'), ravi = await person('Ravi Nair'), meena = await person('Meena Joseph')
  const { row_id: racks } = await admin.post<Saved>('/api/save_row', { table: ORDER, row: { title: 'Racks' } })
  const question = await say(asha, racks, 'Which supplier?', { kind: 'Question', asked_of: ravi.user, needed_by: '2030-12-31' })
  return { ravi, meena, racks, question }
}
async function read(as: TestClient, racks: string) {
  cleanup()
  await renderApp(`/featherbase/admin/table/${tableSlug(ORDER)}/row/${racks}`, as)
  await screen.findByTestId('form-view', {}, LONG)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  return screen.findByRole('article', { name: 'Question by Asha Pillai' }, LONG)
}

scenario('A question waits for Ravi', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof world>>
  let forRavi = ''
  await step('Asha asked Ravi "Which supplier?" on the order "Racks", needed by 31-Dec-2030', async () => { w = await world(admin, createUser) })
  await step('Ravi and Meena read "Racks"', async () => {
    const question = await read(w.ravi, w.racks)
    await within(question).findByRole('button', { name: 'Reply' }, LONG)
    forRavi = question.textContent!
    await read(w.meena, w.racks)
  })
  await step('Ravi sees "Waiting for you, by 31-Dec-2030" with Reply under the question', () => expect(forRavi).toMatch(/for Ravi Nair.*Waiting for you, by 31-Dec-2030.*Which supplier\?.*Reply/))
  await step('Meena sees "Waiting for Ravi, by 31-Dec-2030"', () => waitFor(() => expect(screen.getByRole('article', { name: 'Question by Asha Pillai' })).toHaveTextContent('Waiting for Ravi, by 31-Dec-2030')))
}, 90_000)

scenario('Ravi has answered', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof world>>
  let question!: HTMLElement
  await step('Asha asked Ravi "Which supplier?" on the order "Racks", Ravi replied "The second one" and Meena added "I agree"', async () => {
    w = await world(admin, createUser)
    await say(w.ravi, w.racks, 'The second one', { reply_to: w.question.row_id })
    await say(w.meena, w.racks, 'I agree', { reply_to: w.question.row_id })
  })
  await step('Meena reads "Racks"', async () => { question = await read(w.meena, w.racks) })
  await step('the question says "Answered", with Ravi\'s "The second one" under it', async () => {
    await waitFor(() => expect(question).toHaveTextContent(/Answered.*Which supplier\?/))
    expect(within(question).getByRole('group', { name: 'Answer by Ravi Nair' })).toHaveTextContent('The second one')
    expect(question).not.toHaveTextContent('I agree')
  })
  await step('"I agree" shows once she opens the other replies', async () => {
    await userEvent.click(within(question).getByRole('button', { name: 'Show 1 Reply' }))
    expect(question).toHaveTextContent('I agree')
  })
}, 90_000)
