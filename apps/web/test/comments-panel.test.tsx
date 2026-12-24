// #1654: the kit's Comments on a page, with the page's calls answered here.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Comments, PlatformProvider, PlatformRefusal, type ChangeWords, type PlatformCalls } from '@featherbase/ui-kit'

const DEV = 'psn_dev'
function page(words?: ChangeWords) {
  let versions: unknown[] = []
  const get = vi.fn(async (path: string) => {
    if (path.startsWith('/api/activity/')) return { created: { created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T09:00:00Z' }, comments: [], versions, follow: 'Muted',
      people: { [DEV]: { can_open: false }, psn_a: { can_open: false, name: 'Someone' }, psn_b: { can_open: true, name: 'Ravi Nair' } } }
    if (path.endsWith(':capabilities')) return { comment: true }
    return { enable_discussion: true, columns: [{ column_name: 'with', label: 'With', column_type: 'Data' }] }
  })
  const calls = { get } as unknown as PlatformCalls
  const at = (row: string, changedAt: string) => <PlatformProvider calls={calls}><Comments table="Order" row={row} changedAt={changedAt} words={words} /></PlatformProvider>
  return { at, edit: (change = ['with', 'psn_a', 'psn_b']) => { versions = [{ created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T10:00:00Z', data: { changed: [change] } }] } }
}

test('a change made elsewhere on the page shows at once, naming only the people the reader may open', async () => {
  const { at, edit } = page()
  const { rerender } = render(at('A', '1'))
  await screen.findByTestId('activity-created')
  expect(screen.queryByTestId('activity-version')).toBeNull()
  edit()
  rerender(at('A', '2'))
  expect(await screen.findByTestId('activity-diff')).toHaveTextContent('changed With from Someone to Ravi Nair')
  expect(within(screen.getByTestId('activity-diff')).getAllByRole('link')).toHaveLength(1)
})

test("a page's own words for a column and its values stand in the history, and the Table's stand where it has none", async () => {
  const { at, edit } = page({ label: () => 'Stage', value: (_column, value) => (value === 'new' ? 'Just In' : undefined) })
  edit(['with', 'new', 'Fixing'])
  render(at('A', '1'))
  expect(await screen.findByTestId('activity-diff')).toHaveTextContent('changed Stage from Just In to Fixing')
})

test('a draft stays with its record when the page moves to another', async () => {
  const { at } = page()
  const { rerender } = render(at('A', '1'))
  await screen.findByTestId('comment-input')
  rerender(at('B', '1'))
  await screen.findByTestId('comment-input')
  rerender(at('A', '1'))
  await userEvent.type(await screen.findByTestId('comment-input'), 'For A')
  rerender(at('B', '1'))
  await waitFor(() => expect(screen.getByTestId('comment-input')).toHaveValue(''))
})

// ---- What each press asks of the platform, and what a change reads as ----

const ASKED = {
  row_id: 'Q 1', content: 'May @[Asha Rao] and @[Asha Rao (asha@example.test)] use floor 1?', created_by: DEV, author_name: 'Dev', created_at: '2026-12-21T09:40:00Z', updated_at: 'stamp-1',
  kind: 'Question', reply_to: null, reply_as: null, only_me: false, may: ['reply', 'edit', 'pass_on', 'close', 'make_ticket'],
  mentions: [{ text: '@[Asha Rao]', row_id: 'psn_a', name: 'Asha Rao' }, { text: '@[Asha Rao (asha@example.test)]', row_id: 'psn_b', name: 'Asha Rao (Desk)' }],
  question: { state: 'Open', with: { row_id: 'psn_b', name: 'Ravi Nair' }, needed_by: null, overdue: false, passes: [] },
}
const PEOPLE = [{ row_id: 'psn_a', label: 'Asha Rao', mention: '[Asha Rao]', sharing: 2 }, { row_id: 'psn_b', label: 'Ravi Nair', mention: '[Ravi Nair]', sharing: 1 }]

function record({ comments = [] as unknown[], versions = [] as unknown[] } = {}) {
  const post = vi.fn(async (_path: string, _body?: unknown): Promise<unknown> => ({}))
  const get = vi.fn(async (path: string): Promise<unknown> => {
    if (path.startsWith('/api/activity/')) return { created: null, comments, versions, follow: 'Muted', people: { psn_a: { can_open: true, name: 'Asha Rao' }, psn_b: { can_open: true, name: 'Ravi Nair' } } }
    if (path.startsWith('/api/conversation/')) return { people: PEOPLE }
    if (path.endsWith(':capabilities')) return { comment: true }
    return { enable_discussion: true, columns: [['done', 'Check'], ['due', 'Date'], ['seen', 'Datetime'], ['size', 'Data']].map(([column_name, column_type]) => ({ column_name, label: column_name, column_type })) }
  })
  render(<PlatformProvider calls={{ get, post } as unknown as PlatformCalls}><Comments table="Order" row="A/1" /></PlatformProvider>)
  return { post, get }
}
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))

test('a question is edited, passed on, closed and made a ticket through the platform, and the record followed', async () => {
  const { post } = record({ comments: [ASKED] })
  await press('Muted')
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^Following/ }))
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/conversation/Order/A%2F1/follow', { mode: 'Following' }))

  await press('Close Question')
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/questions/Q%201/close'))

  await press('Pass On')
  await userEvent.click(screen.getByRole('combobox', { name: 'Who Knows The Answer?' }))
  await userEvent.click(await screen.findByRole('option', { name: /Ravi/ }))
  await press('Pass On')
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/questions/Q%201/pass_on', expect.objectContaining({ to: 'psn_b' })))

  await press('More')
  await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
  await userEvent.type(screen.getByRole('textbox', { name: /^Your/ }), ' Today')
  await press('Save')
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/save_row', { table: 'Comment', row: { row_id: 'Q 1', updated_at: 'stamp-1', content: `${ASKED.content} Today` } }))

  await press('More')
  await userEvent.click(screen.getByRole('menuitem', { name: 'Turn Into A Ticket' }))
  post.mockRejectedValueOnce(new PlatformRefusal("You can't make a ticket here", 403))
  await press('Make The Ticket')
  expect(await screen.findByRole('alert')).toHaveTextContent("You can't make a ticket here")
  expect(post).toHaveBeenLastCalledWith('/api/comments/Q%201/ticket', { title: expect.any(String) })
})

