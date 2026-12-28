// #1667: TableImport where a real server is hard to hold still: a second file while a run is out, and a connection lost
// part-way. The platform here is a stand-in; the person's rights are import-in-any-app.test.tsx's, on the real server.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlatformProvider, TableImport, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

type Body = { analyze_keys?: boolean; dry_run?: boolean; rows: unknown[]; context?: { fingerprint?: string }; file?: { name: string; begun?: string; sheets: { name: string; fingerprint?: string }[] } }
const OPTIONS = { label: 'Item', may_add: true, may_change: true, reason: null, last_match: null, match_on: ['row_id', 'code'], columns: [{ column_name: 'code', label: 'Code', column_type: 'Data' }] }

function open(write: (body: Body) => Promise<unknown>, { options = {}, overlap = false, there = 0, before = undefined as object | undefined, brought = null as object | null } = {}) {
  const sent = vi.fn(write)
  const post = async (path: string, body: Body) => {
    if (path.endsWith(':import-before')) {
      if (!before) throw new Error('No answer')
      return body.file ? before : { brought, left_ms: 100 }
    }
    if (body.analyze_keys) return { key_candidates: overlap ? [{ column: 'code', matched: body.rows.length, complete: true, can_match: false }] : [], rows_there: there }
    if (body.dry_run) return { valid: body.rows.length, changed: 0, unchanged: 0, failed: [] }
    return sent(body)
  }
  render(<PlatformProvider calls={{ get: async (path: string) => (path.includes(':import-runs') ? { runs: [], more: false } : { ...OPTIONS, ...options }), post } as unknown as PlatformCalls}><TableImport table="pantry.item" /></PlatformProvider>)
  return sent
}
const csv = (name: string, codes: string[]) => new File([['Code', ...codes].join('\n')], name, { type: 'text/csv' })
const pick = async (file: File) => userEvent.upload(await screen.findByTestId('iw-file-input'), file)
const codes = (n: number) => Array.from({ length: n }, (_, at) => `C${at}`)

