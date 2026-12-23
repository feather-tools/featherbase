// #1666: a report's file, made in the page from the rows the server answered this person, so it holds what the page may
// show and nothing is asked of the server twice. The spreadsheet library is loaded only when an XLSX is asked for.
import { useState } from 'react'
import { usePlatform, type PlatformCalls } from './platform'
import { saveFile } from './save-file'

export type ReportCells = (string | number)[][]
export type ReportFormat = 'csv' | 'xlsx'

// A spreadsheet runs a CSV cell that starts like a formula, whoever typed it: a leading apostrophe keeps it text. A
// number is left as it is. (An XLSX cell says for itself that it is text.)
const asText = (value: string) => (/^[=+\-@\t\r]/.test(value) && Number.isNaN(Number(value)) ? `'${value}` : value)
function quoted(value: string | number): string {
  const text = typeof value === 'string' ? asText(value) : String(value)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

async function fileOf(cells: ReportCells, format: ReportFormat): Promise<Blob> {
  if (format === 'csv') return new Blob([cells.map((row) => row.map(quoted).join(',')).join('\n')], { type: 'text/csv' })
  const XLSX = await import('xlsx')
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(cells), 'Report')
  return new Blob([XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** One export at a time: a long report takes several reads. `log` names what was exported, for the Access Log (PLAT-007);
 *  a file already made is saved whether or not the log took it. */
export function useReportExport(name: string, cells: (calls: PlatformCalls) => Promise<ReportCells> | ReportCells, log: { table: string; row?: string }) {
  const calls = usePlatform()
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function run(format: ReportFormat) {
    setExporting(true)
    setError(null)
    try {
      saveFile(await fileOf(await cells(calls), format), `${name.toLowerCase().replace(/[\s\\/:*?"<>|]+/g, '-')}.${format}`)
      void calls.post('/api/access_log', { ...log, method: format }).catch(() => {})
    } catch (e) {
      setError(typeof (e as { status?: unknown } | null)?.status === 'number' ? `Export failed: ${(e as Error).message}` : 'Export failed')
    } finally {
      setExporting(false)
    }
  }
  return { run, exporting, error }
}
