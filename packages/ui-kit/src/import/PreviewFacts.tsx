import { useEffect, useRef, useState } from 'react'
import type { CoercedRow } from 'shared'
import { fmtCount } from '../format'
import { Notice } from '../Notice'
import { usePlatform } from '../platform'
import { analyzeImportKeys, sendImportRun } from './import-run'

/** What a check found, before anything is written. */
export interface ImportFacts {
  fields_updated?: number
  fields_kept?: number
  fields_unseen?: number
  changed: number
  unchanged: number
  rows_kept: number
  conflicts: number
  tracks_changes?: boolean | null
  retired?: number
  inserted: number
  skipped: number
  failed: { message: string }[]
}

/** A question about the chosen rows, asked again when `about` changes; an answer to an earlier choice is dropped. The
 *  page's reads don't fit: they are asked again on every focus, and these send the whole file. */
function useAsked<T>(about: string, ask: () => Promise<T>) {
  const [answer, setAnswer] = useState<{ about: string; data?: T; failed?: boolean }>({ about })
  const [turn, setTurn] = useState(0)
  const latest = useRef(ask)
  latest.current = ask
  useEffect(() => {
    let gone = false
    setAnswer({ about })
    latest.current().then((data) => { if (!gone) setAnswer({ about, data }) }, () => { if (!gone) setAnswer({ about, failed: true }) })
    return () => { gone = true }
  }, [about, turn])
  const now = answer.about === about ? answer : { about }
  return { data: now.data, failed: now.failed === true, again: () => setTurn((n) => n + 1) }
}

export function ImportPreviewFacts({ report }: { report: ImportFacts }) {
  return (
    <>
      <p>
        {fmtCount(report.changed)} {report.changed === 1 ? 'row changes' : 'rows change'} ·{' '}
        {fmtCount(report.unchanged)} unchanged · {fmtCount(report.inserted)} added ·{' '}
        {fmtCount(report.skipped)} skipped · {fmtCount(report.failed.length)} refused
      </p>
      <p>
        {fmtCount(report.fields_updated ?? 0)} {report.fields_updated === 1 ? 'value changes' : 'values change'} ·{' '}
        {fmtCount(report.rows_kept)} {report.rows_kept === 1 ? 'row keeps' : 'rows keep'} your corrections ·{' '}
        {fmtCount(report.fields_kept ?? 0)} {report.fields_kept === 1 ? 'value' : 'values'} retained ·{' '}
        {fmtCount(report.conflicts)} new {report.conflicts === 1 ? 'conflict' : 'conflicts'}
      </p>
      {(report.retired ?? 0) > 0 && (
        <p data-testid="iw-preview-retired">
          {fmtCount(report.retired ?? 0)} matched {report.retired === 1 ? 'row is' : 'rows are'} deleted and {report.retired === 1 ? 'stays' : 'stay'} deleted: {report.retired === 1 ? 'it is' : 'they are'} updated, and {report.retired === 1 ? 'does' : 'do'} not come back into the list
        </p>
      )}
      {(report.fields_unseen ?? 0) > 0 && (
        <p data-testid="iw-preview-unseen">
          {fmtCount(report.fields_unseen ?? 0)} {report.fields_unseen === 1 ? 'value is' : 'values are'} in a column you can't read. {report.fields_unseen === 1 ? 'It counts' : 'They count'} as {report.fields_unseen === 1 ? 'a change' : 'changes'} without being compared.
        </p>
      )}
      <p className="text-xs text-ink-muted">
        Rows keeping corrections may also have other values change. Counts describe mapped values; import automation still runs.
      </p>
      {report.tracks_changes === false && (
        <Notice tone="caution" className="mt-2">This Table does not keep change history. Imports overwrite existing values, including hand edits.</Notice>
      )}
    </>
  )
}

export function KeySuggestions({ i, table, rows, columns, suggested, label, onAccept }: {
  i: number
  table: string
  rows: CoercedRow[]
  columns: string[]
  suggested: { key: string; empty_cells: 'keep' | 'clear' } | null
  label: (column: string) => string
  onAccept: (key: string, emptyCells: 'keep' | 'clear') => void
}) {
  const calls = usePlatform()
  const analysis = useAsked(JSON.stringify([table, columns, rows]), () => analyzeImportKeys(calls, { table, columns, rows }))
  if (analysis.failed) return (
    <Notice tone="caution" className="mt-2">
      Could not check matching columns. This does not mean that no rows overlap.{' '}
      <button type="button" onClick={() => analysis.again()} className="underline">Try again</button>
    </Notice>
  )
  if (!analysis.data) return <p className="mt-1 text-xs text-ink-muted">Checking matching columns…</p>
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      {analysis.data.filter((c) => c.can_match && (c.complete || c.column === suggested?.key)).map((candidate) => {
        const remembered = candidate.column === suggested?.key
        return (
          <span key={candidate.column} data-testid={remembered ? `iw-key-suggested-${i}` : undefined} className="text-xs text-action">
            <button type="button" className="underline" onClick={() => onAccept(candidate.column, remembered ? suggested!.empty_cells : 'keep')}>
              Match on {label(candidate.column)}
            </button>
            {remembered ? ', as last time' : ` — all ${fmtCount(candidate.matched)} rows match one-to-one`}
          </span>
        )
      })}
    </div>
  )
}

// UPS-J1.3: real counts BEFORE anything commits — a dry run over the whole
// (deduplicated) file the moment a match key is chosen, so marking a key is
// never a silent mode switch. The values are part of the question:
// another file can have the same row count but different changes.
export function UpsertPreview({
  i,
  table,
  keyColumn,
  emptyCells,
  columns,
  rows,
  skipped,
}: {
  i: number
  table: string
  keyColumn: string
  emptyCells: 'keep' | 'clear'
  columns: string[]
  rows: CoercedRow[]
  skipped: number
}) {
  const calls = usePlatform()
  const preview = useAsked(JSON.stringify([table, keyColumn, emptyCells, columns, rows]), async () => rows.length
    ? sendImportRun(calls, { table, rows, dryRun: true, upsert: { key_column: keyColumn, empty_cells: emptyCells, columns } })
    : null)
  if (preview.failed) return null // e.g. no permission — rehearse/import will say so
  if (!preview.data)
    return (
      <p className="mt-1 text-xs text-ink-subtle" data-testid={`iw-preview-pending-${i}`}>
        Counting matches…
      </p>
    )
  return (
    <div className="mt-1 text-sm text-ink" data-testid={`iw-preview-${i}`}>
      <ImportPreviewFacts report={{ ...preview.data, skipped }} />
    </div>
  )
}
