import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link as RouterLink } from '@tanstack/react-router'
import {
  Notice, SummaryReport, buttonClasses, inputClasses, labelClasses, raisedClasses, summaryChart, summaryShape, withReadableColumns, type SummaryChoice,
} from '@featherbase/ui-kit'
import { ApiError, api, listResource } from '../lib/api'
import { useMeta } from '../lib/meta'
import { useI18n } from '../lib/i18n'
import { FilterBar, type Filter } from './ListFilters'

const GROUPABLE = new Set(['Choice', 'Reference', 'Data', 'Check'])

// RPT-002: the persisted shape of a summary view configuration.
interface ReportConfig {
  columns?: string[]
  group_by?: string
  filters?: Filter[]
}

// RPT-001: summary view, generic over every Table. The summary itself is the
// UI kit's (#1666), the same one an app's page shows; what builds a report is
// here: the column picker, group-by, saving and pinning its chart.
// RPT-002: the configuration can be saved as a named Report row and
// restored via ?report=<name>.
export function ReportView({
  table,
  report,
  onReportChange,
}: {
  table: string
  report?: string
  onReportChange?: (name: string | undefined) => void
}) {
  const { t } = useI18n()
  const meta = useMeta(table)
  const queryClient = useQueryClient()

  const [selected, setSelected] = useState<string[] | null>(null)
  const [groupBy, setGroupBy] = useState('')
  const [filters, setFilters] = useState<Filter[]>([])
  const [pickerOpen, setPickerOpen] = useState(false)
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [saveError, setSaveError] = useState<string | null>(null)
  // RPT-006: chart preview + pin-to-dashboard.
  const [chartValue, setChartValue] = useState('')
  const [pinDashboard, setPinDashboard] = useState('')
  const [pinMsg, setPinMsg] = useState<string | null>(null)

  // RPT-002: saved reports for this Table.
  const savedReports = useQuery({
    queryKey: ['saved-reports', table],
    queryFn: () =>
      listResource<{ row_id: string }>('Report', {
        filters: [['ref_table', '=', table]],
        fields: ['row_id'],
        order_by: 'row_id asc',
        limit_page_length: 100,
      }),
  })

  // RPT-006: dashboards available to pin a chart onto.
  const dashboards = useQuery({
    queryKey: ['dashboards-for-pin'],
    queryFn: () =>
      listResource<{ row_id: string }>('Dashboard', {
        fields: ['row_id'],
        order_by: 'row_id asc',
        limit_page_length: 100,
      }),
  })

  // RPT-002: opening ?report=<name> loads and applies the saved config.
  const savedDoc = useQuery({
    queryKey: ['report-doc', report],
    enabled: Boolean(report),
    queryFn: () => api.get<{ config?: ReportConfig }>(`/api/table/Report/${encodeURIComponent(report!)}`),
  })
  useEffect(() => {
    const cfg = savedDoc.data?.config
    if (!cfg) return
    if (Array.isArray(cfg.columns)) setSelected(cfg.columns)
    setGroupBy(typeof cfg.group_by === 'string' ? cfg.group_by : '')
    setFilters(Array.isArray(cfg.filters) ? cfg.filters : [])
  }, [savedDoc.data])

  if (meta.isLoading) return <p className="text-sm text-ink-subtle">Loading…</p>
  if (meta.isError || !meta.data) return <p className="text-sm text-negative">Cannot load {table}</p>

  const choice: SummaryChoice = { columns: selected, groupBy, filters }
  const shape = summaryShape(meta.data, choice)
  const { available, columns } = shape
  // RPT-006: the columns the chart is drawn from, and pinned with.
  const chartOf = summaryChart(shape, groupBy, chartValue)

  async function saveReport() {
    setSaveError(null)
    try {
      const config: ReportConfig = { columns, group_by: groupBy, filters }
      await api.post('/api/save_row', {
        table: 'Report',
        row: { row_id: saveName, ref_table: table, config },
      })
      await queryClient.invalidateQueries({ queryKey: ['saved-reports', table] })
      setSaveOpen(false)
      onReportChange?.(saveName)
      setSaveName('')
    } catch (err) {
      setSaveError(err instanceof ApiError ? err.message : 'Save failed')
    }
  }

  // RPT-006: pin the current report chart onto a dashboard. The pinned chart
  // references the saved Report by name and carries the same label/value/group
  // choice, so the dashboard reproduces exactly this chart from live data.
  async function pinChart() {
    setPinMsg(null)
    const chart = groupBy
      ? { label: report, report, group_by: groupBy }
      : { label: report, report, label_field: chartOf.label, value_field: chartOf.value }
    try {
      await api.post('/api/pin_chart_to_dashboard', { dashboard: pinDashboard, chart })
      setPinMsg(`Pinned to ${pinDashboard}`)
    } catch (err) {
      setPinMsg(err instanceof ApiError ? err.message : 'Pin failed')
    }
  }

  const label = (columnName: string) => available.find((f) => f.column_name === columnName)?.label ?? columnName

  const tools = (
    <>
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <div className="relative">
        <button
          onClick={() => setPickerOpen((o) => !o)}
          className={buttonClasses()}
          data-testid="report-columns"
        >
          Columns ({columns.length})
        </button>
        {pickerOpen && (
          <div className={raisedClasses('absolute z-10 mt-1 max-h-72 w-56 overflow-y-auto p-2')}>
            {available.map((f) => (
              <label
                key={f.column_name}
                className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-subtle"
              >
                <input
                  type="checkbox"
                  checked={columns.includes(f.column_name)}
                  data-testid={`report-col-${f.column_name}`}
                  onChange={(e) =>
                    setSelected(
                      e.target.checked
                        ? [...columns, f.column_name]
                        : columns.filter((c) => c !== f.column_name),
                    )
                  }
                />
                {f.label ?? f.column_name}
              </label>
            ))}
          </div>
        )}
      </div>

      <label className="flex items-center gap-2 text-sm text-ink-muted">
        Group by
        <select
          value={groupBy}
          onChange={(e) => setGroupBy(e.target.value)}
          className={inputClasses('w-44')}
          data-testid="report-groupby"
        >
          <option value="">None</option>
          {available
            .filter((f) => GROUPABLE.has(f.column_type))
            .map((f) => (
              <option key={f.column_name} value={f.column_name}>
                {f.label ?? f.column_name}
              </option>
            ))}
        </select>
      </label>

      {/* RPT-002: saved report picker + save */}
      <select
        value={report ?? ''}
        onChange={(e) => onReportChange?.(e.target.value || undefined)}
        className={inputClasses('w-48')}
        data-testid="saved-report-picker"
      >
        <option value="">Saved reports…</option>
        {savedReports.data?.data.map((r) => (
          <option key={r.row_id} value={r.row_id}>
            {r.row_id}
          </option>
        ))}
      </select>
      <div className="relative">
        <button
          onClick={() => setSaveOpen((o) => !o)}
          className={buttonClasses()}
          data-testid="report-save"
        >
          Save report
        </button>
        {saveOpen && (
          <div className={raisedClasses('absolute right-0 z-10 mt-1 w-64 p-3')}>
            <label className={labelClasses()}>Report name</label>
            <input
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              className={inputClasses('mb-2')}
              data-testid="report-save-name"
              placeholder="e.g. Open tickets by status"
            />
            {saveError && (
              <p className="mb-2 text-xs text-negative" data-testid="report-save-error">
                {saveError}
              </p>
            )}
            <button
              onClick={saveReport}
              disabled={!saveName.trim()}
              className={buttonClasses({ variant: 'primary', className: 'w-full justify-center' })}
              data-testid="report-save-confirm"
            >
              Save
            </button>
          </div>
        )}
      </div>
    </div>
    {/* Without this the Table's own summary would pass for the report asked for. */}
    {savedDoc.isError && (
      <div className="mb-3" data-testid="saved-report-refused">
        <Notice tone="negative">“{report}” can’t be opened: it isn’t here, or you may not read it. This is the Table’s own summary.</Notice>
      </div>
    )}
    </>
  )

  // RPT-006: what the chart is drawn of + pin to a dashboard
  const chartTools = (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {!groupBy && shape.numeric.length > 0 && (
          <label className="flex items-center gap-1 text-xs text-ink-muted">
            Value
            <select
              value={chartOf.value}
              onChange={(e) => setChartValue(e.target.value)}
              className={inputClasses('w-32')}
              data-testid="chart-value"
            >
              {shape.numeric.map((c) => (
                <option key={c} value={c}>
                  {label(c)}
                </option>
              ))}
            </select>
          </label>
        )}
        <select
          value={pinDashboard}
          onChange={(e) => setPinDashboard(e.target.value)}
          className={inputClasses('w-40')}
          data-testid="pin-dashboard"
        >
          <option value="">Dashboard…</option>
          {dashboards.data?.data.map((d) => (
            <option key={d.row_id} value={d.row_id}>
              {d.row_id}
            </option>
          ))}
        </select>
        <button
          onClick={pinChart}
          disabled={!report || !pinDashboard}
          className={buttonClasses()}
          data-testid="pin-chart"
          title={report ? 'Pin this chart to the selected dashboard' : 'Save the report first'}
        >
          Pin to dashboard
        </button>
      </div>
      {pinMsg && (
        <p className="w-full text-xs text-ink-muted" data-testid="pin-msg">
          {pinMsg}
        </p>
      )}
    </>
  )

  return (
    <SummaryReport
      {...choice}
      meta={meta.data}
      onFilters={setFilters}
      title={`${table} — Summary`}
      heading="h1"
      chartValue={chartValue}
      translate={t}
      tools={tools}
      chartTools={chartTools}
      filterRow={(row) => <FilterBar {...row} meta={withReadableColumns(meta.data)} />}
      links={
        <RouterLink
          to="/featherbase/admin/table/$table"
          params={{ table }}
          search={{ filters: undefined }}
          className={buttonClasses()}
          data-testid="report-to-list"
        >
          List view
        </RouterLink>
      }
    />
  )
}
