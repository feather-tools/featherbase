import { beforeEach, describe, expect, it, vi } from 'vitest'

// #1509: a change to a total is saved as one forecast_change per line, all sharing one batch, or not at all; and
// withdrawn as one. The server decides each line (server.ts); this is what the page asks for, in what order.
const api = vi.hoisted(() => ({ listReview: vi.fn(), listWhere: vi.fn(), rowPeople: vi.fn(), saveRow: vi.fn() }))
vi.mock('../api', () => api)
import { chainWrites, type ChangeRow } from './chainWrites'
import type { Line } from './model'

const line = (name: string, fc: number) => ({ rowId: `L-${name}`, name, category: 'Kurti', runId: 'r', storeCode: '9001', fc }) as unknown as Line
const A = line('a', 100_000), B = line('b', 200_000), C = line('c', 50_000)
const BATCH = 'T~ab12cd~Store=LKS'
type Saved = Record<string, unknown>
let saves: Saved[]
let refuse: (row: Saved) => string | null
let n = 0

beforeEach(() => {
  saves = []; n = 0; refuse = () => null
  api.saveRow.mockImplementation(async (_t: string, row: Saved) => {
    const why = refuse(row)
    if (why) throw new Error(why)
    saves.push(row)
    return { row_id: row.row_id ?? `CH-${++n}`, updated_at: `t${n}` }
  })
})
const writesFor = (own = new Map<string, ChangeRow>()) => {
  const rows = new Map<string, ChangeRow>()
  for (const r of own.values()) rows.set(r.row_id, r)
  return { w: chainWrites('u_omar', 'Store Manager', rows, own, () => undefined), own }
}
const mine = (l: Line, id: string, value: number, batch: string | null = null) => ({ row_id: id, updated_at: 'u0', run_id: 'r', store_code: '9001', subcategory_name: l.name,
  change_status: 'approved', created_by: 'u_omar', changed_value_before_tax: value, change_batch: batch }) as unknown as ChangeRow

