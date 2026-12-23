// #1666: a saved report by its name, on any app's page: a summary (its groups, totals and chart) or a script report, with
// its filters and its export. An app places it and declares nothing:
//
//   <SavedReport name="Stock by shelf" />
//
// Viewing only: a report is built, saved and pinned in the Admin. The reader needs read access to the report, as in the
// Admin, and its numbers come only from rows and columns they may read. Filters changed here are this visit's alone.
import { useState } from 'react'
import type { ListFilter as Filter } from 'shared'
import { CannotOpen } from './CannotOpen'
import { panelClasses } from './Card'
import type { ListTableMeta } from './list-columns'
import { usePlatformRead } from './platform'
import { metaPath, standingError } from './platform-reads'
import { ScriptReport } from './ScriptReport'
import { SummaryReport } from './SummaryReport'

interface ReportRow { report_type?: string | null; ref_table?: string | null; config?: { columns?: unknown; group_by?: unknown; filters?: unknown } | null }
type Heading = 'h1' | 'h2' | 'h3'

/** `heading`: the title's element, where the report is the whole page (`h1`). */
export function SavedReport(report: { name: string; heading?: Heading }) {
  // A white panel of its own, as the list has: its grey cards and controls would be lost on the page's canvas.
  return <section className={panelClasses('p-7')} aria-label={report.name}><ReportOf {...report} /></section>
}

function ReportOf({ name, heading }: { name: string; heading?: Heading }) {
  const { data, error, refresh } = usePlatformRead<ReportRow>(`/api/table/Report/${encodeURIComponent(name)}`)
  const refused = standingError(data, error)
  if (refused) return <CannotOpen what="report" error={refused} name={name} retry={() => void refresh()} />
  if (!data) return <p className="p-4 text-ink-subtle">Loading…</p>
  return data.report_type === 'Script Report'
    ? <ScriptReport name={name} heading={heading} />
    : <SavedSummary key={name} name={name} report={data} heading={heading} />
}

function SavedSummary({ name, report, heading }: { name: string; report: ReportRow; heading?: Heading }) {
  const { data: meta, error, refresh } = usePlatformRead<ListTableMeta>(metaPath(report.ref_table ?? ''))
  // The report's own filters until the person changes them here.
  const [changed, setChanged] = useState<Filter[] | null>(null)
  const refused = standingError(meta, error)
  if (refused) return <CannotOpen what="report" error={refused} name={name} retry={() => void refresh()} />
  if (!meta) return <p className="p-4 text-ink-subtle">Loading…</p>
  const { columns, group_by, filters } = report.config ?? {}
  return (
    <SummaryReport meta={meta} title={name} heading={heading} file={name}
      columns={Array.isArray(columns) ? columns.map(String) : null}
      groupBy={typeof group_by === 'string' ? group_by : ''}
      filters={changed ?? (Array.isArray(filters) ? filters as Filter[] : [])} onFilters={setChanged} />
  )
}
