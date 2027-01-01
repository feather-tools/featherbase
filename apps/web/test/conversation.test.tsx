// #1654: the comments and history panel, as any page draws it: plain props, no server.
// What a press sends, what the person may do, and what stays when the server refuses.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test, vi } from 'vitest'
import { rowHref } from 'shared'
import { Conversation, type ConversationComment, type ConversationProps } from '../../../packages/ui-kit/src/Conversation'
import { LookOnly } from '@featherbase/ui-kit'
import { commentBox } from './comment-box'

const KAVITHA = { row_id: 'psn_kavitha', name: 'Kavitha Ram' }
const PRIYA = { row_id: 'psn_priya', name: 'Priya Raman' }
const ARUN = { row_id: 'psn_arun', name: 'Arun Das' }
const MEENA = { row_id: 'psn_meena', name: 'Meena Joseph' }

function said(row_id: string, by: typeof KAVITHA, content: string, more: Partial<ConversationComment> = {}): ConversationComment {
  return {
    row_id, content, created_by: by.row_id, author_name: by.name, created_at: '2026-12-21T09:40:00', updated_at: '2026-12-21T09:40:00', kind: 'Comment',
    reply_to: null, reply_as: null, question: null, may: ['reply'], ...more,
  }
}
const open = { state: 'Open' as const, with: KAVITHA, needed_by: '2026-12-24', overdue: false, passes: [] }

function draw(more: Partial<ConversationProps> = {}) {
  const props: ConversationProps = {
    comments: [], changes: [], follow: 'Only When Named', mayComment: true,
    onComment: vi.fn(async () => {}), onReply: vi.fn(async () => {}), onPassOn: vi.fn(async () => {}), onClose: vi.fn(async () => {}),
    onEdit: vi.fn(async () => {}), onDelete: vi.fn(async () => {}), onFollow: vi.fn(async () => {}), onMakeTicket: vi.fn(async () => {}),
    findPeople: vi.fn(async (query: string) => [ARUN, MEENA].filter((p) => p.name.toLowerCase().includes(query.toLowerCase())).map((p) => ({ row_id: p.row_id, label: `${p.name} · Head Office` }))),
    ...more,
  }
  const drawn = render(<Conversation {...props} />)
  return { ...props, again: (next: Partial<ConversationProps>) => drawn.rerender(<Conversation {...props} {...next} />) }
}
const press = (name: string | RegExp, inside?: HTMLElement) => userEvent.click((inside ? within(inside) : screen).getByRole('button', { name }))
const entry = (name: string) => screen.getByRole('article', { name })
const writing = () => within(screen.getByRole('region', { name: 'Write' }))
const refuse = (words: string) => vi.fn(() => Promise.reject(new Error(words)))

