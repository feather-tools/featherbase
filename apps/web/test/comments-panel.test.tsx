// #1654: the kit's Comments on a page, with the page's calls answered here.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Comments, PlatformProvider, PlatformRefusal, type PlatformCalls } from '@featherbase/ui-kit'
import { commentBox, nothingWritten } from './comment-box'
import { startFinishKey } from '../src/lib/finish-key'

// The page's entry puts the keys on; a part drawn by itself has none.
startFinishKey()

const DEV = 'psn_dev'
function page() {
  let versions: unknown[] = []
  const get = vi.fn(async (path: string) => {
    if (path.startsWith('/api/activity/')) return { created: { created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T09:00:00Z' }, comments: [], versions, follow: 'Muted',
      people: { [DEV]: { can_open: false }, psn_a: { can_open: false, name: 'Someone' }, psn_b: { can_open: true, name: 'Ravi Nair' } } }
    if (path.endsWith(':capabilities')) return { comment: true }
    return { enable_discussion: true, columns: [{ column_name: 'with', label: 'With', column_type: 'Data' }] }
  })
  const listeners = new Set<(event: { channel: string; event: string }) => void>()
  const listen = (_: string[], heard: (event: { channel: string; event: string }) => void) => { listeners.add(heard); return () => listeners.delete(heard) }
  const calls = { get, listen } as unknown as PlatformCalls
  const at = (row: string, changedAt: string) => <PlatformProvider calls={calls}><Comments table="Order" row={row} changedAt={changedAt} /></PlatformProvider>
  return { at, elsewhere: (event: { channel: string; event: string }) => listeners.forEach((heard) => heard(event)), edit: () => { versions = [{ created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T10:00:00Z', data: { changed: [['with', 'psn_a', 'psn_b']] } }] } }
}

test('a change made elsewhere on the page shows at once, naming only the people the reader may open', async () => {
  const { at, edit } = page()
  const { rerender } = render(at('A', '1'))
  await screen.findByTestId('activity-created')
  expect(screen.queryByTestId('activity-version')).toBeNull()
  edit()
  rerender(at('A', '2'))
  expect(await screen.findByTestId('activity-diff')).toHaveTextContent('WithSomeone → Ravi Nair')
  expect(within(screen.getByTestId('activity-diff')).getAllByRole('link')).toHaveLength(1)
})

// why pretend server: the change must be heard after the history is shown, and never by this page's own doing.
test('what someone else does to the record is in its history without a reload', async () => {
  const { at, edit, elsewhere } = page()
  render(at('A', '1'))
  await screen.findByTestId('activity-created')
  edit()
  elsewhere({ channel: 'row:Order:A', event: 'tagged' })
  expect(await screen.findByTestId('activity-version')).toBeInTheDocument()
})

test('a draft stays with its record when the page moves to another', async () => {
  const { at } = page()
  const { rerender } = render(at('A', '1'))
  await screen.findByRole('region', { name: 'Write' })
  rerender(at('B', '1'))
  await screen.findByRole('region', { name: 'Write' })
  rerender(at('A', '1'))
  await userEvent.type(await commentBox(), 'For A')
  rerender(at('B', '1'))
  await waitFor(() => expect(nothingWritten()).toBe(true))
})

const comment = (row_id: string, may: string[], more: object = {}) => ({ row_id, content: 'It jams.', created_by: DEV, author_name: 'Dev Pillai', created_at: '2026-12-22T09:00:00Z', updated_at: '2026-12-22T09:00:00Z',
  kind: 'Comment', reply_to: null, reply_as: null, question: null, may, ...more })
const asked = (may: string[]) => comment('Q', may, { kind: 'Question', question: { state: 'Open', with: { row_id: 'psn_a', name: 'Asha Rao' }, needed_by: null, overdue: false, passes: [] } })
/** A page showing one record, and `leave` to go to another page. */
async function shown(comments: unknown[] = [], { viewer = 'one', post = vi.fn(async () => ({})) }: { viewer?: string; post?: ReturnType<typeof vi.fn> } = {}) {
  const get = vi.fn(async (path: string) => {
    if (path.startsWith('/api/activity/')) return { viewer, comments, versions: [], follow: 'Muted', people: {} }
    if (path.endsWith(':capabilities')) return { comment: true }
    if (path.includes('/people?')) return { people: [{ row_id: 'psn_b', label: 'Ravi Nair' }, { row_id: 'psn_c', label: 'Meena Joseph' }] }
    return { enable_discussion: true, columns: [] }
  })
  const { unmount } = render(<PlatformProvider calls={{ get, post } as unknown as PlatformCalls}><Comments table="Order" row="A" /></PlatformProvider>)
  await screen.findByRole('region', { name: 'Write' })
  return { leave: unmount, post }
}
const press = async (name: string) => userEvent.click(await screen.findByRole('button', { name }))
const pickMore = async (name: string) => { await press('More'); await userEvent.click(screen.getByRole('menuitem', { name })) }
const kinds = () => within(screen.getByRole('group', { name: 'Kind' }))

// #1777: words not sent yet, kept in the tab for the record and for whose sign-in reads it.
describe('words not sent yet', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => sessionStorage.clear())

  test('a note comes back as the note it was', async () => {
    const { leave } = await shown()
    await userEvent.click(kinds().getByRole('button', { name: 'Note' }))
    await userEvent.type(await commentBox(), 'Ask for the yearly price')
    leave()
    const { post } = await shown()
    expect(kinds().getByRole('button', { name: 'Note' })).toHaveAttribute('aria-pressed', 'true')
    await press('Save Note')
    expect(post).toHaveBeenCalledWith('/api/save_row', { table: 'Comment', row: { ref_table: 'Order', ref_name: 'A', content: 'Ask for the yearly price', kind: 'Note' } })
  })

  test('words cleared from the box, and a reply cancelled, are not there again', async () => {
    const { leave } = await shown([comment('C', ['reply'])])
    await userEvent.type(await commentBox(), 'Hm')
    await userEvent.clear(screen.getByTestId('comment-input'))
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Since when?')
    await userEvent.click(within(screen.getByTestId('activity-comment')).getByRole('button', { name: 'Cancel' }))
    leave()
    expect(sessionStorage).toHaveLength(0)
    await shown([comment('C', ['reply'])])
    expect(nothingWritten()).toBe(true)
    expect(screen.queryByRole('textbox', { name: 'Your Reply' })).toBeNull()
  })

  test('each reply is its own, and coming back takes the focus to none of them', async () => {
    const both = [comment('C', ['reply']), comment('D', ['reply'], { content: 'It squeaks.' })]
    const { leave } = await shown(both)
    for (const [i, words] of ['Since when?', 'Oil it'].entries()) {
      const entry = within(screen.getAllByTestId('activity-comment')[i]!)
      await userEvent.click(entry.getByRole('button', { name: 'Reply' }))
      await userEvent.type(entry.getByRole('textbox', { name: 'Your Reply' }), words)
    }
    leave()
    await shown(both)
    expect(screen.getAllByRole('textbox', { name: 'Your Reply' }).map((box) => (box as HTMLTextAreaElement).value)).toEqual(['Since when?', 'Oil it'])
    expect(document.body).toHaveFocus()
  })

  test('a form opened and not written in, or an edit left as the comment was, is not kept', async () => {
    const mine = [comment('C', ['reply', 'edit'])]
    const { leave } = await shown(mine)
    await press('More')
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }))
    leave()
    await shown(mine)
    expect(screen.queryByRole('textbox', { name: 'Your Comment' })).toBeNull()
  })

  test('whom a question is passed on to comes back with it', async () => {
    const { leave } = await shown([asked(['pass_on'])])
    await pickMore('Pass On')
    await userEvent.type(screen.getByRole('combobox', { name: 'Who Knows The Answer?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: 'Ravi Nair' }))
    leave()
    const { post } = await shown([asked(['pass_on'])])
    expect(screen.getByRole('combobox', { name: 'Who Knows The Answer?' })).toHaveValue('Ravi Nair')
    await press('Pass On')
    expect(post).toHaveBeenCalledWith('/api/questions/Q/pass_on', { to: 'psn_b', words: '' })
  })

  test('a form the person may no longer use is not opened again', async () => {
    const { leave } = await shown([asked(['reply', 'answer'])])
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Yes')
    leave()
    await shown([asked([])])
    expect(screen.queryByRole('textbox', { name: 'Your Reply' })).toBeNull()
  })

  test('words refused after the person left are kept, and words that went through are not', async () => {
    let settle!: (went: boolean) => void
    const post = vi.fn(() => new Promise((resolve, reject) => { settle = (went) => (went ? resolve({}) : reject(Object.assign(new Error('No.'), { status: 403 }))) }))
    for (const [went, left] of [[false, 'Hello'], [true, '']] as const) {
      const { leave } = await shown([], { post })
      if (!went) await userEvent.type(await commentBox(), 'Hello')
      await userEvent.click(screen.getByTestId('comment-submit'))
      leave()
      settle(went)
      await new Promise((done) => setTimeout(done, 20))
      const back = await shown()
      if (left) expect(screen.getByTestId('comment-input')).toHaveValue(left)
      else expect(nothingWritten()).toBe(true)
      back.leave()
    }
  })

  test('another reader of the same record finds nothing, and a tab that keeps nothing still works', async () => {
    const { leave } = await shown()
    await userEvent.type(await commentBox(), 'For me')
    leave()
    const other = await shown([], { viewer: 'two' })
    expect(nothingWritten()).toBe(true)
    other.leave()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      await shown()
      await userEvent.type(await commentBox(), 'Still works')
      expect(screen.getByTestId('comment-input')).toHaveValue('Still works')
    } finally { vi.restoreAllMocks() }
  })
})

// #1783: Cmd+Enter or Ctrl+Enter presses the box's own button, so it is stopped by whatever stops the button.
describe('sending from the keyboard', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => sessionStorage.clear())
  const SEND = '{Control>}{Enter}{/Control}'
  const under = async (item: string | null, button: string) => { if (item) { await press('More'); await userEvent.click(screen.getByRole('menuitem', { name: item })) } else await press(button) }

  test('a new comment goes with Cmd+Enter too, and Enter alone only makes a line', async () => {
    const { post } = await shown()
    await userEvent.type(await commentBox(), 'One{Enter}two')
    expect(post).not.toHaveBeenCalled()
    await userEvent.type(await commentBox(), '{Meta>}{Enter}{/Meta}')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/save_row', { table: 'Comment', row: expect.objectContaining({ content: 'One\ntwo' }) })
  })

  test('an empty box sends nothing', async () => {
    const { post } = await shown()
    await userEvent.type(await commentBox(), SEND)
    expect(post).not.toHaveBeenCalled()
  })

  test.each([
    ['Reply', null, 'Your Reply'], ['Ask Again', null, 'What Is Still Missing?'], ['Save', 'Edit', 'Your Question'],
  ])('%s', async (button, item, label) => {
    const { post } = await shown([asked(['reply', 'answer', 'ask_again', 'edit'])])
    await under(item, button)
    await userEvent.type(screen.getByRole('textbox', { name: label }), ` Since May${SEND}`)
    await waitFor(() => expect(post).toHaveBeenCalledOnce())
    await waitFor(() => expect(screen.queryByRole('textbox', { name: label })).toBeNull())
  })

  test('a ticket title goes with Enter alone', async () => {
    const { post } = await shown([comment('C', ['make_ticket'])])
    await under('Turn Into A Ticket', '')
    await userEvent.type(screen.getByRole('textbox', { name: 'Ticket Title' }), '{Enter}')
    await waitFor(() => expect(post).toHaveBeenCalledOnce())
  })

  test('Enter still held from opening the ticket title sends nothing', async () => {
    const { post } = await shown([comment('C', ['make_ticket'])])
    await under('Turn Into A Ticket', '')
    const went = fireEvent.keyDown(screen.getByRole('textbox', { name: 'Ticket Title' }), { key: 'Enter', repeat: true })
    expect(went).toBe(false) // nor does it reach a form the page has around it
    expect(post).not.toHaveBeenCalled()
  })

  test('with someone chosen, walking the list to another chooses them before anything is sent', async () => {
    const { post } = await shown([asked(['pass_on'])])
    await pickMore('Pass On')
    const who = screen.getByRole('combobox', { name: 'Who Knows The Answer?' })
    await userEvent.click(who)
    await userEvent.click(await screen.findByRole('option', { name: 'Ravi Nair' }))
    await userEvent.click(who)
    await screen.findByRole('option', { name: 'Meena Joseph' })
    await userEvent.type(who, `{ArrowDown}${SEND}`, { skipClick: true })
    expect(post).not.toHaveBeenCalled()
    expect(who).toHaveValue('Meena Joseph')
    await userEvent.type(who, SEND, { skipClick: true })
    await waitFor(() => expect(post).toHaveBeenCalledExactlyOnceWith('/api/questions/Q/pass_on', { to: 'psn_c', words: '' }))
  })

  test('while people are suggested, the keys choose one; then they send, and keep who was chosen', async () => {
    const { post } = await shown([asked(['pass_on'])])
    await pickMore('Pass On')
    const who = screen.getByRole('combobox', { name: 'Who Knows The Answer?' })
    await userEvent.type(who, 'Ravi')
    await screen.findByRole('option', { name: 'Ravi Nair' })
    await userEvent.type(who, SEND)
    expect(post).not.toHaveBeenCalled()
    expect(who).toHaveValue('Ravi Nair')
    // the list opens again on somebody chosen
    await userEvent.click(who)
    await screen.findByRole('option', { name: 'Ravi Nair' })
    await userEvent.type(who, SEND)
    await waitFor(() => expect(post).toHaveBeenCalledExactlyOnceWith('/api/questions/Q/pass_on', { to: 'psn_b', words: '' }))
  })

  test('the keys are named beside the button', async () => {
    await shown([comment('C', ['reply'])])
    await commentBox()
    expect(within(screen.getByRole('region', { name: 'Write' })).getByText('Ctrl+Enter to send')).toBeVisible()
    await press('Reply')
    expect(screen.getAllByText('Ctrl+Enter to send')).toHaveLength(2)
  })
})

