// A row's tags, the UI kit's part on its own (#380, #1653, #1656): what the screen decides, grouped by what the person is
// doing. An ordinary day with it is tours/tags.tour.ts; who may tag, what is one tag, what is offered and what is refused
// are the server's (its tags.test.ts and scenarios/assignments-tags-and-rules.test.ts).
// Against the in-process server, except the last group: a server that must be slow, or fail, at one exact moment.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { TestClient } from 'feather-testing-postgres'
import { afterEach, describe, vi } from 'vitest'
import { tagKey } from 'shared'
import { PlatformProvider, PlatformRefusal, Tags, chipHue, pageCalls, rowCapabilitiesPath, signPageCallsAs, type PlatformCalls } from '@featherbase/ui-kit'
import { byTestId, expect, onScreen, test, type Session } from './pg-test'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
})

// ---- the words of this page ----
const BOX = 'Find or add a tag'
const add = (s: Session, tag: string) => s.fillIn(BOX, tag).pressKey('Enter')
/** These tags and no others, then "+ Tag" where one may be added. */
const hasTags = (s: Session, ...tags: string[]) => s.within(byTestId('tag-list'), (line) => line.assertExactText([...tags, 'Tag'].join('')))
/** The open list, from its first line to its last, each tag with its number. */
const offers = (s: Session, ...lines: string[]) => s.within('[role="listbox"]', (list) => list.assertExactText(lines.join('')))
const isTicked = (s: Session, line: string) => s.within('[role="option"][aria-selected="true"]', (option) => option.assertExactText(line))
/** What the page says was just taken off, each with its Undo; nothing when it names none. */
const saysRemoved = (s: Session, ...tags: string[]) => s.within(byTestId('tags-removed'), (said) => said.assertExactText(tags.map((tag) => `Removed “${tag}”Undo`).join('')))
const isClosed = (s: Session) => s.until('the list is closed', () => !screen.queryByRole('dialog'))
const onAdd = (s: Session) => s.until('the keyboard is on "+ Tag"', () => document.activeElement === screen.queryByTestId('tag-add'))

/** Customers, each with its tags. C-1 is the one on the page. */
async function customers(admin: TestClient, rows: Record<string, string[]>) {
  await admin.post('/api/table_def', { name: 'Customer', id_pattern: 'prompt', columns: [{ column_name: 'title', column_type: 'Data' }] })
  for (const [row_id, tags] of Object.entries(rows)) {
    await admin.post('/api/save_row', { table: 'Customer', row: { row_id, title: row_id } })
    for (const tag of tags) await admin.post('/api/tags', { table: 'Customer', row_id, tag })
  }
}

/** Customer C-1's tags as this person sees them. `answered`: what the server has answered so far. */
function open(as: TestClient, row = 'C-1') {
  cleanup()
  localStorage.setItem('fc_token', as.token!)
  signPageCallsAs({})
  signPageCallsAs({ storedSignIn: true })
  const answered: string[] = []
  // The page's own calls, in an object of their own so that nothing read before is remembered.
  const calls: PlatformCalls = { ...pageCalls, get: async <T,>(path: string, ...rest: unknown[]) => {
    try { return await (pageCalls.get as (path: string, ...rest: unknown[]) => Promise<T>)(path, ...rest) } finally { answered.push(path) }
  } }
  const page = (at: string) => <PlatformProvider calls={calls}><Tags table="Customer" row={at} /></PlatformProvider>
  const { rerender } = render(page(row))
  return { session: onScreen(), answered, show: (next: string) => rerender(page(next)) }
}

/** Someone who may open C-1 only because it is shared with them, until `withdraw`. */
async function sharedWith(admin: TestClient, createUser: (opts: { roles: string[] }) => Promise<TestClient>) {
  const guest = await createUser({ roles: [] })
  const { row_id } = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Share', row: { share_table: 'Customer', share_name: 'C-1', person: guest.user, read: true } })
  return { guest, withdraw: () => admin.delete(`/api/table/Share/${row_id}`) }
}

