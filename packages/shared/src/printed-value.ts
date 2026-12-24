import { fmtCurrency, fmtNumber } from './amounts'
import { choiceLabel } from './choice-label'
import { calendarDay, fmtCalendarDay, fmtInstantIST } from './dates'

// #1707: a printed record reads as the Admin shows it. One definition for the server's PDF and the Admin's
// print page, so the file and the page shown agree. An instant prints on India's clock, as the server's
// other printed times do (#465): a PDF has no reader's clock to follow.

export interface PrintedColumn {
  column_name: string
  column_type: string
  choice_labels?: Record<string, string> | null
}

export interface PrintSettings {
  currency: string
  currency_precision: number
  float_precision: number
}

/** A value as a printed record shows it; '' when there is none. */
export function printedValue(
  column: PrintedColumn | undefined,
  value: unknown,
  s: PrintSettings,
  t?: (text: string) => string,
): string {
  if (value == null || value === '') return ''
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN
  switch (column?.column_type) {
    case 'Currency':
      return Number.isFinite(n) ? fmtCurrency(n, s.currency_precision, s.currency) : String(value)
    case 'Float':
      return Number.isFinite(n) ? fmtNumber(n, s.float_precision) : String(value)
    case 'Date':
      return value instanceof Date || typeof value === 'string' ? fmtCalendarDay(value) : String(value)
    case 'Datetime':
      return value instanceof Date || typeof value === 'string' ? fmtInstantIST(value) : String(value)
    case 'Choice':
      return choiceLabel(String(value), column.choice_labels, t)
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value)
  }
}

/**
 * What a print format's `{{ name }}` reads: each of the row's columns as printed, and `{{ raw.name }}` the
 * value as stored, for a template that formats it itself. A key with no column (row_id) is as stored.
 */
export function printedFields(
  columns: readonly PrintedColumn[],
  row: Record<string, unknown>,
  s: PrintSettings,
  t?: (text: string) => string,
): Record<string, unknown> {
  const byName = new Map(columns.map((c) => [c.column_name, c]))
  const fields: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row)) {
    const column = byName.get(key)
    fields[key] = column && typeof value !== 'boolean' && column.column_type !== 'Sub-table' ? printedValue(column, value, s, t) : value
    // A day is stored as a day: the driver's UTC-midnight Date reads back as YYYY-MM-DD.
    fields[`raw.${key}`] = value instanceof Date ? (column?.column_type === 'Date' ? calendarDay(value) : value.toISOString()) : value
  }
  return fields
}
