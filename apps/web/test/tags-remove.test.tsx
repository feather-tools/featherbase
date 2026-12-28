// A row's tags, the UI kit's component on its own (#380, #1653). Removing asks first: the remove control is a small
// glyph inside the chip, so a slip of the thumb must not silently delete a tag. What may be changed is the server's
// to say, and a refusal is shown.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlatformProvider, PlatformRefusal, Tags, rowCapabilitiesPath, type PlatformCalls } from '@featherbase/ui-kit'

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

test('declining the question keeps the tag', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(false)
  const del = renderTags()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove urgent' }))
  expect(window.confirm).toHaveBeenCalledWith('Remove the tag “urgent”?')
  expect(del).not.toHaveBeenCalled()
})

test('confirming removes it', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  const del = renderTags()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove urgent' }))
  expect(del).toHaveBeenCalledWith('/api/tags/Customer/C-1/urgent')
})

test("a refused remove says why, in the platform's words", async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  renderTags({ removing: async () => { throw new PlatformRefusal('View as is read-only', 403, 'PermissionError') } })
  await userEvent.click(await screen.findByRole('button', { name: 'Remove urgent' }))
  expect(await screen.findByTestId('tag-error')).toHaveTextContent('View as is read-only')
})

test('someone the server says may not tag the row sees the tags and no way to change them', async () => {
  renderTags({ mayTag: false })
  await waitFor(() => expect(screen.getAllByTestId('tag-chip')).toHaveLength(2))
  expect(screen.queryByRole('button', { name: 'Remove urgent' })).not.toBeInTheDocument()
  expect(screen.queryByTestId('tag-input')).not.toBeInTheDocument()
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
  await screen.findByTestId('tag-input')
  open = false
  act(() => { window.dispatchEvent(new Event('focus')) })
  expect(await screen.findByRole('alert')).toHaveTextContent('Tags could not be read.')
  expect(screen.queryByTestId('tag-chip')).not.toBeInTheDocument()
  expect(screen.queryByTestId('tag-input')).not.toBeInTheDocument()
})

test("tags the person may not read are said to be unreadable, and nothing is offered", async () => {
  const refuse = async () => { throw new PlatformRefusal('Not permitted', 403, 'PermissionError') }
  const calls = { get: refuse, post: refuse, patch: refuse, put: refuse, delete: refuse, upload: refuse, download: refuse } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><Tags table="Customer" row="C-1" /></PlatformProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('Tags could not be read.')
  expect(screen.queryByTestId('tag-chip')).not.toBeInTheDocument()
  expect(screen.queryByTestId('tag-input')).not.toBeInTheDocument()
})

test('the add box and each remove sit in a part of the page that changes something, which View as guards', async () => {
  renderTags()
  const remove = await screen.findByRole('button', { name: 'Remove urgent' })
  expect(remove.closest('[data-writes]')).not.toBeNull()
  expect(screen.getByTestId('tag-input').closest('[data-writes]')).not.toBeNull()
})

test('chips sit far enough apart that one chip’s hit area cannot reach the next', async () => {
  renderTags()
  await screen.findByRole('button', { name: 'Remove urgent' })
  expect(screen.getByTestId('tag-list').className).toMatch(/\bgap-2\b/)
})