test('a file picked while an import is running is not taken', async () => {
  let answer!: (value: unknown) => void
  open(() => new Promise((resolve) => { answer = resolve }))
  await pick(csv('first.csv', ['A', 'B']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 2 rows' }))
  await waitFor(() => expect(screen.getByTestId('iw-progress')).toHaveTextContent('Importing'))
  expect(screen.getByTestId('iw-file-input')).toBeDisabled()
  await pick(csv('second.csv', ['C']))
  expect(screen.getByTestId('iw-file-name')).toHaveTextContent('first.csv')
  answer({ inserted: 2, failed: [] })
  expect(await screen.findByTestId('iw-result-0')).toHaveTextContent('Imported 2 rows into Item')
  expect(screen.getByTestId('iw-file-input')).toBeEnabled()
})

test('a connection lost part-way says how many rows were sent, and the next press asks before adding them again', async () => {
  let part = 0
  const sent = open(async ({ rows }) => { if (++part === 2) throw new TypeError('Failed to fetch'); return { inserted: rows.length, failed: [] } })
  await pick(csv('many.csv', codes(700)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 700 rows' }))
  expect(await screen.findByTestId('iw-error')).toHaveTextContent('The import was not answered. The first 500 of 700 rows were already sent, and the next ones may have been.')
  await userEvent.click(screen.getByTestId('iw-import'))
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('Appending adds 700 more rows')
  expect(sent).toHaveBeenCalledTimes(2)
  // Nor is it forgotten when they pick the file again.
  await pick(csv('many.csv', codes(700)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 700 rows' }))
  await screen.findByTestId('iw-append-warning')
  expect(sent).toHaveBeenCalledTimes(2)
})

const YES = { same: null, alike: null as string[] | null, recorded: false, unique: [] as string[], left_ms: 1900 }
const RUN = { told: { file_name: 'many.csv', at: '2026-12-24T09:35:00Z', rows: 500 } }

test('a first batch still on its way when the page was left is asked about', async () => {
  const sent = open(() => new Promise(() => {}), { before: YES })
  await pick(csv('left.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1))
  cleanup()
  open(sent, { before: YES })
  await pick(csv('left.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('An import of this file did not finish, so some or all of its rows may be there already.')
  expect(sent).toHaveBeenCalledTimes(1)
  // Once the server has it on record, only what the server says counts: here, that it was undone.
  cleanup()
  open(async () => ({ inserted: 3, failed: [] }), { before: { ...YES, recorded: true } })
  await pick(csv('left.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  expect(await screen.findByTestId('iw-result-0')).toHaveTextContent('Imported 3 rows')
})

test('a file the person already imported is asked about, naming the file, when and how many rows', async () => {
  const sent = open(async (body) => ({ inserted: body.rows.length, failed: [] }), { before: { ...YES, same: RUN } })
  await pick(csv('copy.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  const warning = await screen.findByTestId('iw-append-warning')
  expect(warning).toHaveTextContent(/You imported many\.csv into Item on 24-Dec-2026 .*, and it added 500 rows\. Appending adds 3 more rows/)
  expect(sent).not.toHaveBeenCalled()
  await userEvent.click(screen.getByTestId('iw-append-ack'))
  await userEvent.click(screen.getByTestId('iw-append-go'))
  await screen.findByTestId('iw-result-0')
  expect(sent.mock.calls[0]![0].context!.fingerprint).toMatch(/^[0-9a-f]{32}$/)
})

test('another file of the same name is asked about only when some of its rows are there', async () => {
  open(async () => ({ inserted: 3, failed: [] }), { before: { ...YES, alike: ['one'] }, brought: RUN })
  await pick(csv('weekly.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  expect(await screen.findByTestId('iw-append-warning')).toHaveTextContent('it added 500 rows')
  cleanup()
  open(async () => ({ inserted: 3, failed: [] }), { before: { ...YES, alike: ['one'] } })
  await pick(csv('weekly.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  await screen.findByTestId('iw-result-0')
})

test('someone who may not be told of their earlier import is asked all the same', async () => {
  open(async () => ({ inserted: 3, failed: [] }), { options: { may_change: false }, before: { ...YES, same: { told: null } } })
  await pick(csv('untold.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  const warning = await screen.findByTestId('iw-append-warning')
  expect(warning).toHaveTextContent('Some or all of them may be there already.')
  expect(warning).not.toHaveTextContent('You imported')
})

test('rows that carry their own ids cannot go in twice, so nobody is asked', async () => {
  open(async () => ({ inserted: 3, failed: [] }), { before: { ...YES, same: RUN, unique: ['code'] } })
  await pick(csv('many.csv', codes(3)))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 3 rows' }))
  await screen.findByTestId('iw-result-0')
})

test('an import the server refused whole is not asked about', async () => {
  let refuse = true
  open(async ({ rows }) => { if (refuse) throw Object.assign(new Error('No create permission'), { status: 403 }); return { inserted: rows.length, failed: [] } }, { before: YES })
  await pick(csv('refused.csv', ['A']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 1 row' }))
  await screen.findByTestId('iw-error')
  refuse = false
  await userEvent.click(screen.getByTestId('iw-import'))
  expect(await screen.findByTestId('iw-result-0')).toHaveTextContent('Imported 1 row')
})

test('an answer cut off after the server said yes does not say the rows stayed out', async () => {
  open(async () => { throw Object.assign(new Error('Request failed (200)'), { status: 200 }) })
  await pick(csv('cut.csv', ['A']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 1 row' }))
  expect(await screen.findByTestId('iw-error')).toHaveTextContent('Some rows may have been imported')
  await userEvent.click(screen.getByTestId('iw-import'))
  await screen.findByTestId('iw-append-warning')
})

test('a gateway error does not say the rows stayed out, so the next press asks', async () => {
  const sent = open(async () => { throw Object.assign(new Error('Request failed (504)'), { status: 504 }) })
  await pick(csv('one.csv', ['A']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 1 row' }))
  await screen.findByTestId('iw-error')
  await userEvent.click(screen.getByTestId('iw-import'))
  await screen.findByTestId('iw-append-warning')
  expect(sent).toHaveBeenCalledTimes(1)
})

test('a sheet that stopped part-way still asks after another sheet went in', async () => {
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Code'], ...codes(700).map((c) => [c])]), 'Big')
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet([['Code'], ['Z']]), 'Small')
  let part = 0
  const sent = open(async ({ rows }) => { if (++part === 2) throw new TypeError('Failed to fetch'); return { inserted: rows.length, failed: [] } })
  await pick(new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'two.xlsx'))
  await userEvent.click(await screen.findByRole('radio', { name: /Big/ }))
  await userEvent.click(screen.getByTestId('iw-import'))
  await screen.findByTestId('iw-error')
  await userEvent.click(screen.getByRole('radio', { name: /Small/ }))
  await userEvent.click(screen.getByTestId('iw-import'))
  await screen.findByTestId('iw-result-1')
  await userEvent.click(screen.getByRole('radio', { name: /Big/ }))
  await userEvent.click(screen.getByTestId('iw-import'))
  await screen.findByTestId('iw-append-warning')
  expect(sent).toHaveBeenCalledTimes(3)
})

test('someone who may only add rows is warned that they are already there', async () => {
  const sent = open(async () => ({ inserted: 1, failed: [] }), { options: { may_change: false, match_on: [] }, overlap: true })
  await pick(csv('again.csv', ['A']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 1 row' }))
  const warning = await screen.findByTestId('iw-append-warning')
  expect(warning).not.toHaveTextContent('Choose a matching column')
  expect(warning).not.toHaveTextContent('did not finish')
  expect(sent).not.toHaveBeenCalled()
})

test('rows that are there more than once are warned about too, though no column can match them', async () => {
  const sent = open(async () => ({ inserted: 1, failed: [] }), { there: 1 })
  await pick(csv('third.csv', ['A']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 1 row' }))
  await screen.findByTestId('iw-append-warning')
  expect(sent).not.toHaveBeenCalled()
})

test('a file with headings alone says it has no rows, and a file that cannot be read leaves no earlier one behind', async () => {
  open(async () => ({ inserted: 1, failed: [] }))
  await pick(csv('headings.csv', []))
  expect(await screen.findByText('This sheet has no rows below its headings.')).toBeInTheDocument()
  await pick(new File([''], 'empty.csv', { type: 'text/csv' }))
  await screen.findByTestId('iw-error')
  expect(screen.queryByTestId('iw-import')).toBeNull()
})

test('a file that is neither CSV nor Excel is not read, and says so', async () => {
  open(async () => ({ inserted: 1, failed: [] }))
  await userEvent.upload(await screen.findByTestId('iw-file-input'), new File(['%PDF'], 'items.pdf', { type: 'application/pdf' }), { applyAccept: false })
  expect(await screen.findByTestId('iw-error')).toHaveTextContent('items.pdf is not a CSV or Excel file.')
  expect(screen.queryByTestId('iw-import')).toBeNull()
})

test('a check names a refused row by the file\'s own heading, and one that is not answered says to try again', async () => {
  const post = vi.fn(async (_path: string, body: Body): Promise<unknown> => {
    if (body.dry_run) return { valid: 0, changed: 0, unchanged: 0, failed: [{ index: 0, message: 'code: must be a number', fields: { code: 'must be a number' } }] }
    return { key_candidates: [], rows_there: 0 }
  })
  render(<PlatformProvider calls={{ get: async (path: string) => (path.includes(':import-runs') ? { runs: [], more: false } : { ...OPTIONS, columns: [{ column_name: 'code', label: 'Code', column_type: 'Data' }] }), post } as unknown as PlatformCalls}><TableImport table="pantry.item" /></PlatformProvider>)
  await pick(new File(['CODE\nA'], 'one.csv', { type: 'text/csv' }))
  await userEvent.click(await screen.findByTestId('iw-check'))
  await waitFor(() => expect(screen.getByTestId('table-import')).toHaveTextContent(/row 2: .*CODE/))
  post.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await userEvent.click(screen.getByTestId('iw-check'))
  expect(await screen.findByTestId('iw-error')).toHaveTextContent('The check was not answered. Try again.')
  post.mockRejectedValueOnce(Object.assign(new Error('You may no longer add rows to Item'), { status: 403 }))
  await userEvent.click(screen.getByTestId('iw-check'))
  await waitFor(() => expect(screen.getByTestId('iw-error')).toHaveTextContent('You may no longer add rows to Item'))
})

test('when no row is ready any more, pressing Import says so and sends none', async () => {
  let ready = true
  const sent = vi.fn()
  const post = async (path: string, body: Body) => {
    if (path.endsWith(':import-before')) throw new Error('No answer')
    if (body.dry_run) return ready ? { valid: 1, changed: 0, unchanged: 0, failed: [] } : { valid: 0, changed: 0, unchanged: 0, failed: [] }
    if (!body.analyze_keys) sent(body)
    return { key_candidates: [], rows_there: 0 }
  }
  render(<PlatformProvider calls={{ get: async (path: string) => (path.includes(':import-runs') ? { runs: [], more: false } : OPTIONS), post } as unknown as PlatformCalls}><TableImport table="pantry.item" /></PlatformProvider>)
  await pick(csv('one.csv', ['A']))
  await userEvent.click(await screen.findByTestId('iw-check'))
  await waitFor(() => expect(screen.getByTestId('iw-check')).toBeEnabled())
  ready = false
  await userEvent.click(screen.getByTestId('iw-import'))
  expect(await screen.findByTestId('iw-error')).toHaveTextContent('No row is ready, so nothing was imported.')
  expect(sent).not.toHaveBeenCalled()
})

test('rows that are there already go in once the person says so', async () => {
  const sent = open(async () => ({ inserted: 1, failed: [] }), { there: 1 })
  await pick(csv('again.csv', ['A']))
  await userEvent.click(await screen.findByRole('button', { name: 'Import 1 row' }))
  const warning = await screen.findByTestId('iw-append-warning')
  await userEvent.click(within(warning).getByRole('checkbox'))
  await userEvent.click(within(warning).getByRole('button'))
  await screen.findByTestId('iw-result-0')
  expect(sent).toHaveBeenCalledTimes(1)
})

test('two presses of Import at once are one run', async () => {
  const sent = open(async () => ({ inserted: 1, failed: [] }))
  await pick(csv('twice.csv', ['A']))
  const button = await screen.findByRole('button', { name: 'Import 1 row' })
  act(() => { button.click(); button.click() })
  await screen.findByTestId('iw-result-0')
  expect(sent).toHaveBeenCalledTimes(1)
})
