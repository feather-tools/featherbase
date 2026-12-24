import { describe, expect, it } from 'vitest'
import { printedFields, printedValue } from '../src'

const settings = { currency: 'INR', currency_precision: 2, float_precision: 3 }
const printed = (column_type: string, value: unknown) => printedValue({ column_name: 'x', column_type }, value, settings)

describe('a value on a printed record (#1707)', () => {
  it.each([
    ['nothing', 'Data', null, ''],
    ['an empty text', 'Currency', '', ''],
    ['a tick', 'Check', true, 'Yes'],
    ['no tick', 'Check', false, 'No'],
    ['an amount', 'Currency', '1234.5', '₹1,234.50'],
    ['an amount that is no number', 'Currency', 'n/a', 'n/a'],
    ['a decimal number', 'Float', 2.5, '2.500'],
    ['a decimal that is no number', 'Float', 'n/a', 'n/a'],
    ['a day', 'Date', '2026-12-24', '24-Dec-2026'],
    ['a day held as something else', 'Date', 20261224, '20261224'],
    ['a moment held as something else', 'Datetime', 5, '5'],
    ['text', 'Data', 'Salt', 'Salt'],
    ['a list', 'JSON', ['a', 1], '["a",1]'],
  ])('%s', (_name, type, value, shown) => expect(printed(type, value)).toBe(shown))

  it('a moment is on India\'s clock', () => {
    expect(printed('Datetime', '2026-12-24T20:30:00Z')).toBe(printed('Datetime', new Date('2026-12-24T20:30:00Z')))
    expect(printed('Datetime', '2026-12-24T20:30:00Z')).toMatch(/^25-Dec-2026/)
  })

  it('a choice prints its label', () => {
    expect(printedValue({ column_name: 'size', column_type: 'Choice', choice_labels: { L: 'Large' } }, 'L', settings)).toBe('Large')
  })
})

describe('what a print format reads', () => {
  it('each column as printed, and under raw as stored', () => {
    const day = new Date('2026-12-24T00:00:00Z'), moment = new Date('2026-12-24T20:30:00Z')
    const fields = printedFields([
      { column_name: 'cost', column_type: 'Currency' }, { column_name: 'bought', column_type: 'Date' },
      { column_name: 'seen', column_type: 'Datetime' }, { column_name: 'kept', column_type: 'Check' },
      { column_name: 'parts', column_type: 'Sub-table' },
    ], { row_id: 'A-1', cost: 1234.5, bought: day, seen: moment, kept: true, parts: [{ qty: 1 }] }, settings)
    expect(fields).toMatchObject({
      row_id: 'A-1', cost: '₹1,234.50', 'raw.cost': 1234.5, bought: '24-Dec-2026', 'raw.bought': '2026-12-24',
      'raw.seen': '2026-12-24T20:30:00.000Z', kept: true, parts: [{ qty: 1 }],
    })
  })
})
