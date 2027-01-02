import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { panelClasses } from './Card'
import { Conversation, type ConversationComment, type ConversationPeople, type ConversationProps } from './Conversation'

/**
 * **The comments and history of one record (#1654)**, the same panel in the Admin and on an app's page: comments,
 * questions, notes and decisions with the record's own changes between them, day by day (#1793), and the box to write
 * the next at the same end as the newest.
 *
 * - It fetches nothing but how the person likes to read a history (View): the page gives the comments, the changes, and
 *   what to call. A refused call shows its
 *   words where the person pressed, and keeps what they typed.
 * - `may` on each comment is the server's word on what the viewer may do, and the only thing that decides the buttons.
 * - `mayComment` is its word on whether there is a box to write in. What changes something is in `<Writes>`: while
 *   viewing as someone the server offers next to nothing, and what still shows explains itself.
 * - `people` adds who each person is beside the name, and draws whoever the viewer may not open as plain text.
 * - "Turn Into A Ticket" is offered only where the server says a ticket can be made.
 * - The agreed design is in `docs/design/mockups/comments/`. Not yet exported from the kit. Made-up people.
 */
const meta = {
  title: 'Shop floor/Conversation',
  component: Conversation,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  // On a page's white panel, where the grey blocks stand out as they do for people.
  decorators: [(Story) => <div className={panelClasses()} style={{ padding: '1.75rem' }}><Story /></div>],
} satisfies Meta<typeof Conversation>
export default meta
type Story = StoryObj<typeof meta>

const KAVITHA = { row_id: 'PR-1002', name: 'Kavitha Ram' }
const PRIYA = { row_id: 'PR-1007', name: 'Priya Raman' }
const ARUN = { row_id: 'IT-2003', name: 'Arun Das' }
const MEENA = { row_id: 'FN-3001', name: 'Meena Joseph' }
const people: ConversationPeople = {
  'PR-1002': { label: { code: 'PR-1002', role: 'Team Lead', place: 'Head Office' } },
  'PR-1007': { label: { code: 'PR-1007', role: 'Planner', place: 'Head Office' } },
  'IT-2003': { label: { code: 'IT-2003', role: 'IT Support', place: 'Head Office' } },
  'FN-3001': { label: { code: 'FN-3001', role: 'Accounts', place: 'Head Office' } },
}
const FOUND = [ARUN, PRIYA, MEENA, KAVITHA].map((p) => {
  const { code, role, place } = people[p.row_id]!.label!
  return { row_id: p.row_id, label: `${p.name} · ${code} · ${role} · ${place}` }
})

function said(row_id: string, by: typeof ARUN, at: string, content: string, more: Partial<ConversationComment> = {}): ConversationComment {
  return { row_id, content, created_by: by.row_id, author_name: by.name, created_at: `${at}:00`, updated_at: `${at}:00`, kind: 'Comment', reply_to: null, reply_as: null, question: null, may: ['reply'], ...more }
}

const warranty = said('Q1', KAVITHA, '2026-12-21T10:10', 'Is this printer still under warranty?', {
  kind: 'Question', may: ['reply', 'close', 'ask_again', 'edit'],
  question: { state: 'Answered', with: MEENA, needed_by: '2026-12-23', overdue: false, passes: [{ from: ARUN, to: MEENA, words: 'Accounts keeps the bills.', at: '2026-12-21T10:30:00' }] },
})
const answer = said('Q1a', MEENA, '2026-12-21T15:30', "Yes, until 31-Mar-2027. The bill is in this ticket's files.", { reply_to: 'Q1', reply_as: 'Answer' })
const waiting = said('Q2', PRIYA, '2026-12-22T09:30', 'Can the planners use the floor 1 printer for the month-end reports?', {
  kind: 'Question', may: ['reply', 'answer', 'pass_on'], question: { state: 'Open', with: KAVITHA, needed_by: '2026-12-24', overdue: false, passes: [] },
})
const light = said('S1', PRIYA, '2026-12-20T17:10', 'The light over the side entrance has been out for a week. It needs an electrician.')

