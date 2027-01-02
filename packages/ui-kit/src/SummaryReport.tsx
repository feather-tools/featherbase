// RPT-001, #1666: the summary of one Table: its rows under groups, with counts and sums, a chart, filters and export. The
// Admin's summary screen draws it with the tools that build a report in its slots (`tools`, `chartTools`); an app's page
// shows a saved one through SavedReport, which has none.
//
// Every number is the server's, over every matching row this person may read (GET :summary, #330). A column they may not
// read (`readable_columns`) is left out of the columns; grouping or filtering by one would name other rows by the
// report's name, so such a report is not shown at all. The server refuses all three whatever this page asks.
import { useState, type ReactNode } from 'react'
import { UNSEEN_ROW, choiceLabel, type ListFilter as Filter } from 'shared'
import { cardClasses } from './Card'
import type { DisplaySettings } from './display-values'
import { fmtCount, fmtNumber } from './format'
import { dataColumns, withReadableColumns, type ListColumnDef, type ListTableMeta } from './list-columns'
import { AddFilterRow } from './ListFilterChips'
import { Notice } from './Notice'
import { usePlatformRead, type PlatformCalls } from './platform'
import { readRowTitles, rowsPath, standingError, titleKey, type RowRef } from './platform-reads'
import { RecordLink } from './RecordLink'
import { ReportExport } from './ReportExport'
import { useReportExport, type ReportCells } from './report-file'
import { linkTable, pickerBox, useLinkNames } from './TableList'
import { columnAlignClasses, kindOfColumnType, type ColumnKind } from './TableLook'

type Row = Record<string, unknown>

/** What a summary shows: `columns` null for the Table's own. */
export interface SummaryChoice { columns: string[] | null; groupBy: string; filters: Filter[] }

// #330: the server's totals over every matching row (GET :summary).
interface Totals { count: number; sums: Record<string, string | null>; groups: { value: string | null; count: number; sums: Record<string, string | null> }[] }
interface Group { key: string; list: Row[]; count: number; sums: Record<string, number> }

// The list path returns at most this many rows a page.
const PAGE = 500
const EMPTY_GROUP = '(empty)'
// A blank and a missing value are one group, on the server's side and the browser's.
const groupKey = (v: unknown) => (v == null || v === '' ? EMPTY_GROUP : String(v))
const NUMERIC = new Set(['Int', 'Float', 'Currency'])
const same = (text: string) => text

/** What a summary makes of a choice for this reader. */
export interface SummaryShape<C extends ListColumnDef = ListColumnDef> {
  /** The columns this reader may choose from. */
  available: C[]
  columns: string[]
  /** Those of `columns` that are summed. */
  numeric: string[]
  /** A chosen column this reader may not read was left out. */
  leftOut: boolean
  /** It groups or filters by a column this reader may not read, so it can't be shown to them. */
  closed: boolean
}
export function summaryShape<C extends ListColumnDef>(meta: ListTableMeta<C>, { columns: chosen, groupBy, filters }: SummaryChoice): SummaryShape<C> {
  const available = dataColumns(meta)
  const readable = meta.readable_columns && new Set(meta.readable_columns)
  // A column the Table no longer has is not this: the server's refusal then says so.
  const unread = (column: unknown) => !!readable && meta.columns.some((c) => c.column_name === column) && !readable.has(String(column))
  const flagged = available.filter((c) => c.in_list_view)
  const columns = chosen ? chosen.filter((c) => !unread(c)) : (flagged.length ? flagged : available.slice(0, 3)).map((c) => c.column_name)
  return {
    available, columns,
    numeric: columns.filter((c) => NUMERIC.has(available.find((a) => a.column_name === c)?.column_type ?? '')),
    leftOut: !!chosen && columns.length < chosen.length,
    closed: unread(groupBy) || filters.some((f) => unread(f[0])),
  }
}
/** The columns a summary's chart is drawn from: a bar per row, or per group. */
export function summaryChart({ columns, numeric }: SummaryShape, groupBy: string, chosenValue = '') {
  return { value: numeric.includes(chosenValue) ? chosenValue : numeric[0] ?? '', label: groupBy || columns.find((c) => !numeric.includes(c)) || columns[0] }
}

