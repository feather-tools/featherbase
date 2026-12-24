// #1667: a Table's past imports, one of them opened, and undoing it: the same on any app's page and in the Admin. What
// is listed, counted and named is the server's answer for this person (:import-runs, :import-run), and so is an undo.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { buttonClasses } from '../Button'
import { cardClasses } from '../Card'
import { fmtCount, fmtInstant } from '../format'
import { Writes } from '../LookOnly'
import { usePlatform, usePlatformChange, usePlatformRead } from '../platform'
import { RecordLink } from '../RecordLink'
import { useRowNames } from '../row-names'

/** One past import, as the server describes it to this person. */
export interface ImportRun {
  run_id: string
  file_name: string | null
  sheets: string[]
  at: string
  by: string
  mine: boolean
  updated: number
  inserted: number
  failed: number
  added_there: number
  /** It wrote rows this person can't be told of. */
  others: boolean
  reverted_at: string | null
  undo_refusal: string | null
}
interface OpenedRun {
  run: ImportRun
  rows: { row_id: string; wrote: 'added' | 'changed' | 'unchanged'; now: 'there' | 'edited' | 'put-back' | 'gone' }[]
  more_rows: number
}
interface RevertReport {
  restored: number
  deleted: number
  skipped: { row_id: string; reason: string }[]
  skipped_unseen?: boolean
  failed: { row_id: string; message: string }[]
}

const actionPath = (table: string, action: string) => `/api/table/${encodeURIComponent(table)}:${action}`
const small = (variant?: 'primary') => buttonClasses({ ...(variant && { variant }), className: 'py-0.5 text-xs disabled:opacity-40' })

const things = (n: number, one: string, many = `${one}s`) => `${fmtCount(n)} ${n === 1 ? one : many}`
/** Rows named before the rest wait behind a press. */
const NAMED = 10

/** Rows by name, each a link, with a few words after it. The server names only rows this person can read; until its
 *  name comes, and for a `gone` one, a row has its id. */
function NamedRows({ table, rows }: { table: string; rows: { row_id: string; gone?: boolean; after: string }[] }) {
  const [all, setAll] = useState(false)
  const shown = all ? rows : rows.slice(0, NAMED)
  const there = shown.filter((r) => !r.gone)
  const names = useRowNames(there.map((r) => ({ table, row_id: r.row_id })))
  return <>{shown.map((r, i) => {
    const name = r.gone ? undefined : names[there.indexOf(r)]
    return (
      <span key={`${r.row_id} ${i}`}>
        {i > 0 && ', '}
        <RecordLink table={table} rowId={r.row_id} canOpen={name?.state === 'read'}
          name={name?.state === 'read' ? name.title : r.row_id} />
        {r.after}
      </span>
    )
  })}{shown.length < rows.length && <> and{' '}
    <button type="button" className="text-action underline-offset-2 hover:underline" onClick={() => setAll(true)}>{fmtCount(rows.length - shown.length)} more</button>
  </>}</>
}

// Spec 0005 (RVT-J1): undo a run. Rehearse first (a dry run's counts before anything commits), then for real; rows
// edited after the import come back skipped and NAMED, and undoing those too is only ever a second, explicitly chosen
// act over the named list (RVT-R5).
const SKIP_WORDS: Record<string, string> = {
  'edited-after': 'edited after this import',
  'put-back': 'already put back',
  'row-deleted': 'deleted since',
  'already-gone': 'already removed',
  unchanged: 'no changes to undo',
  'no-version-trail': 'no change history',
}
const GONE = new Set(['row-deleted', 'already-gone'])

/** What an undo leaves as it is, each row with why. */
function Skipped({ table, report, word }: { table: string; report: RevertReport; word: string }) {
  if (!report.skipped.length && !report.skipped_unseen) return null
  return <>
    ; {word}{' '}
    <NamedRows table={table} rows={report.skipped.map((s) => ({ row_id: s.row_id, gone: GONE.has(s.reason), after: ` (${SKIP_WORDS[s.reason] ?? s.reason})` }))} />
    {report.skipped_unseen && (report.skipped.length ? ' and rows you can’t see' : 'rows you can’t see')}
  </>
}

/** The rows edited since the import, undone only when asked for. */
function Anyway({ i, report, busy, onRevert }: { i: number | string; report: RevertReport; busy: boolean; onRevert: (rows: string[]) => void }) {
  const edited = report.skipped.filter((s) => s.reason === 'edited-after').map((s) => s.row_id)
  return edited.length > 0 && (
    <button type="button" className={`${small()} ml-2`} data-testid={`iw-revert-override-${i}`} disabled={busy} onClick={() => onRevert(edited)}>
      {edited.length === 1 ? 'Revert the edited row anyway' : `Revert the ${fmtCount(edited.length)} edited rows anyway`}
    </button>
  )
}

