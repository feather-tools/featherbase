// UI-026, #1664: numbers, bar charts and whole saved dashboards, the same in the Admin and on any package's page. Each is
// computed when it is shown, by the server, from the rows and columns its reader may read. They read through the page's
// PlatformCalls (platform.ts), so a package places one and declares nothing.
import type { ReactNode } from 'react'
import { Button } from './Button'
import { cardClasses } from './Card'
import { fmtAsStored, fmtCount } from './format'
import { usePlatformRead } from './platform'
import { ProblemPage } from './ProblemPage'
import { RecordLink } from './RecordLink'

type Filter = [string, string, unknown]
/** A number: how many of a Table's rows match. */
export interface NumberSpec { label: string; table: string; filters?: Filter[] }
/** A bar chart of either a Table's rows counted by a Column, or a saved report: its rows counted by `group_by`, or one
 *  bar a row, from `label_field` and `value_field`. */
export type ChartSpec = { label: string } & (
  | { table: string; group_by: string; filters?: Filter[]; report?: undefined }
  | { report: string; group_by?: string; label_field?: string; value_field?: string })

/** The topic every number, chart and dashboard shares: `usePlatformChange()(CHARTS_TOPIC)` after a page changes a row
 *  they count, and they are read again. */
export const CHARTS_TOPIC = 'charts'
const FRESH = { topics: [CHARTS_TOPIC] }

const chartPath = ({ label: _label, ...of }: ChartSpec) => `/api/chart?of=${encodeURIComponent(JSON.stringify(of))}`
const numberPath = ({ table, filters = [] }: NumberSpec) =>
  `/api/table/${encodeURIComponent(table)}:count?filters=${encodeURIComponent(JSON.stringify(filters))}`

/** One read of numbers. An answer already shown stays when a later read merely fails (a dropped connection as the window
 *  regains focus); a refusal takes it away. */
function useNumbers<T>(path: string) {
  const { data, error, refresh } = usePlatformRead<T>(path, FRESH)
  const status = (error as { status?: number } | undefined)?.status
  return { data, refresh, error: data && !(status && status < 500) ? undefined : error }
}

/** Why a number or a chart isn't shown, in place of it; the page around it stays. */
function Why({ error, what, retry }: { error: Error; what: string; retry: () => Promise<void> }) {
  const status = (error as { status?: number }).status
  if (status === 403) return <p className="text-sm text-ink-muted">You can’t see this {what}.</p>
  // the platform's own words when it gave a reason (a report that was deleted, a column that was renamed)
  const words = status && status < 500 ? error.message : `This ${what} couldn’t be read.`
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-negative">
      {words} <Button onClick={() => void retry()}>Try again</Button>
    </div>
  )
}

/** One number with its label: how many rows of `table` match `filters`, of those this reader may read. */
export function NumberCard(spec: NumberSpec) {
  const { data, error, refresh } = useNumbers<{ count: number }>(numberPath(spec))
  return (
    <div className={cardClasses('p-4')} data-testid={`card-${spec.label}`}>
      <div className="text-sm text-ink-muted">{spec.label}</div>
      <div className="mt-1 text-3xl font-semibold text-ink" data-testid={`card-value-${spec.label}`}>
        {error ? '—' : data ? fmtCount(data.count) : '…'}
      </div>
      {error && <Why error={error} what="number" retry={refresh} />}
    </div>
  )
}

/** Rows counted, as a count; a report's own values, as they are stored. */
const valueText = (spec: ChartSpec, value: number) => (spec.report && !spec.group_by ? fmtAsStored(value) : fmtCount(value))