describe('a change to a total (#1509)', () => {
  it('saves one change per line, all with the batch, the same reasons and comment, final, set to a value', async () => {
    const { w, own } = writesFor()
    await w.proposeTotal([{ l: A, value: 95_000 }, { l: B, value: 190_000 }], ['stock_out_or_short'], 'Range ends early', BATCH)
    expect(saves).toHaveLength(2)
    for (const s of saves) expect(s).toMatchObject({ change_scope: 'month', change_method: 'set_value', change_batch: BATCH, change_status: 'approved',
      explanation: 'Range ends early', reasons: [{ reason_code: 'stock_out_or_short' }] })
    expect(saves.map(s => s.set_value_before_tax)).toEqual([95_000, 190_000])
    expect(own.get(A.rowId)?.change_batch).toBe(BATCH)
  })

  it('saves the last line alone, once every other line of the batch has been saved (#1510 words its notice from the batch)', async () => {
    const started: number[] = [], finished: number[] = []
    api.saveRow.mockImplementation(async (_t: string, row: Saved) => {
      const v = Number(row.set_value_before_tax); started.push(v)
      await new Promise(r => setTimeout(r, v === 1_000 ? 20 : 1))
      finished.push(v); saves.push(row)
      return { row_id: `CH-${++n}`, updated_at: 't' }
    })
    const ls = [1_000, 2_000, 3_000, 4_000, 5_000, 6_000].map((v, i) => ({ l: line(`x${i}`, v + 1), value: v }))
    await writesFor().w.proposeTotal(ls, [], 'Down', BATCH)
    // the slow first line finished before the last one started
    expect(started.at(-1)).toBe(6_000)
    expect(finished.indexOf(1_000)).toBeLessThan(started.indexOf(6_000))
    expect(finished.at(-1)).toBe(6_000)
  })

  it("replaces the viewer's own earlier change on an included line, after every new one is saved", async () => {
    const { w, own } = writesFor(new Map([[A.rowId, mine(A, 'OLD-A', 120_000)]]))
    await w.proposeTotal([{ l: A, value: 95_000 }, { l: B, value: 190_000 }], [], 'Down', BATCH)
    expect(saves.map(s => s.row_id ?? s.set_value_before_tax)).toEqual([95_000, 190_000, 'OLD-A'])
    expect(saves[2]).toMatchObject({ change_status: 'withdrawn' })
    expect(own.get(A.rowId)?.row_id).not.toBe('OLD-A')
  })

  it("withdraws the viewer's own change on a line the total puts back at Feather Forecast", async () => {
    const { w, own } = writesFor(new Map([[C.rowId, mine(C, 'OLD-C', 60_000)]]))
    await w.proposeTotal([{ l: A, value: 95_000 }, { l: C, value: 50_000 }], [], 'Down', BATCH)
    expect(saves.filter(s => s.change_batch === BATCH)).toHaveLength(1)
    expect(saves.at(-1)).toMatchObject({ row_id: 'OLD-C', change_status: 'withdrawn' })
    expect(own.has(C.rowId)).toBe(false)
  })

  it('saves all or none: one refused line withdraws the lines already saved, and says why', async () => {
    refuse = row => (row.set_value_before_tax === 190_000 ? 'Kids Shirt is outside it' : null)
    const { w, own } = writesFor(new Map([[A.rowId, mine(A, 'OLD-A', 120_000)]]))
    await expect(w.proposeTotal([{ l: A, value: 95_000 }, { l: B, value: 190_000 }, { l: C, value: 47_000 }], [], 'Down', BATCH)).rejects.toThrow(/outside it/)
    const withdrawn = saves.filter(s => s.change_status === 'withdrawn').map(s => s.row_id)
    // every new line saved is withdrawn again; the earlier own change is left as it was
    expect(withdrawn.length).toBeGreaterThan(0)
    expect(withdrawn).not.toContain('OLD-A')
    expect(own.get(A.rowId)?.row_id).toBe('OLD-A')
  })

  it('Withdraw the batch withdraws every line of it the viewer holds, and only those', async () => {
    const { w, own } = writesFor(new Map([[A.rowId, mine(A, 'X1', 95_000, BATCH)], [B.rowId, mine(B, 'X2', 190_000, BATCH)], [C.rowId, mine(C, 'Y', 40_000, 'T~zz99yy~Store=LKS')]]))
    await w.withdrawBatch(BATCH)
    expect(saves.map(s => [s.row_id, s.change_status])).toEqual([['X1', 'withdrawn'], ['X2', 'withdrawn']])
    expect([...own.keys()]).toEqual([C.rowId])
  })
})

