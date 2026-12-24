// #1777: words not sent yet are kept for their record and their writer. The app's page is the kit's Comments alone, as
// in comments-panel.test.tsx, and the Admin its real form; signing in and out are the Admin's own.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { rowHref } from 'shared'
import { Comments, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { makeClient, type TestClient } from 'feather-testing-postgres'
import { issueSession } from 'server/src/auth'
import { WORK, actAsWorld, exit, removeActAsApps, start } from 'server/test/act-as-app'
import { ORDER, STORE, conversationWorld, one, say, type Place } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { sandboxRequest } from 'server/test/pg-test-shared'
import { clearSession, setSession } from '../../src/lib/api'
import { test, expect, renderApp } from '../pg-test'

const scenario = scenarioFor(test, 'comments-and-history')
const LONG = { timeout: 15_000 }

beforeEach(() => sessionStorage.clear())
afterEach(async () => {
  cleanup()
  clearSession()
  signPageCallsAs({})
  await removeActAsApps()
})

const signIn = (as: TestClient) => setSession(as.token!, { row_id: as.user!, email: null, full_name: null })
/** The same person with a new sign-in. */
const again = async (who: TestClient) => makeClient({ request: sandboxRequest }, (await issueSession(who.user!)).token, who.user)

const discussed = async (admin: TestClient, ...tables: string[]) => {
  for (const table_name of tables) await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name, property: 'enable_discussion', value: 'true' } })
}
async function world(admin: TestClient, createUser: Parameters<typeof conversationWorld>[1]) {
  const w = await conversationWorld(admin, createUser)
  await discussed(admin, ORDER, STORE)
  return w
}

/** Opens a record's comments on an app's page, as whoever is signed in, once they may write there. */
async function open(record: Place) {
  cleanup()
  // as a page load would: nothing read before is held
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><Comments table={record.table} row={record.row_id} /></PlatformProvider>)
  await screen.findByRole('region', { name: 'Write' }, LONG)
}
const box = () => within(screen.getByRole('region', { name: 'Write' }))
const written = () => box().getByTestId('comment-input')
const press = (name: string, inside: Pick<typeof screen, 'getByRole'> = screen) => userEvent.click(inside.getByRole('button', { name }))
const comment = (words: string) => within(screen.getByText(words, { selector: '[data-testid="comment-content"]' }).closest('article')!)

scenario('A question waits on its record', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step(/^Asha is writing the question/, async () => {
    w = await world(admin, createUser)
    signIn(w.asha)
    await open(w.racks)
    await press('Question', box())
    await userEvent.type(box().getByRole('combobox', { name: 'Who Is It For?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: /Ravi Nair/ }, LONG))
    await userEvent.type(written(), 'Which supplier?')
  })
  await step('she opens the store "Lakeside"', () => open(w.lakeside))
  await step('she has nothing written there', () => {
    expect(written()).toHaveValue('')
    expect(box().queryByRole('combobox', { name: 'Who Is It For?' })).toBeNull()
  })
  await step('she goes back to "Racks"', () => open(w.racks))
  await step(/for Ravi is there to send$/, async () => {
    expect(written()).toHaveValue('Which supplier?')
    expect(box().getByRole<HTMLInputElement>('combobox', { name: 'Who Is It For?' }).value).toMatch(/^Ravi Nair/)
    await press('Ask', box())
    await waitFor(async () => expect((await one(w.asha, w.racks, 'Which supplier?'))?.question?.with.name).toBe('Ravi Nair'), LONG)
  })
}, 60_000)

scenario('Started in an app, finished in the Admin', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step(/^Asha is writing the reply/, async () => {
    w = await world(admin, createUser)
    await say(w.ravi, w.racks, 'The racks came late')
    signIn(w.asha)
    await open(w.racks)
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'By two days')
  })
  await step('she opens "Racks" in the Admin', async () => {
    cleanup()
    await renderApp(rowHref(w.racks.table, w.racks.row_id), w.asha)
    await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }, LONG))
  })
  await step('the reply "By two days" is there to send', async () => {
    expect(await screen.findByRole('textbox', { name: 'Your Reply' }, LONG)).toHaveValue('By two days')
    await press('Reply')
    await waitFor(async () => expect((await one(w.asha, w.racks, 'By two days'))?.reply_to).toBe((await one(w.asha, w.racks, 'The racks came late'))!.row_id), LONG)
  })
}, 60_000)