/** One bar chart. A bar that stands for a record is named by it and links to it. */
export function Chart(spec: ChartSpec) {
  const { data, error, refresh } = useNumbers<{ data: { label: string; value: number; row_id?: string }[]; table?: string }>(chartPath(spec))
  const bars = data?.data ?? []
  const max = bars.reduce((m, bar) => Math.max(m, bar.value), 0) || 1
  return (
    <div className={cardClasses('p-4')} data-testid={`chart-${spec.label}`}>
      <div className="mb-3 text-sm font-medium text-ink">{spec.label}</div>
      {error ? <Why error={error} what="chart" retry={refresh} />
        : !data ? <p className="text-sm text-ink-subtle">Loading…</p>
        : !bars.length ? <p className="text-sm text-ink-subtle">Nothing to show yet.</p>
        : <div className="space-y-2">
            {bars.map((bar, i) => (
              <div key={i} className="flex items-center gap-2" data-testid={`bar-${bar.label}`}>
                <div className="w-24 shrink-0 truncate text-xs text-ink-muted" title={bar.label || undefined}>
                  {data.table && bar.label
                    ? <RecordLink table={data.table} rowId={bar.row_id ?? bar.label} name={bar.label} canOpen={bar.row_id !== undefined} />
                    : bar.label || '—'}
                </div>
                <div className="h-5 flex-1 rounded bg-subtle">
                  <div className="h-5 rounded bg-action" style={{ width: `${Math.round((bar.value / max) * 100)}%`, minWidth: bar.value ? '2px' : 0 }} />
                </div>
                <div className="min-w-8 shrink-0 text-right text-xs tabular-nums text-ink" data-testid={`bar-value-${bar.label}`}>
                  {valueText(spec, bar.value)}
                </div>
              </div>
            ))}
          </div>}
    </div>
  )
}

interface Config { cards?: NumberSpec[]; charts?: ChartSpec[] }
/** What a dashboard's row holds; settings nobody can read count as none. */
function configOf(stored: Config | string | null | undefined): Config {
  if (typeof stored !== 'string') return stored ?? {}
  try { return (JSON.parse(stored || '{}') as Config | null) ?? {} } catch { return {} }
}

/** A saved dashboard, by its name. The reader needs read access to the dashboard itself; each number and chart in it is
 *  then theirs or says why not. `title`: the heading's element, where the dashboard is the whole page (`h1`).
 *  `problem` draws a dashboard that can't be opened, for a page with words and ways back of its own. */
export function Dashboard({ name, title: Title = 'h2', problem }: { name: string; title?: 'h1' | 'h2' | 'h3'; problem?: (error: Error, retry: () => void) => ReactNode }) {
  const { data, error, refresh } = useNumbers<{ row_id: string; label?: string; config?: Config | string }>(`/api/table/Dashboard/${encodeURIComponent(name)}`)
  const retry = () => void refresh()
  if (error) return <div data-testid="dashboard-error">{problem ? problem(error, retry) : <CannotOpen error={error} name={name} retry={retry} />}</div>
  if (!data) return <div className="p-4 text-ink-subtle">Loading…</div>
  const { cards = [], charts = [] } = configOf(data.config)
  return (
    <div data-testid="dashboard" className="space-y-6">
      <Title className="text-lg font-semibold text-ink" data-testid="dashboard-title">{data.label || data.row_id}</Title>
      {!cards.length && !charts.length && <p className="text-sm text-ink-subtle">This dashboard has no numbers or charts yet.</p>}
      {cards.length > 0 && (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4" data-testid="dashboard-cards">
          {cards.map((card, i) => <NumberCard key={i} {...card} />)}
        </div>
      )}
      {charts.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2" data-testid="dashboard-charts">
          {charts.map((chart, i) => <Chart key={i} {...chart} />)}
        </div>
      )}
    </div>
  )
}

function CannotOpen({ error, name, retry }: { error: Error; name: string; retry: () => void }) {
  const status = (error as { status?: number }).status
  if (status === 404) return <ProblemPage kind="not-found" title="This dashboard isn’t here" body={`There is no dashboard named “${name}”. It may have been deleted.`} action={null} />
  if (status === 403) return <ProblemPage kind="no-access" title="You can’t open this dashboard" body="Ask your administrator if you need it." action={null} />
  return <ProblemPage kind="failed" title="This dashboard couldn’t be opened" body="Try again in a moment." action={<Button onClick={retry}>Try again</Button>} />
}