describe('Seeing the tags', () => {
  test('where a row takes no tags, those it has are shown with no way to change them, and a row with none shows nothing', async ({ admin }) => {
    await customers(admin, { 'C-1': ['urgent'], 'C-2': [] })
    await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: 'Customer', property: 'enable_tags', value: 'false' } })
    for (const [row, line] of [['C-1', 'urgent'], ['C-2', null]] as const) {
      const { session, answered } = open(admin, row)
      await session.until('the server has said what may be done', () => answered.includes(rowCapabilitiesPath('Customer', row)) && answered.length === 2)
      if (line) await session.within(byTestId('tag-list'), (tags) => tags.assertExactText(line))
      else expect(screen.queryByTestId('tags-panel')).not.toBeInTheDocument()
      expect(screen.queryByRole('button')).not.toBeInTheDocument()
    }
  })

  test('tags go once the person may no longer read them, and the page says so', async ({ admin, createUser }) => {
    await customers(admin, { 'C-1': ['urgent'] })
    const { guest, withdraw } = await sharedWith(admin, createUser)
    const { session } = open(guest)
    await hasTags(session, 'urgent')
    await withdraw()
    act(() => { window.dispatchEvent(new Event('focus')) })
    await session.assertText('Tags could not be read.').refuteText('urgent')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  test('a tag has its own colour, on the row and in the list', async ({ admin }) => {
    await customers(admin, { 'C-1': ['Email'] })
    const chip = `[data-chip="${chipHue('Email')}"]`
    await open(admin).session.clickButton('Tag')
      .within(`${byTestId('tag-list')} ${chip}`, (tag) => tag.assertText('Email'))
      .within(`[role="listbox"] ${chip}`, (tag) => tag.assertText('Email'))
  })

  test('"+ Tag", each × and Undo are in a part of the page that changes something, which View as stops', async ({ admin }) => {
    await customers(admin, { 'C-1': ['urgent'] })
    await open(admin).session.within('[data-writes]', (part) => part.within(byTestId('tag-list'), (line) => line.assertExactText('urgentTag'))
      .clickButton('Remove urgent').assertExactText('TagRemoved “urgent”Undo'))
  })
})

describe('Adding one by typing', () => {
  test('a tag spelled another way is the one already in use, and a new word is offered as new', async ({ admin }) => {
    await customers(admin, { 'C-1': [], 'C-2': ['Email', 'Hosting'], 'C-3': ['Email'] })
    const { session } = open(admin)
    await offers(session.clickButton('Tag').fillIn(BOX, 'e-mail'), 'Email2')
    await hasTags(session.pressKey('Enter'), 'Email')
    // The list stays open for the next one.
    await offers(session.fillIn(BOX, 'Notices'), 'Add “Notices” as a new tag')
    await hasTags(session.pressKey('Enter'), 'Email', 'Notices')
  })

  test('entering a tag the row already has leaves it on, and counts it no more', async ({ admin }) => {
    await customers(admin, { 'C-1': ['Email'], 'C-2': ['Email'] })
    const { session } = open(admin)
    await offers(session.clickButton('Tag'), 'Email2')
    // Changes are made in order, so once the new one shows, whatever "email" did is done.
    await hasTags(add(add(session, 'email'), 'new'), 'Email', 'new')
    await offers(session, 'Email2', 'new1')
  })

  test('Enter takes the word typed, never a longer tag that has it inside', async ({ admin }) => {
    await customers(admin, { 'C-1': [], 'C-2': ['north gate', 'Hosting'] })
    const { session } = open(admin)
    await offers(session.clickButton('Tag'), 'Hosting1', 'north gate1')
    await hasTags(add(session, 'gate'), 'gate')
    await hasTags(add(session, 'Host'), 'gate', 'Host')
    // The longer one is an arrow away.
    await hasTags(session.fillIn(BOX, 'hosti').pressKey('ArrowDown').pressKey('Enter'), 'gate', 'Host', 'Hosting')
  })

  test('a refused tag says why in the open list, and is back in the box to correct', async ({ admin }) => {
    await customers(admin, { 'C-1': [] })
    const { session } = open(admin)
    await add(session.clickButton('Tag'), '..')
      .within('[role="dialog"]', (list) => list.assertText('A tag cannot be'))
      .assertValue(BOX, '..')
    // Said once, and still there when the list is closed.
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    await isClosed(session.pressKey('Escape')).assertText('A tag cannot be')
  })
})

