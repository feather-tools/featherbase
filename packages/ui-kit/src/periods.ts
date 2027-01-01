// #2009: the days of a month people look at, as plain dates (YYYY-MM-DD) in the site's own time: no clock is read here,
// the caller says which day it is today.
export type Period = 'yesterday' | 'to_date' | 'full' | 'days'
export interface Days { from: string; to: string }
export const PERIODS: Record<Period, string> = { yesterday: 'Yesterday', to_date: 'Month To Date', full: 'Full Month', days: 'Day By Day' }

const dayAt = (day: string, by: number) => { const at = new Date(`${day}T00:00:00Z`); at.setUTCDate(at.getUTCDate() + by); return at.toISOString().slice(0, 10) }
/** The last day of a month (YYYY-MM). */
export const lastDayOf = (month: string) => `${month}-${String(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`

/** The days a period has in a month, or null where it has none there: nothing is over on a month's first day, and a month
 *  that is over has no "to date" besides its whole. Day by day has the days that are over. */
export function daysOf(period: Period, month: string, today: string): Days | null {
  const first = `${month}-01`, last = lastDayOf(month), yesterday = dayAt(today, -1), begun = yesterday >= first
  if (period === 'full') return { from: first, to: last }
  if (!begun) return null
  if (period === 'yesterday') return yesterday <= last ? { from: yesterday, to: yesterday } : null
  if (period === 'to_date') return yesterday < last ? { from: first, to: yesterday } : null
  return { from: first, to: yesterday < last ? yesterday : last }
}
/** What to offer for a month, from left to right. */
export const periodsIn = (month: string, today: string) => (Object.keys(PERIODS) as Period[]).filter((period) => daysOf(period, month, today))