// A total's days moved by a percent: one day change per line and day, all sharing the batch, beside the month's
describe("a total's days (day changes)", () => {
  const dayWrites = (ownDays = new Map<string, ChangeRow>(), own = new Map<string, ChangeRow>()) => {
    const rows = new Map<string, ChangeRow>()
    for (const r of [...own.values(), ...ownDays.values()]) rows.set(r.row_id, r)
    return { w: chainWrites('u_omar', 'Store Manager', rows, own, () => undefined, ownDays), own, ownDays }
  }
  const items = [{ l: A, date: '2026-12-18', engine: 3000 }, { l: B, date: '2026-12-18', engine: 6000 }, { l: A, date: '2026-12-19', engine: 5000 }]

  it('saves a day change of the % per line and day, with its day, the batch, the reasons and comment, final', async () => {
    const { w, ownDays } = dayWrites()
    const made = await w.proposeDays(items, 10, ['festival_or_event'], 'Christmas week', BATCH)
    expect(saves).toHaveLength(3)
    for (const s of saves) expect(s).toMatchObject({ change_scope: 'day', change_method: 'percent', change_percent: 10, change_batch: BATCH, change_status: 'approved',
      explanation: 'Christmas week', reasons: [{ reason_code: 'festival_or_event' }], replaces_change: null })
    expect(saves.map(s => [s.subcategory_name, s.forecast_date])).toEqual([['a', '2026-12-18'], ['b', '2026-12-18'], ['a', '2026-12-19']])
    expect(made).toEqual([
      { line: A.rowId, date: '2026-12-18', engine: 3000, value: 3300, batch: BATCH },
      { line: B.rowId, date: '2026-12-18', engine: 6000, value: 6600, batch: BATCH },
      { line: A.rowId, date: '2026-12-19', engine: 5000, value: 5500, batch: BATCH }])
    expect(ownDays.size).toBe(3)
  })

  it("leaves the line's month change alone, and replaces the viewer's earlier change on the same day once all are saved", async () => {
    const month = mine(A, 'M1', 90_000), before = { ...mine(A, 'D0', 2000), change_scope: 'day', forecast_date: '2026-12-18' } as ChangeRow
    const { w, own, ownDays } = dayWrites(new Map([[`${A.rowId}|2026-12-18`, before]]), new Map([[A.rowId, month]]))
    await w.proposeDays(items, 10, [], 'Up', BATCH)
    expect(saves[0]).toMatchObject({ forecast_date: '2026-12-18', replaces_change: 'D0' })
    expect(saves.at(-1)).toEqual({ row_id: 'D0', updated_at: 'u0', change_status: 'withdrawn' })
    expect(saves.filter(s => s.row_id === 'M1')).toEqual([])
    expect(own.get(A.rowId)?.row_id).toBe('M1')
    expect(ownDays.get(`${A.rowId}|2026-12-18`)?.row_id).not.toBe('D0')
  })

  it('saves all or none: one refused day withdraws the days already saved, and says why', async () => {
    refuse = row => (row.subcategory_name === 'b' ? 'Store Manager covers North; b is outside it' : null)
    const { w, ownDays } = dayWrites()
    await expect(w.proposeDays(items, 10, [], 'Up', BATCH)).rejects.toThrow(/outside it/)
    const withdrawn = saves.filter(s => s.change_status === 'withdrawn').map(s => s.row_id)
    const made = saves.filter(s => s.change_scope === 'day').length
    expect(withdrawn).toHaveLength(made)
    expect(ownDays.size).toBe(0)
  })

  it('Withdraw the batch withdraws its day changes too, and only those', async () => {
    const day = (id: string, date: string, batch: string) => ({ ...mine(A, id, 1), change_scope: 'day', forecast_date: date, change_batch: batch }) as ChangeRow
    const ownDays = new Map([[`${A.rowId}|2026-12-18`, day('D1', '2026-12-18', BATCH)], [`${A.rowId}|2026-12-19`, day('D2', '2026-12-19', 'T~zz99zz~Store=LKS')]])
    const { w } = dayWrites(ownDays)
    await w.withdrawBatch(BATCH)
    expect(saves).toEqual([{ row_id: 'D1', updated_at: 'u0', change_status: 'withdrawn' }])
    expect([...ownDays.keys()]).toEqual([`${A.rowId}|2026-12-19`])
  })
})

describe("the viewer's own changes, as the page reads them back", () => {
  it('keeps a day change beside the line\'s month change, never in its place', async () => {
    const { loadViewerState } = await import('./chainWrites')
    const row = (id: string, more: Record<string, unknown>) => ({ ...mine(A, id, 0), change_scope: 'month', explanation: '', engine_value_before_tax: 100_000, ...more })
    api.listReview.mockImplementation(async (table: string) => (table === 'forecasting.forecast_change' ? [
      row('M1', { changed_value_before_tax: 90_000 }),
      row('D1', { change_scope: 'day', forecast_date: '2026-12-19', engine_value_before_tax: 5000, changed_value_before_tax: 5500, change_batch: BATCH }),
    ] : []))
    api.listWhere.mockResolvedValue([])
    api.rowPeople.mockResolvedValue({})
    const v = await loadViewerState(['r'], [A], 'u_omar')
    expect(v.own.get(A.rowId)?.row_id).toBe('M1')
    expect(v.state.answers[A.rowId]).toMatchObject({ value: 90_000 })
    expect(v.ownDays.get(`${A.rowId}|2026-12-19`)?.row_id).toBe('D1')
    expect(v.state.days).toEqual({ [A.rowId]: [{ line: A.rowId, date: '2026-12-19', engine: 5000, value: 5500, batch: BATCH }] })
  })
})
