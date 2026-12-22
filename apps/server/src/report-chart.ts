import { AppError } from './errors'
import { getMeta, ROW_KEY } from './meta'
import { getDoc, saveDoc } from './document'
import { openReport, runReportRows } from './auto-email-report'
import { groupCount } from './query'
import { storedTable } from './views'

// RPT-006: derive a { label, value }[] chart series from a saved report's rows,
// and pin such a chart onto a Dashboard so it renders alongside its cards.

interface ReportChartSpec {
  report: string
  label_field?: string
  value_field?: string
  group_by?: string
}

function isNumeric(v: unknown): boolean {
  return v != null && v !== '' && !Number.isNaN(Number(v))
}

// Choose sensible defaults: the label is the first non-`name` column, the value
// is the first column whose data is numeric.
function pickFields(
  columns: string[],
  rows: Record<string, unknown>[],
  spec: ReportChartSpec,
): { labelField: string; valueField: string } {
  const labelField = spec.label_field ?? columns.find((c) => c !== ROW_KEY) ?? columns[0]
  const valueField =
    spec.value_field ??
    columns.find((c) => c !== labelField && rows.some((r) => isNumeric(r[c]))) ??
    columns.find((c) => c !== labelField) ??
    columns[0]
  return { labelField, valueField }
}

/** Counting or listing rows of `table` for a chart. A Column the Table has and this reader may not read is refused as
 *  not theirs to see, not as unknown: the Table's own description already lists it. */
export async function readForChart<T>(table: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read()
  } catch (error) {
    if (!(error instanceof AppError) || !/^Unknown .+ field$/.test(error.message)) throw error
    const has = new Set((await getMeta(await storedTable(table))).columns.map((c) => c.column_name))
    const closed = Object.keys(error.fields ?? {}).filter((column) => has.has(column))
    if (!closed.length) throw error
    throw new AppError('PermissionError', `No read permission on ${closed.join(', ')} of ${table}`)
  }
}

/** A cell as a bar's label. A day reads as a day, as a Table's own chart says it. */
function labelOf(value: unknown): string {
  if (value instanceof Date) return value.toISOString().replace('T00:00:00.000Z', '')
  return value == null ? '' : String(value)
}

// Run the report and shape its rows into chart points. With `group_by`, the
// database counts every row the report matches, in groups, as it does for a
// Table's own chart; otherwise each row of the report's first page becomes a
// bar (label_field → value_field). Both read as the user. `from` and `column`
// say which Table's Column the labels are; a bar that is one row has its `row_id`.
export async function runReportChart(
  spec: ReportChartSpec,
  user: string,
): Promise<{ data: { label: string; value: number; row_id?: string }[]; from: string; column: string }> {
  const { refTable: from, cfg } = await openReport(spec.report, user)
  const { group_by } = spec
  if (group_by) return { from, column: group_by, data: await readForChart(from, () => groupCount(from, group_by, cfg.filters ?? [], user)) }

  const { rows, labelField, valueField } = await readForChart(from, async () => {
    const { columns, rows } = await runReportRows(spec.report, user)
    const fields = pickFields(columns, rows, spec)
    // A list leaves out a Column its reader may not read; bars without names or values would not say so.
    for (const field of Object.values(fields)) if (rows.length && !(field in rows[0]))
      throw new AppError('ValidationError', 'Unknown chart field', { [field]: `Unknown field ${field}` })
    return { rows, ...fields }
  })
  return {
    from, column: labelField,
    data: rows.map((r) => ({
      label: labelOf(r[labelField]),
      value: isNumeric(r[valueField]) ? Number(r[valueField]) : 0,
      row_id: String(r[ROW_KEY]),
    })),
  }
}

interface DashboardChart {
  label: string
  report: string
  label_field?: string
  value_field?: string
  group_by?: string
}
interface DashboardConfig {
  cards?: unknown[]
  charts?: (DashboardChart | Record<string, unknown>)[]
}

// RPT-006: pin a report-driven chart onto a Dashboard's config.charts. Idempotent
// on the chart label (re-pinning updates in place). Goes through saveDoc, so the
// caller's write permission on Dashboard is enforced.
export async function pinChartToDashboard(
  dashboard: string,
  chart: DashboardChart,
  user: string,
): Promise<Record<string, unknown>> {
  if (!chart?.report || !chart?.label)
    throw new AppError('ValidationError', 'Expected chart { label, report }')
  const dash = await getDoc('Dashboard', dashboard, user)
  const cfgRaw = dash.config
  const config: DashboardConfig =
    typeof cfgRaw === 'string' ? (JSON.parse(cfgRaw || '{}') as DashboardConfig) : ((cfgRaw as DashboardConfig) ?? {})
  const charts = Array.isArray(config.charts) ? [...config.charts] : []
  const at = charts.findIndex((ch) => (ch as DashboardChart).label === chart.label)
  if (at >= 0) charts[at] = chart
  else charts.push(chart)
  const nextConfig = { ...config, charts }
  // Carry the loaded `updated_at` stamp so the optimistic-concurrency check on
  // the update passes; saveDoc normalizes it.
  return saveDoc('Dashboard', { row_id: dashboard, updated_at: dash.updated_at, config: nextConfig }, user)
}
