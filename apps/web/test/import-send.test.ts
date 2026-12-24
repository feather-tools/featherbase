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