test('of two names that begin alike, each @ links to the person it names', async () => {
  record({ comments: [ASKED] })
  const words = await screen.findByTestId('comment-content')
  expect(within(words).getAllByRole('link').map((link) => link.textContent)).toEqual(['@Asha Rao', '@Asha Rao (Desk)'])
})

test('a change reads by its column: a tick, a day, a time, and words as they are', async () => {
  record({ versions: [{ created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T10:00:00Z', data: { changed: [['done', false, 'true'], ['due', '2026-12-01', '2026-12-24'], ['seen', null, '2026-12-22T09:30:00Z'], ['size', 'S', 'L']] } }] })
  const lines = within(await screen.findByTestId('activity-diff')).getAllByRole('listitem').map((line) => line.textContent)
  expect(lines).toEqual(['done: ✗ → ✓', 'due: 01-Dec-2026 → 24-Dec-2026', expect.stringMatching(/^seen: ∅ → 22-Dec-2026 \d\d:\d\d/), 'size: S → L'])
})

test('the people offered after an @ are chosen with the arrows, or put away with Escape', async () => {
  const { get } = record()
  const box = await screen.findByTestId('comment-input')
  const chosen = () => within(screen.getByTestId('mention-list')).getByRole('option', { selected: true }).textContent
  await userEvent.type(box, 'Ask @a')
  await screen.findByTestId('mention-list')
  expect(chosen()).toBe('Asha Rao')
  await userEvent.keyboard('{ArrowDown}')
  expect(chosen()).toBe('Ravi Nair')
  await userEvent.keyboard('{ArrowDown}')
  expect(chosen()).toBe('Asha Rao')
  // Any other key is the box's own.
  await userEvent.type(box, 's')
  await screen.findByTestId('mention-list')
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByTestId('mention-list')).toBeNull()
  expect(box).toHaveValue('Ask @as')
  await userEvent.type(box, 'h')
  await screen.findByTestId('mention-list')
  await userEvent.keyboard('{Enter}')
  expect(box).toHaveValue('Ask @[Asha Rao] ')
  // Two people have that name; the warning goes with the words.
  expect(screen.getByTestId('mention-warning')).toHaveTextContent('2 people are named Asha Rao')
  await userEvent.clear(box)
  expect(screen.queryByTestId('mention-warning')).toBeNull()
  await userEvent.type(box, '@r')
  await userEvent.click(await screen.findByRole('option', { name: 'Ravi Nair' }))
  expect(box).toHaveValue('@[Ravi Nair] ')
  expect(box).toHaveFocus()
  // A search that is not answered leaves the words to be written without suggestions.
  const answered = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => { if (path.includes('/people?')) throw new TypeError('Failed to fetch'); return answered(path) })
  await userEvent.type(box, 'and @z')
  await waitFor(() => expect(get).toHaveBeenLastCalledWith(expect.stringContaining('q=z')))
  expect(screen.queryByTestId('mention-list')).toBeNull()
  expect(box).toHaveValue('@[Ravi Nair] and @z')
})
