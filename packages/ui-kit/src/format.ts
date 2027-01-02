// Indian amount, count and date formatting — the one home for it in the web app
// (design-guards.test.ts forbids toLocale*String everywhere else).
//
// ADR 750 (JeyaramaGroup/data-warehouse docs/adr/adr-750-indian-number-formatting.md)
// splits amounts into two regimes, chosen from what the number is FOR, never from
// how big it is:
//   - fmtExact  — the PRECISION regime: exact ₹, Indian-grouped, 2 dp padded, never
//     scaled. For amounts that must foot against another column or are paid.
//   - fmtINR    — the READABLE regime: the lakh/crore ladder, for "how big is this?"
//     summaries. Siraj ruled on 22-Oct-2026 (#380) that the sales-target summary
//     and rows are this regime.
//
// ⛔ Never hand-roll `"₹" + (v / 1e5).toFixed(2) + "L"`. With no magnitude test
// ₹850 renders as "₹0.01L". That shipped in twelve surfaces, eleven of which
// should not have been scaling at all.

/** Exact ₹, Indian digit grouping, exactly 2 dp padded. Null-safe. */
export function fmtExact(x: number | null | undefined): string {
  if (x == null || Number.isNaN(x)) return '—'
  const sign = x < 0 ? '-' : ''
  return (
    sign +
    '₹' +
    Math.abs(x).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  )
}

/** Achievement percentage, one decimal, Indian-grouped. */
export function fmtPct(x: number | null | undefined): string {
  if (x == null || Number.isNaN(x) || !Number.isFinite(x)) return '—'
  return x.toLocaleString('en-IN', { maximumFractionDigits: 1 }) + '%'
}

/**
 * Readable ₹ (ADR 750 ladder): under ₹1,000 as is, under a lakh Indian-grouped
 * rupees, then `₹2.48 L` and `₹1.74 Cr`. Rounding happens before the rung is
 * chosen, so ₹99,999.60 reads ₹1.00 L, never ₹1,00,000. `signed` shows the
 * direction both ways (`+₹4,000`, `-₹41,000`); zero carries no sign.
 */
export function fmtINR(x: number | null | undefined, { signed = false }: { signed?: boolean } = {}): string {
  if (x == null || Number.isNaN(x) || !Number.isFinite(x)) return '—'
  const rupees = Math.round(Math.abs(x))
  const sign = rupees === 0 ? '' : x < 0 ? '-' : signed ? '+' : ''
  let body: string
  if (rupees < 1_00_000) body = rupees.toLocaleString('en-IN')
  else {
    const lakh = Math.round(rupees / 1_000) / 100
    const crore = Math.round(rupees / 1_00_000) / 100
    // A thousand crore and up keeps Indian grouping on the crore figure.
    body = lakh < 100 ? `${lakh.toFixed(2)} L` : `${crore.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Cr`
  }
  return `${sign}₹${body}`
}

/** A count or quantity: rounded first, Indian grouping, no unit, no ₹, never "-0". Null-safe. */
export function fmtCount(x: number | null | undefined, decimals = 0): string {
  if (x == null || Number.isNaN(x) || !Number.isFinite(x)) return '—'
  const scale = 10 ** decimals
  const rounded = Math.round(x * scale) / scale || 0 // `|| 0` turns -0 into 0
  return rounded.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: decimals })
}

/**
 * A value exactly as stored: Indian grouping and every significant digit it has,
 * never rounded, however small (1e-21 stays 0.000000000000000000001). ADR 750 evidence rule.
 */
export function fmtAsStored(x: number): string {
  return (x || 0).toLocaleString('en-IN', { maximumSignificantDigits: 21 })
}

/** "1,23,456", or "50 of 1,23,456" when only part of a set is shown. */
export function fmtShowing(shown: number, total: number): string {
  return shown === total ? fmtCount(total) : `${fmtCount(shown)} of ${fmtCount(total)}`
}

// fmtNumber and fmtCurrency live in shared, so the server prints amounts as the Admin shows them (#1707).
export { fmtCurrency, fmtNumber } from 'shared'

const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** A calendar heading: "October 2026". */
export function fmtMonthYear(d: Date): string {
  return `${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`
}

/**
 * A Date that stands for a day as DD-Mon-YYYY, read off whichever clock says
 * midnight: a Date built from local parts is local midnight, "2026-01-15" parses
 * to UTC midnight. The same rule as shared calendarDay(); never toISOString(),
 * which moves a local day east of UTC. (Since #387 the workbook parser hands
 * days over as YYYY-MM-DD text, which fmtDate formats directly.)
 */