describe('the writing box', () => {
  test.each([
    ['Comment', 'Write a comment. Use @ to name someone.', 'Post Comment'],
    ['Note', 'A link, a number, an idea worth finding again', 'Save Note'],
    ['Decision', 'What was decided?', 'Record Decision'],
  ] as const)('writes a %s, then is one line again, with the keyboard on it', async (kind, box, button) => {
    const { onComment } = draw()
    await press(kind === 'Comment' ? 'Write a comment' : kind, screen.getByRole('region', { name: 'Write' }))
    expect(screen.getByRole('textbox', { name: box })).toHaveFocus()
    await userEvent.type(screen.getByRole('textbox', { name: box }), ' We agreed ')
    await press(button)
    expect(onComment).toHaveBeenCalledExactlyOnceWith({ kind, content: 'We agreed' })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Write a comment' })).toHaveFocus())
    expect(writing().queryByRole('textbox')).toBeNull()
  })

  test('changing the kind keeps the words, and none asks who sees them', async () => {
    const { onComment } = draw()
    await userEvent.type(await commentBox(), 'Yearly price')
    await press('Note', screen.getByRole('group', { name: 'Kind' }))
    expect(screen.queryByText(/Seen by/)).toBeNull()
    await press('Save Note')
    expect(onComment).toHaveBeenCalledWith({ kind: 'Note', content: 'Yearly price' })
  })

  test('a question goes to one person, found by name, with a date where given', async () => {
    const { onComment, findPeople } = draw()
    await press('Question')
    await userEvent.type(screen.getByRole('textbox', { name: 'What do you want to know?' }), 'When can they come?')
    const who = screen.getByRole('combobox', { name: 'Who Is It For?' })
    await userEvent.type(who, 'aru')
    await userEvent.click(await screen.findByRole('option', { name: 'Arun Das · Head Office' }))
    expect(findPeople).toHaveBeenLastCalledWith('aru')
    expect(screen.queryByRole('listbox')).toBeNull()
    // The person is named as anywhere else, and the sentence goes on to the day.
    expect(writing().getByRole('link', { name: 'Arun Das' })).toHaveAttribute('href', expect.stringContaining('psn_arun'))
    expect(screen.getByLabelText('Needed By (Optional)')).toHaveFocus()
    expect(writing().getByText('Arun is told now.')).toBeVisible()
    fireEvent.change(screen.getByLabelText('Needed By (Optional)'), { target: { value: '2030-12-23' } })
    await press('Ask Question')
    expect(onComment).toHaveBeenCalledWith({ kind: 'Question', content: 'When can they come?', asked_of: 'psn_arun', needed_by: '2030-12-23' })
  })

  test('nothing is sent with no words, or for nobody chosen from the list', async () => {
    const { onComment } = draw()
    await commentBox()
    await press('Post Comment')
    await press('Question')
    await userEvent.type(writing().getByRole('textbox'), 'When?')
    await press('Ask Question')
    const who = screen.getByRole<HTMLInputElement>('combobox', { name: 'Who Is It For?' })
    await userEvent.type(who, 'Arun')
    expect(who.validationMessage).toBe('Choose someone from the list.')
    await press('Ask Question')
    expect(onComment).not.toHaveBeenCalled()
  })

  test('the people list works from the keyboard', async () => {
    draw()
    await press('Question')
    const who = screen.getByRole('combobox', { name: 'Who Is It For?' })
    await userEvent.click(who)
    await screen.findByRole('option', { name: /Arun/ })
    await userEvent.keyboard('{ArrowUp}')
    expect(who).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: /Meena/ }).id)
    await userEvent.keyboard('{ArrowUp}{Enter}')
    expect(screen.queryByRole('combobox')).toBeNull()
    await press('Choose Someone Else')
    expect(screen.getByRole('combobox', { name: 'Who Is It For?' })).toHaveFocus()
    expect(await within(await screen.findByRole('listbox')).findAllByRole('option')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).toBeNull()
    await userEvent.keyboard('x')
    expect(await screen.findByText('Nobody by that name can open this record.')).toBeInTheDocument()
    await userEvent.keyboard('{Enter}')
    await userEvent.tab()
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  test('an answer for an older name does not replace the newer one', async () => {
    const answers: Record<string, (people: { row_id: string; label: string }[]) => void> = {}
    draw({ findPeople: (query) => new Promise((resolve) => { answers[query] = resolve }) })
    await press('Question')
    const who = screen.getByRole('combobox', { name: 'Who Is It For?' })
    await userEvent.type(who, 'a')
    await waitFor(() => expect(answers.a).toBeDefined())
    await userEvent.type(who, 'r')
    await waitFor(() => expect(answers.ar).toBeDefined())
    answers.ar!([{ row_id: 'psn_arun', label: 'Arun Das' }])
    await screen.findByRole('option', { name: 'Arun Das' })
    answers.a!([{ row_id: 'psn_meena', label: 'Meena Joseph' }])
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(screen.queryByRole('option', { name: 'Meena Joseph' })).toBeNull()
  })

  test('says why the people could not be looked up', async () => {
    draw({ findPeople: refuse('You are signed out.') })
    await press('Question')
    await userEvent.click(screen.getByRole('combobox', { name: 'Who Is It For?' }))
    expect(await screen.findByText('You are signed out.')).toBeInTheDocument()
  })

  test('someone the reader may not open is named, and is no link', async () => {
    draw({ findPeople: async () => [{ row_id: 'psn_arun', label: 'Arun Das · Head Office', can_open: false }] })
    await press('Question')
    expect(writing().getByText('Whoever you choose is told now.')).toBeVisible()
    await userEvent.click(screen.getByRole('combobox', { name: 'Who Is It For?' }))
    await userEvent.click(await screen.findByRole('option'))
    expect(writing().getByText('Arun Das')).toBeVisible()
    expect(writing().queryByRole('link')).toBeNull()
  })

  test('Cancel puts the box away with its words', async () => {
    draw()
    await press('Note')
    await userEvent.type(await commentBox(), 'Yearly price')
    await press('Cancel')
    expect(screen.getByRole('button', { name: 'Write a comment' })).toHaveFocus()
    expect(await commentBox()).toHaveValue('')
  })

  test("a refusal is shown in the server's words, what was typed stays, and the button waits while the call is out", async () => {
    let answer!: (reason: unknown) => void
    const onComment = vi.fn(() => new Promise((_, reject) => { answer = reject }))
    draw({ onComment })
    await userEvent.type(await commentBox(), 'They arrived')
    const button = writing().getByRole('button', { name: 'Post Comment' })
    await userEvent.click(button)
    expect(button).toBeDisabled()
    answer(new Error('You may not comment on this record.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('You may not comment on this record.')
    expect(writing().getByRole('textbox')).toHaveValue('They arrived')
    expect(button).toBeEnabled()
    await userEvent.click(button)
    expect(screen.queryByRole('alert')).toBeNull()
    answer('no words')
    expect(await screen.findByRole('alert')).toHaveTextContent('That did not go through. Try again.')
  })
})

describe('a conversation', () => {
  const change = { key: 'v1', by: ARUN, at: '2026-12-21T09:58:00', details: 'Status New → In progress' }

  test('puts comments and changes in the order they happened, the newest first, each person a link to them', () => {
    draw({
      comments: [said('D', KAVITHA, 'Replace it.', { kind: 'Decision', created_at: '2026-12-22T09:15:00' }), said('C', PRIYA, 'It jams.')],
      changes: [change],
    })
    const words = screen.getByRole('region', { name: 'Comments And History' }).textContent!
    expect(words.indexOf('Replace it.')).toBeLessThan(words.indexOf('Status New'))
    expect(words.indexOf('Status New')).toBeLessThan(words.indexOf('It jams.'))
    expect(words).toContain('Arun DasStatus New → In progress9:58 am')
    for (const p of [KAVITHA, PRIYA, ARUN]) expect(screen.getByRole('link', { name: p.name })).toHaveAttribute('href', rowHref('Person', p.row_id))
  })

  test('says who someone is where the page knows it, and names in plain text whoever the viewer may not open', () => {
    draw({
      comments: [said('C', PRIYA, 'It jams.', { acting: { tester: 'psn_ravi', tester_name: 'Ravi Tester', person: PRIYA.row_id } }), said('D', ARUN, 'Seen.', { acting: { tester: 'psn_x', person: ARUN.row_id } })],
      people: { psn_priya: { label: { code: 'PR-1007', role: 'Planner' }, can_open: false } },
    })
    expect(entry('Comment by Priya Raman')).toHaveTextContent('Priya Raman · PR-1007 · Planner · by Ravi Tester (acting)')
    expect(screen.queryByRole('link', { name: 'Priya Raman' })).toBeNull()
    expect(entry('Comment by Arun Das')).toHaveTextContent('by Unknown person (acting)')
  })

  test('shows one kind at a time, and says when there is none', async () => {
    draw({ comments: [said('C', PRIYA, 'It jams.'), said('Q', PRIYA, 'May we?', { kind: 'Question', question: open }), said('N', ARUN, 'A link', { kind: 'Note' })], changes: [change] })
    await press('View')
    const show = screen.getByRole('group', { name: 'Show' })
    await press('Questions', show)
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Question by Priya Raman'])
    await press('Notes', show)
    expect(screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'))).toEqual(['Note by Arun Das'])
    await press('Changes', show)
    expect(screen.queryByRole('article')).toBeNull()
    expect(screen.getByText(/Status New/)).toBeVisible()
    await press('Decisions', show)
    expect(screen.getByText('Nothing of this kind here yet.')).toBeInTheDocument()
    await press('Everything', show)
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  test('a reply being written survives a look at another kind', async () => {
    draw({ comments: [said('C', PRIYA, 'It jams.')] })
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Since when')
    await press('View')
    await press('Notes', screen.getByRole('group', { name: 'Show' }))
    await press('Show everything')
    expect(screen.getByRole('textbox', { name: 'Your Reply' })).toHaveValue('Since when')
  })

  test('a web address in the words is a link, without the full stop after it', () => {
    draw({ comments: [said('N', ARUN, 'See https://example.com/jam. Then call.', { kind: 'Note' })] })
    expect(screen.getByRole('link', { name: 'https://example.com/jam' })).toHaveAttribute('href', 'https://example.com/jam')
    expect(entry('Note by Arun Das')).toHaveTextContent('See https://example.com/jam. Then call.')
  })

  test('replies are folded behind their count; the answer is always in view, above them', async () => {
    draw({ comments: [
      said('Q', KAVITHA, 'Under warranty?', { kind: 'Question', question: { ...open, state: 'Answered', with: MEENA } }),
      said('R1', ARUN, 'I will look.', { reply_to: 'Q', created_at: '2026-12-21T10:00:00' }),
      said('A', MEENA, 'Yes, until March.', { reply_to: 'Q', reply_as: 'Answer', created_at: '2026-12-21T11:00:00' }),
      said('R2', PRIYA, 'Good.', { reply_to: 'Q', created_at: '2026-12-21T12:00:00' }),
      said('C', PRIYA, 'It jams.'), said('C1', ARUN, 'Noted.', { reply_to: 'C' }),
    ] })
    const question = entry('Question by Kavitha Ram')
    expect(question).toHaveTextContent('Yes, until March.')
    expect(question).not.toHaveTextContent('I will look.')
    await press('Show 2 Replies', question)
    const words = question.textContent!
    expect(words.indexOf('Yes, until March.')).toBeLessThan(words.indexOf('I will look.'))
    expect(words.indexOf('I will look.')).toBeLessThan(words.indexOf('Good.'))
    await press('Hide 2 Replies', question)
    expect(question).not.toHaveTextContent('I will look.')
    expect(screen.getByRole('button', { name: 'Show 1 Reply' })).toBeInTheDocument()
  })
})

describe('a question', () => {
  const asked = (may: ConversationComment['may'], question: Partial<NonNullable<ConversationComment['question']>> = {}) =>
    said('Q', PRIYA, 'May we use floor 1?', { kind: 'Question', may, question: { ...open, ...question } })
  const buttons = () => within(entry('Question by Priya Raman')).getAllByRole('button', { name: /^(?!Show more)/ }).map((b) => b.getAttribute('aria-label') ?? b.textContent)

  test('says its state, who it is with, when it is needed and who passed it on', () => {
    draw({ comments: [asked([], { with: MEENA, passes: [{ from: ARUN, to: MEENA, words: 'Accounts keeps the bills.', at: '2026-12-21T10:30:00' }, { from: PRIYA, to: ARUN, words: null, at: '2026-12-21T10:20:00' }] })] })
    const q = entry('Question by Priya Raman')
    expect(q).toHaveTextContent(/for\s*Meena Joseph\s*· Waiting for Meena, by 24-Dec/)
    expect(q).toHaveTextContent(/Arun Das passed it on to Meena Joseph, 21-Dec(-2026)?, 10:30 am: “Accounts keeps the bills\.”/)
    expect(q).toHaveTextContent(/Priya Raman passed it on to Arun Das, 21-Dec(-2026)?, 10:20 am/)
  })

  test.each([
    [{ overdue: true }, 'Waiting for Kavitha, overdue since 24-Dec'], [{ state: 'Answered' as const, overdue: true }, 'Replied'], [{ state: 'Closed' as const, needed_by: null }, 'Answered'],
  ])('in state %o reads %s', (question, words) => {
    draw({ comments: [asked([], question)] })
    expect(entry('Question by Priya Raman')).toHaveTextContent(words)
  })

  test('offers only what the person may do', () => {
    const { again } = draw({ comments: [asked(['reply', 'answer', 'pass_on'])] })
    expect(buttons()).toEqual(['Reply', 'More'])
    expect(entry('Question by Priya Raman')).toHaveTextContent('Waiting for you, by 24-Dec')
    again({ comments: [asked(['reply', 'close', 'ask_again'], { state: 'Answered' })] })
    expect(buttons()).toEqual(['Mark As Answered', 'Ask Again', 'Reply', 'More'])
    again({ comments: [asked(['reply'], { state: 'Answered' })] })
    expect(buttons()).toEqual(['Reply', 'More'])
    expect(screen.getByText(/Replied$/)).toHaveAttribute('title', 'Waiting for Priya to mark it as answered. It was needed by 24-Dec-2026.')
    again({ comments: [asked([])] })
    expect(buttons()).toEqual(['More'])
  })

  test('is replied to, and says who marks it as answered', async () => {
    const { onReply } = draw({ comments: [asked(['reply', 'answer'])], onReply: vi.fn(async () => ({ reply_as: 'Answer' })) })
    await press('Reply')
    expect(screen.getByText('Priya is told, and marks it as answered once satisfied.')).toBeInTheDocument()
    await press('Reply')
    expect(onReply).not.toHaveBeenCalled()
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Yes.')
    await press('Reply')
    expect(onReply).toHaveBeenCalledExactlyOnceWith('Q', { content: 'Yes.' })
    expect(await screen.findByRole('status')).toHaveTextContent('Sent. Priya can now mark it as answered or ask again.')
    expect(screen.queryByRole('textbox', { name: 'Your Reply' })).toBeNull()
  })

  test('a reply sent after somebody else answered is not called an answer, and shows in the thread', async () => {
    const waiting = asked(['reply', 'answer'])
    const { again } = draw({ comments: [waiting], onReply: vi.fn(async () => { again({ comments: [waiting, said('R', ARUN, 'Yes.', { reply_to: 'Q' })] }); return { reply_as: null } }) })
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Yes.')
    await press('Reply')
    expect(await screen.findByText('Yes.')).toBeInTheDocument()
    expect(screen.queryByText(/^Sent\. /)).toBeNull()
  })

  test('a reply from its asker is not called an answer', async () => {
    draw({ comments: [asked(['reply', 'close_unanswered'])] })
    await press('Reply')
    expect(screen.queryByText(/marks it as answered once satisfied/)).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'The black one.')
    await press('Reply')
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Your Reply' })).toBeNull())
    expect(screen.queryByText(/^Sent\. /)).toBeNull()
  })

  test('is asked again with what is still missing, and its thread opens', async () => {
    const { onReply } = draw({ comments: [asked(['ask_again'], { state: 'Answered' }), said('R', ARUN, 'I looked.', { reply_to: 'Q' })] })
    await press('Ask Again')
    expect(screen.getByText('The question opens again for Kavitha.')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'What Is Still Missing?' }), 'Which days?')
    await press('Ask Again')
    expect(onReply).toHaveBeenCalledWith('Q', { content: 'Which days?', reply_as: 'Ask Again' })
    expect(await screen.findByText('I looked.')).toBeInTheDocument()
  })

  test('is passed on to someone, with or without a word', async () => {
    const { onPassOn } = draw({ comments: [asked(['pass_on'])] })
    await press('More')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Pass On' }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Who Knows The Answer?' }))
    await userEvent.click(await screen.findByRole('option', { name: /Meena/ }))
    await userEvent.type(screen.getByRole('textbox', { name: 'A Word For Them (Optional)' }), 'You signed it')
    await press('Pass On')
    expect(onPassOn).toHaveBeenCalledWith('Q', { to: 'psn_meena', words: 'You signed it' })
    expect(await screen.findByRole('status')).toHaveTextContent('Passed on to Meena.')
  })

  test('still waiting, is no longer needed by its asker, with or without a reason', async () => {
    const { onClose } = draw({ comments: [asked(['reply', 'close_unanswered', 'edit'])] })
    expect(buttons()).toEqual(['No Longer Needed', 'Reply', 'More'])
    await press('No Longer Needed')
    expect(screen.getByText('Kavitha is told that no answer is needed.')).toBeInTheDocument()
    expect(screen.getByText('Ctrl+Enter to send')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Why It Is No Longer Needed (Optional)' }), 'Found it')
    await press('No Longer Needed')
    expect(onClose).toHaveBeenLastCalledWith('Q', 'Found it')
    expect(await screen.findByRole('status')).toHaveTextContent('Nobody is waited for any more.')
    await press('No Longer Needed')
    await press('No Longer Needed')
    expect(onClose).toHaveBeenLastCalledWith('Q', '')
  })

  test.each([['Found it', '· No longer needed'], [null, '· No longer needed']])('no longer needed with the reason %s says so', (words, state) => {
    draw({ comments: [asked([], { state: 'Closed', no_longer_needed: { words } })] })
    expect(entry('Question by Priya Raman')).toHaveTextContent(state)
    expect(screen.queryByText(/^No longer needed:/)?.textContent ?? null).toBe(words && `No longer needed: “${words}”`)
  })

  test('is closed by whoever may; a refusal is shown under it', async () => {
    const onClose = vi.fn<ConversationProps['onClose']>().mockRejectedValueOnce(new Error('Only Priya Raman can close it.')).mockResolvedValue(undefined)
    draw({ comments: [asked(['close'], { state: 'Answered' })], onClose })
    await press('Mark As Answered')
    expect(await screen.findByRole('alert')).toHaveTextContent('Only Priya Raman can close it.')
    await press('Mark As Answered')
    expect(await screen.findByRole('status')).toHaveTextContent('Marked as answered.')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('under any comment', () => {
  test.each([['Edit', 'Your Comment'], ['Reply', 'Your Reply']])('Cancel in %s gives the keyboard back to the comment', async (does, box) => {
    draw({ comments: [said('C', KAVITHA, 'It jams.', { may: ['reply', 'edit'] }), said('D', KAVITHA, 'Another.', { created_at: '2026-12-21T09:00:00' })] })
    const comment = screen.getAllByRole('article')[0]!
    if (does === 'Edit') { await press('More', comment); await userEvent.click(screen.getByRole('menuitem', { name: does })) } else await press(does, comment)
    await userEvent.type(screen.getByRole('textbox', { name: box }), ' Often')
    await press('Cancel')
    expect(within(comment).getByRole('button', { name: 'More' })).toHaveFocus()
  })

  test('editing starts at the end of the words', async () => {
    draw({ comments: [said('C', KAVITHA, 'It jams.', { may: ['edit'] })] })
    await press('More')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    const box = screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Your Comment' })
    expect([box, box.selectionStart, box.selectionEnd]).toEqual([document.activeElement, 8, 8])
  })

  test('a refused reply keeps its words, and Cancel puts the buttons back', async () => {
    draw({ comments: [said('C', PRIYA, 'It jams.')], onReply: refuse('This record is archived.') })
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Noted')
    await press('Reply')
    expect(await screen.findByRole('alert')).toHaveTextContent('This record is archived.')
    expect(screen.getByRole('textbox', { name: 'Your Reply' })).toHaveValue('Noted')
    await press('Cancel')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument()
  })

  test('its writer edits it from More', async () => {
    const { onEdit } = draw({ comments: [said('C', PRIYA, 'It jams.', { may: ['edit'] })] })
    await press('More')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    const box = screen.getByRole('textbox', { name: 'Your Comment' })
    expect(box).toHaveValue('It jams.')
    await userEvent.type(box, ' Daily.')
    await press('Save')
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ row_id: 'C' }), { content: 'It jams. Daily.' })
  })

  const change = async (what: string) => { await press('More'); await userEvent.click(screen.getByRole('menuitem', { name: what })) }

  test('its writer makes it a decision in the box it was written in; a refusal keeps the choice (#1936)', async () => {
    const onEdit = vi.fn<ConversationProps['onEdit']>().mockRejectedValueOnce(new Error('This record is archived.')).mockResolvedValue(undefined)
    draw({ comments: [said('C', PRIYA, 'We buy the cheaper one.', { may: ['edit', 'change_kind'] })], onEdit, mayComment: false })
    await change('Edit')
    const kinds = screen.getByRole('group', { name: 'Kind' })
    expect(within(kinds).getAllByRole('button').map((b) => b.textContent)).toEqual(['Comment', 'Question', 'Note', 'Decision'])
    await press('Decision', kinds)
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'C' }), { kind: 'Decision' })
    expect(await screen.findByRole('alert')).toHaveTextContent('This record is archived.')
    expect(within(kinds).getByRole('button', { name: 'Decision' })).toHaveAttribute('aria-pressed', 'true')
    await press('Save')
    await waitFor(() => expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull())
  })

  test('its writer turns it into a question for someone, by a day', async () => {
    const { onEdit } = draw({ comments: [said('C', PRIYA, 'Who pays?', { may: ['edit', 'change_kind'] })], mayComment: false })
    await change('Edit')
    await press('Question', screen.getByRole('group', { name: 'Kind' }))
    await press('Save')
    expect(onEdit).not.toHaveBeenCalled()
    await userEvent.type(screen.getByRole('combobox', { name: 'Who Is It For?' }), 'aru')
    await userEvent.click(await screen.findByRole('option', { name: 'Arun Das · Head Office' }))
    expect(screen.getByText('Arun is told now.')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Needed By (Optional)'), { target: { value: '2099-01-05' } })
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'C' }), { kind: 'Question', asked_of: 'psn_arun', needed_by: '2099-01-05' })
  })

  test('a question nobody answered opens with whom it is for and by when, and says only what changed', async () => {
    const { onEdit } = draw({ comments: [said('Q', PRIYA, 'Which floor?', { kind: 'Question', may: ['edit', 'change_kind'], question: { ...open, needed_by: '2020-01-05' } })], mayComment: false })
    await change('Edit')
    expect(screen.getByLabelText('Needed By (Optional)')).toHaveValue('2020-01-05')
    expect(screen.queryByText(/is told now|has passed/)).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Question' }), ' And when?')
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'Q' }), { content: 'Which floor? And when?' })
  })

  test('once somebody answered, only its words are offered', async () => {
    draw({ comments: [said('Q', PRIYA, 'Which floor?', { kind: 'Question', may: ['edit'], question: { ...open, state: 'Answered' } })], mayComment: false })
    await change('Edit')
    expect(screen.getByRole('textbox', { name: 'Your Question' })).toHaveValue('Which floor?')
    expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull()
    expect(screen.queryByRole('combobox')).toBeNull()
  })

  test('a file is left out of it and stays on the record, and another is added', async () => {
    const file = (row_id: string) => ({ row_id, file_name: `${row_id}.pdf`, file_url: `/f/${row_id}`, may_remove: true, created_by: PRIYA.row_id, author_name: PRIYA.name, created_at: '2026-12-21T09:40:00' }) as never
    const remove = vi.fn(async () => {}), files = [file('plan')]
    const on = { files, open: vi.fn(async () => {}), remove, attach: vi.fn(async () => { files.push(file('bill')); return { row_id: 'bill' } }) }
    const { onEdit } = draw({ comments: [said('C', PRIYA, 'See these', { may: ['edit'], files: ['plan'] })], files: on, mayComment: false })
    await change('Edit')
    const box = within(entry('Comment by Priya Raman'))
    await userEvent.upload(box.getByTestId('comment-file-input'), new File(['x'], 'bill.pdf'))
    await userEvent.click(await box.findByRole('button', { name: 'Leave plan.pdf out of this comment' }))
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'C' }), { files: ['bill'] })
    expect(remove).not.toHaveBeenCalled()
  })

  test('a file dropped on its box is its own, not the new comment\u2019s', async () => {
    const files: never[] = []
    const on = { files, open: vi.fn(async () => {}), attach: vi.fn(async () => { files.push({ row_id: 'bill', file_name: 'bill.pdf', file_url: '/f', created_by: PRIYA.row_id, author_name: PRIYA.name, created_at: '2026-12-21T09:40:00' } as never); return { row_id: 'bill' } }) }
    const { onEdit } = draw({ comments: [said('C', PRIYA, 'See this', { may: ['edit'] })], files: on })
    await change('Edit')
    const box = screen.getByRole('textbox', { name: 'Your Comment' }), dataTransfer = { types: ['Files'], files: [new File(['x'], 'bill.pdf')] }
    fireEvent.dragOver(box, { dataTransfer })
    expect(screen.getAllByTestId('drop-here')).toHaveLength(1)
    expect(entry('Comment by Priya Raman')).toContainElement(screen.getByTestId('drop-here'))
    fireEvent.drop(box, { dataTransfer })
    expect(await within(entry('Comment by Priya Raman')).findByText(/bill\.pdf/)).toBeInTheDocument()
    expect(on.attach).toHaveBeenCalledTimes(1)
    expect(writing().queryByRole('textbox')).toBeNull()
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'C' }), { files: ['bill'] })
  })

  test('answered while it was being made a note: it says so, and Save does not pretend', async () => {
    const q = said('Q', PRIYA, 'Which floor?', { kind: 'Question', may: ['edit', 'change_kind'], question: open })
    const { again, onEdit } = draw({ comments: [q], mayComment: false })
    await change('Edit')
    await press('Note', screen.getByRole('group', { name: 'Kind' }))
    again({ comments: [{ ...q, may: ['edit'], question: { ...open, state: 'Answered' } }] })
    expect(screen.getByText(/only its words and files can still change/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.type(screen.getByTestId('comment-input'), ' Now?')
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'Q' }), { content: 'Which floor? Now?' })
  })

  test('an edit not saved is there again: the kind, the person, the day and the files, and a reply\u2019s too', async () => {
    const kept = new Map<string, unknown>()
    const unsent = { of: (box: string) => kept.get(box) as never, keep: (box: string, words: object | null) => { if (words) kept.set(box, words); else kept.delete(box) } }
    const file = { row_id: 'bill', file_name: 'bill.pdf', file_url: '/f', created_by: PRIYA.row_id, author_name: PRIYA.name, created_at: '2026-12-21T09:40:00' } as never
    const page = { comments: [said('C', PRIYA, 'Who pays?', { may: ['edit', 'change_kind'], files: ['bill'] }), said('R', ARUN, 'We do.', { reply_to: 'C', may: ['edit'] })], files: { files: [file], open: vi.fn(async () => {}) }, unsent, mayComment: false }
    draw(page)
    await change('Edit')
    await press('Question', screen.getByRole('group', { name: 'Kind' }))
    await userEvent.type(screen.getByRole('combobox', { name: 'Who Is It For?' }), 'aru')
    await userEvent.click(await screen.findByRole('option', { name: 'Arun Das · Head Office' }))
    fireEvent.change(screen.getByLabelText('Needed By (Optional)'), { target: { value: '2099-01-05' } })
    await press('Leave bill.pdf out of this comment')
    await waitFor(() => expect(kept.get('C')).toMatchObject({ edit: { files: [] } }))
    kept.set('R', { now: { kind: 'Comment', text: 'We do not.', person: null, neededBy: '' }, was: 'We do.', files: [] })
    cleanup()
    const { onEdit } = draw(page)
    expect(screen.getByRole('textbox', { name: 'Your Reply' })).toHaveValue('We do not.')
    expect(screen.getByRole('textbox', { name: 'Your Question' })).toHaveValue('Who pays?')
    // The reply's box comes first, under the question's words.
    await userEvent.click(screen.getAllByRole('button', { name: 'Save' })[1]!)
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'C' }), { kind: 'Question', asked_of: 'psn_arun', needed_by: '2099-01-05', files: [] })
  })

  test('nothing changed is nothing sent', async () => {
    const { onEdit } = draw({ comments: [said('C', PRIYA, 'It jams.', { may: ['edit', 'change_kind'] })], mayComment: false })
    await change('Edit')
    await press('Save')
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(onEdit).not.toHaveBeenCalled()
  })

  test('is deleted once its writer says so again; a refusal is shown', async () => {
    const onDelete = vi.fn<ConversationProps['onDelete']>().mockRejectedValueOnce(new Error('This record is archived.')).mockResolvedValue(undefined)
    draw({ comments: [said('C', PRIYA, 'It jams.', { may: ['delete'], files: ['plan'] })], onDelete })
    await change('Delete')
    expect(screen.getByRole('group', { name: 'Delete this comment?' })).toHaveTextContent('It can’t be brought back. Its files stay on the record.')
    expect(onDelete).not.toHaveBeenCalled()
    await press('Cancel')
    await change('Delete')
    await press('Delete')
    expect(await screen.findByRole('alert')).toHaveTextContent('This record is archived.')
    await press('Delete')
    expect(await screen.findByText('Deleted.')).toBeInTheDocument()
    expect(onDelete).toHaveBeenLastCalledWith(expect.objectContaining({ row_id: 'C' }))
  })

  test('one with a reply says why it stays', async () => {
    draw({ comments: [said('C', PRIYA, 'It jams.', { may: ['delete'] }), said('R', ARUN, 'Yes.', { reply_to: 'C', may: ['reply'] })] })
    await change('Delete')
    expect(screen.getByText('This comment has a reply, so it can’t be deleted. You can still edit it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
  })

  test('a reply is edited and deleted from its own menu, by its writer alone', async () => {
    const { onEdit, onDelete } = draw({ comments: [said('C', PRIYA, 'It jams.', { may: [] }), said('R', ARUN, 'Yes.', { reply_to: 'C', may: ['reply', 'edit', 'delete'] }), said('S', MEENA, 'No.', { reply_to: 'C', may: ['reply'] })], mayComment: false })
    await press('Show 2 Replies')
    const mine = screen.getByRole('group', { name: 'Reply by Arun Das' })
    expect(within(screen.getByRole('group', { name: 'Reply by Meena Joseph' })).queryByRole('button', { name: 'More' })).toBeNull()
    await press('More', mine)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    expect(screen.queryByRole('group', { name: 'Kind' })).toBeNull()
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), ' Often.')
    await press('Save')
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'R' }), { content: 'Yes. Often.' })
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    await press('More', mine)
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }))
    await press('Delete')
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ row_id: 'R' }))
  })

  test('says its kind in a word; a plain comment says none', () => {
    draw({ comments: [said('C', PRIYA, 'It jams.'), said('N', PRIYA, 'Serial 4471', { kind: 'Note' }), said('D', PRIYA, 'We repair it', { kind: 'Decision' })] })
    expect(screen.getAllByRole('article').map((one) => one.getAttribute('aria-label'))).toHaveLength(3)
    expect(entry('Comment by Priya Raman')).not.toHaveTextContent('Comment')
    expect(within(entry('Note by Priya Raman')).getByText('Note')).toBeVisible()
    expect(within(entry('Decision by Priya Raman')).getByText('Decision')).toBeVisible()
  })

  test.each([
    ['someone else', { may: ['reply'] }, ['Copy Link']],
    ['a question that waits for you', { kind: 'Question', may: ['reply', 'answer', 'pass_on', 'make_ticket'], question: open }, ['Pass On', 'Turn Into A Ticket', 'Copy Link']],
    ['a question', { kind: 'Question', may: ['edit'], question: open }, ['Copy Link', 'Edit']],
    ['a note', { kind: 'Note', may: ['edit', 'change_kind', 'delete'] }, ['Copy Link', 'Edit', 'Delete']],
  ] satisfies [string, Partial<ConversationComment>, string[]][])('More, for %s', async (_, more, items) => {
    draw({ comments: [said('C', PRIYA, 'Call before noon', more)] })
    await press('More')
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(items)
  })

  test('it becomes a ticket only where the server says one can be made, and then shows it', async () => {
    const onMakeTicket = vi.fn(async () => {})
    const comment = said('C', PRIYA, 'The light is out. It needs an electrician.')
    const { again } = draw({ comments: [comment], onMakeTicket })
    await press('More')
    expect(screen.getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Copy Link'])
    again({ comments: [{ ...comment, may: ['make_ticket'] }], onMakeTicket })
    await userEvent.click(screen.getByRole('menuitem', { name: 'Turn Into A Ticket' }))
    const title = screen.getByRole('textbox', { name: 'Ticket Title' })
    expect(title).toHaveValue('The light is out')
    await userEvent.type(title, ' again')
    await press('Make The Ticket')
    expect(onMakeTicket).toHaveBeenCalledWith('C', 'The light is out again')
    again({ comments: [{ ...comment, became: [{ table: 'Ticket', row_id: 'FT-00052', name: 'The light is out again', status: 'New' }, { table: 'Ticket', row_id: 'FT-00053', name: 'Lamp' }] }], onMakeTicket })
    expect(entry('Comment by Priya Raman')).toHaveTextContent('Became The light is out again · FT-00052 New')
    expect(screen.getByRole('link', { name: /The light is out again/ })).toHaveAttribute('href', rowHref('Ticket', 'FT-00052'))
  })

  test('Copy Link copies an address that opens at the comment', async () => {
    const user = userEvent.setup()
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const { again } = draw({ comments: [said('C', PRIYA, 'It jams.')] })
    await user.click(screen.getByRole('button', { name: 'More' }))
    await user.click(screen.getByRole('menuitem', { name: 'Copy Link' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Link copied.')
    const copied = await navigator.clipboard.readText()
    expect(copied).toBe(`${location.href}#comment-C`)
    expect(scroll).not.toHaveBeenCalled()
    history.replaceState(null, '', '#comment-LATE')
    again({ comments: [said('LATE', ARUN, 'Hello.')] })
    expect(scroll).toHaveBeenCalledOnce()
    history.replaceState(null, '', location.pathname)
    Reflect.deleteProperty(Element.prototype, 'scrollIntoView')
  })
})

describe('following', () => {
  test.each([['Following', 'Following'], ['Only When Named', 'Follow'], ['Muted', 'Muted']] as const)('%s reads %s on the button', (follow, words) => {
    draw({ follow })
    expect(screen.getByRole('button', { name: words })).toHaveAttribute('aria-haspopup', 'menu')
  })

  test('is chosen from a menu that marks the present choice; a refusal is shown', async () => {
    const onFollow = vi.fn<ConversationProps['onFollow']>().mockResolvedValueOnce(undefined).mockRejectedValue(new Error('Sign in again.'))
    draw({ follow: 'Following', onFollow })
    await press('Following')
    expect(screen.getByRole('menuitemradio', { name: /^✓ Following/ })).toHaveAttribute('aria-checked', 'true')
    await userEvent.click(screen.getByRole('menuitemradio', { name: /^MutedTold only about a question to you, or an answer to yours$/ }))
    expect(onFollow).toHaveBeenCalledWith('Muted')
    expect(screen.queryByRole('menu')).toBeNull()
    await press('Following')
    await userEvent.click(screen.getByRole('menuitemradio', { name: /^Only When Named/ }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Sign in again.')
  })

  test('the menu moves with the arrows and closes on Escape or a press elsewhere', async () => {
    draw({ follow: 'Muted' })
    const button = screen.getByRole('button', { name: 'Muted' })
    await userEvent.click(button)
    const items = screen.getAllByRole('menuitemradio')
    expect(items[0]).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}')
    expect(items[2]).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}a')
    expect(items[1]).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()
    expect(button).toHaveFocus()
    await userEvent.click(button)
    await userEvent.click(screen.getByRole('heading', { name: 'Comments And History' }))
    expect(screen.queryByRole('menu')).toBeNull()
  })
})

test('someone who may not write here gets no box to write in', () => {
  draw({ mayComment: false })
  expect(screen.queryByRole('region', { name: 'Write' })).toBeNull()
})

test('while only viewing as someone, whatever changes something explains itself, and the rest works', async () => {
  const props = draw({
    comments: [
      said('q', PRIYA, 'Can we?', { kind: 'Question', question: open, may: ['reply', 'answer', 'pass_on', 'edit', 'make_ticket'] }),
      said('r', ARUN, 'Got it', { reply_to: 'q', may: [] }),
    ],
    onMakeTicket: vi.fn(async () => {}),
  })
  render(<LookOnly viewing={{ lookOnly: true, mayAct: false, name: 'Kavitha' }} />)
  const explained = async (name: string, inside?: HTMLElement) => {
    await press(name, inside)
    fireEvent.click(within(await screen.findByTestId('look-only-window')).getAllByRole('button').at(-1)!)
    await waitFor(() => expect(screen.queryByTestId('look-only-window')).toBeNull())
  }
  const question = entry('Question by Priya Raman')
  await explained('Reply', question)
  await explained('Follow')
  for (const way of ['Write a comment', 'Note']) await explained(way, screen.getByRole('region', { name: 'Write' }))
  await press('More', question)
  for (const item of ['Pass On', 'Turn Into A Ticket', 'Edit']) {
    fireEvent.click(screen.getByRole('menuitem', { name: item }))
    fireEvent.click(within(await screen.findByTestId('look-only-window')).getAllByRole('button').at(-1)!)
  }
  await press('Show 1 Reply', question)
  expect(screen.getByText('Got it')).toBeVisible()
  expect(screen.queryByRole('textbox', { name: /Your/ })).toBeNull()
  for (const call of [props.onComment, props.onReply, props.onPassOn, props.onFollow, props.onEdit]) expect(call).not.toHaveBeenCalled()
})

// #1936: an edit is said beside the comment (owner, 01-Jan-2027).
test('a comment whose words were changed says so, with when; one never changed says nothing', () => {
  draw({ comments: [said('C-1', KAVITHA, 'Dearer racks from B', { kind: 'Decision', edited_at: '2026-12-22T11:05:00' }), said('C-2', KAVITHA, 'As first written')] })
  const edited = screen.getAllByTestId('comment-edited')
  expect(edited).toHaveLength(1)
  expect(edited[0]).toHaveTextContent(/edited 22-Dec(-2026)?, 11:05 am/)
})
