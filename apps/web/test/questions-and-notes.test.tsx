// #1654: the Questions And Notes page and its sidebar row, against the real server. What each list holds is
// questions-and-notes' own scenarios (apps/server/test/scenarios).
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, onTestFinished, vi } from 'vitest'
import { fmtDay } from '@featherbase/ui-kit'
import { QUESTIONS_AND_NOTES_PATH, rowHref } from 'shared'
import { ORDER, answer, ask, conversationWorld, follow, one, say } from 'server/test/conversation-world'
import { connectAgent, issueToken } from 'server/test/agent-driver'
import { scenarioFor } from 'server/test/scenario'
import { test, renderApp } from './pg-test'
import { bridgeRealtime } from './realtime-bridge'

configure({ asyncUtilTimeout: 10_000 })
const items = () => screen.findAllByTestId('collected-item')
const row = () => screen.findByTestId('sidebar-questions')

const scenario = scenarioFor(test, 'questions-and-notes')
scenario('Ravi answers from the page', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>
  await step('Asha asked Ravi "Which supplier?" on the order "Racks" and "Who has the key?" on the store "Lakeside"', async () => {
    w = await conversationWorld(admin, createUser)
    await ask(w.asha, w.racks, w.ravi, 'Which supplier?', { needed_by: '2020-01-02' })
    await ask(w.asha, w.lakeside, w.ravi, 'Who has the key?')
  })
  await step('Ravi opens Questions And Notes and answers "Which supplier?" there', async () => {
    renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
    expect(await screen.findByRole('tab', { name: 'Questions To Me 2' })).toBeInTheDocument()
    const [late] = await items()
    for (const words of ['Which supplier?', ORDER, 'Asha Rao', '02-Jan-2020', 'Overdue']) expect(late).toHaveTextContent(words)
    expect(within(late!).getByRole('link', { name: 'Racks' })).toHaveAttribute('href', expect.stringContaining(w.racks.row_id))
    // Ravi may not open Asha, so the name is plain text.
    expect(within(late!).queryByRole('link', { name: 'Asha Rao' })).toBeNull()
    expect(within(await row()).getByText('2')).toBeInTheDocument()

    await userEvent.click(within(late!).getByRole('button', { name: 'Open this question' }))
    await userEvent.click(within(late!).getByRole('button', { name: 'Reply' }))
    await userEvent.type(within(late!).getByRole('textbox'), 'The second one')
    await userEvent.click(within(late!).getByRole('button', { name: 'Reply' }))
    expect(await screen.findByText('Sent. Asha can now mark it as answered or ask again.')).toBeInTheDocument()
  })
  await step("the sidebar's number goes from 2 to 1", async () => {
    await waitFor(async () => expect(within(await row()).getByText('1')).toBeInTheDocument())
    expect(screen.getByRole('tab', { name: 'Questions To Me 1' })).toBeInTheDocument()
  })
  await step('Asha sees "Which supplier?" as answered', async () => {
    expect((await one(w.asha, w.racks, 'Which supplier?'))!.question!.state).toBe('Answered')
  })
})

scenario('The question is closed while Ravi writes', async ({ admin, createUser }, step) => {
  let w!: Awaited<ReturnType<typeof conversationWorld>>, id!: string
  const words = () => screen.getByRole('textbox', { name: 'Your Reply' })
  await step(/is writing a reply under it/, async () => {
    w = await conversationWorld(admin, createUser)
    id = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
    await answer(w.ravi, w.racks, id, 'The second one')
    const bridge = bridgeRealtime()
    onTestFinished(() => { bridge(); vi.unstubAllGlobals(); vi.restoreAllMocks() })
    renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
    await userEvent.click(await screen.findByRole('button', { name: 'Open this question' }))
    await userEvent.click(screen.getByRole('button', { name: 'Reply' }))
    await userEvent.type(words(), 'They also deliver')
    // Looking for something else, or at another list, loses nothing either.
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'nothing like it')
    expect(await screen.findByText('Nothing Found')).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search' }))
    await waitFor(() => expect(words()).toHaveValue('They also deliver'))
    await userEvent.click(screen.getByRole('tab', { name: 'My Notes 0' }))
    await userEvent.click(screen.getByRole('tab', { name: /^Questions To Me/ }))
    await waitFor(() => expect(words()).toHaveValue('They also deliver'))
  })
  let read!: ReturnType<typeof vi.spyOn>
  await step('Asha closes the question', async () => {
    read = vi.spyOn(globalThis, 'fetch')
    await w.asha.post(`/api/questions/${id}/close`, {})
  })
  await step(/with the reply as written/, async () => {
    await waitFor(() => expect(read.mock.calls.some(([url]: unknown[]) => String(url).includes('/api/questions_and_notes?'))).toBe(true))
    await new Promise((done) => setTimeout(done, 300))
    expect(words()).toHaveValue('They also deliver')
  })
  await step(/once Ravi cancels/, async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByText('Nothing Here')).toBeInTheDocument()
  })
})

