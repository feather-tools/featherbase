// #1667: importing a spreadsheet into one Table on any app's page. The app names the Table and nothing else; what the
// person may bring is the server's answer (:import-options), and the matching, the preview, the check and the two
// confirmations are the Admin wizard's own parts. Making a new Table from a file stays in the Admin.
// Below it, the past imports into the Table, to look at and undo.
import { useMemo, useRef, useState } from 'react'
import { autoMapImportColumns, coerceRows, retiredColumnNotice } from 'shared'
import { buttonClasses } from '../Button'
import { cardClasses } from '../Card'
import { fmtCount } from '../format'
import { tableLabel } from '../list-columns'
import { Writes } from '../LookOnly'
import { Notice } from '../Notice'
import { usePlatform, usePlatformChange, usePlatformRead } from '../platform'
import { AppendWarning, CheckResult, CONFIRM_UPDATES_OVER, ConfirmUpdates, confirmsCount, rowCount } from './CheckAndConfirm'
import { ColumnMatching, MatchKey, mappedColumns, type ColumnChoice, type MappableColumn } from './ColumnMatching'
import { FileDrop } from './FileDrop'
import { ImportHistory } from './ImportHistory'
import { analyzeImportKeys, mayHaveLanded, sendImportRun, type ImportFailure, type ImportRunReport } from './import-run'
import { countDataRows, excelRow, isImportableFile, parseWorkbook, type ParsedSheet } from './parse-file'
import { SheetPreview } from './SheetPreview'

/** What the server says this person may import. */
interface ImportOptions {
  label: string | null
  may_add: boolean
  may_change: boolean
  /** Why they can't import here at all, or null. */
  reason: string | null
  columns: MappableColumn[]
  match_on: string[]
  last_match: { key: string; empty_cells: 'keep' | 'clear' } | null
}

type Check = ImportRunReport & { skipped: number }
type Result = { updated: number; inserted: number; skipped: number; failed: ImportFailure[] }
/** What Import asked before writing, for the choices as they were then. */
type Ask = { kind: 'changes'; total: number; typed: string } | { kind: 'append'; acknowledged: boolean }

export const importOptionsPath = (table: string) => `/api/table/${encodeURIComponent(table)}:import-options`

const refusal = (err: unknown, otherwise: string) => ((err as { status?: number }).status ? (err as Error).message : otherwise)

export function TableImport({ table }: { table: string }) {
  const options = usePlatformRead<ImportOptions>(importOptionsPath(table), { topics: [`list:${table}`] })
  if (!options.data) return options.error
    ? <Notice tone="negative">{refusal(options.error, 'Could not read what you may import here.')}</Notice>
    : <p className="text-sm text-ink-muted">Loading…</p>
  return <>
    {options.data.reason
      ? <div data-testid="table-import-closed"><Notice>{options.data.reason}</Notice></div>
      : <Writes><Import key={table} table={table} options={options.data} /></Writes>}
    <ImportHistory key={`past ${table}`} table={table} name={tableLabel(table, { label: options.data.label })} />
  </>
}

