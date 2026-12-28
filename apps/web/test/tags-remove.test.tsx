// A row's tags, the UI kit's component on its own (#380, #1653). What may be changed is the server's to say, and a
// refusal is shown.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { tagKey } from 'shared'
import { chipsOn, openTags, showsTags } from './tag-line'
import { PlatformProvider, PlatformRefusal, Tags, chipHue, rowCapabilitiesPath, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function renderTags({ mayTag = true, tags = ['urgent', 'vip'], removing = async () => ({}) }: { mayTag?: boolean; tags?: string[]; removing?: () => Promise<unknown> } = {}) {
  const del = vi.fn(removing)
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => (path === rowCapabilitiesPath('Customer', 'C-1') ? { tag: mayTag } : { tags }) as T,
    post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
    delete: del as PlatformCalls['delete'], upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  render(<PlatformProvider calls={calls}><Tags table="Customer" row="C-1" /></PlatformProvider>)
  return del
}

test('× takes the tag off at once, without a question, and the keyboard goes on from "+ Tag"', async () => {
  const asked = vi.spyOn(window, 'confirm')
  const del = renderTags()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove urgent' }))
  expect(del).toHaveBeenCalledWith('/api/tags/Customer/C-1/urgent')
  expect(asked).not.toHaveBeenCalled()
  expect(screen.getByTestId('tag-add')).toHaveFocus()
})

test("a refused remove says why, in the platform's words", async () => {
  renderTags({ removing: async () => { throw new PlatformRefusal('View as is read-only', 403, 'PermissionError') } })
  await userEvent.click(await screen.findByRole('button', { name: 'Remove urgent' }))
  expect(await screen.findByTestId('tag-error')).toHaveTextContent('View as is read-only')
})

test('someone the server says may not tag the row sees the tags and no way to change them', async () => {
  renderTags({ mayTag: false })
  await waitFor(() => expect(screen.getAllByTestId('tag-chip')).toHaveLength(2))
  expect(screen.queryByRole('button', { name: 'Remove urgent' })).not.toBeInTheDocument()
  expect(screen.queryByTestId('tag-add')).not.toBeInTheDocument()
})

test('a row with no tags shows nothing to someone who may not tag it (#1656)', async () => {
  renderTags({ mayTag: false, tags: [] })
  await act(async () => { await new Promise((done) => setTimeout(done, 20)) })
  expect(screen.queryByTestId('tags-panel')).not.toBeInTheDocument()
})

test('tags already shown go once the person may no longer read them (#1656)', async () => {
  let open = true
  const calls = { get: async (path: string) => {
    if (!open) throw new PlatformRefusal('Not permitted', 403, 'PermissionError')
    return path === rowCapabilitiesPath('Customer', 'C-1') ? { tag: true } : { tags: ['urgent'] }
  } } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><Tags table="Customer" row="C-1" /></PlatformProvider>)
  await screen.findByTestId('tag-add')
  open = false
  act(() => { window.dispatchEvent(new Event('focus')) })
  expect(await screen.findByRole('alert')).toHaveTextContent('Tags could not be read.')
  expect(screen.queryByTestId('tag-chip')).not.toBeInTheDocument()
  expect(screen.queryByTestId('tag-add')).not.toBeInTheDocument()
})

test("tags the person may not read are said to be unreadable, and nothing is offered", async () => {
  const refuse = async () => { throw new PlatformRefusal('Not permitted', 403, 'PermissionError') }
  const calls = { get: refuse, post: refuse, patch: refuse, put: refuse, delete: refuse, upload: refuse, download: refuse } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><Tags table="Customer" row="C-1" /></PlatformProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('Tags could not be read.')
  expect(screen.queryByTestId('tag-chip')).not.toBeInTheDocument()
  expect(screen.queryByTestId('tag-add')).not.toBeInTheDocument()
})

test('the add box and each remove sit in a part of the page that changes something, which View as guards', async () => {
  renderTags()
  const remove = await screen.findByRole('button', { name: 'Remove urgent' })
  expect(remove.closest('[data-writes]')).not.toBeNull()
  expect(screen.getByTestId('tag-add').closest('[data-writes]')).not.toBeNull()
})

// ---- "+ Tag": the tags already in use on the Table, to pick from (#1656, design D) ----