// ---- What each press asks of the platform, and what a change reads as ----

const ASKED = {
  row_id: 'Q 1', content: 'May @[Asha Rao] and @[Asha Rao (asha@example.test)] use floor 1?', created_by: DEV, author_name: 'Dev', created_at: '2026-12-21T09:40:00Z', updated_at: 'stamp-1',
  kind: 'Question', reply_to: null, reply_as: null, may: ['reply', 'edit', 'pass_on', 'close', 'make_ticket'],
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

test('a question is edited, passed on, closed and made a ticket through the platform, and the record followed', async () => {
  const { post } = record({ comments: [ASKED] })
  await press('Muted')
  await userEvent.click(screen.getByRole('menuitemradio', { name: /^Following/ }))
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/conversation/Order/A%2F1/follow', { mode: 'Following' }))

  await press('Close Question')
  await waitFor(() => expect(post).toHaveBeenLastCalledWith('/api/questions/Q%201/close', { no_longer_needed: undefined }))

  await pickMore('Pass On')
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
  const lines = within(await screen.findByTestId('activity-diff')).getAllByRole('definition').map((value) => value.textContent)
  expect(lines).toEqual(['✗ → ✓', '01-Dec-2026 → 24-Dec-2026', expect.stringMatching(/^— → 22-Dec-2026 \d\d:\d\d/), 'S → L'])
})

test('the people offered after an @ are chosen with the arrows, or put away with Escape', async () => {
  const { get } = record()
  const box = await commentBox()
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

describe('a record made by the first thing said about it (#2009)', () => {
  /** A page whose record does not exist until `start` makes it. */
  function unmade({ refuse = 0 } = {}) {
    const said: { ref_name: string; content: string }[] = []
    const get = vi.fn(async (path: string) => {
      if (path.startsWith('/api/activity/')) return { comments: said.map((c, i) => comment(`C${i}`, [], { content: c.content })), versions: [], follow: 'Following', people: {} }
      if (path.endsWith(':capabilities')) return { comment: true }
      if (path.includes('/people?')) return { people: [{ row_id: 'psn_b', label: 'Ravi Nair' }] }
      return { enable_discussion: true, columns: [] }
    })
    const post = vi.fn(async (_: string, body: { row: { ref_name: string; content: string } }) => {
      if (refuse-- > 0) throw new PlatformRefusal('Not now', 403)
      said.push(body.row)
      return {}
    })
    const start = vi.fn(async () => 'made-1')
    const show = (may = true) => render(<PlatformProvider calls={{ get, post } as unknown as PlatformCalls}><Comments table="Order" row={null} start={may ? start : undefined} /></PlatformProvider>)
    return { get, post, start, show }
  }
  const send = async (words: string) => { await userEvent.type(await commentBox(), words); await userEvent.click(screen.getByTestId('comment-submit')) }

  test('reading it makes nothing and asks nothing; the first comment makes it, and is then shown', async () => {
    const { get, post, start, show } = unmade()
    show()
    expect(await screen.findByText('Nothing of this kind here yet.')).toBeInTheDocument()
    expect(get).not.toHaveBeenCalled()
    expect(start).not.toHaveBeenCalled()
    await send('Stock is late')
    expect(await screen.findByTestId('activity-comment')).toHaveTextContent('Stock is late')
    expect(start).toHaveBeenCalledTimes(1)
    expect(post).toHaveBeenCalledWith('/api/save_row', { table: 'Comment', row: expect.objectContaining({ ref_table: 'Order', ref_name: 'made-1' }) })
  })

  test('words that were refused stay, and the next try uses the record already made', async () => {
    const { post, start, show } = unmade({ refuse: 1 })
    show()
    await send('Stock is late')
    expect(await screen.findByText('Not now')).toBeInTheDocument()
    expect(nothingWritten()).toBe(false)
    await userEvent.click(screen.getByTestId('comment-submit'))
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2))
    expect(start).toHaveBeenCalledTimes(1)
  })

  test('where nothing may be started there is no box to write in', async () => {
    unmade().show(false)
    expect(await screen.findByText('Nothing of this kind here yet.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Comment' })).toBeNull()
  })
})
