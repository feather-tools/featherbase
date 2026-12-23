import { buttonClasses } from './Button'
import type { ReportFormat } from './report-file'

/** The two files a report is saved as. */
export function ReportExport({ onExport, disabled }: { onExport: (format: ReportFormat) => void; disabled?: boolean }) {
  return (['csv', 'xlsx'] as const).map((format) => (
    <button key={format} type="button" onClick={() => onExport(format)} disabled={disabled} className={buttonClasses()} data-testid={`export-${format}`}>
      {format.toUpperCase()}
    </button>
  ))
}