/** A page that keeps nothing: each call goes through, and only the follow choice is seen to change. */
const settled = async () => {}
const calls = {
  onComment: settled, onReply: settled, onPassOn: settled, onClose: settled, onEdit: settled, onFollow: settled, onMakeTicket: settled,
  findPeople: async (query: string) => FOUND.filter((p) => p.label.toLowerCase().includes(query.toLowerCase())),
}
const change = (column: string, from: string, to: string) => (
  <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-3"><dt className="text-ink-subtle">{column}</dt><dd>{from} → <span className="font-medium text-ink">{to}</span></dd></dl>
)
const empty: ConversationProps = { comments: [], changes: [], follow: 'Following', mayComment: true, people, ...calls }

export const Everything: Story = {
  args: {
    ...empty,
    comments: [
      said('C1', KAVITHA, '2026-12-21T09:40', 'It jams about twice a day since Thursday. I have moved the print queue to floor 1 for now.', { may: ['reply', 'edit'] }),
      said('C1a', PRIYA, '2026-12-21T09:52', "Floor 1 is out of A3 paper, so the store plans can't be printed there.", { reply_to: 'C1' }),
      said('C1b', ARUN, '2026-12-21T10:05', 'I will take a pack of A3 up at noon.', { reply_to: 'C1' }),
      said('C1c', PRIYA, '2026-12-21T12:20', 'Got it, thank you.', { reply_to: 'C1' }),
      warranty, answer,
      said('N1', ARUN, '2026-12-21T16:00', 'How to clear this jam, with pictures: https://example.com/clear-a-roller-jam\nService desk: 1800-000-000, quote the serial number on the back.', { kind: 'Note' }),
      said('D1', KAVITHA, '2026-12-22T09:15', 'We replace the roller, not the printer, as long as it costs under ₹5,000.', { kind: 'Decision', may: ['reply', 'edit'] }),
      waiting,
    ],
    changes: [
      { key: 'v1', by: PRIYA, at: '2026-12-21T09:12:00', did: 'raised this ticket' },
      { key: 'v2', by: ARUN, at: '2026-12-21T09:58:00', details: change('Status', 'New', 'In progress') },
    ],
  },
  render: function Page(args) {
    const [follow, setFollow] = useState(args.follow)
    return <Conversation {...args} follow={follow} onFollow={async (mode) => setFollow(mode)} />
  },
}

export const ThreadOpen: Story = {
  args: { ...empty, comments: Everything.args!.comments!.slice(0, 4) },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await userEvent.click(c.getByRole('button', { name: 'Show 3 Replies' }))
    await expect(c.getByText('Got it, thank you.')).toBeVisible()
  },
}

/** #1955: written through an agent, changed by one, and an agent's changed by hand; the change below says it the same way. */
export const ThroughAnAgent: Story = {
  args: {
    ...empty,
    comments: [
      said('A1', ARUN, '2026-12-21T10:00', 'The roller arrives on Friday.', { agent: { token_label: 'Claude on my laptop' } }),
      said('A2', ARUN, '2026-12-21T10:20', 'Friday before noon is fine.', { edited: { agent: { token_label: 'Claude on my laptop' } } }),
      said('A3', ARUN, '2026-12-21T10:40', 'I called the service desk twice.', { agent: { token_label: 'Claude on my laptop' }, edited: { by_hand: true } }),
    ],
    changes: [{ key: 'v1', by: ARUN, at: '2026-12-21T10:50:00', did: 'edited', agent: 'Claude on my laptop', details: change('Status', 'New', 'In progress') }],
  },
}

/** The server says this viewer may read here and not write. */
export const OnlyReading: Story = {
  args: { ...empty, mayComment: false },
  play: async ({ canvasElement }) => { await expect(within(canvasElement).queryByRole('region', { name: 'Write' })).toBeNull() },
}

export const NothingYet: Story = { args: { ...empty, follow: 'Only When Named' } }