export function fmtDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const localMidnight = d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0 && d.getMilliseconds() === 0
  const utcMidnight = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0 && d.getUTCMilliseconds() === 0
  if (!localMidnight && utcMidnight) return fmtDate(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`)
  return fmtDate(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** ISO day -> DD-Mon-YYYY (ADR 844). Slash forms are ambiguous and never used. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const [y, m, d] = iso.split('-')
  const month = MONTHS[Number(m) - 1]
  return month ? `${d}-${month}-${y}` : iso
}

/** Today (YYYY-MM-DD) in a time zone such as Asia/Kolkata. */
export const todayIn = (timeZone: string, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)

// `DD-Mon-YYYY HH:MM IST`: one definition, shared with the server (#465).
export { fmtInstantIST } from 'shared'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const localIsoDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** A day heading for a timeline: "Today", "Yesterday", else "Tue, 13-Oct-2026"
 *  (ADR 844's day form with the weekday), on the reader's own calendar. */
export function fmtTimelineDay(d: Date, now: Date = new Date()): string {
  const day = localIsoDay(d)
  if (day === localIsoDay(now)) return 'Today'
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)
  if (day === localIsoDay(yesterday)) return 'Yesterday'
  return `${WEEKDAYS[d.getDay()]}, ${fmtDate(day)}`
}

const WEEKDAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** A day without its year when that is the current one: "24-Dec", "30-Dec-2025" (reader's calendar). */
export function fmtShortDay(d: Date, now: Date = new Date()): string {
  const day = fmtDate(localIsoDay(d))
  return d.getFullYear() === now.getFullYear() ? day.slice(0, -5) : day
}

/** The heading over one day of a history (#1793): "Today, 24-Dec", "Yesterday, 23-Dec", "Monday, 21-Dec", "Tuesday, 30-Dec-2025". */
export function fmtDayHeading(d: Date, now: Date = new Date()): string {
  const near = fmtTimelineDay(d, now)
  return `${near === 'Today' || near === 'Yesterday' ? near : WEEKDAYS_LONG[d.getDay()]}, ${fmtShortDay(d, now)}`
}

/** The time of day a person says: "8:28 am", "12:05 pm" (reader's clock). */
export function fmtTimeOfDay(d: Date): string {
  return `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${d.getHours() < 12 ? 'am' : 'pm'}`
}

/** How long ago an instant was: "just now", "1 minute ago", "3 hours ago", "2 days ago". */
export function fmtAgo(value: string | Date, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(value).getTime()) / 60_000)
  const [n, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day']
  return n < 1 ? 'just now' : `${n} ${unit}${n === 1 ? '' : 's'} ago`
}

/** The day an instant falls on, as a grouping key (reader's calendar). */
export function timelineDayKey(d: Date): string {
  return localIsoDay(d)
}

/** A clock time inside a day group: "09:05" (24-hour, reader's clock). */
export function fmtClockTime(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** An instant as "21-Oct-2024 02:00": DD-Mon-YYYY and a 24-hour time, on the reader's clock (#390). */
export function fmtDateTime(d: Date): string {
  return `${fmtDate(localIsoDay(d))} ${fmtClockTime(d)}`
}

/**
 * When something happened, as "03-Nov-2026 12:55 IST": fmtDateTime on the
 * reader's clock, naming that clock's zone (UTC, GMT-5) so a time beside a row
 * agrees with the same event in the Admin home feed (#637).
 */
export function fmtInstant(value: string | Date | null | undefined): string {
  if (!value) return '—'
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const zone = new Intl.DateTimeFormat('en-IN', { timeZoneName: 'short' })
    .formatToParts(d)
    .find((p) => p.type === 'timeZoneName')?.value
  return zone ? `${fmtDateTime(d)} ${zone}` : fmtDateTime(d)
}

/** #1348: a run time held in milliseconds, in words a person reads: "0.5 s", "1.2 s", "1 min 5 s", "1 h 2 min". */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—'
  if (ms === 0) return '0 s'
  if (ms < 10_000) return `${Math.round(ms / 100) / 10} s`
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds} s`
  if (seconds < 3600) {
    const rest = seconds % 60
    return `${Math.floor(seconds / 60)} min${rest ? ` ${rest} s` : ''}`
  }
  const minutes = Math.round(ms / 60_000)
  const rest = minutes % 60
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`
}

/** #1349: a Table's label counted, as the count row reads it: "1 Plant", "3 Plants", "31 People", "214 Subcategories".
 *  English rules on the last word, with the irregular words Featherbase's Tables use. */
export function countedLabel(label: string, count: number): string {
  if (count === 1) return label
  const words = label.split(' ')
  const last = words.pop() ?? ''
  const lower = last.toLowerCase()
  const IRREGULAR: Record<string, string> = { person: 'people', child: 'children', staff: 'staff', data: 'data' }
  // A Table already named in the plural ("Assets") stays so; "Status" and "Glass" are singular.
  if (/[^su]s$/i.test(last)) return label
  const plural = IRREGULAR[lower] !== undefined ? IRREGULAR[lower]!.replace(/^./, (c) => (last[0] === last[0]!.toUpperCase() ? c.toUpperCase() : c))
    : /[^aeiou]y$/i.test(last) ? `${last.slice(0, -1)}ies`
    : /(s|x|z|ch|sh)$/i.test(last) ? `${last}es`
    : `${last}s`
  return [...words, plural].join(' ')
}