/** A Customer the person may tag, on a page whose Table already uses `used`. `lists`: how often the list was asked for. */
async function tagging({ saving, tags = [], used = [['Needs a decision', 5], ['Email', 2], ['Hosting', 1]], unusable = false, until }: { tags?: string[]; used?: [string, number][]; unusable?: boolean; until?: Promise<void>; saving?: () => Promise<void> } = {}) {
  let mine = [...tags]
  const asked: string[] = []
  const calls = {
    get: async (path: string) => {
      asked.push(path)
      if (path === rowCapabilitiesPath('Customer', 'C-1')) return { tag: true }
      if (path !== '/api/tags/Customer') return { tags: mine }
      await until
      if (unusable) throw new PlatformRefusal('Not now', 503)
      return { tags: used.map(([tag, count]) => ({ tag, count })) }
    },
    // The server keeps the spelling in use, and one of each tag.
    post: async (_: string, { tag: typed }: { tag: string }) => {
      await saving?.()
      const tag = [...mine, ...used.map(([t]) => t)].find((t) => tagKey(t) === tagKey(typed)) ?? typed
      if (!mine.includes(tag)) mine = [...mine, tag]
      return { tag }
    },
    delete: async (path: string) => { mine = mine.filter((t) => tagKey(t) !== tagKey(decodeURIComponent(path.split('/').pop()!))); return {} },
  } as unknown as PlatformCalls
  const page = <PlatformProvider calls={calls}><Tags table="Customer" row="C-1" /></PlatformProvider>
  const { unmount } = render(page)
  await screen.findByTestId('tag-add')
  const panel = () => screen.getByTestId('tags-panel')
  return { panel, lists: () => asked.filter((path) => path === '/api/tags/Customer').length, again: async () => { unmount(); render(page); await screen.findByTestId('tag-add') } }
}
const offered = () => screen.queryAllByRole('option').map((o) => o.textContent)
const press = () => userEvent.click(screen.getByTestId('tag-add'))

test('the tags in use are asked for only when "+ Tag" is pressed, and pressing it 20 times asks once', async () => {
  const { lists, again } = await tagging()
  expect(lists()).toBe(0)
  for (let i = 0; i < 20; i++) await press()
  await again()
  await press()
  expect(await screen.findByRole('option', { name: /Email/ })).toBeInTheDocument()
  window.dispatchEvent(new Event('focus'))
  expect(lists()).toBe(1)
})

test('pressing "+ Tag" again closes the list', async () => {
  await tagging()
  await press()
  expect(await screen.findByRole('option', { name: /Email/ })).toBeInTheDocument()
  await press()
  expect(screen.queryByTestId('tag-input')).not.toBeInTheDocument()
})

test('closing the list before its answer has come does not ask for it a second time', async () => {
  let answer!: () => void
  const { lists } = await tagging({ until: new Promise<void>((done) => { answer = done }) })
  await press()
  await press()
  answer()
  await new Promise((done) => setTimeout(done, 20))
  await press()
  expect(await screen.findByRole('option', { name: /Email/ })).toBeInTheDocument()
  expect(lists()).toBe(1)
})

test('after a minute the tags in use are asked for again', async () => {
  const { panel, lists } = await tagging()
  await openTags(panel())
  await screen.findByRole('option', { name: /Email/ })
  await userEvent.keyboard('{Escape}')
  const now = Date.now()
  vi.spyOn(Date, 'now').mockReturnValue(now + 61_000)
  await press()
  await waitFor(() => expect(lists()).toBe(2))
})

test('the most used come first with their numbers, and what is picked is counted without asking again', async () => {
  const { panel, lists } = await tagging()
  await openTags(panel())
  await waitFor(() => expect(offered()).toEqual(['Needs a decision5', 'Email2', 'Hosting1']))
  await userEvent.click(screen.getByRole('option', { name: /Email/ }))
  await showsTags(panel(), 'Email')
  await waitFor(() => expect(screen.getByRole('option', { name: /Email/ })).toHaveTextContent('Email3'))
  expect(screen.getByRole('option', { name: /Email/ })).toHaveAttribute('aria-selected', 'true')
  expect(lists()).toBe(1)
})

test('a tag spelled another way is the one already in use, and a new word is offered as new', async () => {
  const { panel } = await tagging()
  await userEvent.type(await openTags(panel()), 'e-mail')
  await waitFor(() => expect(offered()).toEqual(['Email2']))
  await userEvent.keyboard('{Enter}')
  await showsTags(panel(), 'Email')
  // the list stays open for the next one
  await userEvent.type(screen.getByTestId('tag-input'), 'Notices')
  expect(offered()).toEqual(['Add “Notices” as a new tag'])
  await userEvent.keyboard('{Enter}')
  await showsTags(panel(), 'Email', 'Notices')
})

test('Enter need not wait for the list: the tag comes in the spelling in use', async () => {
  const { panel } = await tagging({ until: new Promise<void>(() => {}) })
  await userEvent.type(await openTags(panel()), 'e-mail{Enter}')
  await showsTags(panel(), 'Email')
})

test('a tag on the record in another spelling than most is ticked, and unticking it takes it off', async () => {
  const { panel } = await tagging({ tags: ['e-mail'] })
  await openTags(panel())
  const email = await screen.findByRole('option', { name: /mail/i })
  expect(email).toHaveAttribute('aria-selected', 'true')
  await userEvent.click(email)
  await showsTags(panel())
})

