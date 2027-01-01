// #1793: a record's history by day, as any page draws it: plain props, no server.
process.env.TZ = 'Asia/Kolkata'

import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { fmtDayHeading, fmtTimeOfDay, signPageCallsAs } from '@featherbase/ui-kit'
import { Conversation, type ConversationChange, type ConversationComment, type ConversationProps } from '../../../packages/ui-kit/src/Conversation'
import { changesOf, plainFormat, type RecordVersion } from '../../../packages/ui-kit/src/ConversationChanges'
import { commentBox } from './comment-box'

const MEENA = { row_id: 'psn_meena', name: 'Meena Joseph' }
const RAVI = { row_id: 'psn_ravi', name: 'Ravi Nair' }
const said = (row_id: string, at: string, content: string, more: Partial<ConversationComment> = {}): ConversationComment => ({
  row_id, content, created_by: RAVI.row_id, author_name: RAVI.name, created_at: at, updated_at: at, kind: 'Comment', reply_to: null, reply_as: null, question: null, may: ['reply'], ...more,
})
const question = (row_id: string, at: string, content: string, state: 'Open' | 'Answered' = 'Open') =>
  said(row_id, at, content, { kind: 'Question', question: { state, with: MEENA, needed_by: null, overdue: false, passes: [] } })
const changed = (key: string, at: string, more: Partial<ConversationChange> = {}): ConversationChange => ({ key, by: MEENA, at, details: <p>row {key}</p>, ...more })

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-24T10:00:00') }))
afterEach(() => { vi.useRealTimers(); signPageCallsAs({}); history.replaceState(null, '', location.pathname) })

const nothing = async () => {}
const props = (more: Partial<ConversationProps>): ConversationProps => ({
  comments: [], changes: [], follow: 'Following', mayComment: true, onComment: nothing, onReply: nothing, onPassOn: nothing, onClose: nothing, onEdit: nothing, onDelete: nothing, onFollow: nothing, onMakeTicket: nothing,
  findPeople: async () => [], ...more,
})
const draw = (more: Partial<ConversationProps>) => render(<Conversation {...props(more)} />)
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
async function view(group: string, choice: string) {
  await press('View')
  await userEvent.click(within(screen.getByRole('group', { name: group })).getByRole('button', { name: choice }))
  await press('View')
}
const days = () => screen.getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)
const boxFirst = () => Boolean(screen.getByRole('region', { name: 'Write' }).compareDocumentPosition(screen.getAllByRole('heading', { level: 3 })[0]!) & Node.DOCUMENT_POSITION_FOLLOWING)
const inOrder = (...words: string[]) => {
  const all = screen.getByTestId('activity-timeline').textContent!
  expect([...words].sort((a, b) => all.indexOf(a) - all.indexOf(b))).toEqual(words)
  for (const word of words) expect(all).toContain(word)
}

test('a day is said in words, with its year only when it is another, and a time by the twelve-hour clock', () => {
  const now = new Date(2026, 11, 24, 0, 5)
  expect([[2026, 11, 24], [2026, 11, 23], [2026, 11, 21], [2025, 11, 30]].map(([y, m, d]) => fmtDayHeading(new Date(y!, m!, d!, 23, 59), now)))
    .toEqual(['Today, 24-Dec', 'Yesterday, 23-Dec', 'Monday, 21-Dec', 'Tuesday, 30-Dec-2025'])
  expect([[0, 5], [8, 28], [12, 0], [23, 59]].map(([h, m]) => fmtTimeOfDay(new Date(2026, 0, 1, h, m)))).toEqual(['12:05 am', '8:28 am', '12:00 pm', '11:59 pm'])
})