const choose = (kind: string): Story['play'] => async ({ canvasElement }) => {
  await userEvent.click(within(within(canvasElement).getByRole('group', { name: 'Kind' })).getByRole('button', { name: kind }))
}

export const Writing: Story = {
  args: empty,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Write a comment' }))
    await userEvent.keyboard('The roller has arrived. It is in the store room.')
  },
}

export const Asking: Story = {
  args: empty,
  play: async (context) => {
    await choose('Question')!(context)
    const c = within(context.canvasElement)
    await userEvent.type(c.getByRole('textbox', { name: 'What do you want to know?' }), 'When can the service desk come?')
    await userEvent.type(c.getByRole('combobox', { name: 'Who Is It For?' }), 'arun')
    await userEvent.click(await c.findByRole('option', { name: /Arun Das/ }))
    await userEvent.type(c.getByLabelText('Needed By (Optional)'), '2030-12-23')
  },
}

export const ChoosingAPerson: Story = {
  args: empty,
  play: async (context) => {
    await choose('Question')!(context)
    const c = within(context.canvasElement)
    await userEvent.click(c.getByRole('combobox', { name: 'Who Is It For?' }))
    await expect(within(await c.findByRole('listbox')).getAllByRole('option')).toHaveLength(4)
  },
}

export const WritingANote: Story = { args: empty, play: choose('Note') }

export const RecordingADecision: Story = { args: empty, play: choose('Decision') }

const opens = (button: string): Story['play'] => async ({ canvasElement }) => {
  await userEvent.click(within(canvasElement).getByRole('button', { name: button }))
}

export const WaitingForYou: Story = { args: { ...empty, comments: [waiting] } }
export const Answering: Story = { args: WaitingForYou.args, play: opens('Reply') }
export const PassingOn: Story = {
  args: WaitingForYou.args,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await userEvent.click(c.getByRole('button', { name: 'More' }))
    await userEvent.click(c.getByRole('menuitem', { name: 'Pass On' }))
  },
}

export const Overdue: Story = {
  args: { ...empty, comments: [{ ...waiting, may: ['reply', 'answer'], question: { ...waiting.question!, needed_by: '2026-12-21', overdue: true } }] },
}

export const YoursToClose: Story = { args: { ...empty, comments: [warranty, answer] } }
export const AskingAgain: Story = { args: YoursToClose.args, play: opens('Ask Again') }
export const WaitingToBeClosed: Story = { args: { ...empty, comments: [{ ...warranty, may: ['reply'] }, answer] } }
export const Closed: Story = {
  args: { ...empty, comments: [{ ...warranty, may: ['reply'], question: { ...warranty.question!, state: 'Closed' } }, answer] },
}

export const EveryKind: Story = {
  args: {
    ...empty,
    comments: [
      light, waiting,
      said('P2', KAVITHA, '2026-12-17T10:00', 'Ask for the yearly price next time.', { kind: 'Note' }),
      said('P3', KAVITHA, '2026-12-17T09:00', 'We repair it this once.', { kind: 'Decision' }),
    ],
  },
}

export const YourNote: Story = {
  args: { ...empty, comments: [said('P2', KAVITHA, '2026-12-17T10:00', 'Ask for the yearly price next time. The second supplier hinted at 12% less.', { kind: 'Note', may: ['reply', 'edit'] })] },
}

export const More: Story = { args: { ...empty, comments: [{ ...light, may: ['reply', 'edit', 'make_ticket'] }] }, play: opens('More') }

export const ChangingItsKind: Story = {
  args: More.args,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await userEvent.click(c.getByRole('button', { name: 'More' }))
    await userEvent.click(c.getByRole('menuitem', { name: 'Change Its Kind' }))
    await userEvent.click(within(c.getByRole('group', { name: 'Its Kind' })).getByRole('button', { name: 'Decision' }))
  },
}

export const TurningIntoATicket: Story = {
  args: More.args,
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await userEvent.click(c.getByRole('button', { name: 'More' }))
    await userEvent.click(c.getByRole('menuitem', { name: 'Turn Into A Ticket' }))
  },
}

