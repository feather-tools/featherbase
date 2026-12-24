// A dashboard bar shows a count as a count, but a report value chart shows the
// field's value as stored: Codex on #386 caught fmtCount(value, 2) rounding a
// Float such as 1.2345 to 1.23.
import { expect, test } from 'vitest'
import { fmtAsStored } from '@featherbase/ui-kit'

test('a value as stored keeps every decimal, grouped the Indian way', () => {
  expect(fmtAsStored(1.2345)).toBe('1.2345')
  expect(fmtAsStored(1234567.891)).toBe('12,34,567.891')
  expect(fmtAsStored(1e-7)).toBe('0.0000001')
  expect(fmtAsStored(1e-21)).toBe('0.000000000000000000001')
  expect(fmtAsStored(-0.000123)).toBe('-0.000123')
  expect(fmtAsStored(-0)).toBe('0')
})