function Import({ table, options }: { table: string; options: ImportOptions }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const name = tableLabel(table, { label: options.label })
  const [file, setFile] = useState<{ name: string; sheets: ParsedSheet[]; batch: string } | null>(null)
  const [at, setAt] = useState<number | null>(null)
  const [choice, setChoice] = useState<ColumnChoice | null>(null)
  const [check, setCheck] = useState<Check | null>(null)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [results, setResults] = useState<Record<number, Result>>({})
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // One run at a time, however fast the presses come.
  const running = useRef(false)
  // Sheets whose run stopped with rows sent, or perhaps sent: adding them again is asked about, also when the same file
  // is picked again.
  const stopped = useRef(new Set<string>())

  const sheet = file && at !== null ? file.sheets[at] : null
  const result = at === null ? undefined : results[at]

  function pickSheet(from: ParsedSheet, index: number) {
    const mapping = autoMapImportColumns(table, from.headers, options.columns)
    setAt(index)
    setChoice({ mapping, include: mapping.map((m) => m !== null), key: null, empty_cells: 'keep' })
    setCheck(null); setAsk(null); setError(null)
  }

  async function load(picked: File) {
    setFile(null); setAt(null); setChoice(null); setCheck(null); setAsk(null); setResults({}); setError(null)
    if (!isImportableFile(picked.name)) { setError(`${picked.name} is not a CSV or Excel file.`); return }
    setBusy('Reading the file…')
    try {
      const sheets = await parseWorkbook(picked)
      setFile({ name: picked.name, sheets, batch: crypto.randomUUID() })
      if (sheets.length === 1) pickSheet(sheets[0], 0)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read the file')
    } finally {
      setBusy(null)
    }
  }

  const columnLabel = (column: string) => {
    const from = choice && sheet ? choice.mapping.findIndex((m, j) => m === column && choice.include[j]) : -1
    return from >= 0 && sheet!.headers[from] ? sheet!.headers[from] : column
  }

  // The file's rows as the Table's columns take them; a file column that feeds none stays out.
  const mapping = choice?.mapping, include = choice?.include
  const rows = useMemo(() => {
    if (!sheet || !mapping || !include) return []
    const types = new Map(options.columns.map((c) => [c.column_name, c.column_type]))
    const picks = mapping.flatMap((target, j) => (target && include[j] ? [{ j, target }] : []))
    return coerceRows(
      picks.map((p) => ({ column_name: p.target, column_type: types.get(p.target) ?? 'Data' })),
      sheet.rows.map((row) => picks.map((p) => row[p.j])),
    )
  }, [sheet, mapping, include, options.columns])
  const skipped = sheet ? countDataRows(sheet.rows) - rows.length : 0
  const upsert = choice?.key ? { key_column: choice.key, empty_cells: choice.empty_cells, columns: mappedColumns(choice) } : null
  // Someone who may only change rows has to say which row each is.
  const unmatched = !options.may_add && !choice?.key
  const failLabel = (f: { sourceIndex: number; message: string }) => `row ${excelRow(f.sourceIndex, sheet!.headerExcelRow)}: ${f.message}`

  function choose(next: Partial<ColumnChoice>) {
    setChoice((was) => was && { ...was, ...next })
    setCheck(null); setAsk(null); setError(null)
  }

  const rehearse = async (): Promise<Check> => ({ ...await sendImportRun(calls, { table, rows, dryRun: true, upsert, columnLabel }), skipped })

  async function runCheck() {
    setBusy('Checking…'); setError(null); setAsk(null)
    try { setCheck(await rehearse()) } catch (err) { setError(refusal(err, 'The check was not answered. Try again.')) } finally { setBusy(null) }
  }

  // Checked again on every press, the confirming ones included: what was agreed to is what the rows are now.
  async function runImport() {
    if (!sheet || !file || at === null || running.current) return
    running.current = true
    let sending = false
    const source = JSON.stringify([file.name, sheet.sheetName])
    setBusy('Checking…'); setError(null)
    try {
      const now = await rehearse()
      setCheck(now)
      // Problems not on the page when Import was pressed are shown first; the next press leaves those rows out.
      if (now.failed.length && JSON.stringify(check?.failed) !== JSON.stringify(now.failed)) { setAsk(null); return }
      if (!now.valid) { setError('No row is ready, so nothing was imported.'); return }
      if (upsert) {
        if (now.changed > CONFIRM_UPDATES_OVER && !(ask?.kind === 'changes' && ask.total === now.changed && confirmsCount(ask.typed, now.changed))) {
          setAsk({ kind: 'changes', total: now.changed, typed: '' })
          return
        }
      } else if (!(ask?.kind === 'append' && ask.acknowledged)) {
        // Every column they bring, not only those they may match on: someone who may only add rows can add them twice.
        const matches = stopped.current.has(source) ? [] : await analyzeImportKeys(calls, { table, rows, columns: mappedColumns(choice!) })
        if (stopped.current.has(source) || matches.some((m) => m.complete)) { setAsk({ kind: 'append', acknowledged: false }); return }
      }
      const run = crypto.randomUUID()
      sending = true
      const report = await sendImportRun(calls, {
        table, rows, upsert, columnLabel, leaveOut: now.failed,
        context: (part, parts) => ({ file_name: file.name, sheet_name: sheet.sheetName, part, parts, run_id: run, batch_id: file.batch }),
        onChunk: ({ from, to, total }) => setBusy(`Importing rows ${fmtCount(from)}–${fmtCount(to)} of ${fmtCount(total)}…`),
      })
      setResults((was) => ({ ...was, [at]: { updated: report.updated, inserted: report.inserted, skipped, failed: report.failed } }))
      setCheck(null); setAsk(null)
    } catch (err) {
      setAsk(null)
      const partly = /rows were already sent/.test((err as Error).message ?? '')
      // Refused in its first part, nothing is in; anything else may have landed.
      if (sending && (partly || mayHaveLanded(err))) stopped.current.add(source)
      setError(partly ? `${(err as Error).message}.` : refusal(err, !sending ? 'The check was not answered. Try again.' : 'The import was not answered. Some rows may have been imported: check before importing again.'))
    } finally {
      running.current = false
      setBusy(null)
      // After a failure too: the parts before it are in.
      if (sending) await changed(`list:${table}`)
    }
  }

  return (
    <div data-testid="table-import" className="max-w-4xl [overflow-wrap:break-word]">
      <FileDrop onFile={(picked) => void load(picked)} disabled={!!busy}>
        {file
          ? <span data-testid="iw-file-name"><strong>{file.name}</strong>. Drop or click to import another file.</span>
          : <>Drag & drop a CSV or Excel file here to import into {name}, or click to browse</>}
      </FileDrop>

      {file && file.sheets.length > 1 && (
        <fieldset className="mb-4" data-testid="table-import-sheets">
          <legend className="mb-1 text-sm font-medium text-ink">Which sheet?</legend>
          {file.sheets.map((s, index) => (
            <label key={index} className="flex items-center gap-2 py-0.5 text-sm text-ink">
              <input type="radio" checked={at === index} disabled={!!busy} onChange={() => pickSheet(s, index)} />
              {s.sheetName}
              <span className="text-xs text-ink-muted">
                {rowCount(countDataRows(s.rows))}{s.visibility !== 'visible' && ', hidden in the file'}{results[index] && ', imported'}
              </span>
            </label>
          ))}
        </fieldset>
      )}

      {sheet && choice && at !== null && (
        <div className={cardClasses('mb-4 p-3')}>
          {!result && <>
            <div className="mb-1 text-xs text-ink-muted" data-testid={`iw-mapped-count-${at}`}>
              {choice.mapping.filter((m, j) => m && choice.include[j]).length} of {sheet.headers.length} file columns mapped
            </div>
            <fieldset disabled={!!busy} className="min-w-0">
              <ColumnMatching i={at} to={name} headers={sheet.headers} columns={options.columns} choice={choice}
                refused={(header) => retiredColumnNotice(table, header) ?? null} onChange={choose} />
              {options.may_change && (
                <MatchKey i={at} table={table} columns={options.columns} choice={choice} rows={rows} skipped={skipped}
                  keys={mappedColumns(choice).filter((c) => options.match_on.includes(c))}
                  suggested={options.last_match} mustMatch={!options.may_add} onChange={choose} />
              )}
            </fieldset>
            {countDataRows(sheet.rows) === 0 && <p className="mt-2 text-sm text-ink-muted">This sheet has no rows below its headings.</p>}
            {unmatched && <p className="mt-2 text-sm text-ink-muted">You may change rows here, not add them. Pick the column that says which row each one is.</p>}
          </>}
          <SheetPreview i={at} sheet={sheet} failed={result?.failed ?? check?.failed ?? null} />
          {check && <CheckResult i={at} check={check} matched={!!upsert} failLabel={failLabel} />}
          {result && (
            <div className="mt-2 text-sm" data-testid={`iw-result-${at}`}>
              <span className={result.failed.length ? 'text-negative' : 'text-positive'}>
                {result.updated > 0
                  ? `Recorded ${fmtCount(result.updated)} processed ${result.updated === 1 ? 'match' : 'matches'} and added ${rowCount(result.inserted)} in ${name}`
                  : `Imported ${rowCount(result.inserted)} into ${name}`}
                {result.failed.length > 0 && `; ${rowCount(result.failed.length)} not imported (first: ${failLabel(result.failed[0])})`}
                {result.skipped > 0 && ` (${rowCount(result.skipped)} had no data in the imported columns and ${result.skipped === 1 ? 'was' : 'were'} skipped)`}
              </span>
            </div>
          )}
        </div>
      )}

      {busy && <p className="mt-2 text-sm text-ink-muted" data-testid="iw-progress">{busy}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-negative" data-testid="iw-error">{error}</p>}

      {sheet && choice && !result && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void runCheck()} disabled={!!busy || !rows.length || unmatched} data-testid="iw-check"
            className={buttonClasses({ className: 'disabled:opacity-40' })}>Check</button>
          {ask?.kind === 'changes' && (
            <ConfirmUpdates total={ask.total} typed={ask.typed} busy={!!busy} onTyped={(typed) => setAsk({ ...ask, typed })} onGo={() => void runImport()} />
          )}
          {ask?.kind === 'append' && (
            <AppendWarning rows={check?.valid ?? rows.length} to={name} mayMatch={options.may_change} acknowledged={ask.acknowledged} busy={!!busy}
              onAcknowledge={(acknowledged) => setAsk({ ...ask, acknowledged })} onGo={() => void runImport()} />
          )}
          {!ask && (
            <button type="button" onClick={() => void runImport()} disabled={!!busy || !rows.length || unmatched || (check !== null && !check.valid)} data-testid="iw-import"
              className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })}>
              {check?.failed.length ? `Import anyway (skip ${rowCount(check.failed.length)})` : `Import ${rowCount(rows.length)}`}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