export interface SummaryReportProps extends SummaryChoice {
  meta: ListTableMeta
  onFilters: (filters: Filter[]) => void
  title: string
  heading?: 'h1' | 'h2' | 'h3'
  /** What the file is called; its Table's name without it. */
  file?: string
  chartValue?: string
  /** Beside the export buttons. */
  links?: ReactNode
  /** What builds a report, above the filters, and what the chart is drawn of and pinned to: the Admin's. */
  tools?: ReactNode
  chartTools?: ReactNode
  /** The filter row, where the page has its own way of picking a record. */
  filterRow?: (row: { filters: Filter[]; onChange: (filters: Filter[]) => void }) => ReactNode
  /** A choice's label in the person's language. */
  translate?: (text: string) => string
}

export function SummaryReport({
  meta, columns: chosen, groupBy, filters, onFilters, title, heading: Heading = 'h2', file, chartValue, links, tools, chartTools, filterRow, translate: t = same,
}: SummaryReportProps) {
  const table = meta.name
  const shape = summaryShape(meta, { columns: chosen, groupBy, filters })
  const { columns, numeric, closed, leftOut } = shape
  const columnOf = (name: string) => meta.columns.find((c) => c.column_name === name)
  const settings = usePlatformRead<DisplaySettings>('/api/settings')

  // A link to a row of any Table (#881) names its Table in another column.
  const besides = columns.flatMap((c) => columnOf(c)?.table_column ?? [])
  const listed = {
    fields: [...new Set(['row_id', ...columns, ...besides, ...(groupBy ? [groupBy] : [])])],
    filters,
    order_by: groupBy ? `${groupBy} asc` : 'updated_at desc',
  }
  const topics = { topics: [`list:${table}`] }
  const rows = usePlatformRead<{ data: Row[]; total: number }>(closed ? null : rowsPath(table, { ...listed, limit_page_length: PAGE }), topics)
  const rowsError = standingError(rows.data, rows.error)

  // #330: counts and sums over every matching row, not just the page shown. If the server can't total this Table (a
  // connected one with sums), the view falls back to totals over the rows it shows, and says so.
  const asked = new URLSearchParams()
  if (filters.length) asked.set('filters', JSON.stringify(filters))
  if (groupBy) asked.set('group_by', groupBy)
  if (numeric.length) asked.set('sums', JSON.stringify(numeric))
  const summary = usePlatformRead<Totals>(closed ? null : `/api/table/${encodeURIComponent(table)}:summary?${asked}`, topics)
  const summaryError = standingError(summary.data, summary.error)
  const totals = (!summaryError && summary.data) || null
  // Until the server's totals answer, none are shown, so a short page's sums never flash up as the total.
  const totalsPending = !totals && !summaryError

  const data = (!rowsError && rows.data?.data) || []
  const matching = rows.data?.total ?? 0

  // Rounded to the stored scale (Currency keeps 9 places), so float noise never shows.
  const sum = (list: Row[], col: string) => Number(list.reduce((acc, r) => acc + (Number(r[col]) || 0), 0).toFixed(9))
  const sumsOf = (list: Row[]) => Object.fromEntries(numeric.map((c) => [c, sum(list, c)]))
  // #2001: the server gives no total (null) for a Count this person may not work out; it stays empty, never 0.
  const numbersOf = (sums: Record<string, string | null>) => Object.fromEntries(numeric.map((c) => [c, sums[c] === null ? NaN : Number(sums[c] ?? 0)]))
  const grandOf = (list: Row[]) => (totals ? { count: totals.count, sums: numbersOf(totals.sums) } : { count: list.length, sums: sumsOf(list) })

  // What the table shows: each group with its rows on this page and its count and sums — the server's, over every
  // matching row, when it has them. Server groups in their order, merged where two land on one key; a group only the
  // browser has (a source that names it differently) is kept, so no row is ever dropped from the table or the file.
  function groupsOf(list: Row[]): Group[] {
    const byKey = new Map<string, Row[]>()
    for (const row of list) {
      const key = groupKey(row[groupBy])
      const held = byKey.get(key)
      if (held) held.push(row)
      else byKey.set(key, [row])
    }
    const out = new Map<string, { count: number; sums: Record<string, number> }>()
    for (const g of totals?.groups ?? []) {
      const key = groupKey(g.value)
      const prev = out.get(key)
      const sums = numbersOf(g.sums)
      out.set(key, prev
        ? { count: prev.count + g.count, sums: Object.fromEntries(numeric.map((c) => [c, prev.sums[c] + sums[c]])) }
        : { count: g.count, sums })
    }
    for (const [key, rowsOfKey] of byKey) if (!out.has(key)) out.set(key, { count: rowsOfKey.length, sums: sumsOf(rowsOfKey) })
    return [...out].map(([key, of]) => ({ key, list: byKey.get(key) ?? [], ...of }))
  }
  const groups = groupBy ? groupsOf(data) : []
  const grand = grandOf(data)

  // RPT-006: grouped, a bar per group, sized by its count; ungrouped, a bar per row on the page, sized by its value. This
  // counts what GET /api/chart counts for the pinned chart, which also puts the largest first.
  const chart = summaryChart(shape, groupBy, chartValue)
  const chartColumn = columnOf(chart.label)
  const bars: { label: string; value: number; row: Row }[] = groupBy
    ? groups.map((g) => ({ label: g.key === EMPTY_GROUP ? '' : g.key, value: g.count, row: { [groupBy]: g.key } }))
    : data.map((row) => ({ label: row[chart.label] == null ? '' : String(row[chart.label]), value: Number(row[chart.value]) || 0, row }))
  const longest = bars.reduce((m, bar) => Math.max(m, bar.value), 0) || 1

  // The records the page names: a link column's values and the groups they make.
  function recordOf(column: ListColumnDef | undefined, row: Row): RowRef | null {
    const value = column && row[column.column_name]
    const into = column && value != null && value !== '' && value !== EMPTY_GROUP ? linkTable(column as Parameters<typeof linkTable>[0], row) : null
    return into ? { table: into, row_id: String(value) } : null
  }
  const recordsIn = (list: Row[], of: Group[]): RowRef[] => [
    ...list.flatMap((row) => columns.flatMap((c) => recordOf(columnOf(c), row) ?? [])),
    ...of.flatMap((g) => recordOf(columnOf(groupBy), { [groupBy]: g.key }) ?? []),
    ...(groupBy ? [] : list.flatMap((row) => recordOf(chartColumn, row) ?? [])),
  ]
  const names = useLinkNames(recordsIn(data, groups))

  const label = (column: string) => columnOf(column)?.label ?? column
  /** A stored value in words: a choice by its label. */
  const words = (value: string, column: ListColumnDef | undefined) => (column?.column_type === 'Choice' ? choiceLabel(value, column.choice_labels, t) : value)
  /** A value of `column` on the page: a record by its name, as a link where this person may open it. */
  function shown(value: string, column: ListColumnDef | undefined, row: Row): ReactNode {
    const record = recordOf(column, row)
    if (!record) return words(value, column)
    const name = names.get(titleKey(record))
    if (name === undefined) return <span className="text-ink-subtle">…</span>
    return <RecordLink table={record.table} rowId={record.row_id} name={name ?? UNSEEN_ROW} canOpen={name !== null} />
  }
  /** A bar's name: a bar per row is that row, so its name leads there unless it names a record of its own. */
  const barName = ({ label, row }: { label: string; row: Row }) => (groupBy || recordOf(chartColumn, row)
    ? shown(label, chartColumn, row)
    : <RecordLink table={table} rowId={String(row.row_id)} name={words(label, chartColumn)} />)
  function cell(row: Row, name: string): ReactNode {
    const v = row[name]
    if (v == null || v === '') return '—'
    if (typeof v === 'boolean') return v ? '✓' : ''
    return shown(String(v), columnOf(name), row)
  }

  // Every matching row for the export. Pages are read in row-id order, which is unique, so no row repeats or goes missing
  // at a page boundary when many rows tie on the view's own sort; the view's order is restored afterwards.
  async function allRows(calls: PlatformCalls): Promise<Row[]> {
    if (rows.data && !rowsError && data.length >= matching) return data
    const all: Row[] = []
    for (let start = 0; ; start += PAGE) {
      const page = await calls.get<{ data: Row[]; total: number }>(rowsPath(table, {
        fields: groupBy ? listed.fields : [...new Set([...listed.fields, 'updated_at'])],
        filters, order_by: 'row_id asc', limit_start: start, limit_page_length: PAGE,
      }))
      all.push(...page.data)
      if (page.data.length < PAGE || all.length >= page.total) break
    }
    // Grouped, the groups take the server's order and rows keep row-id order inside each; ungrouped, newest change
    // first, as on screen.
    if (!groupBy) all.sort((a, b) => Date.parse(String(b.updated_at)) - Date.parse(String(a.updated_at)))
    return all
  }
  // RPT-003: what is on screen, in display order — each group's count and sums, its rows, then the grand total — with
  // every matching row, not only the first page (#330), and the names the screen shows. The totals are the server's when
  // it has them, otherwise sums over every exported row.
  async function cells(calls: PlatformCalls): Promise<ReportCells> {
    const list = await allRows(calls)
    const all = groupBy ? groupsOf(list) : []
    const titles = await readRowTitles(calls, recordsIn(list, all))
    const text = (value: string, column: ListColumnDef | undefined, row: Row) => {
      const record = recordOf(column, row)
      return record ? titles.get(titleKey(record)) ?? UNSEEN_ROW : words(value, column)
    }
    const member = (row: Row) => [String(row.row_id), ...columns.map((c) => {
      const v = row[c]
      return v == null || v === '' ? '' : typeof v === 'boolean' ? String(v) : text(String(v), columnOf(c), row)
    })]
    const totalled = (of: { count: number; sums: Record<string, number> }, name: string) =>
      [`${name} (${fmtCount(of.count)})`, ...columns.map((c) => (numeric.includes(c) && !Number.isNaN(of.sums[c]) ? of.sums[c] : ''))]
    return [
      ['Name', ...columns.map(label)],
      ...(groupBy ? all.flatMap((g) => [totalled(g, text(g.key, columnOf(groupBy), { [groupBy]: g.key })), ...g.list.map(member)]) : list.map(member)),
      ...(list.length && numeric.length ? [totalled(grandOf(list), 'Total')] : []),
    ]
  }
  const file_ = useReportExport(file ?? `${table}-report`, cells, { table })

  const kindOf = (c: string) => kindOfColumnType(columnOf(c)?.column_type)
  const fmt = (v: number) => (totalsPending ? '…' : Number.isNaN(v) ? '' : Number.isInteger(v) ? fmtCount(v) : fmtNumber(v, 2))
  const bodyRow = (row: Row) => (
    <tr key={String(row.row_id)} className="border-t border-border" data-testid="report-row">
      <td className="px-3 py-1.5"><RecordLink table={table} rowId={String(row.row_id)} name={String(row.row_id)} /></td>
      {columns.map((c) => <td key={c} className={`px-3 py-1.5 ${columnAlignClasses(kindOf(c))}`}>{cell(row, c)}</td>)}
    </tr>
  )
  return (
    <div data-testid="report-view">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <Heading className="text-xl font-semibold text-ink">{title}</Heading>
          {!closed && !rowsError && (
            <span className="text-xs text-ink-muted" data-testid="report-total">{rows.data ? `${fmtCount(matching)} rows` : 'Loading…'}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!closed && <ReportExport onExport={(format) => void file_.run(format)} disabled={file_.exporting} />}
          {links}
        </div>
      </div>

      {tools}
      {/* Closed on an app's page, where nothing can change what it groups by, there is nothing to filter. */}
      {(!closed || tools) && (filterRow
        ? filterRow({ filters, onChange: onFilters })
        : <AddFilterRow meta={withReadableColumns(meta)} filters={filters} onChange={onFilters} settings={settings.data} linkBox={pickerBox} translate={t} />)}

      {file_.error && <Notice tone="negative" className="mb-3">{file_.error}</Notice>}
      {leftOut && !closed && (
        <div className="mb-3" data-testid="report-left-out">
          <Notice>This report has a column you may not read. It is left out here and in the export.</Notice>
        </div>
      )}
      {/* #330: say when the table lists only part of the matching rows, and what the totals cover. */}
      {matching > data.length && !rowsError && !totalsPending && (
        <div className="mb-3" data-testid="report-shown-note">
          <Notice>
            Showing the first {fmtCount(data.length)} of {fmtCount(matching)} rows.{' '}
            {totals
              ? `The counts, totals, chart and export cover all ${fmtCount(matching)}.`
              : `The counts and totals cover only these ${fmtCount(data.length)}; the export has all ${fmtCount(matching)}.`}
          </Notice>
        </div>
      )}

      {/* #1133: a refused rows request is an error, not an empty Table. */}
      {closed ? (
        <div data-testid="report-closed"><Notice>This report can’t be shown to you: it groups or filters by a column you may not read.</Notice></div>
      ) : rowsError ? (
        <Notice tone="negative">This report could not be loaded: {rowsError.message}</Notice>
      ) : (
        <div className={cardClasses('overflow-x-auto')}>
          <table className="w-full text-sm" data-testid="report-table">
            <thead className="bg-subtle text-xs text-ink-muted">
              <tr>
                <th className={`px-3 py-2 font-medium ${columnAlignClasses()}`}>Name</th>
                {columns.map((c) => (
                  <th key={c} className={`px-3 py-2 font-medium ${columnAlignClasses(kindOf(c))}`} data-testid={`report-head-${c}`}>{label(c)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groupBy
                ? groups.map((g) => (
                    <ReportGroup key={g.key} group={g} label={shown(g.key, columnOf(groupBy), { [groupBy]: g.key })}
                      columns={columns} numeric={numeric} kindOf={kindOf} fmt={fmt} bodyRow={bodyRow} />
                  ))
                : data.map(bodyRow)}
              {data.length > 0 && numeric.length > 0 && (
                <tr className="border-t-2 border-border-control bg-subtle font-medium" data-testid="report-grand-total">
                  <td className="px-3 py-1.5">Total ({fmt(grand.count)})</td>
                  {columns.map((c) => (
                    <td key={c} className={`px-3 py-1.5 ${columnAlignClasses(kindOf(c))}`} data-testid={`grand-sum-${c}`}>
                      {numeric.includes(c) ? fmt(grand.sums[c]) : ''}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
          {data.length === 0 && <p className="px-3 py-6 text-center text-sm text-ink-subtle">{rows.data ? 'No rows' : 'Loading…'}</p>}
        </div>
      )}

      {/* RPT-006: the chart of what the report shows. */}
      {!closed && !rowsError && (
        <div className={cardClasses('mt-4 p-4')} data-testid="report-chart">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-medium text-ink">Chart</div>
            {chartTools}
          </div>
          <div className="space-y-2">
            {bars.map((bar, i) => (
              <div key={`${bar.label}-${i}`} className="flex items-center gap-2" data-testid={`chart-bar-${bar.label}`}>
                <div className="w-24 shrink-0 truncate text-xs text-ink-muted">{bar.label ? barName(bar) : '—'}</div>
                <div className="h-5 flex-1 rounded bg-subtle">
                  <div className="h-5 rounded bg-action" style={{ width: `${Math.round((bar.value / longest) * 100)}%`, minWidth: bar.value ? '2px' : 0 }} />
                </div>
                <div className="w-10 shrink-0 text-right text-xs tabular-nums text-ink" data-testid={`chart-bar-value-${bar.label}`}>{bar.value}</div>
              </div>
            ))}
            {bars.length === 0 && <div className="text-sm text-ink-subtle">No data</div>}
          </div>
        </div>
      )}
    </div>
  )
}

function ReportGroup({ group, label, columns, numeric, kindOf, fmt, bodyRow }: {
  group: Group
  label: ReactNode
  columns: string[]
  numeric: string[]
  kindOf: (column: string) => ColumnKind
  fmt: (v: number) => string
  bodyRow: (row: Row) => ReactNode
}) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <tr className="cursor-pointer border-t border-border bg-action-tint/60" data-testid="group-header" data-group={group.key} onClick={() => setOpen((o) => !o)}>
        <td className="px-3 py-1.5 font-medium text-ink">
          {/* The row takes the click; the arrow is what the keyboard reaches. */}
          <button type="button" aria-expanded={open} aria-label="Rows of this group" className="mr-1 inline-block w-3 text-left text-ink-subtle">{open ? '▾' : '▸'}</button>
          {/* A group named by a record: its link opens the record and leaves the group as it is. */}
          <span onClick={(e) => { if ((e.target as Element).closest('a')) e.stopPropagation() }}>{label}</span>{' '}
          <span data-testid="group-count">({fmt(group.count)})</span>
        </td>
        {columns.map((c) => (
          <td key={c} className={`px-3 py-1.5 font-medium ${columnAlignClasses(kindOf(c))}`} data-testid={`group-sum-${c}`}>
            {numeric.includes(c) ? fmt(group.sums[c]) : ''}
          </td>
        ))}
      </tr>
      {open && group.list.map(bodyRow)}
    </>
  )
}
