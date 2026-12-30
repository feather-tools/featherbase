// #1896: attaching files where people comment, the parts the server has no say in: what a paste is, several files at once, a
// refused one, and a file taken out again. The whole of it, with the server, is scenarios/files-where-you-comment.test.tsx.
// why pretend server: an upload that is slow or refused, and answers that come in another order, at one exact moment
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Comments, PlatformProvider, PlatformRefusal, activityPath, forgetPlatformReads, rowCapabilitiesPath, type PlatformCalls } from '@featherbase/ui-kit'
import { startFinishKey } from '../src/lib/finish-key'

startFinishKey()

beforeEach(() => sessionStorage.clear())
afterEach(() => sessionStorage.clear())
const AT = '2026-12-21T09:00:00Z'
interface Made { row_id: string; file_name: string; created_at: string; by?: string }

function shown({ files = [], discuss = true, attachments = false, refuse = '', mayRemove = true, mayUpload = true, wait, rights }: { files?: Made[]; discuss?: boolean; attachments?: boolean; refuse?: string; mayRemove?: boolean; mayUpload?: boolean; wait?: Promise<void>; /** When what this person may do is answered. */ rights?: () => Promise<void> | undefined } = {}) {
  let now = files
  const listed = () => now.map(({ by = 'psn_a', ...file }) => ({ ...file, file_url: `/private/files/${file.file_name}`, thumbnail_url: null, may_remove: mayRemove, shown_in_place: false, created_by: by, author_name: by === 'psn_a' ? 'Asha Rao' : 'Ravi Nair' }))
  const get = async (path: string) => {
    if (path === activityPath('Order', 'O-1')) return { viewer: 'psn_a', comments: [], versions: [], follow: 'Muted', people: {}, files: listed() }
    if (path === rowCapabilitiesPath('Order', 'O-1')) { await rights?.(); return { comment: true, upload: mayUpload } }
    return { enable_discussion: discuss, enable_files: attachments, columns: [] }
  }
  const upload = vi.fn(async ({ file }: { file: File }) => {
    await wait
    if (file.name === refuse) throw new PlatformRefusal('This file is too big', 417, 'ValidationError')
    now = [...now, { row_id: `F-${file.name}`, file_name: file.name, created_at: AT }]
    return { row_id: `F-${file.name}` }
  })
  const post = vi.fn(async () => ({})), remove = vi.fn(async (path: string) => { now = now.filter((file) => !path.endsWith(file.row_id)); return {} })
  const calls = { get, post, upload, delete: remove, patch: post, put: post, download: vi.fn() } as unknown as PlatformCalls
  const draw = () => render(<PlatformProvider calls={calls}><Comments table="Order" row="O-1" /></PlatformProvider>)
  return { ...draw(), draw, upload, post, remove }
}
const file = (name: string) => new File(['x'], name)
const pick = async (...names: string[]) => fireEvent.change(await screen.findByTestId('comment-file-input'), { target: { files: names.map(file) } })
const write = () => within(screen.getByRole('region', { name: 'Write' }))

test('several are put on, one refused is said and does not stop the rest, and the comment names them', async () => {
  const { post } = shown({ refuse: 'big.mov' })
  await pick('a.pdf', 'big.mov', 'b.pdf')
  await waitFor(() => expect(write().getAllByRole('link').map((link) => link.textContent)).toEqual(['a.pdf', 'b.pdf']))
  expect(screen.getByText('big.mov: This file is too big')).toBeVisible()
  await userEvent.type(write().getByTestId('comment-input'), 'Both quotes')
  await userEvent.click(write().getByRole('button', { name: 'Post Comment' }))
  expect(post).toHaveBeenCalledWith('/api/save_row', { table: 'Comment', row: expect.objectContaining({ content: 'Both quotes', files: ['F-a.pdf', 'F-b.pdf'] }) })
})

test.each([[true, 'Remove a.pdf', 1], [false, 'Leave a.pdf out of this comment', 0]])('a file put on by mistake is taken out again: may remove %s', async (mayRemove, name, removed) => {
  const { remove } = shown({ mayRemove })
  await pick('a.pdf')
  await userEvent.click(await write().findByRole('button', { name }))
  expect(remove).toHaveBeenCalledTimes(removed)
  await waitFor(() => expect(write().queryByRole('link')).toBeNull())
  // One that has to stay is in the history, as any other.
  await waitFor(() => expect(screen.queryAllByTestId('activity-file')).toHaveLength(mayRemove ? 0 : 1))
})

test('a pasted picture is attached; cells pasted from a sheet stay words', async () => {
  const { upload } = shown()
  await userEvent.click(await screen.findByRole('button', { name: 'Write a comment' }))
  const box = write().getByTestId('comment-input')
  expect(fireEvent.paste(box, { clipboardData: { types: ['text/plain', 'Files'], files: [file('cells.png')] } })).toBe(true)
  expect(upload).not.toHaveBeenCalled()
  expect(fireEvent.paste(box, { clipboardData: { types: ['Files'], files: [file('image.png')] } })).toBe(false)
  await waitFor(() => expect(upload).toHaveBeenCalledOnce())
  await write().findByRole('link', { name: 'image.png' })
})