test('changes one person makes one after another name them once; a comment, another person, an agent or a new day names them again', () => {
  draw({
    comments: [said('C', '2026-12-24T08:47:00', 'Still sticks.')],
    changes: [
      changed('birth', '2026-12-23T09:00:00', { did: 'created this', details: undefined }), changed('a', '2026-12-24T08:28:00'), changed('b', '2026-12-24T08:43:00'), changed('c', '2026-12-24T09:05:00'),
      changed('d', '2026-12-24T09:06:00', { did: 'edited', agent: 'Claude' }), changed('e', '2026-12-24T09:07:00', { by: RAVI }), changed('f', '2026-12-24T09:08:00', { by: RAVI, acting: { tester: 'psn_t', tester_name: 'Tara', person: RAVI.row_id } }),
    ],
  })
  expect(screen.getAllByTestId('activity-version').map((line) => [line.querySelector('a')?.textContent ?? '', line.querySelector('[data-testid=activity-time]')!.textContent])).toEqual([
    ['Ravi Nair', '9:08 am'], ['Ravi Nair', '9:07 am'], ['Meena Joseph', '9:06 am'], ['Meena Joseph', '9:05 am'], ['Meena Joseph', '8:43 am'], ['', '8:28 am'], ['Meena Joseph', '9:00 am'],
  ])
  expect(screen.getAllByTestId('activity-version')[2]).toHaveTextContent('Meena Joseph edited via Claude')
  expect(days()).toEqual(['Today, 24-Dec', 'Yesterday, 23-Dec'])
})

test('pointing at a time, of a change or a comment, shows its whole date and zone', () => {
  draw({ comments: [said('C', '2026-12-24T08:47:00', 'Still sticks.')], changes: [changed('a', '2025-12-30T16:20:00')] })
  expect(screen.getAllByTestId('activity-time').map((time) => [time.textContent, time.title])).toEqual([['8:47 am', '24-Dec-2026 08:47 IST'], ['4:20 pm', '30-Dec-2025 16:20 IST']])
})

test('an answer and a reply say their own day, for they may come later than what they are under', async () => {
  draw({ comments: [question('Q', '2026-12-21T15:02:00', 'Under warranty?', 'Answered'), said('A', '2026-12-22T16:40:00', 'Until March.', { reply_to: 'Q', reply_as: 'Answer' })] })
  expect(screen.getAllByTestId('activity-time').map((time) => time.textContent)).toEqual(['22-Dec, 4:40 pm', '3:02 pm'])
  expect(days()).toEqual(['Monday, 21-Dec'])
})

test('the box is at the same end as the newest, and what is being written stays through every switch', async () => {
  draw({ comments: [said('C', '2026-12-21T09:00:00', 'It jams.'), said('D', '2026-12-24T09:00:00', 'Again.')] })
  inOrder('Today, 24-Dec', 'Again.', 'Monday, 21-Dec', 'It jams.')
  expect(boxFirst()).toBe(true)
  await userEvent.type(await commentBox(), 'Half a comment')
  await userEvent.click(within(screen.getAllByRole('article')[1]!).getByRole('button', { name: 'Reply' }))
  await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Since when')
  await view('Order', 'Oldest first')
  inOrder('Monday, 21-Dec', 'It jams.', 'Today, 24-Dec', 'Again.')
  expect(boxFirst()).toBe(false)
  await view('Days', 'Folded')
  expect(screen.queryByRole('textbox', { name: 'Your Reply' })).toBeNull()
  await view('Time', 'Right')
  await view('Show', 'Notes')
  await press('Show everything')
  await view('Days', 'Open')
  expect(screen.getByRole('textbox', { name: 'Your Reply' })).toHaveValue('Since when')
  expect(within(screen.getByRole('region', { name: 'Write' })).getByRole('textbox')).toHaveValue('Half a comment')
})

