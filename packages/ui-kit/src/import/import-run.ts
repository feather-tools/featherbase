// The import-run module: everything a browser surface must know to send
// rows at POST /api/table/:table:import lives behind sendImportRun —
// pre-chunk duplicate gating, chunking, the dry/real response shapes, and
// the translation of the server's per-chunk `index` into a sourceIndex
// (#115: the server's index never escapes this module). Callers hand over
// already-projected CoercedRows and get back a report whose failures name
// source rows; parse-file's excelRow turns those into Excel numbers at
// display time.
import { splitForSend, type CoercedRow } from 'shared'
import type { PlatformCalls } from '../platform'
import { fmtCount } from '../format'
import { failureMessage } from '../refusal'
import { recall, remember, signedInPerson } from '../tab-memory'

// Named import threshold (packages/shared/src/import.ts): rows per :import call; log rows are per part. Previously
// declared once per caller.
const IMPORT_CHUNK = 500

export interface ImportFailure {
  sourceIndex: number
  message: string
  /** #1667: the person may not add or change this row: sent, it would refuse the whole file. */
  forbidden?: boolean
}

// UPS-R1's optional upsert arguments, as the server expects them.
export interface ImportUpsertArgs {
  key_column: string
  empty_cells: 'keep' | 'clear'
  columns: string[]
}

export interface ImportKeyCandidate {
  column: string
  matched: number
  complete: boolean
  can_match: boolean
}

/** The one call an import makes. */
type Posts = Pick<PlatformCalls, 'post'>

interface KeyQuestion { table: string; rows: CoercedRow[]; columns: string[] }

export const analyzeImportKeys = async (calls: Posts, opts: KeyQuestion): Promise<ImportKeyCandidate[]> => (await analyze(calls, opts, false)).candidates

/** #1759: whether adding these rows would add them again: a column of theirs matches one stored row each, or every row
 *  is there already, once or more. */
export async function rowsAlreadyThere(calls: Posts, opts: KeyQuestion): Promise<boolean> {
  const { candidates, all_there } = await analyze(calls, opts, true)
  return all_there || candidates.some((c) => c.complete)
}

async function analyze(calls: Posts, opts: KeyQuestion, countRows: boolean): Promise<{ candidates: ImportKeyCandidate[]; all_there: boolean }> {
  if (!opts.rows.length) return { candidates: [], all_there: false }
  // Check the whole target (including grouped sheets) before chunking:
  // otherwise the same key in different parts looks one-to-one to the server.
  const columns = [...new Set(opts.columns)]
  const eligible = columns.filter((column) => {
    const seen = new Set<string>()
    for (const row of opts.rows) {
      const key = row.values[column] == null ? '' : String(row.values[column]).trim()
      if (!key || seen.has(key)) return false
      seen.add(key)
    }
    return true
  })
  let candidates = eligible.map((column) => ({ column, matched: 0, complete: true, can_match: true }))
  let all_there = countRows
  for (let at = 0; at < opts.rows.length && (candidates.length || all_there); at += IMPORT_CHUNK) {
    const chunk = opts.rows.slice(at, at + IMPORT_CHUNK)
    const res = await calls.post<{ key_candidates: ImportKeyCandidate[]; rows_there?: number }>(
      `/api/table/${encodeURIComponent(opts.table)}:import`,
      { analyze_keys: true, columns: all_there ? columns : eligible, rows: chunk.map((r) => r.values), ...(all_there ? { count_rows_there: true } : {}) },
    )
    all_there &&= res.rows_there === chunk.length
    candidates = candidates.flatMap((candidate) => {
      const part = res.key_candidates.find((c) => c.column === candidate.column)
      return part ? [{ column: candidate.column, matched: candidate.matched + part.matched, complete: candidate.complete && part.complete, can_match: candidate.can_match && part.can_match }] : []
    })
  }
  return { candidates, all_there }
}