export const BecameATicket: Story = {
  args: { ...empty, comments: [{ ...light, became: [{ table: 'Ticket', row_id: 'FT-00052', name: 'The light over the side entrance has been out for a week', status: 'New' }] }] },
}

export const Follow: Story = { args: { ...empty, comments: [light] }, play: opens('Following') }

export const Refused: Story = {
  args: { ...empty, comments: [light], onReply: async () => { throw new Error('You may not comment on this record.') } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await userEvent.click(c.getByRole('button', { name: 'Reply' }))
    await userEvent.type(c.getByRole('textbox', { name: 'Your Reply' }), 'I called them this morning.')
    await userEvent.click(c.getByRole('button', { name: 'Reply' }))
    await expect(await c.findByRole('alert')).toHaveTextContent('You may not comment on this record.')
    await expect(c.getByRole('textbox', { name: 'Your Reply' })).toHaveValue('I called them this morning.')
  },
}

export const PeopleYouMayNotOpen: Story = {
  args: { ...empty, comments: [light], people: { 'PR-1007': { ...people['PR-1007'], can_open: false } } },
  play: async ({ canvasElement }) => { await expect(within(canvasElement).queryByRole('link')).toBeNull() },
}

export const Acting: Story = {
  args: { ...empty, comments: [{ ...light, acting: { tester: 'IT-2003', tester_name: 'Arun Das', person: 'PR-1007' } }] },
}

/** Reply and More show over a comment's first line, which leaves them room and goes on below. */
export const InANarrowPanel: Story = {
  args: { ...empty, comments: [light, waiting, warranty] },
  decorators: [(Story) => <div style={{ width: 330 }}><Story /></div>],
  play: async ({ canvasElement }) => {
    for (const comment of within(canvasElement).getAllByRole('article')) {
      const tools = within(comment).getByRole('button', { name: 'More' }).parentElement!.parentElement!.getBoundingClientRect()
      const line = document.createRange()
      line.selectNodeContents(within(comment).getByTestId('comment-author').parentElement!)
      const covered = [...line.getClientRects()].filter((r) => r.width > 0 && r.right > tools.left && r.left < tools.right && r.bottom > tools.top && r.top < tools.bottom)
      await expect(covered).toEqual([])
    }
  },
}

/** While typing, the box has one thin line, in the colour of the kind being written (#1895), whole on a page that scrolls. */
export const TypingInEachKind: Story = {
  args: empty,
  decorators: [(Story) => <div data-testid="page" style={{ overflow: 'auto' }}><Story /></div>],
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    const colour = (token: string) => {
      const probe = canvasElement.appendChild(document.createElement('i'))
      probe.style.color = `var(--color-${token})`
      const { color } = getComputedStyle(probe)
      probe.remove()
      return color
    }
    await userEvent.click(c.getByRole('button', { name: 'Write a comment' }))
    for (const [kind, token] of [['Question', 'chip-violet-ink'], ['Note', 'chip-teal-ink'], ['Decision', 'chip-blue-ink'], ['Comment', 'focus']] as const) {
      await userEvent.click(within(c.getByRole('group', { name: 'Kind' })).getByRole('button', { name: kind }))
      await userEvent.type(within(c.getByRole('region', { name: 'Write' })).getAllByRole('textbox')[0]!, 'a')
      const box = c.getByRole('region', { name: 'Write' }).firstElementChild!
      const kindColour = colour(token)
      // The colour fades in.
      await waitFor(() => {
        const { borderStyle, borderWidth, borderColor, outlineStyle } = getComputedStyle(box)
        const [page, edge] = [c.getByTestId('page'), box].map((el) => el.getBoundingClientRect())
        return expect({ kind, borderStyle, borderWidth, borderColor, outlineStyle, whole: edge!.left >= page!.left && edge!.right <= page!.right })
          .toEqual({ kind, borderStyle: 'solid', borderWidth: '1px', borderColor: kindColour, outlineStyle: 'none', whole: true })
      })
    }
  },
}