test('a folded day says what happened in it, the latest stays open, and any day folds or opens on its own', async () => {
  draw({
    comments: [said('C', '2026-12-23T17:02:00', 'The roller came.'), said('C1', '2026-12-24T17:02:00', 'Good.', { reply_to: 'C' }), said('D', '2026-12-23T17:20:00', 'Replace it.', { kind: 'Decision' }),
      question('Q', '2026-12-21T15:02:00', 'Who has the key?'), question('Q2', '2026-12-21T15:04:00', 'Under warranty?', 'Answered'), said('N', '2026-12-21T15:05:00', 'Ring at nine.', { kind: 'Note' })],
    changes: [changed('a', '2025-12-30T16:20:00'), changed('b', '2025-12-30T16:24:00'), changed('c', '2026-12-23T16:30:00')],
  })
  await view('Days', 'Folded')
  expect(days()).toEqual(['Yesterday, 23-Dec', 'Monday, 21-Dec1 question, 1 note, 1 question waiting', 'Tuesday, 30-Dec-20252 changes'])
  expect(screen.queryByRole('article', { name: /Question/ })).toBeNull()
  await press(/^Monday/)
  await press(/^Yesterday/)
  expect(days()).toEqual(['Yesterday, 23-Dec1 change, 1 comment, 1 decision', 'Monday, 21-Dec', 'Tuesday, 30-Dec-20252 changes'])
  expect(screen.getAllByRole('article')).toHaveLength(3)
  await view('Days', 'Open')
  expect(screen.getAllByRole('button', { expanded: true }).map((day) => day.textContent)).toEqual(days())
})

test('while one kind is shown the history says so, and a day with nothing of it is not there', async () => {
  draw({ comments: [question('Q', '2026-12-21T15:02:00', 'Who has the key?'), said('C', '2026-12-23T17:02:00', 'The roller came.')], changes: [changed('a', '2026-12-24T08:28:00')] })
  await view('Show', 'Questions')
  expect(screen.getByText('Showing only questions')).toBeInTheDocument()
  expect(days()).toEqual(['Monday, 21-Dec'])
  await view('Show', 'Decisions')
  expect(screen.getByText('Showing only decisions')).toBeInTheDocument()
  expect(screen.getByText('Nothing of this kind here yet.')).toBeInTheDocument()
  await press('Show everything')
  expect(screen.queryByText(/Showing only/)).toBeNull()
  expect(days()).toHaveLength(3)
})

test('what is posted is seen: its kind shows again, and so does today; a kind that shows changes nothing', async () => {
  const comments = [said('OLD', '2026-12-24T09:00:00', 'It jams.'), said('N', '2026-12-24T09:01:00', 'Ring at nine.', { kind: 'Note' })]
  draw({ comments })
  await view('Show', 'Notes')
  await press(/^Today/)
  await userEvent.click(screen.getByRole('button', { name: 'Note' }))
  await userEvent.type(await commentBox(), 'Ask for Tara.')
  await press('Save Note')
  expect(screen.getByText('Showing only notes')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /^Today/ })).toHaveAttribute('aria-expanded', 'true')
  await userEvent.type(await commentBox(), 'It came.')
  await press('Post Comment')
  expect(screen.queryByText(/Showing only/)).toBeNull()
})

test('a comment that is refused leaves what is shown as it was', async () => {
  draw({ comments: [said('N', '2026-12-24T09:01:00', 'Ring at nine.', { kind: 'Note' })], onComment: async () => { throw new Error('No.') } })
  await view('Show', 'Notes')
  await userEvent.type(await commentBox(), 'It came.')
  await press('Post Comment')
  expect(await screen.findByRole('alert')).toHaveTextContent('No.')
  expect(screen.getByText('Showing only notes')).toBeInTheDocument()
})

