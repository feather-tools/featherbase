// RPT-005, #1666: a script report: its declared filters, the columns and rows its script answered, and their export. The
// same in the Admin and on an app's page. The server decides who may run it, and the script answers as that person.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { choiceLabel } from 'shared'
import { buttonClasses } from './Button'
import { CannotOpen } from './CannotOpen'
import { cardClasses } from './Card'
import { inputClasses, labelClasses } from './Field'
import { Notice } from './Notice'
import { usePlatform, usePlatformRead } from './platform'
import { standingError } from './platform-reads'
import { ReportExport } from './ReportExport'
import { useReportExport } from './report-file'
import { columnAlignClasses, kindOfValues, type ColumnKind } from './TableLook'

interface FilterDef {
  column_name: string
  label: string
  column_type: string
  choices?: string
  choice_labels?: Record<string, string> | null
  default?: unknown
}
interface ScriptReportMeta { name: string; filters: FilterDef[] }
interface Answer { columns: string[]; rows: Record<string, unknown>[] }
type Translate = (text: string) => string
const same: Translate = (text) => text

const ticked = (value: unknown) => value === true || value === 1 || value === '1'

function FilterControl({ def, id, value, onChange, t }: { def: FilterDef; id: string; value: unknown; onChange: (v: string) => void; t: Translate }) {
  const common = { id, 'data-testid': `sr-filter-${def.column_name}` }
  if (def.column_type === 'Choice')
    return (
      <select {...common} className={inputClasses()} value={String(value)} onChange={(e) => onChange(e.target.value)}>
        {(def.choices ?? '').split('\n').map((o) => <option key={o} value={o}>{o ? choiceLabel(o, def.choice_labels, t) : '(any)'}</option>)}
      </select>
    )
  if (def.column_type === 'Check')
    return <input {...common} type="checkbox" className="cursor-pointer" checked={ticked(value)} onChange={(e) => onChange(e.target.checked ? '1' : '')} />
  const type = def.column_type === 'Date' ? 'date' : def.column_type === 'Int' ? 'number' : 'text'
  return <input {...common} className={inputClasses()} type={type} value={String(value)} onChange={(e) => onChange(e.target.value)} />
}

export interface ScriptReportProps {
  name: string
  heading?: 'h1' | 'h2' | 'h3'
  /** Draws a report that can't be opened, for a page with words and ways back of its own. */
  problem?: (error: Error, retry: () => void) => ReactNode
  /** A choice's label in the person's language. */
  translate?: Translate
}

export function ScriptReport({ name, problem, ...rest }: ScriptReportProps) {
  const { data, error, refresh } = usePlatformRead<ScriptReportMeta>(`/api/script_report/${encodeURIComponent(name)}`)
  const refused = standingError(data, error)
  const retry = () => void refresh()
  if (refused) return <div data-testid="script-report-error">{problem ? problem(refused, retry) : <CannotOpen what="report" error={refused} name={name} retry={retry} />}</div>
  if (!data) return <div className="p-4 text-ink-subtle">Loading…</div>
  return <ScriptReportForm key={name} name={name} filters={data.filters} {...rest} />
}

function ScriptReportForm({ name, filters: defs, heading: Heading = 'h2', translate = same }: { name: string; filters: FilterDef[]; heading?: 'h1' | 'h2' | 'h3'; translate?: Translate }) {
  const calls = usePlatform()
  const id = useId()
  // Every filter starts with a value (its default, else '') and changes only to the text its control gives, so none is
  // ever null or missing.
  const [values, setValues] = useState<Record<string, unknown>>(() => Object.fromEntries(defs.map((f) => [f.column_name, f.default ?? ''])))
  const [answer, setAnswer] = useState<Answer | null>(null)
  // #1501: a result column of numbers is right-aligned, header and cells alike.
  const kinds: Record<string, ColumnKind> = Object.fromEntries((answer?.columns ?? []).map((col) => [col, kindOfValues(answer!.rows.map((row) => row[col]))]))
  const [error, setError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  // Run twice in a row, the page shows the last one's answer, whichever comes back last.
  const latest = useRef(0)

  async function run() {
    const mine = ++latest.current
    setRunning(true)
    setError(null)
    const filters: Record<string, unknown> = {}
    for (const f of defs) {
      const v = values[f.column_name]
      if (v !== '' && v != null) filters[f.column_name] = f.column_type === 'Check' ? ticked(v) : v
    }
    let got: Answer | null = null
    let why: string | null = null
    try {
      got = await calls.post<Answer>('/api/run_script_report', { report: name, filters })
    } catch (e) {
      why = typeof (e as { status?: unknown } | null)?.status === 'number' ? (e as Error).message : 'Failed to run report'
    }
    if (mine !== latest.current) return
    setAnswer(got)
    setError(why)
    setRunning(false)
  }
  useEffect(() => {
    void run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The answer on screen, not a new run: the filters may have changed since.
  const file = useReportExport(name, () => [
    answer!.columns,
    ...answer!.rows.map((row) => answer!.columns.map((col) => {
      const v = row[col]
      return v == null ? '' : typeof v === 'number' ? v : String(v)
    })),
  ], { table: 'Report', row: name })

  return (
    <div data-testid="script-report" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading className="text-lg font-semibold text-ink" data-testid="script-report-title">{name}</Heading>
        <div className="flex flex-wrap items-center gap-2">
          <ReportExport onExport={(format) => void file.run(format)} disabled={!answer || running || file.exporting} />
        </div>
      </div>

      {defs.length > 0 && (
        <div className={cardClasses('flex flex-wrap items-end gap-3 p-3')} data-testid="script-report-filters">
          {defs.map((f) => (
            <div key={f.column_name}>
              <label className={labelClasses()} htmlFor={`${id}-${f.column_name}`}>{f.label}</label>
              <FilterControl def={f} id={`${id}-${f.column_name}`} value={values[f.column_name]} t={translate}
                onChange={(v) => setValues((s) => ({ ...s, [f.column_name]: v }))} />
            </div>
          ))}
          <button type="button" className={buttonClasses({ variant: 'primary' })} data-testid="script-report-run" onClick={() => void run()}>
            {running ? 'Running…' : 'Run'}
          </button>
        </div>
      )}

      {file.error && <Notice tone="negative">{file.error}</Notice>}
      {error && <div className={cardClasses('p-3 text-sm text-negative')} data-testid="script-report-run-error">{error}</div>}

      {answer && (
        <div className={cardClasses('overflow-x-auto')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-ink-muted">
                {answer.columns.map((col) => (
                  <th key={col} className={`px-3 py-2 font-medium ${columnAlignClasses(kinds[col])}`} data-testid={`sr-col-${col}`}>{col}</th>
                ))}
              </tr>
            </thead>
            <tbody data-testid="script-report-rows">
              {answer.rows.map((row, i) => (
                <tr key={i} className="border-b border-border last:border-0">
                  {answer.columns.map((col) => (
                    <td key={col} className={`px-3 py-2 text-ink ${columnAlignClasses(kinds[col])}`}>{row[col] == null ? '—' : String(row[col])}</td>
                  ))}
                </tr>
              ))}
              {!answer.rows.length && (
                <tr>
                  <td colSpan={answer.columns.length || 1} className="px-3 py-8 text-center text-ink-subtle" data-testid="script-report-empty">No rows</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