describe('Picking from those in use', () => {
  test('each tag shows its number, and one that is picked is ticked and counted', async ({ admin }) => {
    await customers(admin, { 'C-1': [], 'C-2': ['Email', 'Hosting'], 'C-3': ['Email'] })
    const { session } = open(admin)
    await offers(session.clickButton('Tag'), 'Email2', 'Hosting1')
    await hasTags(session.within('[role="listbox"]', (list) => list.click('Email')), 'Email')
    await isTicked(session, 'Email3')
  })

  test('when to use a tag is said under it in the list, and never on the row', async ({ admin }) => {
    await customers(admin, { 'C-1': ['Email'], 'C-2': ['Email'] })
    const { data: [email] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?filters=${encodeURIComponent('[["tag","=","Email"]]')}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)
    await admin.post('/api/save_row', { table: 'Tag', row: { ...email!, note: 'They wrote to us' } })
    const { session } = open(admin)
    await offers(session.clickButton('Tag'), 'EmailThey wrote to us2')
    await hasTags(session, 'Email')
  })

  test('a tag renamed since the list was read is picked under its new word', async ({ admin }) => {
    await customers(admin, { 'C-1': [], 'C-2': ['urgent'] })
    const { session } = open(admin)
    await offers(session.clickButton('Tag'), 'urgent1')
    const { data: [urgent] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?filters=${encodeURIComponent('[["tag","=","urgent"]]')}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)
    await admin.post('/api/save_row', { table: 'Tag', row: { ...urgent!, tag: 'very urgent' } })
    await hasTags(session.within('[role="listbox"]', (list) => list.click('urgent')), 'very urgent')
  })

  test('the word a tag had before finds it, never as a new one, and counts it once', async ({ admin }) => {
    await customers(admin, { 'C-1': [], 'C-2': ['Urgent'] })
    const { data: [urgent] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?filters=${encodeURIComponent('[["tag","=","Urgent"]]')}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)
    await admin.post('/api/save_row', { table: 'Tag', row: { ...urgent!, tag: 'today' } })
    const { session } = open(admin)
    await offers(session.clickButton('Tag').fillIn(BOX, 'urgent'), 'today1')
    await hasTags(session.pressKey('Enter'), 'today')
    await hasTags(add(add(session, 'urgent'), 'vip'), 'today', 'vip')
    await offers(session, 'today2', 'vip1')
  })

  test('Enter picks what the arrows chose, and in an empty box picks nothing', async ({ admin }) => {
    await customers(admin, { 'C-1': [], 'C-2': ['Email', 'Hosting'] })
    const { session } = open(admin)
    await offers(session.clickButton('Tag'), 'Email1', 'Hosting1')
    await hasTags(session.pressKey('Enter'))
    await hasTags(session.pressKey('ArrowDown').pressKey('ArrowDown').pressKey('Enter'), 'Hosting')
  })

  test('Escape closes the list and goes back to "+ Tag", and so does pressing "+ Tag" again', async ({ admin }) => {
    await customers(admin, { 'C-1': [] })
    const { session } = open(admin)
    await onAdd(isClosed(session.clickButton('Tag').assertValue(BOX, '').pressKey('Escape')))
    await isClosed(session.clickButton('Tag').assertValue(BOX, '').clickButton('Tag'))
  })
})

