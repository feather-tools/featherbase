import { Segmented } from './Segmented'
import { PERIODS, periodsIn, type Period } from './periods'

/**
 * Which days of a month a page shows: yesterday, the month to date, the whole month, or day by day. Only what the month
 * has is offered: a month that is over has no "to date", and one that has not begun has only its whole, so nothing is
 * drawn. `daysOf` says which days a choice has.
 */
export function PeriodChoice({ month, today, value, onChange }: { /** YYYY-MM */ month: string; /** YYYY-MM-DD, in the site's time: `todayIn`. */ today: string; value: Period; onChange: (period: Period) => void }) {
  const offered = periodsIn(month, today)
  return offered.length > 1 ? <Segmented label="Period" value={value} onChange={onChange} options={offered.map((period) => ({ value: period, label: PERIODS[period] }))} /> : null
}
