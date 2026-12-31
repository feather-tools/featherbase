// #1787: the person who asked closes a question nobody answered.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach } from 'vitest'
import { Comments, PlatformProvider, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { ORDER, answer, ask, conversationWorld, one } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { clearSession, setSession } from '../../src/lib/api'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'comments-and-history')
const LONG = { timeout: 15_000 }

beforeEach(() => sessionStorage.clear())
afterEach(() => {
  cleanup()
  clearSession()
  signPageCallsAs({})
})

scenario('Ravi answered first', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>, question!: string
  const why = () => screen.getByRole('textbox', { name: 'Why It Is No Longer Needed (Optional)' })
  await step(/^Asha is saying why/, async () => {
    w = await conversationWorld(admin, createUser)
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property: 'enable_discussion', value: 'true' } })
    question = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    setSession(w.asha.token!, { row_id: w.asha.user!, email: null, full_name: null })
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={pageCalls}><Comments table={w.racks.table} row={w.racks.row_id} /></PlatformProvider>)
    await userEvent.click(await screen.findByRole('button', { name: 'No Longer Needed' }, LONG))
    await userEvent.type(why(), 'Found it on the bill')
  })
  await step(/^Ravi answers/, () => answer(w.ravi, w.racks, question, 'The second one'))
  await step('Asha says that it is no longer needed', () => userEvent.click(screen.getByRole('button', { name: 'No Longer Needed' })))
  await step(/^it is refused because somebody has replied/, async () => {
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Someone has replied to this question now'), LONG)
    expect(why()).toHaveValue('Found it on the bill')
    expect((await one(w.asha, w.racks, 'Which supplier?'))!.question!.state).toBe('Answered')
  })
}, 60_000)