describe('Removing one', () => {
  test('× takes the tag off at once, without a question, and the keyboard goes on from "+ Tag"', async ({ admin }) => {
    await customers(admin, { 'C-1': ['urgent', 'vip'] })
    const asked = vi.spyOn(window, 'confirm')
    await onAdd(hasTags(open(admin).session.clickButton('Remove urgent'), 'vip'))
    expect(asked).not.toHaveBeenCalled()
  })

  test('a refused × says why, and the tag stays', async ({ admin, createUser }) => {
    await customers(admin, { 'C-1': ['urgent'] })
    const { guest, withdraw } = await sharedWith(admin, createUser)
    const { session } = open(guest)
    await hasTags(session, 'urgent')
    await withdraw()
    await session.clickButton('Remove urgent').within(byTestId('tag-error'), (why) => why.assertText('permission'))
    await hasTags(session, 'urgent')
  })

  test('unticking a tag in the list takes it off', async ({ admin }) => {
    await customers(admin, { 'C-1': ['Email'], 'C-2': ['Email'] })
    const { session } = open(admin)
    await isTicked(session.clickButton('Tag'), 'Email2')
    await hasTags(session.within('[role="listbox"]', (list) => list.click('Email')))
  })

  test('Backspace takes the last tag off, but a held one stops when the box is empty', async ({ admin }) => {
    await customers(admin, { 'C-1': ['Email', 'Hosting'] })
    const { session } = open(admin)
    session.clickButton('Tag').fillIn(BOX, 'x')
      .step('Backspace is held down: a key held has no word of its own', ({ user }) => user.keyboard('{Backspace>3/}'))
    // Changes are made in order, so once the new one shows, whatever Backspace took off is gone.
    await hasTags(add(session, 'new'), 'Email', 'Hosting', 'new')
    await hasTags(add(session.pressKey('Backspace'), 'other'), 'Email', 'Hosting', 'other')
  })
})

