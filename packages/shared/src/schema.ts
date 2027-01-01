import { calendarDay, isCalendarDay } from './dates'
import { z } from 'zod'
import './zod-messages'

// A fixed reading contract, not a layout language. Values remain plain text.
export const readingPresentationSchema = z.strictObject({
  title: z.string().min(1),
  headers: z.array(z.string().min(1)),
  body: z.string().min(1),
  attachment_names: z.string().min(1).optional(),
  notice: z.string().min(1).optional(),
})
export type ReadingPresentation = z.infer<typeof readingPresentationSchema>

// META-013: one zod schema generated from Table metadata, used by the
// server's row engine and the Admin form views.

export interface ColumnDef {
  column_name: string
  column_type: string
  reference_table?: string | null
  choices?: string | null
  choice_labels?: Record<string, string> | null
  row_table?: string | null
  reqd?: boolean
  label?: string | null
}

/** #2001: the column types worked out from another Table each time a row is read. A Lookup shows a value of the row a
 *  Reference points at; a Count, how many rows of a Table point here. Nothing is stored for either, and nobody types one. */
export const WORKED_OUT_COLUMN_TYPES = ['Lookup', 'Count'] as const
export type WorkedOutKind = (typeof WORKED_OUT_COLUMN_TYPES)[number]

/** A column as either end names it. A Table's definition gives a Lookup or a Count as its `column_type`. A Table's
 *  description, which screens and agents draw from, gives one as the column it shows (a Lookup of a date is a date, a
 *  Count a whole number), read-only, with `worked_out` saying which it is. */
interface MaybeWorkedOut {
  column_type: string
  worked_out?: string | null
  lookup_reference?: string | null
  lookup_column?: string | null
  count_table?: string | null
  count_reference?: string | null
  count_filters?: unknown
}
export function workedOutKind(column: MaybeWorkedOut): WorkedOutKind | null {
  const kind = column.worked_out ?? column.column_type
  return (WORKED_OUT_COLUMN_TYPES as readonly string[]).includes(kind) ? (kind as WorkedOutKind) : null
}
export const isWorkedOutColumn = (column: MaybeWorkedOut): boolean => workedOutKind(column) !== null

/** What a Lookup or a Count is worked out from, in words, for whoever asks what a Table holds; null for any other column. */
export function workedOutFrom(column: MaybeWorkedOut): string | null {
  const kind = workedOutKind(column)
  if (kind === 'Lookup') return `${column.lookup_column} of the row ${column.lookup_reference} points at`
  if (kind === 'Count')
    return `how many ${column.count_table} rows point here through ${column.count_reference}${Array.isArray(column.count_filters) && column.count_filters.length ? `, where ${JSON.stringify(column.count_filters)}` : ''}`
  return null
}

/** The column types a row stores no value of its own for: a Sub-table's rows are rows of another Table, the two
 *  breaks are layout, and a Lookup or a Count is worked out. The one list: a new such type is added here. */
export const NO_STORED_VALUE_TYPES: ReadonlySet<string> = new Set(['Sub-table', 'Section Break', 'Column Break', ...WORKED_OUT_COLUMN_TYPES])
const NO_VALUE_TYPES = NO_STORED_VALUE_TYPES

// A row arrives as JSON, so a function is never a value: it is a built-in
// that a column named after an Object.prototype key (constructor) inherited
// from a row that leaves the column out (#436).
const emptyToUndefined = (v: unknown) =>
  v == null || v === '' || typeof v === 'function' ? undefined : v

export interface SchemaOptions {
  /** A connected Table: its source holds each one-line text column's length
   *  and refuses an over-long value itself (#795). */
  sourceLimitsLength?: boolean
}

function baseSchema(f: ColumnDef, opts: SchemaOptions): z.ZodTypeAny {
  switch (f.column_type) {
    case 'Data':
      return opts.sourceLimitsLength ? z.string() : z.string().max(140)
    case 'Reference':
      return z.string().max(140)
    case 'Text':
    case 'Long Text':
    case 'Attach':
    case 'Attach Image':
      return z.string()
    case 'Int':
      // The bounds come before .int(): zod 4's .int() also refuses an unsafe
      // integer, and the first issue is the one reported. Every check names its
      // own message, so the schema's `error` is only ever the not-a-number one.
      return z.coerce
        .number({ error: 'must be a whole number' })
        .gte(Number.MIN_SAFE_INTEGER, 'integer out of range')
        .lte(Number.MAX_SAFE_INTEGER, 'integer out of range')
        .int('Expected integer, received float')
    case 'Float':
    case 'Currency':
      return z.coerce.number()
    case 'Check':
      return z.boolean()
    case 'Choice': {
      const choices = (f.choices ?? '')
        .split('\n')
        .map((o) => o.trim())
        .filter(Boolean)
      return choices.length
        ? z.enum(choices as [string, ...string[]])
        : z.string()
    }
    case 'Date':
      // Accept round-tripped values: DB date columns serialize as full ISO
      // timestamps; normalize them back to the date part.
      return z.preprocess(
        (v) => {
          // #387: a Date's calendar day, never toISOString() (that is the previous day east of UTC).
          if (v instanceof Date) return calendarDay(v)
          if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(0, 10)
          return v
        },
        z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/, 'must be a YYYY-MM-DD date')
          // A real calendar day (#387): Excel's fictitious 29-Feb-1900, 30-Feb, month 13 or year 0 are refused here, so a
          // dry run reports them instead of the database refusing the write.
          .refine((v) => {
            const [y, m, d] = v.split('-').map(Number)
            return isCalendarDay(y, m, d)
          }, 'is not a real calendar day'),
      )
    case 'Datetime':
      // Date.parse rolls 30-Feb into March; PostgreSQL refuses it. Check the day first (#387).
      return z.string().refine((v) => {
        const day = v.match(/^(\d{4})-(\d{2})-(\d{2})/)
        if (day && !isCalendarDay(Number(day[1]), Number(day[2]), Number(day[3]))) return false
        return !Number.isNaN(Date.parse(v))
      }, {
        message: 'must be a valid datetime',
      })
    case 'JSON':
      return z.unknown()
    default:
      return z.unknown()
  }
}

export function tableSchemaToZod(columns: ColumnDef[], opts: SchemaOptions = {}) {
  const shape: Record<string, z.ZodTypeAny> = {}
  for (const f of columns) {
    if (NO_VALUE_TYPES.has(f.column_type)) continue
    const base = baseSchema(f, opts)
    shape[f.column_name] = z.preprocess(
      // An empty string is a JSON value; only the form's empty box means clear.
      // An inherited function (#436) is still no value.
      f.column_type === 'JSON' ? (v) => (typeof v === 'function' ? undefined : v) : emptyToUndefined,
      f.reqd
        ? base
        : base.optional(),
    )
  }
  return z.object(shape)
}

// Flatten zod issues into a {column_name: message} map for the error envelope.
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? '_')
    if (!(key in fields)) fields[key] = issue.message
  }
  return fields
}