scenario('Sent words are gone', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step(/left, and came back to it$/, async () => {
    w = await world(admin, createUser)
    signIn(w.asha)
    await open(w.racks)
    await userEvent.type(written(), 'Which supplier?')
    await open(w.lakeside)
    await open(w.racks)
    expect(written()).toHaveValue('Which supplier?')
  })
  await step('she sends it, leaves again and comes back', async () => {
    await userEvent.click(box().getByTestId('comment-submit'))
    await screen.findByText('Which supplier?', { selector: '[data-testid="comment-content"]' }, LONG)
    await waitFor(() => expect(written()).toHaveValue(''))
    await open(w.lakeside)
    await open(w.racks)
  })
  await step('she has nothing written on "Racks"', () => expect(written()).toHaveValue(''))
}, 60_000)

scenario('Ravi signs in after Asha', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step(/^Asha is writing/, async () => {
    w = await world(admin, createUser)
    signIn(w.asha)
    await open(w.racks)
    await userEvent.type(written(), 'Ask for a discount')
  })
  await step('she signs out and Ravi signs in, in the same tab', async () => {
    cleanup()
    clearSession()
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('discount')
    signIn(w.ravi)
    await open(w.racks)
  })
  await step('Ravi has nothing written on "Racks"', () => expect(written()).toHaveValue(''))
  await step('Ravi signs out and Asha signs in again', async () => {
    cleanup()
    clearSession()
    signIn(await again(w.asha))
    await open(w.racks)
  })
  await step('Asha has nothing written on "Racks"', () => expect(written()).toHaveValue(''))
}, 60_000)

scenario('Priya acts as Meena', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof actAsWorld>>, record!: Place
  await step(/^Priya, who may act as Meena, is writing/, async () => {
    // each person reads only their own work, so one both can open is shared through a Table everyone reads
    w = await actAsWorld(admin, createUser, (manifest) => { for (const p of manifest.permissions) if (p.table === WORK) p.own_rows_only = false })
    await discussed(admin, WORK)
    record = { table: WORK, row_id: (await w.meena.post<{ row_id: string }>('/api/save_row', { table: WORK, row: { row_id: 'shelf', title: 'Count the shelf' } })).row_id }
    signIn(w.priya)
    await open(record)
    await userEvent.type(written(), 'Count it again')
  })
  await step('she acts as Meena', async () => { await start(w.priya, w.meena.user); await open(record) })
  await step('nothing is written on the row', async () => {
    expect(written()).toHaveValue('')
    await userEvent.type(written(), 'Written as Meena')
  })
  await step('she stops acting as Meena', async () => { await exit(w.priya); await open(record) })
  await step('"Count it again" is there to send', () => expect(written()).toHaveValue('Count it again'))
}, 60_000)

scenario('Someone changed the comment meanwhile', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>, id!: string
  await step(/^Asha is changing her comment/, async () => {
    w = await world(admin, createUser)
    id = await say(w.asha, w.racks, 'Ten racks')
    signIn(w.asha)
    await open(w.racks)
    await userEvent.click(comment('Ten racks').getByRole('button', { name: 'More' }))
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    const edit = screen.getByRole('textbox', { name: 'Your Comment' })
    await userEvent.clear(edit)
    await userEvent.type(edit, 'Twelve racks')
    expect(screen.queryByText(/changed after you began/)).toBeNull()
  })
  await step(/^a System Manager changed the comment/, async () => {
    await open(w.lakeside)
    const { updated_at } = (await one(admin, w.racks, 'Ten racks')) as unknown as { updated_at: string }
    await admin.post('/api/save_row', { table: 'Comment', row: { row_id: id, updated_at, content: 'Eleven racks' } })
  })
  await step('she goes back to "Racks"', () => open(w.racks))
  await step(/^she sees "Eleven racks"/, async () => {
    const mine = comment('Eleven racks')
    expect(mine.getByRole('textbox', { name: 'Your Comment' })).toHaveValue('Twelve racks')
    expect(mine.getByText(/changed after you began/)).toBeInTheDocument()
    await press('Save', mine)
    await waitFor(async () => expect((await one(w.asha, w.racks, 'Twelve racks'))?.row_id).toBe(id), LONG)
  })
}, 60_000)
