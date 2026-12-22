// A record's files, the UI kit's component on its own (#1657): what may be changed is the server's to say, a refusal
// is shown, and an upload is private. The panel in the Admin is attachments-panel.test.tsx; the two places on one
// record are scenarios/record-files.test.tsx.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { Files, PlatformProvider, PlatformRefusal, filesPath, rowCapabilitiesPath, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

const QUOTE = { row_id: 'F-1', file_name: 'quote.pdf', file_url: '/private/files/ab_quote.pdf', is_private: true, thumbnail_url: null, may_remove: true }
const NOTES = { ...QUOTE, row_id: 'F-2', file_name: 'notes.txt', file_url: '/private/files/cd_notes.txt', may_remove: false }

function renderFiles({ files = [QUOTE, NOTES], upload = true, readOnly = false, calls = {} }: { files?: object[]; upload?: boolean; readOnly?: boolean; calls?: Partial<PlatformCalls> } = {}) {
  const get = vi.fn(async (path: string) => {
    if (path === filesPath('Customer', 'C-1')) return { files }
    if (path === rowCapabilitiesPath('Customer', 'C-1')) return { upload }
    throw new Error(`not a read of this component: ${path}`)
  })
  const made: PlatformCalls = {
    get: get as unknown as PlatformCalls['get'], post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
    delete: vi.fn(async () => ({})) as unknown as PlatformCalls['delete'], upload: vi.fn(async () => ({})) as unknown as PlatformCalls['upload'],
    download: async () => ({ blob: new Blob(), name: null }), ...calls,
  }
  render(<PlatformProvider calls={made}><Files table="Customer" row="C-1" readOnly={readOnly} /></PlatformProvider>)
  return { ...made, get }
}

// The address, never a copy of the file made in the page: only then do the server's headers decide that an uploaded
// web page or SVG is saved and never runs as the app (apps/server/test/record-files.test.ts).
test('each file opens at its own address, with nothing of the sign-in in it', async () => {
  renderFiles()
  expect(await screen.findByRole('link', { name: 'quote.pdf' })).toHaveAttribute('href', '/private/files/ab_quote.pdf')
})

test('a file is added to the record without asking for it to be public, and the list is read again', async () => {
  const { upload, get } = renderFiles()
  const file = new File(['x'], 'photo.png')
  fireEvent.change(await screen.findByTestId('attach-file-input'), { target: { files: [file] } })
  await waitFor(() => expect(upload).toHaveBeenCalledWith({ file, table: 'Customer', row: 'C-1' }))
  await waitFor(() => expect(get.mock.calls.filter(([path]) => path === filesPath('Customer', 'C-1'))).toHaveLength(2))
})

test('only a file the server says this person may remove has a remove control', async () => {
  const calls = renderFiles()
  await userEvent.click(await screen.findByRole('button', { name: 'Remove quote.pdf' }))
  expect(calls.delete).toHaveBeenCalledWith('/api/table/File/F-1')
  expect(screen.queryByRole('button', { name: 'Remove notes.txt' })).not.toBeInTheDocument()
})

test('someone the server says may not add a file sees the files and no way to add one', async () => {
  const { get } = renderFiles({ upload: false })
  await screen.findByRole('link', { name: 'quote.pdf' })
  await waitFor(() => expect(get).toHaveBeenCalledWith(rowCapabilitiesPath('Customer', 'C-1')))
  expect(screen.queryByTestId('attach-file')).not.toBeInTheDocument()
})

test("a refused add and a refused remove say why, in the platform's words", async () => {
  const refuse = (words: string) => async () => { throw new PlatformRefusal(words, 403, 'PermissionError') }
  renderFiles({ calls: { upload: refuse('No room for this file'), delete: refuse('This file is kept') } })
  fireEvent.change(await screen.findByTestId('attach-file-input'), { target: { files: [new File(['x'], 'photo.png')] } })
  await waitFor(() => expect(screen.getByTestId('attach-error')).toHaveTextContent('No room for this file'))
  await userEvent.click(screen.getByRole('button', { name: 'Remove quote.pdf' }))
  await waitFor(() => expect(screen.getByTestId('attach-error')).toHaveTextContent('This file is kept'))
})

test('a second click on a remove control does nothing while the file is being removed', async () => {
  let done!: () => void
  const removing = vi.fn(() => new Promise((resolve) => { done = () => resolve({}) }))
  renderFiles({ calls: { delete: removing as unknown as PlatformCalls['delete'] } })
  await userEvent.dblClick(await screen.findByRole('button', { name: 'Remove quote.pdf' }))
  expect(removing).toHaveBeenCalledTimes(1)
  done()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Remove quote.pdf' })).toBeEnabled())
})

test('View as guards adding and removing, and still lets a file open', async () => {
  renderFiles()
  expect((await screen.findByTestId('attach-file')).closest('[data-writes]')).not.toBeNull()
  expect(screen.getByRole('button', { name: 'Remove quote.pdf' }).closest('[data-writes]')).not.toBeNull()
  expect(screen.getByRole('link', { name: 'quote.pdf' }).closest('[data-writes]')).toBeNull()
})

test('a Table that does not offer files still shows those a record has, with nothing to change', async () => {
  renderFiles({ readOnly: true })
  await screen.findByRole('link', { name: 'quote.pdf' })
  expect(screen.queryByTestId('attach-file')).not.toBeInTheDocument()
  expect(screen.queryByTestId('attachment-delete')).not.toBeInTheDocument()
})
