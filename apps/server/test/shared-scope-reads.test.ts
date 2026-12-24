// #1814: the reads many people's scope runs share. No database: the reader is a made-up one, and the clock is a fake
// one, so a run that would wait for good shows at once, and so would a timer left behind.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sharedScopeReads } from '../src/shared-scope-reads'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

const mine = (who: string) => ({ filters: [['who', '=', who]] as [string, string, unknown][], fields: ['who'] })
/** A reader that answers with one row for each person asked about, and remembers what it was asked. */
function reader(fail = false) {
  const asked: unknown[] = []
  return { asked, read: async (_table: string, args: { filters?: readonly (readonly unknown[])[] }) => {
    const value = args.filters![0]![2]
    asked.push(value)
    if (fail) throw new Error('refused')
    return [value].flat().map((who) => ({ who }))
  } }
}

describe('reads shared by several runs', () => {
  test('everyone waiting: answered at once, as one list, and no timer is left', async () => {
    const { asked, read } = reader()
    const reads = sharedScopeReads(3, read as never)
    const answers = await Promise.all(['a', 'b', 'c'].map(async (who) => {
      const rows = await reads.list('T', mine(who))
      reads.done()
      return rows
    }))
    expect(answers).toEqual([[{ who: 'a' }], [{ who: 'b' }], [{ who: 'c' }]])
    expect(asked).toEqual([['a', 'b', 'c']])
    expect(vi.getTimerCount()).toBe(0)
  })

  test('someone waiting on something else holds nobody up: the rest are answered after a moment', async () => {
    const { asked, read } = reader()
    const reads = sharedScopeReads(3, read as never)
    const two = Promise.all([reads.list('T', mine('a')), reads.list('T', mine('b'))])
    await vi.advanceTimersByTimeAsync(1000)
    expect(asked).toEqual([['a', 'b']])
    expect(await two).toEqual([[{ who: 'a' }], [{ who: 'b' }]])
    for (let i = 0; i < 3; i++) reads.done()
    expect(vi.getTimerCount()).toBe(0)
  })

  test('a read that fails, early or not, fails only its askers, and no timer is left', async () => {
    const { read } = reader(true)
    const reads = sharedScopeReads(2, read as never)
    const early = expect(reads.list('T', mine('a'))).rejects.toThrow('refused')
    await vi.advanceTimersByTimeAsync(1000)
    await early
    reads.done()
    await expect(reads.list('T', mine('b'))).rejects.toThrow('refused')
    reads.done()
    expect(vi.getTimerCount()).toBe(0)
  })

  test('a read asked for while others are being answered waits its turn, and a known answer is not read again', async () => {
    const log: string[] = []
    let release!: () => void
    const reads = sharedScopeReads(3, async () => [])
    const slow = reads.once(['slow'], () => new Promise<string>((done) => { log.push('slow starts'); release = () => { log.push('slow ends'); done('slow') } }))
    await vi.advanceTimersByTimeAsync(1000)
    const same = reads.once(['slow'], async () => { log.push('read twice'); return 'twice' })
    const other = reads.once(['other'], async () => { log.push('other'); return 'other' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(log).toEqual(['slow starts'])
    release()
    await vi.advanceTimersByTimeAsync(1000)
    expect(await Promise.all([slow, same, other])).toEqual(['slow', 'slow', 'other'])
    expect(log).toEqual(['slow starts', 'slow ends', 'other'])
    for (let i = 0; i < 3; i++) reads.done()
    expect(vi.getTimerCount()).toBe(0)
  })
})
