import { describe, expect, it } from 'vitest'
import { fmtCurrency, fmtNumber } from '../src'

// Intl puts no-break spaces around a currency code.
const plain = (text: string) => text.replaceAll(/\s/g, ' ')

describe('amounts as a person reads them', () => {
  it('a number has Indian grouping and exactly the decimals asked for', () => {
    expect(fmtNumber(1234567.5, 2)).toBe('12,34,567.50')
    expect(fmtNumber(1234567.5, 0)).toBe('12,34,568')
  })

  it.each([
    ['rupees', 1234567.5, 2, 'INR', '₹12,34,567.50'],
    ['negative rupees: the sign leads', -1234, 2, 'INR', '-₹1,234.00'],
    ['rupees that round to nothing have no sign', -0.001, 2, 'INR', '₹0.00'],
    ['euros, as euro readers write them', 1234567.5, 2, 'EUR', '1.234.567,50 €'],
    ['a currency with no readers listed, the English way', 1234.5, 2, 'CAD', 'CA$1,234.50'],
    ['yen have no decimals, whatever the setting', 1234.4, 2, 'JPY', '￥1,234'],
    ['fewer decimals than the currency allows', 1234.4, 0, 'USD', '$1,234'],
    ['a code that is no currency stands beside the amount', 1234.5, 2, 'points', '1,234.50 points'],
    ['no currency at all', 1234.5, 2, '', '1,234.50'],
  ])('%s', (_name, amount, precision, currency, shown) => {
    expect(plain(fmtCurrency(amount, precision, currency))).toBe(shown)
  })
})