export interface ImportRunReport {
  // Dry runs: rows that passed validation. Real runs: inserted + updated.
  valid: number
  updated: number
  changed: number
  unchanged: number
  inserted: number
  failed: ImportFailure[]
  fields_updated: number
  fields_kept: number
  /** #1667: values given for a column the person can't read, so not compared: each counts as a change. */
  fields_unseen: number
  rows_kept: number
  conflicts: number
  tracks_changes: boolean | null
  /** #859: matched rows that are retired; they are updated and stay retired. */
  retired: number
}

export async function sendImportRun(calls: Posts, opts: {
  table: string
  rows: CoercedRow[]
  // Present → upsert semantics; its key_column also drives the pre-chunk
  // duplicate gate. Absent → today's append-always.
  upsert?: ImportUpsertArgs | null
  dryRun?: boolean
  /** #1667: what the last check found. The rows the person may not add or change stay out, and are reported as they were. */
  leaveOut?: ImportFailure[]
  // IMP-011: per-chunk context recorded in the Import Log (part/parts are
  // supplied by this module).
  context?: (part: number, parts: number) => Record<string, unknown>
  /** #1759: where these rows stand in a run of several sheets: the rows sent before them, and in all. */
  of?: { before: number; total: number }
  // Progress, in sent-row terms (1-based from..to of total sent rows).
  onChunk?: (info: { from: number; to: number; total: number }) => void
  // #416: how a refused column is named to the user — the file's own header
  // when the caller knows the mapping, the column name otherwise.
  columnLabel?: (column: string) => string
}): Promise<ImportRunReport> {
  const leftOut = new Map((opts.leaveOut ?? []).filter((f) => f.forbidden).map((f) => [f.sourceIndex, f]))
  // The keys are compared over the whole file first: leaving a row out never lets another with its key through.
  const { send: all, sendIdx: allIdx, dupFailed } = splitForSend(opts.rows, opts.upsert?.key_column ?? null)
  const kept = allIdx.flatMap((sourceIndex, at) => (leftOut.has(sourceIndex) ? [] : [at]))
  const send = kept.map((at) => all[at])
  const sendIdx = kept.map((at) => allIdx[at])
  const failed: ImportFailure[] = [...dupFailed, ...allIdx.flatMap((sourceIndex) => leftOut.get(sourceIndex) ?? [])]
  let valid = 0
  let updated = 0
  let changed = 0
  let unchanged = 0
  let inserted = 0
  let fieldsUpdated = 0
  let fieldsKept = 0
  let fieldsUnseen = 0
  let rowsKept = 0
  let conflicts = 0
  let retired = 0
  let tracksChanges: boolean | null = null
  const parts = Math.ceil(send.length / IMPORT_CHUNK)
  for (let at = 0; at < send.length; at += IMPORT_CHUNK) {
    const chunk = send.slice(at, at + IMPORT_CHUNK)
    const part = Math.floor(at / IMPORT_CHUNK) + 1
    opts.onChunk?.({ from: at + 1, to: at + chunk.length, total: send.length })
    const res = await calls.post<{
      valid?: number
      fields_updated?: number
      fields_kept?: number
      fields_unseen?: number
      rows_kept?: number
      conflicts?: number
      tracks_changes?: boolean
      updated?: number
      changed?: number
      unchanged?: number
      inserted?: number
      retired?: number
      failed: { index: number; message: string; fields?: Record<string, string>; forbidden?: true }[]
    }>(`/api/table/${encodeURIComponent(opts.table)}:import`, {
      rows: chunk,
      ...(opts.dryRun ? { dry_run: true } : {}),
      ...(opts.upsert ?? {}),
      ...(opts.context ? { context: opts.context(part, parts) } : {}),
    }).catch((err: unknown) => {
      const before = (opts.of?.before ?? 0) + at
      // The parts before this one are in, under the same run: say so, whatever stopped the rest.
      if (!opts.dryRun && before > 0 && err instanceof Error) {
        err.message = `${(err as { status?: number }).status ? err.message : 'The import was not answered'}. The first ${fmtCount(before)} of ${fmtCount(opts.of?.total ?? send.length)} rows were already sent${mayHaveLanded(err) ? ', and the next ones may have been' : ''}`
        partlySent.add(err)
      }
      throw err
    })
    fieldsUpdated += res.fields_updated ?? 0
    fieldsKept += res.fields_kept ?? 0
    fieldsUnseen += res.fields_unseen ?? 0
    rowsKept += res.rows_kept ?? 0
    conflicts += res.conflicts ?? 0
    retired += res.retired ?? 0
    if (res.tracks_changes !== undefined) tracksChanges = res.tracks_changes
    valid += res.valid ?? 0
    updated += res.updated ?? 0
    changed += res.changed ?? 0
    unchanged += res.unchanged ?? 0
    // A keyless dry run reports no per-action counts: every valid row is an
    // insert. Real runs always report inserted.
    inserted += res.inserted ?? res.valid ?? 0
    // The server's per-chunk index becomes a source index HERE and never
    // leaves this module (#115).
    failed.push(
      ...res.failed.map((f) => ({ sourceIndex: sendIdx[f.index + at], message: failureMessage(f, opts.columnLabel), ...(f.forbidden ? { forbidden: true } : {}) })),
    )
  }
  failed.sort((a, b) => a.sourceIndex - b.sourceIndex)
  if (!opts.dryRun) valid = inserted + updated
  return { valid, updated, changed, unchanged, inserted, failed, fields_updated: fieldsUpdated, fields_kept: fieldsKept, fields_unseen: fieldsUnseen, rows_kept: rowsKept, conflicts, tracks_changes: tracksChanges, retired }
}

