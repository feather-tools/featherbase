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
import type { ParsedSheet } from './parse-file'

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

/** #1759: why to ask before adding a file's rows. `before`: the person imported this file into the Table already.
 *  `unfinished`: an import of it began here and got no answer. `there`: the rows are there, whoever brought them. */
export type WhyAsk = { why: 'before'; file_name: string | null; at: string; rows: number } | { why: 'unfinished' } | { why: 'there' }

/** The person's earlier import of the file; null where they may not be told of it. */
interface Brought { told: { file_name: string | null; at: string; rows: number } | null }
/** What the server knows of their imports of the file (import-before.ts). */
interface BroughtBefore { same: Brought | null; alike: string[] | null; recorded: boolean; unique: string[]; left_ms: number }
/** Rows compared at once with those an earlier import added. */
const COMPARED = 2000

/** #1759: whether adding these rows may add some a second time, and why. Null: nothing says so. */
export async function askBeforeAdding(calls: Posts, opts: KeyQuestion & { file: string; sheets: ParsedSheet[] }): Promise<WhyAsk | null> {
  if (!opts.rows.length) return null
  const columns = [...new Set(opts.columns)]
  const begun = unansweredRun(opts.table, opts.file, opts.sheets.map((s) => s.sheetName))
  const sheets = await Promise.all(opts.sheets.map(async (s) => ({ name: s.sheetName, fingerprint: await fingerprintOf(s) })))
  // Without an answer the import goes on, by what the page knows itself.
  const ask = <T>(body: object) => calls.post<T>(`/api/table/${encodeURIComponent(opts.table)}:import-before`, { columns, ...body }).catch(() => null)
  const before = await ask<BroughtBefore>({ file: { name: opts.file, begun, sheets } })
  const brought = ({ told }: Brought): WhyAsk => (told ? { why: 'before', ...told } : { why: 'there' })
  const eligible = tellingApart(opts.rows, columns)
  // Every row carries a value its column takes only once, so none can go in twice.
  if (!before?.unique.some((column) => eligible.includes(column))) {
    if (before?.same) return brought(before.same)
    if (begun && !before?.recorded) return { why: 'unfinished' }
    let left = before?.alike ? before.left_ms : 0
    for (let at = 0; at < opts.rows.length && left > 0; at += COMPARED) {
      const part = await ask<{ brought: Brought | null; left_ms: number }>({ run_ids: before!.alike, rows: opts.rows.slice(at, at + COMPARED).map((r) => r.values), within_ms: left })
      if (part?.brought) return brought(part.brought)
      left = part?.left_ms ?? 0
    }
  }
  const { candidates, all_there } = await analyze(calls, opts, true)
  return all_there || candidates.some((c) => c.complete) ? { why: 'there' } : null
}

/** The columns that hold a value in every row, and each value once. */
const tellingApart = (rows: CoercedRow[], columns: string[]): string[] => columns.filter((column) => {
  const seen = new Set<string>()
  for (const row of rows) {
    const key = row.values[column] == null ? '' : String(row.values[column]).trim()
    if (!key || seen.has(key)) return false
    seen.add(key)
  }
  return true
})

const fingerprints = new WeakMap<ParsedSheet, Promise<string | undefined>>()
/** #1759: a digest of a sheet's contents: the same file is known by it under any name, and nothing in it can be read
 *  back. Undefined where the browser makes none; the file's name is left then. */
export function fingerprintOf(sheet: ParsedSheet): Promise<string | undefined> {
  const made = fingerprints.get(sheet) ?? (async () => {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([sheet.headers, sheet.rows])))
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 32)
  })().catch(() => undefined)
  fingerprints.set(sheet, made)
  return made
}

async function analyze(calls: Posts, opts: KeyQuestion, countRows: boolean): Promise<{ candidates: ImportKeyCandidate[]; all_there: boolean }> {
  if (!opts.rows.length) return { candidates: [], all_there: false }
  // Check the whole target (including grouped sheets) before chunking:
  // otherwise the same key in different parts looks one-to-one to the server.
  const columns = [...new Set(opts.columns)]
  const eligible = tellingApart(opts.rows, columns)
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

/** No answer, one from a gateway that can't say whether the server finished, or a yes cut off half-way: the rows sent
 *  may be in. */
function mayHaveLanded(err: unknown): boolean {
  const { status } = err as { status?: number }
  return !status || status < 400 || status >= 500
}

// #1759: the server knows what every import put in, once a batch is done. What it can't say yet is known here: the run
// a page began and has had no last answer to, so that a page left or reloaded meanwhile doesn't add the rows again. It
// is the browser's, under who signed in (and this page's, where the browser keeps nothing), and only for as long as a
// batch can take.
type FileInTable = readonly [table: string, file: string, sheets: readonly string[]]
type Runs = Record<string, { run: string; at: number }>
const PART = 'unanswered-imports'
const A_BATCH_TAKES = 5 * 60_000
let inThisPage: Runs = {}
const fileKey = (...file: FileInTable) => JSON.stringify([signedInPerson() ?? null, ...file])

function begunRuns(): Runs {
  const person = signedInPerson()
  const all = { ...inThisPage, ...(person ? recall<Runs>(person, PART, 'browser') : {}) }
  return Object.fromEntries(Object.entries(all).filter(([, { at }]) => Date.now() - at < A_BATCH_TAKES))
}
function keepRuns(runs: Runs): void {
  inThisPage = runs
  const person = signedInPerson()
  if (person) remember(person, PART, runs, 'browser')
}

/** Before a run's first rows are sent. */
export const importStarted = (run: string, ...file: FileInTable): void => keepRuns({ ...begunRuns(), [fileKey(...file)]: { run, at: Date.now() } })
/** The run began here that may still be putting this file's rows in. */
export const unansweredRun = (...file: FileInTable): string | undefined => begunRuns()[fileKey(...file)]?.run
export function importFinished(...file: FileInTable): void {
  const { [fileKey(...file)]: _, ...others } = begunRuns()
  keepRuns(others)
}

/** What may be in of a run that failed while sending. Null when nothing is: the server refused its first part. */
export function noteStoppedImport(err: unknown, ...file: FileInTable): string | null {
  if (err instanceof Error && partlySent.has(err)) return `${err.message}.`
  if (mayHaveLanded(err)) return 'The import was not answered. Some rows may have been imported: check before importing again.'
  importFinished(...file)
  return null
}