test('a link to a comment opens the day it is folded in, or shows it where its kind was hidden', async () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  draw({ comments: [said('OLD', '2025-12-30T16:20:00', 'It jams.'), question('Q', '2026-12-24T09:00:00', 'Since when?')] })
  await view('Days', 'Folded')
  await view('Show', 'Questions')
  expect(scroll).not.toHaveBeenCalled()
  history.replaceState(null, '', '#comment-OLD')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  expect(await screen.findByRole('article', { name: 'Comment by Ravi Nair' })).toBeVisible()
  expect(screen.queryByText(/Showing only/)).toBeNull()
  // The page scrolls just after the comment is drawn.
  await waitFor(() => expect(scroll).toHaveBeenCalledOnce())
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

test('a link to a comment of a person who is not shown brings everyone back', async () => {
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll
  draw({ me: MEENA.row_id, comments: [said('C', '2026-12-24T09:00:00', 'It jams.')], changes: [changed('a', '2026-12-24T08:30:00')] })
  await view('By', 'Me')
  expect(screen.getByText('It jams.')).not.toBeVisible()
  history.replaceState(null, '', '#comment-C')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  await waitFor(() => expect(screen.getByText('It jams.')).toBeVisible())
  expect(screen.queryByText(/Showing only/)).toBeNull()
  // The page scrolls just after the comment is drawn.
  await waitFor(() => expect(scroll).toHaveBeenCalledOnce())
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
})

test('the order, the days and the side are kept for the next record; what is shown is not', async () => {
  const { unmount } = draw({ comments: [said('C', '2026-12-21T09:00:00', 'It jams.'), said('D', '2026-12-24T09:00:00', 'Again.')] })
  await view('Order', 'Oldest first')
  await view('Days', 'Folded')
  await view('Time', 'Right')
  await view('Show', 'Notes')
  unmount()
  draw({ comments: [said('C', '2026-12-21T09:00:00', 'It jams.'), said('D', '2026-12-24T09:00:00', 'Again.')] })
  expect(days()).toEqual(['Monday, 21-Dec1 comment', 'Today, 24-Dec'])
  await press('View')
  expect(screen.getAllByRole('button', { pressed: true }).filter((b) => b.closest('[role=group][aria-label=View]')).map((b) => b.textContent)).toEqual(['Everything', 'Oldest first', 'Folded', 'Right'])
})

test('two long changes in one save each have their old and new words, and Show more opens only its own', async () => {
  const long = (word: string) => `${word} `.repeat(60).trim()
  const version: RecordVersion = {
    created_by: MEENA.row_id, author_name: MEENA.name, created_at: '2026-12-24T09:00:00',
    data: { changed: [['status', 'New', 'Open'], ['terms', long('old'), long('new')], ['notes', null, 'First line\nsecond line']] },
  }
  const format = plainFormat([{ column_name: 'status', label: 'Status', column_type: 'Data' }, { column_name: 'terms', label: 'Terms', column_type: 'Text' }, { column_name: 'notes', label: 'Notes', column_type: 'Text' }])
  draw({ changes: changesOf([version], undefined, format, {}) })
  const line = within(screen.getByTestId('activity-version'))
  expect(line.getByText('Status').nextElementSibling).toHaveTextContent('New → Open')
  const under = (column: string) => within(line.getByText(column).parentElement!)
  expect(under('Terms').getAllByText(/^(From|To)$/).map((word) => `${word.textContent}: ${word.nextElementSibling!.firstElementChild!.firstElementChild!.textContent!.slice(0, 3)}`)).toEqual(['From: old', 'To: new'])
  expect(under('Notes').getByText('From').nextElementSibling).toHaveTextContent('—')

  const folds = () => line.getAllByRole('button').map((button) => button.textContent)
  expect(folds()).toEqual(['Show more', 'Show more', 'Show more'])
  await userEvent.click(under('Terms').getAllByRole('button', { name: 'Show more' })[1]!)
  expect(folds()).toEqual(['Show more', 'Show less', 'Show more'])
  expect(under('Terms').getByText(long('new'))).not.toHaveClass('line-clamp-5')
  expect(under('Terms').getByText(long('old'))).toHaveClass('line-clamp-5')
  await userEvent.click(under('Terms').getByRole('button', { name: 'Show less' }))
  expect(folds()).toEqual(['Show more', 'Show more', 'Show more'])
})

// #1897: one person's entries alone.
const by = () => { const group = screen.queryByRole('group', { name: 'By' }); return group && within(group).getAllByRole('button').map((choice) => choice.textContent) }

test('one person’s entries: what they wrote, changed, or replied under, together with the kind shown', async () => {
  draw({
    me: MEENA.row_id,
    comments: [said('C', '2026-12-24T08:00:00', 'It jams.'), said('R', '2026-12-24T08:10:00', 'Ring the shop.', { reply_to: 'C', created_by: MEENA.row_id, author_name: MEENA.name }), question('Q', '2026-12-24T08:20:00', 'Since when?')],
    changes: [changed('a', '2026-12-24T08:30:00'), changed('b', '2026-12-24T08:40:00', { by: RAVI })],
  })
  await press('View')
  expect(by()).toEqual(['Everyone', 'Me', 'Ravi Nair'])
  await press('View')
  await view('By', 'Me')
  expect(screen.getByText('Showing only what you did')).toBeInTheDocument()
  // Meena only replied under Ravi's comment: her reply is unfolded.
  expect(screen.getByText('Ring the shop.')).toBeVisible()
  expect(screen.getByText('row a')).toBeVisible()
  expect(screen.queryByText('row b')).toBeNull()
  expect(screen.getByText('Since when?')).not.toBeVisible()
  await view('Show', 'Changes')
  await view('By', 'Ravi Nair')
  expect(screen.getByText('Showing only changes by Ravi Nair')).toBeInTheDocument()
  expect(screen.getByText('row b')).toBeVisible()
  expect(screen.queryByText('row a')).toBeNull()
  await view('Show', 'Notes')
  expect(screen.getByText('Nothing like this here.')).toBeInTheDocument()
  await press('Show everything')
  expect(screen.queryByText(/Showing only/)).toBeNull()
  expect(screen.getByText('row a')).toBeVisible()
})

test('nobody is offered where one person did everything; two of one name say who they are, and a tester counts as themselves', async () => {
  const { rerender } = draw({ changes: [changed('a', '2026-12-24T08:30:00')] })
  await press('View')
  expect(by()).toBeNull()
  rerender(<Conversation {...props({
    changes: [changed('a', '2026-12-24T08:30:00'), changed('b', '2026-12-24T08:31:00', { by: { row_id: 'psn_2', name: MEENA.name } }),
      changed('c', '2026-12-24T08:32:00', { by: RAVI, acting: { tester: 'psn_t', tester_name: 'Tara', person: RAVI.row_id } })],
    people: { [MEENA.row_id]: { label: { code: 'RR-1' } }, psn_2: { label: { email: 'm@example.test' } } },
  })} />)
  expect(by()).toEqual(['Everyone', 'Meena Joseph (RR-1)', 'Meena Joseph (m@example.test)', 'Ravi Nair', 'Tara'])
})

test('what is posted while another person’s entries are shown is seen', async () => {
  draw({ me: MEENA.row_id, comments: [said('C', '2026-12-24T09:00:00', 'It jams.')], changes: [changed('a', '2026-12-24T08:30:00')] })
  await view('By', 'Ravi Nair')
  await userEvent.type(await commentBox(), 'It came.')
  await press('Post Comment')
  expect(screen.queryByText(/Showing only/)).toBeNull()
})

// #1936: nothing about a comment changes unseen (owner, 01-Jan-2027).
test('the history says that a comment was edited, with the words it had, and that one was deleted, without them', () => {
  const by = (data: NonNullable<RecordVersion['data']>, created_at: string): RecordVersion => ({ created_by: 'psn_asha', author_name: 'Asha Rao', created_at, data })
  draw({ changes: changesOf([
    by({ comment: { action: 'edited', kind: 'Decision', was: 'Cheaper racks from A', now: 'Dearer racks from B' } }, '2026-12-24T08:47:00'),
    by({ comment: { action: 'edited', kind: 'Question', was_kind: 'Note' } }, '2026-12-24T09:47:00'),
    by({ comment: { action: 'deleted', kind: 'Note' } }, '2026-12-24T10:47:00'),
  ], undefined, plainFormat([]), {}) })
  const lines = screen.getAllByTestId('activity-version').map((line) => line.textContent)
  expect(lines.find((line) => line!.includes('edited a decision'))).toContain('It said: “Cheaper racks from A”')
  expect(lines.some((line) => line!.includes('changed a note into a question'))).toBe(true)
  expect(lines.some((line) => line!.includes('deleted a note'))).toBe(true)
})