// Errors of runs that had rows in when they stopped.
const partlySent = new WeakSet<Error>()

/** No answer, or one from a gateway that can't say whether the server finished: the rows sent may be in. */
function mayHaveLanded(err: unknown): boolean {
  const { status } = err as { status?: number }
  return !status || status >= 500
}

// #1759: the files whose import began and did not end, so that adding their rows again is asked about: also after a
// reload, in another tab, or when the page was left while rows were on their way. Kept in the browser under the person
// who signed in, until the file goes in or they sign out; and in this page, for a browser that keeps nothing.
type FileInTable = readonly [table: string, file: string, sheets: readonly string[]]
const PART = 'unfinished-imports'
const inThisPage = new Set<string>()
/** The files not marked when their latest run began: a refusal of its first part leaves them unmarked again. */
const newlyMarked = new Set<string>()
const fileKey = (...file: FileInTable) => JSON.stringify([signedInPerson() ?? null, ...file])

function mark(key: string, unfinished: boolean): void {
  if (unfinished) inThisPage.add(key)
  else inThisPage.delete(key)
  const person = signedInPerson()
  if (!person) return
  const others = (recall<string[]>(person, PART, 'browser') ?? []).filter((k) => k !== key)
  remember(person, PART, unfinished ? [...others, key] : others, 'browser')
}

export function importStopped(...file: FileInTable): boolean {
  const key = fileKey(...file), person = signedInPerson()
  return inThisPage.has(key) || (!!person && !!recall<string[]>(person, PART, 'browser')?.includes(key))
}

/** Before the first rows are sent: nothing runs any more when the page is closed or reloaded half-way. */
export function importStarted(...file: FileInTable): void {
  const key = fileKey(...file)
  if (importStopped(...file)) newlyMarked.delete(key)
  else newlyMarked.add(key)
  mark(key, true)
}

export const importFinished = (...file: FileInTable): void => mark(fileKey(...file), false)

/** What may be in of a run that failed while sending. Null when nothing is: the server refused its first part. */
export function noteStoppedImport(err: unknown, ...file: FileInTable): string | null {
  const partly = err instanceof Error && partlySent.has(err)
  if (!partly && !mayHaveLanded(err)) {
    if (newlyMarked.has(fileKey(...file))) importFinished(...file)
    return null
  }
  mark(fileKey(...file), true)
  return partly ? `${err.message}.` : 'The import was not answered. Some rows may have been imported: check before importing again.'
}