test('words dragged over the panel are not taken for a file', async () => {
  shown()
  await screen.findByTestId('comment-file-input')
  const panel = screen.getByTestId('activity-timeline')
  expect(fireEvent.dragOver(panel, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
  expect(fireEvent.drop(panel, { dataTransfer: { types: ['text/plain'], files: [] } })).toBe(true)
  expect(screen.queryByTestId('drop-here')).toBeNull()
  fireEvent.dragOver(panel, { dataTransfer: { types: ['Files'], files: [] } })
  fireEvent.dragLeave(panel)
  expect(screen.queryByTestId('drop-here')).toBeNull()
})

test('files not commented on yet are still with the box after the page is left', async () => {
  const { unmount, draw } = shown()
  await pick('a.pdf')
  await write().findByRole('link', { name: 'a.pdf' })
  unmount()
  draw()
  await waitFor(() => expect(write().getByRole('link', { name: 'a.pdf' })).toBeVisible())
})

test('they are there too when what the person may do is answered after the history', async () => {
  let late: Promise<void> | undefined, answer!: () => void
  const { unmount, draw, post } = shown({ rights: () => late })
  await pick('a.pdf')
  await write().findByRole('link', { name: 'a.pdf' })
  await userEvent.type(write().getByTestId('comment-input'), 'The quote')
  unmount()
  // Another page, which has no answers yet.
  forgetPlatformReads()
  late = new Promise((done) => { answer = done })
  draw()
  await screen.findByTestId('activity-timeline')
  answer()
  await waitFor(() => expect(write().getByRole('link', { name: 'a.pdf' })).toBeVisible())
  await userEvent.click(write().getByRole('button', { name: 'Post Comment' }))
  expect(post).toHaveBeenCalledWith('/api/save_row', { table: 'Comment', row: expect.objectContaining({ content: 'The quote', files: ['F-a.pdf'] }) })
})

test('nothing is offered to someone who may not add a file to the record', async () => {
  const { upload } = shown({ mayUpload: false })
  await screen.findByRole('button', { name: 'Write a comment' })
  expect(screen.queryByRole('button', { name: 'Attach Files' })).toBeNull()
  expect(fireEvent.drop(screen.getByTestId('activity-timeline'), { dataTransfer: { types: ['Files'], files: [file('a.pdf')] } })).toBe(true)
  expect(upload).not.toHaveBeenCalled()
})

test('a comment waits for the files it is about', async () => {
  let arrive!: () => void
  const { post } = shown({ wait: new Promise<void>((done) => { arrive = done }) })
  await pick('big.pdf')
  await userEvent.type(await waitFor(() => write().getByTestId('comment-input')), 'The film{Control>}{Enter}{/Control}')
  expect(write().getByRole('button', { name: 'Post Comment' })).toBeDisabled()
  expect(post).not.toHaveBeenCalled()
  arrive()
  await waitFor(() => expect(write().getByRole('button', { name: 'Post Comment' })).toBeEnabled())
})

test('where nobody may comment a file still goes on the record, and into its history', async () => {
  shown({ discuss: false, attachments: true })
  await pick('a.pdf')
  expect(await screen.findByTestId('activity-file')).toHaveTextContent('Asha Rao attached a file')
  expect(screen.queryByRole('region', { name: 'Write' })).toBeNull()
})

test('what one person attached together is one entry; another person or a later time is another', async () => {
  shown({ files: [
    { row_id: '1', file_name: 'a', created_at: '2026-12-21T09:00:00Z' }, { row_id: '2', file_name: 'b', created_at: '2026-12-21T09:01:00Z' },
    { row_id: '3', file_name: 'c', created_at: '2026-12-21T09:02:00Z', by: 'psn_b' }, { row_id: '4', file_name: 'd', created_at: '2026-12-21T11:00:00Z', by: 'psn_b' }] })
  const entries = await screen.findAllByTestId('activity-file')
  expect(entries.map((entry) => within(entry).getAllByRole('link').filter((link) => link.closest('[data-testid=file-chips]')).length)).toEqual([1, 1, 2])
})

test('a Table that offers neither comments nor files takes none here', async () => {
  shown({ discuss: false, files: [{ row_id: '1', file_name: 'old.pdf', created_at: AT }] })
  expect(await screen.findByRole('link', { name: 'old.pdf' })).toBeVisible()
  expect(screen.queryByTestId('comment-file-input')).toBeNull()
  expect(fireEvent.dragOver(screen.getByTestId('activity-timeline'), { dataTransfer: { types: ['Files'], files: [] } })).toBe(true)
})

test('a file still on its way when the box is closed is in the history, and not with the next comment', async () => {
  let arrive!: () => void
  const { post } = shown({ wait: new Promise<void>((done) => { arrive = done }) })
  await pick('big.pdf')
  await write().findByText('Uploading a file…')
  await userEvent.click(write().getByRole('button', { name: 'Cancel' }))
  arrive()
  expect(within(await screen.findByTestId('activity-file')).getByRole('link', { name: 'big.pdf' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Write a comment' }))
  await userEvent.type(write().getByTestId('comment-input'), 'Something else')
  await userEvent.click(write().getByRole('button', { name: 'Post Comment' }))
  expect(post).toHaveBeenCalledWith('/api/save_row', { table: 'Comment', row: expect.not.objectContaining({ files: expect.anything() }) })
})
