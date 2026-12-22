// #1654: the Questions And Notes page and its sidebar row, against the real server. What each list holds is
// questions-and-notes' own scenarios (apps/server/test/scenarios).
import { cleanup, configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, onTestFinished, vi } from 'vitest'
import { QUESTIONS_AND_NOTES_PATH, rowHref } from 'shared'
import { ORDER, answer, ask, conversationWorld, follow, one, say } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { test, renderApp } from './pg-test'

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
    await userEvent.click(within(late!).getByRole('button', { name: 'Answer' }))
    await userEvent.type(within(late!).getByRole('textbox'), 'The second one')
    await userEvent.click(within(late!).getByRole('button', { name: 'Answer' }))
    expect(await screen.findByText('Answered. Asha can now close it or ask again.')).toBeInTheDocument()
  })
  await step("the sidebar's number goes from 2 to 1", async () => {
    await waitFor(async () => expect(within(await row()).getByText('1')).toBeInTheDocument())
    expect(screen.getByRole('tab', { name: 'Questions To Me 1' })).toBeInTheDocument()
  })
  await step('Asha sees "Which supplier?" as answered', async () => {
    expect((await one(w.asha, w.racks, 'Which supplier?'))!.question!.state).toBe('Answered')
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
  expect(await within(item).findByRole('button', { name: 'Answer' })).toBeInTheDocument()
  expect(within(await row()).queryByRole('link', { name: 'Which supplier?' })).toBeNull()

  await waitFor(async () => expect(JSON.stringify(await w.ravi.get('/api/user_settings/__navigation'))).toContain('"questionsOpen":true'))
  cleanup()
  renderApp(QUESTIONS_AND_NOTES_PATH, w.ravi)
  expect(await screen.findByRole('link', { name: 'Who has the key?' })).toBeInTheDocument()
})

test('notes are found by their words, and decisions by reach', async ({ admin, createUser }) => {
  const w = await conversationWorld(admin, createUser)
  await say(w.asha, w.racks, 'Call before noon', { kind: 'Note', only_me: true })
  await say(w.asha, w.lakeside, 'Repair form: https://example.com/form', { kind: 'Note' })
  await say(w.ravi, w.racks, 'We buy from the second one', { kind: 'Decision' })
  await say(w.ravi, w.lakeside, 'Closed on Sundays', { kind: 'Decision' })
  await follow(w.asha, w.lakeside, 'Only When Named')
  renderApp(QUESTIONS_AND_NOTES_PATH, w.asha)

  expect(await screen.findByText('Nothing Here')).toBeInTheDocument()
  await userEvent.click(await screen.findByRole('tab', { name: 'My Notes 2' }))
  expect((await items()).map((i) => [i.textContent!.includes('Only you'), i.textContent!.includes('Everyone who can open it')])).toEqual([[false, true], [true, false]])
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
