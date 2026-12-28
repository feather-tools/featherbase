// #1827: the box a comment is written in, on an app's page as in unsent-comments.test.tsx.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { Comments, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { ORDER, conversationWorld, one, yesterday } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { clearSession, setSession } from '../../src/lib/api'
import { commentBox, nothingWritten } from '../comment-box'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'comments-and-history')
const LONG = { timeout: 15_000 }
beforeEach(() => sessionStorage.clear())
afterEach(() => { cleanup(); clearSession(); signPageCallsAs({}) })

const box = () => within(screen.getByRole('region', { name: 'Write' }))
const press = (name: string) => userEvent.click(box().getByRole('button', { name }))
async function writing(...[admin, createUser]: Parameters<typeof conversationWorld>) {
  const w = await conversationWorld(admin, createUser)
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property: 'enable_discussion', value: 'true' } })
  setSession(w.asha.token!, { row_id: w.asha.user!, email: null, full_name: null })
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><Comments table={w.racks.table} row={w.racks.row_id} /></PlatformProvider>)
  await screen.findByRole('region', { name: 'Write' }, LONG)
  expect(nothingWritten()).toBe(true)
  return w
}

scenario("Asha's words become a decision", async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step('Asha is writing the comment "We buy the tall racks" on the order "Racks"', async () => {
    w = await writing(admin, createUser)
    await userEvent.type(await commentBox(), 'We buy the tall racks')
  })
  await step('she chooses Decision and presses Record Decision', async () => { await press('Decision'); await press('Record Decision') })
  await step('"We buy the tall racks" is a decision on "Racks"', () => waitFor(async () => expect((await one(w.asha, w.racks, 'We buy the tall racks'))?.kind).toBe('Decision'), LONG))
  await step('the box to write in is one line again', () => waitFor(() => expect(nothingWritten()).toBe(true), LONG))
}, 60_000)

scenario('Asha chooses Ravi and a day', async ({ admin, createUser }, step) => {
  await step('Asha is writing the question "Which supplier?" on the order "Racks"', async () => {
    await writing(admin, createUser)
    await press('Question')
    await userEvent.type(await commentBox(), 'Which supplier?')
  })
  await step('she chooses Ravi, and needs it by 31-Dec-2030', async () => {
    await userEvent.type(box().getByRole('combobox', { name: 'Who Is It For?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: /Ravi Nair/ }, LONG))
    fireEvent.change(box().getByLabelText('Needed By (Optional)'), { target: { value: '2030-12-31' } })
  })
  await step('she reads "Ravi is told now. If nobody has answered by 31-Dec-2030, both of you get a reminder."', () =>
    expect(box().getByText('Ravi is told now. If nobody has answered by 31-Dec-2030, both of you get a reminder.')).toBeVisible())
}, 60_000)

scenario('A day that has passed', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step('Asha is writing the question "Which supplier?" to Ravi on the order "Racks"', async () => {
    w = await writing(admin, createUser)
    await press('Question')
    await userEvent.type(await commentBox(), 'Which supplier?')
    await userEvent.type(box().getByRole('combobox', { name: 'Who Is It For?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: /Ravi Nair/ }, LONG))
  })
  await step('she needs it by yesterday, and asks it', async () => {
    fireEvent.change(box().getByLabelText('Needed By (Optional)'), { target: { value: yesterday() } })
    await press('Ask Question')
  })
  await step('she reads "That day has passed. Choose today or a later day."', () => expect(box().getByText('That day has passed. Choose today or a later day.')).toBeVisible())
  await step('the question is not on "Racks"', async () => expect(await one(w.asha, w.racks, 'Which supplier?')).toBeUndefined())
}, 60_000)

scenario('What Asha posts is seen', async ({ admin, createUser }, step) => {
  await step('Asha looks at the notes of the order "Racks" alone', async () => {
    await writing(admin, createUser)
    await userEvent.click(screen.getByRole('button', { name: 'View' }))
    await userEvent.click(screen.getByRole('button', { name: 'Notes' }))
    await userEvent.click(screen.getByRole('button', { name: 'View' }))
    expect(screen.getByText('Showing only notes')).toBeVisible()
  })
  await step('she posts the comment "They arrived"', async () => { await userEvent.type(await commentBox(), 'They arrived'); await press('Post Comment') })
  await step('"They arrived" is in the history, which shows everything again', async () => {
    await waitFor(() => expect(screen.getByRole('article', { name: /^Comment by Asha/ })).toBeVisible(), LONG)
    expect(screen.queryByText(/^Showing only/)).toBeNull()
  })
}, 60_000)