/** Undoing one run. `reverted`: it was undone before, so there is nothing to offer. */
export function RevertControl({ i, table, runId, reverted = false }: { i: number | string; table: string; runId: string; reverted?: boolean }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const [preview, setPreview] = useState<RevertReport | null>(null)
  const [outcome, setOutcome] = useState<RevertReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Each step takes the place of the button that was pressed, so the keyboard's place moves to it.
  const place = useRef<HTMLDivElement>(null)
  const pressed = useRef(false)
  useEffect(() => { if (pressed.current) place.current?.focus() }, [preview, outcome])

  async function ask(body: Record<string, unknown>): Promise<RevertReport | null> {
    pressed.current = true
    setBusy(true)
    setError(null)
    try {
      return await calls.post<RevertReport>(actionPath(table, 'import-revert'), { run_id: runId, ...body })
    } catch (err) {
      setError((err as { status?: number }).status ? (err as Error).message : 'Revert failed')
      return null
    } finally {
      setBusy(false)
    }
  }

  async function revert(body: Record<string, unknown> = {}) {
    const report = await ask(body)
    if (report) { setOutcome(report); setPreview(null) }
    // Unanswered, it may have gone through all the same: the page shows the rows as they are now.
    await changed(`list:${table}`)
  }

  const nothing = (r: RevertReport) => r.restored === 0 && r.deleted === 0
  const progress = busy && <span className="ml-2 text-ink-muted" role="status">Working…</span>

  if (outcome) return (
    <div ref={place} tabIndex={-1} className="text-sm outline-none" data-testid={`iw-revert-result-${i}`}>
      <span className={outcome.failed.length ? 'text-negative' : nothing(outcome) ? 'text-ink' : 'text-positive'}>
        {nothing(outcome) ? 'Nothing was reverted' : `Reverted: ${fmtCount(outcome.restored)} restored, ${fmtCount(outcome.deleted)} deleted`}
        <Skipped table={table} report={outcome} word="skipped" />
        {outcome.failed.length > 0 && <>
          ; failed <NamedRows table={table} rows={outcome.failed.map((f) => ({ row_id: f.row_id, after: `: ${f.message}` }))} />
        </>}
      </span>
      <Anyway i={i} report={outcome} busy={busy} onRevert={(override) => void revert({ override })} />
      {progress}
      {error && <span role="alert" className="ml-2 text-negative">{error}</span>}
    </div>
  )
  if (reverted) return <span className="text-xs text-ink-subtle">reverted</span>

  return (
    <div ref={place} tabIndex={-1} className="text-sm outline-none" data-testid={`iw-revert-${i}`}>
      {preview === null ? (
        <button type="button" className={small()} data-testid={`iw-revert-open-${i}`} disabled={busy}
          onClick={async () => { const report = await ask({ dry_run: true }); if (report) setPreview(report) }}>
          Revert this run…
        </button>
      ) : (
        <span data-testid={`iw-revert-preview-${i}`}>
          Will restore {things(preview.restored, 'updated row')} and delete {things(preview.deleted, 'added row')}
          <Skipped table={table} report={preview} word="skipping" />.{' '}
          <button type="button" className={`${small('primary')} ml-1`} data-testid={`iw-revert-confirm-${i}`}
            disabled={busy || nothing(preview)} onClick={() => void revert()}>
            Revert
          </button>{' '}
          {/* With nothing else to undo, pressing Revert first would tell nobody anything. */}
          {nothing(preview) && <Anyway i={i} report={preview} busy={busy} onRevert={(override) => void revert({ override })} />}
          <button type="button" className={`${small()} ml-1`} onClick={() => setPreview(null)} disabled={busy}>Cancel</button>
        </span>
      )}
      {progress}
      {error && <span role="alert" className="ml-2 text-negative">{error}</span>}
    </div>
  )
}

const WROTE = { added: 'added', changed: 'changed', unchanged: 'not changed' }
const NOW = { there: '', edited: ', edited since', 'put-back': ', put back since', gone: ', gone since' }

/** Who ran it: "you", else the person where the viewer may read them. */
function RunBy({ run }: { run: ImportRun }) {
  const [name] = useRowNames(run.mine ? [] : [{ table: 'Person', row_id: run.by }])
  if (run.mine) return <> by you</>
  return name?.state === 'read' ? <> by <RecordLink table="Person" rowId={run.by} name={name.title} canOpen="ask" /></> : null
}