test('tags typed one after another are each added, however slow the answers', async () => {
  let list!: () => void
  const held: (() => void)[] = []
  const { panel } = await tagging({ until: new Promise<void>((done) => { list = done }), saving: () => new Promise<void>((done) => { held.push(done) }) })
  // The first two before the list has come; the second Enter on nothing adds nothing.
  await userEvent.type(await openTags(panel()), 'uno{Enter}e-mail{Enter}{Enter}')
  list()
  await screen.findByRole('option', { name: /Hosting/ })
  await userEvent.type(screen.getByTestId('tag-input'), 'tres{Enter}')
  expect(screen.getByTestId('tag-input')).toHaveValue('')
  for (const n of [1, 2, 3]) {
    await waitFor(() => expect(held).toHaveLength(n))
    held[n - 1]!()
  }
  await showsTags(panel(), 'uno', 'Email', 'tres')
})

test('a tag entered just before the list is closed is still added', async () => {
  const { panel } = await tagging({ until: new Promise<void>(() => {}) })
  await userEvent.type(await openTags(panel()), 'urgent{Enter}{Escape}')
  await showsTags(panel(), 'urgent')
})

test('Enter takes the word typed, never a longer tag that has it inside', async () => {
  const { panel } = await tagging({ tags: ['Follow up'], used: [['north gate', 4], ['Hosting', 2], ['Follow up', 1]] })
  await openTags(panel())
  await screen.findByRole('option', { name: /Hosting/ })
  await userEvent.type(screen.getByTestId('tag-input'), 'gate{Enter}')
  await showsTags(panel(), 'Follow up', 'gate')
  await userEvent.type(screen.getByTestId('tag-input'), 'Host{Enter}')
  await showsTags(panel(), 'Follow up', 'gate', 'Host')
  // The longer one is an arrow away.
  await userEvent.type(screen.getByTestId('tag-input'), 'hosti{ArrowDown}{Enter}')
  await showsTags(panel(), 'Follow up', 'gate', 'Host', 'Hosting')
})

test('a refused tag says why inside the open list, and is back in the box to correct', async () => {
  const { panel } = await tagging({ saving: () => Promise.reject(new PlatformRefusal('Too long', 417)) })
  await userEvent.type(await openTags(panel()), 'abc{Enter}')
  expect(await within(screen.getByRole('dialog')).findByTestId('tag-error')).toHaveTextContent('Too long')
  expect(screen.getByTestId('tag-input')).toHaveValue('abc')
  expect(screen.getAllByTestId('tag-error')).toHaveLength(1)
  await userEvent.keyboard('{Escape}')
  expect(screen.getByTestId('tag-error')).toHaveTextContent('Too long')
})

test('entering a tag the record already has leaves it on', async () => {
  const { panel } = await tagging({ tags: ['Email'] })
  await openTags(panel())
  await screen.findByRole('option', { name: /Email/ })
  await userEvent.type(screen.getByTestId('tag-input'), 'email{Enter}')
  await waitFor(() => expect(screen.getByTestId('tag-input')).toHaveValue(''))
  expect(chipsOn(panel())).toEqual(['Email'])
})

test('Escape closes the list and goes back to "+ Tag"', async () => {
  const { panel } = await tagging()
  await openTags(panel())
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByTestId('tag-input')).not.toBeInTheDocument()
  expect(screen.getByTestId('tag-add')).toHaveFocus()
})

test('Enter picks what the arrows chose, and in an empty box picks nothing', async () => {
  const { panel } = await tagging()
  await userEvent.type(await openTags(panel()), '{Enter}')
  expect(chipsOn(panel())).toEqual([])
  await waitFor(() => expect(offered()).toHaveLength(3))
  await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
  await showsTags(panel(), 'Email')
})

test('Backspace in the empty box takes the last tag off, and unticking one takes that one off', async () => {
  const { panel } = await tagging({ tags: ['Hosting', 'Email', 'Needs a decision'] })
  await userEvent.type(await openTags(panel()), 'x{Backspace}')
  expect(chipsOn(panel())).toHaveLength(3)
  await userEvent.keyboard('{Backspace}')
  await showsTags(panel(), 'Hosting', 'Email')
  await userEvent.click(await screen.findByRole('option', { name: /Hosting/ }))
  await showsTags(panel(), 'Email')
})

test('when the tags in use cannot be read, a tag can still be typed', async () => {
  const { panel } = await tagging({ unusable: true })
  await userEvent.type(await openTags(panel()), 'urgent{Enter}')
  await showsTags(panel(), 'urgent')
})

test('a tag has its own colour, the same wherever it is drawn', async () => {
  const { panel } = await tagging({ tags: ['Email'] })
  await openTags(panel())
  const drawn = [...(await waitFor(() => { const all = panel().querySelectorAll('[data-chip]'); expect(all.length).toBeGreaterThan(3); return all }))].filter((c) => c.textContent!.startsWith('Email'))
  expect(drawn).toHaveLength(2)
  for (const chip of drawn) expect(chip).toHaveAttribute('data-chip', chipHue('Email'))
})