test('the sidebar row unfolds to the waiting questions, stays unfolded, and each opens in its list', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await answer(w.ravi, w.racks, await ask(w.asha, w.racks, w.ravi, 'Which supplier?'), 'The second one')
  await ask(w.asha, w.lakeside, w.ravi, 'Who has the key?')
  renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
  await userEvent.click(await screen.findByRole('button', { name: 'Show the questions waiting for you' }))
  await userEvent.click(await screen.findByRole('link', { name: 'Who has the key?' }))
  const item = (await items()).find((i) => i.textContent!.includes('Who has the key?'))!
  expect(await within(item).findByRole('button', { name: 'Reply' })).toBeInTheDocument()
  expect(within(await row()).queryByRole('link', { name: 'Which supplier?' })).toBeNull()

  await waitFor(async () => expect(JSON.stringify(await w.ravi.get('/api/user_settings/__navigation'))).toContain('"questionsOpen":true'))
  cleanup()
  renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
  expect(await screen.findByRole('link', { name: 'Who has the key?' })).toBeInTheDocument()
})

test('notes are found by their words, and decisions by reach', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await say(w.asha, w.racks, 'Call before noon', { kind: 'Note' })
  await say(w.asha, w.lakeside, 'Repair form: https://example.com/form', { kind: 'Note' })
  await say(w.ravi, w.racks, 'We buy from the second one', { kind: 'Decision' })
  await say(w.ravi, w.lakeside, 'Closed on Sundays', { kind: 'Decision' })
  await follow(w.asha, w.lakeside, 'Only When Named')
  renderApp(QUESTIONS_AND_NOTES_PATH, w.asha)

  expect(await screen.findByText('Nothing Here')).toBeInTheDocument()
  await userEvent.click(await screen.findByRole('tab', { name: 'My Notes 2' }))
  for (const item of await items()) expect(within(item).getByText(fmtDay(new Date()))).toBeInTheDocument()
  expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Note', 'About', 'Written'])
  await userEvent.type(screen.getByRole('searchbox', { name: 'Search' }), 'repair')
  await waitFor(async () => expect(await items()).toHaveLength(1))
  expect(screen.getByRole('link', { name: 'https://example.com/form' })).toHaveAttribute('href', 'https://example.com/form')
  await userEvent.clear(screen.getByRole('searchbox', { name: 'Search' }))

  await userEvent.click(screen.getByRole('tab', { name: 'Decisions 1' }))
  await waitFor(async () => expect((await items()).map((i) => i.textContent)).toEqual([expect.stringContaining('We buy from the second one')]))
  await userEvent.click(screen.getByRole('button', { name: 'Every Record I Can Open' }))
  expect(await screen.findByRole('tab', { name: 'Decisions 2' })).toBeInTheDocument()
  expect(await items()).toHaveLength(2)
})

test('a link copied here opens the record, not this page', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const id = await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
  renderApp(`${QUESTIONS_AND_NOTES_PATH}#${id}`, w.ravi)
  const copied = vi.fn(async () => {})
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } })
  await userEvent.click(await screen.findByRole('button', { name: 'More' }))
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: copied } })
  await userEvent.click(await screen.findByRole('menuitem', { name: 'Copy Link' }))
  await screen.findByText('Link copied.')
  expect(copied).toHaveBeenCalledWith(expect.stringMatching(new RegExp(`/${w.racks.row_id}#comment-${id}$`)))

  // Its record opens showing the comment, not on the Form tab with the comment out of sight.
  cleanup()
  window.location.hash = `#comment-${id}`
  onTestFinished(() => { window.location.hash = '' })
  renderApp(rowHref(ORDER, w.racks.row_id), admin)
  expect(await screen.findByRole('tab', { name: 'Activity' })).toHaveAttribute('aria-selected', 'true')
})