/** One past import opened: who ran it and when, and the rows it wrote. */
function Opened({ table, runId, id }: { table: string; runId: string; id: string }) {
  const read = usePlatformRead<OpenedRun>(`${actionPath(table, 'import-run')}?run_id=${encodeURIComponent(runId)}`, { topics: [`list:${table}`] })
  if (!read.data) return (
    <p id={id} className="mt-1 text-xs text-ink-muted" role={read.error ? 'alert' : undefined}>
      {!read.error ? 'Loading…' : (read.error as { status?: number }).status ? read.error.message : 'Could not read this import.'}
    </p>
  )
  const { run, rows, more_rows } = read.data
  return (
    <div id={id} className="mt-1 w-full border-l-2 border-border pl-3 text-sm [overflow-wrap:anywhere]" data-testid="import-run-opened">
      <p className="text-xs text-ink-muted">
        Imported {fmtInstant(run.at)}<RunBy run={run} />{run.sheets.length > 0 && `, from ${run.sheets.length === 1 ? 'the sheet' : 'the sheets'} ${run.sheets.join(', ')}`}
      </p>
      <ul data-testid="import-run-rows">
        {rows.map((r, i) => (
          <li key={`${r.row_id} ${i}`}><NamedRows table={table} rows={[{ row_id: r.row_id, gone: r.now === 'gone', after: ` ${WROTE[r.wrote]}${NOW[r.now]}` }]} /></li>
        ))}
      </ul>
      {more_rows > 0 && <p className="text-xs text-ink-muted">and {fmtCount(more_rows)} more</p>}
      {run.others && <p className="text-xs text-ink-muted" data-testid="import-run-others">It also wrote rows that you can’t see, or that are gone.</p>}
    </div>
  )
}

/** Two sheets of one workbook are two imports: said apart. A CSV has no sheet anyone named. */
const sheetOf = (run: ImportRun) => (run.sheets.length && !/\.csv$/i.test(run.file_name ?? '') ? ` (${run.sheets.join(', ')})` : '')

const FIRST = 5
const MORE = 20

/** The newest past imports into a Table, as this person may see them; nothing where there are none. `extra`: what a
 *  screen offers beside one (the Admin's permanent delete). */
export function ImportHistory({ table, name = table, extra }: { table: string; name?: string; extra?: (run: ImportRun, index: number) => ReactNode }) {
  const [limit, setLimit] = useState(FIRST)
  const [open, setOpen] = useState<string | null>(null)
  const history = usePlatformRead<{ runs: ImportRun[]; more: boolean }>(`${actionPath(table, 'import-runs')}?limit=${limit}`, { topics: [`list:${table}`] })
  // While more are read, those already shown stay.
  const [shown, setShown] = useState(history.data)
  if (history.data && history.data !== shown) setShown(history.data)
  if (!shown?.runs.length) return null
  return (
    <div className={cardClasses('mt-4 max-w-4xl p-3')} data-testid="iw-run-history">
      <div className="mb-1 text-xs font-medium text-ink-muted">Recent imports into {name}</div>
      {shown.runs.map((run, idx) => {
        const gone = run.inserted > 0 && run.added_there === 0
        // Nothing of it is this person's to see, so nothing is theirs to undo.
        const unseen = run.others && run.inserted + run.updated === 0
        const isOpen = open === run.run_id
        return (
          <div key={run.run_id} className="flex flex-wrap items-center gap-2 py-0.5 text-sm" data-testid={`iw-run-${idx}`}>
            <span className="[overflow-wrap:anywhere]">
              {run.file_name ?? 'API import'}{sheetOf(run)} — {things(run.updated, 'processed match', 'processed matches')} · {fmtCount(run.inserted)} added · {fmtCount(run.failed)} failed
            </span>
            <span className="text-xs text-ink-muted">{fmtInstant(run.at)}</span>
            {gone && <span className="text-xs text-ink-subtle" data-testid={`iw-run-purged-${idx}`}>its added rows are gone</span>}
            <button type="button" className={small()} aria-expanded={isOpen} aria-controls={isOpen ? `import-run-${idx}` : undefined}
              data-testid={`iw-run-open-${idx}`} onClick={() => setOpen(isOpen ? null : run.run_id)}>
              {isOpen ? 'Hide its rows' : 'Show its rows'}
            </button>
            {run.undo_refusal && !run.reverted_at ? <span className="text-xs text-ink-muted" data-testid={`iw-run-no-undo-${idx}`}>{run.undo_refusal}</span>
              // Added rows that are gone, and nothing else: there is nothing to undo.
              : (gone && run.updated === 0 && !run.others || unseen) && !run.reverted_at ? null
              : <Writes><RevertControl i={`h${idx}`} table={table} runId={run.run_id} reverted={!!run.reverted_at} /></Writes>}
            {extra?.(run, idx)}
            {isOpen && <Opened table={table} runId={run.run_id} id={`import-run-${idx}`} />}
          </div>
        )
      })}
      {shown.more && limit < 100 && (
        <button type="button" className={`${small()} mt-1`} onClick={() => setLimit(Math.min(100, limit + MORE))} data-testid="iw-run-more">Show older imports</button>
      )}
    </div>
  )
}