describe('Putting back one just taken off', () => {
  test('each tag taken off, by × or by Backspace, has its own Undo, which goes once the tag is back', async ({ admin }) => {
    await customers(admin, { 'C-1': ['Email', 'urgent', 'vip'] })
    const { session } = open(admin)
    await saysRemoved(hasTags(session.clickButton('Remove urgent'), 'Email', 'vip'), 'urgent')
    await saysRemoved(hasTags(session.clickButton('Tag').pressKey('Backspace').pressKey('Escape'), 'Email'), 'urgent', 'vip')
    await onAdd(saysRemoved(hasTags(session.clickButton('Undo removing urgent'), 'Email', 'urgent'), 'vip'))
    // Typed again rather than undone: nothing is left to undo.
    await saysRemoved(hasTags(add(session.clickButton('Tag'), 'VIP'), 'Email', 'urgent', 'vip'))
  })

  test('a tag undone, and later taken off by someone else, is not offered as theirs to undo', async ({ admin }) => {
    await customers(admin, { 'C-1': ['urgent'] })
    const { session } = open(admin)
    await hasTags(session.clickButton('Remove urgent').clickButton('Undo removing urgent'), 'urgent')
    await admin.delete('/api/tags/Customer/C-1/urgent')
    act(() => { window.dispatchEvent(new Event('focus')) })
    await saysRemoved(hasTags(session))
  })

  test('a tag renamed since it was taken off is put back under its new word, though its old one is another tag\'s now', async ({ admin }) => {
    await customers(admin, { 'C-1': ['urgent'], 'C-2': ['urgent', 'soon'] })
    const { session } = open(admin)
    await saysRemoved(session.clickButton('Remove urgent'), 'urgent')
    for (const [from, to] of [['urgent', 'today'], ['soon', 'urgent']]) {
      const { data: [row] } = await admin.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/Tag?filters=${encodeURIComponent(JSON.stringify([['tag', '=', from]]))}&fields=${encodeURIComponent('["row_id","updated_at"]')}`)
      await admin.post('/api/save_row', { table: 'Tag', row: { ...row!, tag: to } })
    }
    await saysRemoved(hasTags(session.clickButton('Undo removing urgent'), 'today'))
  })

  test('a refused Undo says why, and the tag is not shown as back', async ({ admin, createUser }) => {
    await customers(admin, { 'C-1': ['urgent', 'vip'] })
    const { guest, withdraw } = await sharedWith(admin, createUser)
    const { session } = open(guest)
    await saysRemoved(session.clickButton('Remove urgent'), 'urgent')
    await withdraw()
    await session.clickButton('Undo removing urgent').within(byTestId('tag-error'), (why) => why.assertText('permission'))
    await saysRemoved(hasTags(session, 'vip'), 'urgent')
  })

  test('what was taken off one record is not offered on the next one shown in its place', async ({ admin }) => {
    await customers(admin, { 'C-1': ['urgent'], 'C-2': ['vip'] })
    const { session, show } = open(admin)
    await saysRemoved(session.clickButton('Remove urgent'), 'urgent')
    show('C-2')
    await saysRemoved(hasTags(session, 'vip'))
  })
})

// why pretend server: each of these is about an answer that is late, or never comes, at one exact moment.
describe('When the server is slow, or fails', () => {
  /** A Customer whose Table uses Email. `list` and `saving` decide when, and whether, the server answers. */
  async function pretend({ list = async () => {}, saving = async () => {} }: { list?: () => Promise<void>; saving?: () => Promise<void> } = {}) {
    let mine: string[] = []
    const asked: string[] = []
    const calls = {
      get: async (path: string) => {
        asked.push(path)
        if (path === rowCapabilitiesPath('Customer', 'C-1')) return { tag: true }
        if (path !== '/api/tags/Customer') return { tags: mine }
        await list()
        return { tags: [{ tag: 'Email', count: 2 }] }
      },
      post: async (_: string, { tag: typed }: { tag: string }) => {
        await saving()
        const tag = tagKey(typed) === tagKey('Email') ? 'Email' : typed
        mine = [...mine, tag]
        return { tag }
      },
    } as unknown as PlatformCalls
    const page = <PlatformProvider calls={calls}><Tags table="Customer" row="C-1" /></PlatformProvider>
    let { unmount } = render(page)
    const session = onScreen()
    await hasTags(session)
    return { session, lists: () => asked.filter((path) => path === '/api/tags/Customer').length, again: () => { unmount(); ({ unmount } = render(page)) } }
  }
  const never = () => new Promise<void>(() => {})

  test('the tags in use are asked for once, only when "+ Tag" is pressed, and again after a minute', async () => {
    let answer!: () => void
    const answered = new Promise<void>((done) => { answer = done })
    const { session, lists, again } = await pretend({ list: () => answered })
    expect(lists()).toBe(0)
    await session.step('she presses "+ Tag" 20 times', async ({ user }) => { for (let i = 0; i < 20; i++) await user.click(screen.getByTestId('tag-add')) })
    answer()
    again()
    await offers(session.clickButton('Tag'), 'Email2')
    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(lists()).toBe(1)
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
    await session.pressKey('Escape').clickButton('Tag').until('the list is asked for again', () => lists() === 2)
  })

  test('tags entered one after another are each added, before the list has come and after it is closed', async () => {
    let list!: () => void
    const held: (() => void)[] = []
    const { session } = await pretend({ list: () => new Promise((done) => { list = done }), saving: () => new Promise((done) => { held.push(done) }) })
    // The second Enter, on nothing, adds nothing.
    await add(add(session.clickButton('Tag'), 'uno'), 'e-mail').pressKey('Enter')
    list()
    await add(offers(session, 'Email2'), 'tres').assertValue(BOX, '').pressKey('Escape')
    for (const n of [1, 2, 3]) {
      await waitFor(() => expect(held).toHaveLength(n))
      held[n - 1]!()
    }
    await hasTags(session, 'uno', 'Email', 'tres')
  })

  test('a tag can be typed while the list has not come, and when it cannot be read', async () => {
    for (const list of [never, async () => { throw new PlatformRefusal('Not now', 503) }]) {
      const { session } = await pretend({ list })
      await hasTags(add(session.clickButton('Tag'), 'urgent'), 'urgent')
      cleanup()
    }
  })

  test('a refusal that comes late leaves the next word being typed alone, and is gone once that one is added', async () => {
    let refuse!: () => void
    const answers = [new Promise<void>((_, no) => { refuse = () => no(new PlatformRefusal('Too long', 417)) }), Promise.resolve()]
    const { session } = await pretend({ saving: () => answers.shift()! })
    await add(session.clickButton('Tag'), 'abc').fillIn(BOX, 'next')
    refuse()
    await session.assertText('Too long').assertValue(BOX, 'next')
    await hasTags(session.pressKey('Enter'), 'next').refuteText('Too long')
  })
})
