// #2009: the days each period has in a month, by the site's own day.
import { expect, test } from 'vitest'
import { daysOf, lastDayOf, periodsIn, todayIn } from '@featherbase/ui-kit'

test('a month under way', () => {
  expect(periodsIn('2026-12', '2026-12-13')).toEqual(['yesterday', 'to_date', 'full', 'days'])
  expect(daysOf('yesterday', '2026-12', '2026-12-13')).toEqual({ from: '2026-12-12', to: '2026-12-12' })
  expect(daysOf('to_date', '2026-12', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-12' })
  expect(daysOf('days', '2026-12', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-12' })
  expect(daysOf('full', '2026-12', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
})
test('on its first day, and before it, a month has only its whole', () => { for (const today of ['2026-12-01', '2026-11-20']) expect(periodsIn('2026-12', today)).toEqual(['full']) })
test('on its last day, all but that day is to date', () => expect(daysOf('to_date', '2026-12', '2026-12-31')).toEqual({ from: '2026-12-01', to: '2026-12-30' }))
test('a month that is over has no to date; its last day is yesterday only on the day after', () => {
  expect(periodsIn('2026-12', '2027-01-01')).toEqual(['yesterday', 'full', 'days'])
  expect(periodsIn('2026-12', '2027-01-02')).toEqual(['full', 'days'])
  expect(daysOf('days', '2026-12', '2027-03-02')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
})
test('February, in a leap year too', () => expect([lastDayOf('2027-02'), lastDayOf('2028-02')]).toEqual(['2027-02-28', '2028-02-29']))
test('the day is the site’s, not the computer’s', () => { const late = new Date('2026-12-31T19:00:00Z'); expect([todayIn('Asia/Kolkata', late), todayIn('UTC', late)]).toEqual(['2027-01-01', '2026-12-31']) })
