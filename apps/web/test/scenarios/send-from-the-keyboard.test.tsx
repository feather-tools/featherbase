// #1783: a conversation's words are sent with Cmd+Enter or Ctrl+Enter.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { Comments, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { ORDER, ask, conversationWorld, one } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { clearSession, setSession } from '../../src/lib/api'
import { test, expect } from '../pg-test'
import { startFinishKey } from '../../src/lib/finish-key'

// The page's entry puts the keys on; a part drawn by itself has none.
startFinishKey()

const scenario = scenarioFor(test, 'comments-and-history')
const LONG = { timeout: 15_000 }

beforeEach(() => sessionStorage.clear())
afterEach(() => {
  cleanup()
  clearSession()
  signPageCallsAs({})
})

scenario('Ravi answers without leaving the keyboard', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step(/^Asha asked Ravi/, async () => {
    w = await conversationWorld(admin, createUser)
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property: 'enable_discussion', value: 'true' } })
    await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
  })
  await step(/presses Ctrl\+Enter$/, async () => {
    setSession(w.ravi.token!, { row_id: w.ravi.user!, email: null, full_name: null })
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={pageCalls}><Comments table={w.racks.table} row={w.racks.row_id} /></PlatformProvider>)
    await userEvent.click(await screen.findByRole('button', { name: 'Reply' }, LONG))
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'The second one{Enter}They deliver on Friday{Control>}{Enter}{/Control}')
  })
  await step(/^the question is answered/, async () => {
    await waitFor(async () => expect((await one(w.asha, w.racks, 'Which supplier?'))?.question?.state).toBe('Answered'), LONG)
    expect((await one(w.asha, w.racks, 'The second one\nThey deliver on Friday'))?.reply_as).toBe('Answer')
  })
}, 60_000)
