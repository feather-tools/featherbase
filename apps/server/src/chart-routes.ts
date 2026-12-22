import { Hono } from 'hono'
import { z } from 'zod'
import { stampsOf } from './act-as'
import { actorNames } from './actor-names'
import { AppError } from './errors'
import { getMeta, ROW_KEY } from './meta'
import { groupCount } from './query'
import { readForChart, runReportChart } from './report-chart'
import { rowTitles } from './row-titles'
import { who, type Env } from './route-context'
import { storedTable } from './views'

const table = z.object({
  table: z.string().min(1), group_by: z.string().min(1),
  filters: z.array(z.tuple([z.string(), z.string(), z.unknown()])).default([]),
})
const report = z.object({
  report: z.string().min(1), group_by: z.string().optional(), label_field: z.string().optional(), value_field: z.string().optional(),
})
const chart = z.union([table, report])

interface Bar { label: string; value: number; row_id?: string }

/** #1664: one chart's bars, for the Admin's dashboards and any package's page, counted from what this reader may
 *  read. `of`: a Table grouped by a Column, or a saved report. Where the bars stand for records of one Table, `table`
 *  names it; a bar then says the record's name, and its `row_id` when this reader may open it. */
export async function chartBars(of: unknown, user: string): Promise<{ data: Bar[]; table?: string }> {
  const asked = chart.safeParse(of)
  if (!asked.success) throw new AppError('ValidationError', 'Expected { table, group_by } or { report }')
  const spec = asked.data
  const { data, from, column } = 'table' in spec
    ? { data: await readForChart(spec.table, () => groupCount(spec.table, spec.group_by, spec.filters as [string, string, unknown][], user)), from: spec.table, column: spec.group_by }
    : await runReportChart(spec, user)
  // Whose records the bars are: the Table's own rows, the people its stamps name (created_by and the like), or a Reference.
  const meta = await getMeta(await storedTable(from))
  const target = column === ROW_KEY ? from : (stampsOf(meta) as readonly string[]).includes(column) ? 'Person'
    : meta.columns.find((c) => c.column_name === column && c.column_type === 'Reference')?.reference_table
  if (!target) return { data }
  // A Table without a title Column knows its rows by their ids.
  const ownIds = column === ROW_KEY && !meta.title_column
  const ids = [...new Set(data.map((bar) => bar.label).filter(Boolean))]
  const titles = new Map((await rowTitles(user, ids.map((row_id) => ({ table: target, row_id })))).map((row) => [row.row_id, row.title]))
  // As on the rows themselves (row-people.ts): a person on a row this reader may read is named, also where the reader
  // may not open their record.
  const names = target === 'Person' ? await actorNames(ids) : undefined
  return { table: target, data: data.map(({ label: id, value }) => ({
    label: (ownIds ? id : titles.get(id)) ?? (names && id ? names.get(id) ?? 'Unknown person' : id), value, ...(titles.has(id) ? { row_id: id } : {}),
  })) }
}

export const chartRoutes = new Hono<Env>()

chartRoutes.get('/api/chart', async (c) => {
  let of: unknown
  try { of = JSON.parse(c.req.query('of') ?? '') } catch { of = undefined }
  return c.json(await chartBars(of, who(c)))
})
