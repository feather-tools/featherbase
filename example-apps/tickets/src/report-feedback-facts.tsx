// A ticket raised from a report shows where it came from, in the report's own words, with a link back to the view the
// person was looking at. Shown to whoever reads the request; the report key stays out of sight.
import type { RecordData } from './api'
import { FactList, Part } from './layouts/TicketView'
import { REPORT_FEEDBACK_FIELDS, isLocalPath } from './report-feedback.ts'
import { display, time } from './ticket-words.ts'

export function ReportFeedbackFacts({ values }: { values: RecordData }) {
  const shown = REPORT_FEEDBACK_FIELDS.filter((f) => f.key !== 'report_key' && f.key !== 'view' && typeof values[f.key] === 'string' && values[f.key] !== '')
  return (
    <Part title="From The Report" testid="report-feedback-facts">
      <FactList facts={shown.map((f) => [f.label, f.key === 'report' && isLocalPath(values.view) ? <a className="text-action" href={values.view} data-testid="report-view-link">{String(values.report)}</a> : f.key === 'seen_at' ? time(values.seen_at) : display(values[f.key])])} />
    </Part>
  )
}
