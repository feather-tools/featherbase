// SET-004: global display settings drive how Date and Currency/Float values render across every list and form.
// #1665: the UI kit's, so a list on a package's page reads its values as the Admin's list does.
import { fmtCurrency, fmtDate, fmtDateTime, fmtNumber } from './format'

/** The instance's display settings, as /api/settings answers them. */
export interface DisplaySettings {
  app_name: string
  // 'dd-mon-yyyy' is the one display form (ADR 844); ISO stays machine-facing only.
  date_format: string
  currency: string
  currency_precision: number
  float_precision: number
}

// Reformat an ISO date (YYYY-MM-DD, or a Date column's UTC-midnight timestamp)
// for display as DD-Mon-YYYY. Reads the leading date parts directly, so the
// rendered day never drifts across timezones. `fmt` is the System Settings value; there
// is one display form today.
export function formatDate(value: unknown, _fmt: string): string {
  if (value == null || value === '') return ''
  const m = String(value).match(/^(\d{4}-\d{2}-\d{2})/)
  return m ? fmtDate(m[1]) : String(value)
}

// A Datetime is an instant: read it on the viewer's own clock, with its time,
// so an IST 02:00 is not shown as the previous UTC day (#390).
export function formatDateTime(value: unknown): string {
  if (value == null || value === '') return ''
  const d = value instanceof Date ? value : new Date(String(value))
  return Number.isNaN(d.getTime()) ? String(value) : fmtDateTime(d)
}

export function formatNumber(value: unknown, precision: number): string {
  if (value == null || value === '') return ''
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  return fmtNumber(n, precision)
}

export function formatCurrency(value: unknown, s: DisplaySettings): string {
  if (value == null || value === '') return ''
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  return fmtCurrency(n, s.currency_precision, s.currency)
}

// Column-type-aware display formatting used by list cells and read-only
// previews. Anything without special handling falls back to a plain string.
export function formatValue(columnType: string, value: unknown, s: DisplaySettings): string {
  if (value == null || value === '') return ''
  switch (columnType) {
    case 'Date':
      return formatDate(value, s.date_format)
    case 'Datetime':
      return formatDateTime(value)
    case 'Currency':
      return formatCurrency(value, s)
    case 'Float':
      return formatNumber(value, s.float_precision)
    case 'Check':
      return value ? '✓' : '✗'
    case 'JSON':
      return typeof value === 'string' ? value : JSON.stringify(value)
    default:
      return String(value)
  }
}

/** One list cell's words: a dash for nothing, Yes or No for a yes/no, else the value as the instance shows it. */
export function cellText(value: unknown, columnType: string, settings: DisplaySettings): string {
  if (value == null || value === '') return '—'
  // #1348 board 2: a yes/no reads Yes or No, in muted grey where it is drawn.
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return formatValue(columnType, value, settings) || '—'
}
