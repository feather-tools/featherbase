// #1654: the kit's Comments on a page, with the page's calls answered here.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Comments, PlatformProvider, type PlatformCalls } from '@featherbase/ui-kit'

const DEV = 'psn_dev'
function page() {
  let versions: unknown[] = []
  const get = vi.fn(async (path: string) => {
    if (path.startsWith('/api/activity/')) return { created: { created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T09:00:00Z' }, comments: [], versions, follow: 'Muted',
      people: { [DEV]: { can_open: false }, psn_a: { can_open: false, name: 'Someone' }, psn_b: { can_open: true, name: 'Ravi Nair' } } }
    if (path.endsWith(':capabilities')) return { comment: true }
    return { enable_discussion: true, columns: [{ column_name: 'with', label: 'With', column_type: 'Data' }] }
  })
  const calls = { get } as unknown as PlatformCalls
  const at = (row: string, changedAt: string) => <PlatformProvider calls={calls}><Comments table="Order" row={row} changedAt={changedAt} /></PlatformProvider>
  return { at, edit: () => { versions = [{ created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T10:00:00Z', data: { changed: [['with', 'psn_a', 'psn_b']] } }] } }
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

const comment = (row_id: string, may: string[], more: object = {}) => ({ row_id, content: 'It jams.', created_by: DEV, author_name: 'Dev Pillai', created_at: '2026-12-22T09:00:00Z', updated_at: '2026-12-22T09:00:00Z',
  kind: 'Comment', reply_to: null, reply_as: null, only_me: false, question: null, may, ...more })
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
  await screen.findByTestId('comment-input')
  return { leave: unmount, post }
}
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }))
const kinds = () => within(screen.getByRole('group', { name: 'Kind' }))

// #1777: words not sent yet, kept in the tab for the record and for whose sign-in reads it.
describe('words not sent yet', () => {
  beforeEach(() => sessionStorage.clear())
  afterEach(() => sessionStorage.clear())

  test('a note comes back as the note it was, still seen only by its writer', async () => {
    const { leave } = await shown()
    await userEvent.click(kinds().getByRole('button', { name: 'Note' }))
    await userEvent.type(screen.getByTestId('comment-input'), 'Ask for the yearly price')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Seen by' }), 'Seen by: Only me')
    leave()
    const { post } = await shown()
    expect(kinds().getByRole('button', { name: 'Note' })).toHaveAttribute('aria-pressed', 'true')
    await press('Keep Note')
    expect(post).toHaveBeenCalledWith('/api/save_row', { table: 'Comment', row: expect.objectContaining({ content: 'Ask for the yearly price', kind: 'Note', only_me: true }) })
  })

  test('words cleared from the box, and a reply cancelled, are not there again', async () => {
    const { leave } = await shown([comment('C', ['reply'])])
    await userEvent.type(screen.getByTestId('comment-input'), 'Hm')
    await userEvent.clear(screen.getByTestId('comment-input'))
    await press('Reply')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Reply' }), 'Since when?')
    await press('Cancel')
    leave()
    expect(sessionStorage).toHaveLength(0)
    await shown([comment('C', ['reply'])])
    expect(screen.getByTestId('comment-input')).toHaveValue('')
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
    await press('Pass On')
    await userEvent.type(screen.getByRole('combobox', { name: 'Who Knows The Answer?' }), 'Ravi')
    await userEvent.click(await screen.findByRole('option', { name: 'Ravi Nair' }))
    leave()
    const { post } = await shown([asked(['pass_on'])])
    expect(screen.getByRole('combobox', { name: 'Who Knows The Answer?' })).toHaveValue('Ravi Nair')
    await press('Pass On')
    expect(post).toHaveBeenCalledWith('/api/questions/Q/pass_on', { to: 'psn_b', words: '' })
  })

  test('a form the person may no longer use is not opened again', async () => {
    const { leave } = await shown([asked(['answer'])])
    await press('Answer')
    await userEvent.type(screen.getByRole('textbox', { name: 'Your Answer' }), 'Yes')
    leave()
    await shown([asked([])])
    expect(screen.queryByRole('textbox', { name: 'Your Answer' })).toBeNull()
  })

  test('words refused after the person left are kept, and words that went through are not', async () => {
    let settle!: (went: boolean) => void
    const post = vi.fn(() => new Promise((resolve, reject) => { settle = (went) => (went ? resolve({}) : reject(Object.assign(new Error('No.'), { status: 403 }))) }))
    for (const [went, left] of [[false, 'Hello'], [true, '']] as const) {
      const { leave } = await shown([], { post })
      if (!went) await userEvent.type(screen.getByTestId('comment-input'), 'Hello')
      await userEvent.click(screen.getByTestId('comment-submit'))
      leave()
      settle(went)
      await new Promise((done) => setTimeout(done, 20))
      const back = await shown()
      expect(screen.getByTestId('comment-input')).toHaveValue(left)
      back.leave()
    }
  })

  test('another reader of the same record finds nothing, and a tab that keeps nothing still works', async () => {
    const { leave } = await shown()
    await userEvent.type(screen.getByTestId('comment-input'), 'For me')
    leave()
    const other = await shown([], { viewer: 'two' })
    expect(screen.getByTestId('comment-input')).toHaveValue('')
    other.leave()
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked') })
    try {
      await shown()
      await userEvent.type(screen.getByTestId('comment-input'), 'Still works')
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
    await userEvent.type(screen.getByTestId('comment-input'), 'One{Enter}two')
    expect(post).not.toHaveBeenCalled()
    await userEvent.type(screen.getByTestId('comment-input'), '{Meta>}{Enter}{/Meta}')
    expect(post).toHaveBeenCalledExactlyOnceWith('/api/save_row', { table: 'Comment', row: expect.objectContaining({ content: 'One\ntwo' }) })
  })

  test('an empty box sends nothing', async () => {
    const { post } = await shown()
    await userEvent.type(screen.getByTestId('comment-input'), SEND)
    expect(post).not.toHaveBeenCalled()
  })

  test.each([
    ['Reply', null, 'Your Reply'], ['Answer', null, 'Your Answer'], ['Ask Again', null, 'What Is Still Missing?'], ['Save', 'Edit', 'Your Question'],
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
    await press('Pass On')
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
    await press('Pass On')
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
    expect(within(screen.getByRole('region', { name: 'Write' })).getByText('Ctrl+Enter to send')).toBeVisible()
    await press('Reply')
    expect(screen.getAllByText('Ctrl+Enter to send')).toHaveLength(2)
  })
})
