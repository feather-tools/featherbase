// #1896: files are attached where people comment, on an app's page as in the-writing-box.test.tsx. Which files a comment may
// name, and who sees them, is the server's: apps/server/test/record-files.test.ts.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { Comments, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { deleteStored } from 'server/src/storage'
import { ORDER, READER, conversationWorld, say } from 'server/test/conversation-world'
import { grantRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { clearSession, setSession } from '../../src/lib/api'
import { nothingWritten } from '../comment-box'
import { pickedFile, useNodeMultipart } from '../node-multipart'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'comments-and-history')
const LONG = { timeout: 15_000 }
type World = Awaited<ReturnType<typeof conversationWorld>>
/** Stored files are real files that outlive the rollback. */
let stored: string[] = []
beforeEach(() => sessionStorage.clear())
afterEach(async () => { cleanup(); clearSession(); signPageCallsAs({}); for (const url of stored) await deleteStored(url); stored = [] })

const box = () => within(screen.getByRole('region', { name: 'Write' }))
async function ashaHasOpen(...[admin, createUser]: Parameters<typeof conversationWorld>): Promise<World> {
  const w = await conversationWorld(admin, createUser)
  await grantRole(admin, { role: READER, table: 'File', can_read: true, can_create: true })
  for (const property of ['enable_discussion', 'enable_files']) await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property, value: 'true' } })
  await useNodeMultipart()
  return w
}
async function draw(w: World) {
  setSession(w.asha.token!, { row_id: w.asha.user!, email: null, full_name: null })
  signPageCallsAs({ storedSignIn: true })
  render(<PlatformProvider calls={pageCalls}><Comments table={w.racks.table} row={w.racks.row_id} /></PlatformProvider>)
  await screen.findByRole('button', { name: 'Attach Files' }, LONG)
}
async function drop(w: World, name: string) {
  const panel = screen.getByTestId('activity-timeline'), dataTransfer = { types: ['Files'], files: [pickedFile(name)] }
  expect(fireEvent.dragOver(panel, { dataTransfer })).toBe(false)
  expect(screen.getByTestId('drop-here')).toBeVisible()
  fireEvent.drop(panel, { dataTransfer })
  await box().findByRole('link', { name }, LONG)
  const files = await filesOf(w)
  stored = files.map((file) => file.file_url)
}
const filesOf = async (w: World) => (await w.asha.get<{ files: { file_name: string; file_url: string }[] }>(`/api/files/${encodeURIComponent(w.racks.table)}/${w.racks.row_id}`)).files

scenario('Asha comments on a file she drops', async ({ admin, createUser }, step) => {
  let w!: World
  await step('Asha has the order "Racks" open', async () => { w = await ashaHasOpen(admin, createUser); await draw(w) })
  await step('she drops "quote.txt" on its comments and history, and posts "The price is final"', async () => {
    await drop(w, 'quote.txt')
    expect(screen.queryByTestId('drop-here')).toBeNull()
    await userEvent.type(box().getByTestId('comment-input'), 'The price is final')
    await userEvent.click(box().getByRole('button', { name: 'Post Comment' }))
  })
  await step('"quote.txt" is one of the files of "Racks"', async () => expect(await filesOf(w)).toMatchObject([{ file_name: 'quote.txt' }]))
  await step('"The price is final" shows "quote.txt" under it', async () => {
    const comment = await screen.findByRole('article', { name: /^Comment by Asha/ }, LONG)
    expect(comment).toHaveTextContent('The price is final')
    expect(within(comment).getByRole('link', { name: 'quote.txt' })).toBeVisible()
    // It is there once, not also as an entry of its own.
    expect(screen.getAllByRole('link', { name: 'quote.txt' })).toHaveLength(1)
  })
  await step('looking at the files alone still shows it', async () => {
    await userEvent.click(screen.getByRole('button', { name: 'View' }))
    await userEvent.click(screen.getByRole('button', { name: 'Files' }))
    expect(screen.getByText('The price is final')).toBeVisible()
  })
}, 60_000)

scenario('Asha leaves a file without a comment', async ({ admin, createUser }, step) => {
  let w!: World
  await step('Asha has the order "Racks" open, with the comment "Which supplier?"', async () => {
    w = await ashaHasOpen(admin, createUser)
    await say(w.ravi, w.racks, 'Which supplier?')
    await draw(w)
  })
  await step('she drops "quote.txt" on its comments and history, and writes nothing', async () => {
    await drop(w, 'quote.txt')
    await userEvent.click(box().getByRole('button', { name: 'Done' }))
    await waitFor(() => expect(nothingWritten()).toBe(true))
  })
  await step('the history says that Asha attached "quote.txt"', async () => {
    const entry = await screen.findByTestId('activity-file')
    expect(entry).toHaveTextContent(/Asha Rao attached a file/)
    expect(within(entry).getByRole('link', { name: 'quote.txt' })).toBeVisible()
  })
  await step('looking at the files alone leaves out "Which supplier?"', async () => {
    await userEvent.click(screen.getByRole('button', { name: 'View' }))
    await userEvent.click(screen.getByRole('button', { name: 'Files' }))
    expect(screen.getByText('Which supplier?')).not.toBeVisible()
    expect(screen.getByTestId('activity-file')).toBeVisible()
  })
}, 60_000)
