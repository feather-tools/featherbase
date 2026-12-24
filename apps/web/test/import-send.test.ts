// #1667: what one import sends, and what it says when it stops part-way, against a stand-in for the page's client.
import { expect, test, vi } from 'vitest'
import { importFinished, importStopped, noteStoppedImport, sendImportRun } from '@featherbase/ui-kit/import'

const rows = (n: number) => Array.from({ length: n }, (_, sourceIndex) => ({ sourceIndex, values: { code: `C${sourceIndex}` } }))
const upsert = { key_column: 'code', empty_cells: 'keep' as const, columns: ['code'] }

test('a row the check said the person may not change stays out, and the others keep their row numbers', async () => {
  const post = vi.fn(async () => ({ updated: 1, inserted: 0, failed: [{ index: 1, message: 'Bad value' }] }))
  const report = await sendImportRun({ post } as never, { table: 'T', upsert, rows: rows(3),
    leaveOut: [{ sourceIndex: 1, message: 'Not yours', forbidden: true }, { sourceIndex: 2, message: 'Only a bad value' }] })
  expect(post).toHaveBeenCalledWith('/api/table/T:import', expect.objectContaining({ rows: [{ code: 'C0' }, { code: 'C2' }] }))
  expect(report.failed).toEqual([{ sourceIndex: 1, message: 'Not yours', forbidden: true }, { sourceIndex: 2, message: 'Bad value' }])
})

test('leaving a row out never lets another row with its key through', async () => {
  const post = vi.fn(async () => ({ updated: 1, inserted: 0, failed: [] }))
  const twice = [{ sourceIndex: 0, values: { code: 'A' } }, { sourceIndex: 1, values: { code: 'A' } }, { sourceIndex: 2, values: { code: 'B' } }]
  await sendImportRun({ post } as never, { table: 'T', upsert, rows: twice, leaveOut: [{ sourceIndex: 0, message: 'Not yours', forbidden: true }] })
  expect(post).toHaveBeenCalledWith('/api/table/T:import', expect.objectContaining({ rows: [{ code: 'B' }] }))
})

test('a run refused after its first part says how much is in', async () => {
  const post = vi.fn().mockResolvedValueOnce({ inserted: 500, failed: [] }).mockRejectedValueOnce(Object.assign(new Error('Not allowed'), { status: 403 }))
  await expect(sendImportRun({ post } as never, { table: 'T', rows: rows(700) })).rejects.toThrow('Not allowed. The first 500 of 700 rows were already sent')
})

test('of several sheets sent as one import, the rows of the sheets before count as sent', async () => {
  const file = ['T', 'book.xlsx', ['One', 'Two']] as const
  const refused = Object.assign(new Error('Not allowed'), { status: 403 })
  const post = vi.fn().mockRejectedValue(refused)
  // The first sheet refused: nothing is in, so nothing is remembered.
  expect(noteStoppedImport(await sendImportRun({ post } as never, { table: 'T', rows: rows(2), of: { before: 0, total: 5 } }).catch((e: unknown) => e), ...file)).toBeNull()
  expect(importStopped(...file)).toBe(false)
  const second = Object.assign(new Error('Not allowed'), { status: 403 })
  post.mockRejectedValue(second)
  expect(noteStoppedImport(await sendImportRun({ post } as never, { table: 'T', rows: rows(3), of: { before: 2, total: 5 } }).catch((e: unknown) => e), ...file))
    .toBe('Not allowed. The first 2 of 5 rows were already sent.')
  expect(importStopped(...file)).toBe(true)
  importFinished(...file)
  expect(importStopped(...file)).toBe(false)
})

// Each fresh copy of the module is a page loaded anew: after a reload, or in another tab.
const pageAnew = async () => { vi.resetModules(); return import('@featherbase/ui-kit/import') }
const signIn = (row_id: string) => localStorage.setItem('fc_user', JSON.stringify({ row_id }))

test('#1759: an import that stopped is remembered by a page loaded anew, for that person, until it goes in', async () => {
  signIn('asha')
  const file = ['pantry.item', 'many.csv', ['Sheet1']] as const
  const first = await pageAnew()
  first.importStarted(...file)
  expect(first.noteStoppedImport(new TypeError('Failed to fetch'), ...file)).toMatch(/Some rows may have been imported/)
  expect((await pageAnew()).importStopped(...file)).toBe(true)
  expect((await pageAnew()).importStopped('pantry.item', 'other.csv', ['Sheet1'])).toBe(false)
  signIn('ravi')
  expect((await pageAnew()).importStopped(...file)).toBe(false)
  signIn('asha')
  const last = await pageAnew()
  last.importStarted(...file)
  last.importFinished(...file)
  expect((await pageAnew()).importStopped(...file)).toBe(false)
})

test('#1759: a refusal of the first part forgets only what it started itself', async () => {
  signIn('asha')
  const refused = Object.assign(new Error('No create permission'), { status: 403 })
  const file = (name: string) => ['pantry.item', name, ['S']] as const
  const fresh = file('new.csv'), stopped = file('stopped.csv')
  const page = await pageAnew()
  page.importStarted(...stopped)
  page.noteStoppedImport(new TypeError('Failed to fetch'), ...stopped)
  for (const file of [fresh, stopped]) { page.importStarted(...file); expect(page.noteStoppedImport(refused, ...file)).toBeNull() }
  expect(page.importStopped(...fresh)).toBe(false)
  expect(page.importStopped(...stopped)).toBe(true)
})
