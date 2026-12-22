// #1662: a record's PDF, the UI kit's button on its own, with a made-up client. It downloads through the kit's calls,
// says so while the PDF is made, and says why when it can't be.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { PlatformProvider, PlatformRefusal, RecordPdf, recordPdfPath, type PlatformCalls, type PlatformFile } from '@featherbase/ui-kit'

const saved: Array<{ href: string; name: string }> = []
beforeEach(() => {
  saved.length = 0
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:pdf-1'), revokeObjectURL: vi.fn() }))
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ href: this.href, name: this.download }) })
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function renderButton(download: (path: string) => Promise<PlatformFile>, props: Partial<Parameters<typeof RecordPdf>[0]> = {}) {
  const asked = vi.fn(download)
  const calls: PlatformCalls = {
    get: async <T,>() => ({}) as T, post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
    delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T, download: asked,
  }
  render(<PlatformProvider calls={calls}><RecordPdf table="shelves.bin" row="BIN 1" {...props} /></PlatformProvider>)
  return asked
}

test("the record's PDF downloads under the name the platform gave it, in the Table's print format", async () => {
  const asked = renderButton(async () => ({ blob: new Blob(['%PDF']), name: 'BIN_1.pdf' }))
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(saved).toEqual([{ href: 'blob:pdf-1', name: 'BIN_1.pdf' }]))
  expect(asked).toHaveBeenCalledWith('/api/print/shelves.bin/BIN%201')
})

test('a chosen format and letterhead go with it; a PDF the platform names nothing for is named after the record', async () => {
  const asked = renderButton(async () => ({ blob: new Blob(['%PDF']), name: null }), { format: 'Bin label', letterHead: 'none' })
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(saved).toEqual([{ href: 'blob:pdf-1', name: 'BIN 1.pdf' }]))
  expect(asked).toHaveBeenCalledWith('/api/print/shelves.bin/BIN%201?format=Bin+label&letter_head=none')
  expect(recordPdfPath('shelves.bin', 'BIN 1')).toBe('/api/print/shelves.bin/BIN%201')
})

test('while the PDF is made the button says so and is not pressed twice', async () => {
  let done!: (file: PlatformFile) => void
  const asked = renderButton(() => new Promise((resolve) => { done = resolve }))
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  const making = screen.getByRole('button', { name: 'Making the PDF…' })
  expect(making).toBeDisabled()
  await userEvent.click(making)
  expect(asked).toHaveBeenCalledTimes(1)
  done({ blob: new Blob(['%PDF']), name: 'BIN_1.pdf' })
  expect(await screen.findByRole('button', { name: 'Download PDF' })).toBeEnabled()
})

test("a PDF the platform refuses says why, in its words, and nothing is saved; trying again clears it", async () => {
  let refuse = true
  renderButton(async () => {
    if (refuse) throw new PlatformRefusal('Not permitted to read shelves.bin', 403, 'PermissionError')
    return { blob: new Blob(['%PDF']), name: 'BIN_1.pdf' }
  })
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The PDF could not be made: Not permitted to read shelves.bin')
  expect(saved).toEqual([])
  refuse = false
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(saved).toHaveLength(1))
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('a PDF that never arrives says it could not be made', async () => {
  renderButton(async () => { throw new TypeError('Failed to fetch') })
  await userEvent.click(screen.getByRole('button', { name: 'Download PDF' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('The PDF could not be made. Check your connection and try again.')
})

test("the saved file's address stays a minute, so a browser that starts the download late still saves it", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  try {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    renderButton(async () => ({ blob: new Blob(['%PDF']), name: 'BIN_1.pdf' }))
    await user.click(screen.getByRole('button', { name: 'Download PDF' }))
    await waitFor(() => expect(saved).toHaveLength(1))
    await vi.advanceTimersByTimeAsync(50_000)
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(15_000)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf-1')
  } finally { vi.useRealTimers() }
})