test('an answer begun here is on its record, and one begun there is here (#1777)', async ({ admin, createUser }) => {
  sessionStorage.clear()
  onTestFinished(() => sessionStorage.clear())
  const w = await conversationWorld(admin, createUser)
  await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property: 'enable_discussion', value: 'true' } })
  await ask(w.asha, w.racks, w.ravi, 'Which supplier?')
  const words = () => screen.findByRole('textbox', { name: 'Your Reply' })
  renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
  await userEvent.click(await screen.findByRole('button', { name: 'Open this question' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Reply' }))
  await userEvent.type(await words(), 'The second')
  cleanup()
  renderApp(rowHref(w.racks.table, w.racks.row_id), w.ravi)
  await userEvent.click(await screen.findByRole('tab', { name: 'Activity' }))
  expect(await words()).toHaveValue('The second')
  await userEvent.type(await words(), ' one')
  cleanup()
  renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
  await userEvent.click(await screen.findByRole('button', { name: 'Open this question' }))
  expect(await words()).toHaveValue('The second one')
})

test('a list that could not be read is asked for again, and a long one shows more', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const kept = Array.from({ length: 52 }, (_, n) => `Note ${n + 1}`)
  for (const words of kept) await say(w.asha, w.racks, words, { kind: 'Note' })
  const real = globalThis.fetch
  let down = true
  const wire = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => (down && String(input).includes('/api/questions_and_notes?')
    ? Response.json({ error: { type: 'InternalError', message: 'down' } }, { status: 500 }) : real(input, init)))
  renderApp(QUESTIONS_AND_NOTES_PATH, w.asha)
  const said = await screen.findByText(/Your questions and notes could not be read/)
  down = false
  await userEvent.click(within(said.parentElement!).getByRole('button', { name: 'Try Again' }))
  await userEvent.click(await screen.findByRole('tab', { name: 'My Notes 52' }))
  expect(await items()).toHaveLength(50)
  await userEvent.click(screen.getByRole('button', { name: 'Show More' }))
  await waitFor(async () => expect(await items()).toHaveLength(52))
  expect(screen.queryByRole('button', { name: 'Show More' })).toBeNull()
  wire.mockRestore()
})

// #1955: in every list, closed or open.
test('says which of them an assistant wrote', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  const agent = await connectAgent(await issueToken(w.asha, 'Desk agent'))
  const add = (content: string, more: Record<string, unknown>) => agent.ok('create_row', { table: 'Comment', values: { ref_table: w.racks.table, ref_name: w.racks.row_id, content, ...more } })
  await add('Which supplier?', { kind: 'Question', asked_of: w.ravi.user })
  await add('They open at nine', { kind: 'Note' })
  await add('We buy ten', { kind: 'Decision' })
  await say(w.asha, w.racks, 'They close at five', { kind: 'Note' })
  renderApp(QUESTIONS_AND_NOTES_PATH, w.asha)
  const tab = async (name: RegExp) => userEvent.click(await screen.findByRole('tab', { name }))
  const line = async (words: string) => (await screen.findByText(words)).closest<HTMLElement>('[data-testid="collected-item"]')!
  await tab(/^Questions I Asked/)
  expect(within(await line('Which supplier?')).getByTestId('activity-via')).toHaveTextContent('via Desk agent')
  await tab(/^My Notes/)
  expect(within(await line('They open at nine')).getByTestId('activity-via')).toHaveTextContent('via Desk agent')
  expect(within(await line('They close at five')).queryByTestId('activity-via')).toBeNull()
  await tab(/^Decisions/)
  expect(within(await line('We buy ten')).getByTestId('activity-via')).toHaveTextContent('via Desk agent')
  cleanup()
  renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
  expect(within(await line('Which supplier?')).getByRole('cell', { name: /^Asha Rao.*via Desk agent$/ })).toBeInTheDocument()
})
