// What a check found, and the two things an import asks before it writes: the count typed back when it changes many
// rows, and a deliberate yes to adding rows that are already there.
import { buttonClasses } from '../Button'
import { inputClasses } from '../Field'
import { fmtCount, fmtInstant } from '../format'
import { Notice } from '../Notice'
import type { WhyAsk } from './import-run'
import { ImportPreviewFacts, type ImportFacts } from './PreviewFacts'

const ERRORS_ON_SCREEN = 5 // failures listed inline; the log keeps more

/** #993: "1 row", never "1 rows". */
export const rowCount = (n: number) => `${fmtCount(n)} ${n === 1 ? 'row' : 'rows'}`

// UPS-H1 (owner decision 2026-08-11): beyond this many updates in one run,
// the count must be typed back — the preview is passive, typing 1,200 is not.
export const CONFIRM_UPDATES_OVER = 20

/**
 * Type-to-confirm for an update run: the prompt shows the count with Indian
 * grouping (1,23,456), so the typed value matches with or without the commas.
 */
export function confirmsCount(typed: string, total: number): boolean {
  return typed.trim().replace(/,/g, '') === String(total)
}

const READY = { one: 'is ready to import', all: 'are ready to import' }

/** `matched`: the rows are matched with those already there, so the check says what changes. `ready`: what a row
 *  without problems is said to be. */
export function CheckResult<F extends { message: string }>({ i, check, matched, ready = READY, failLabel }: {
  i: number
  check: Omit<ImportFacts, 'failed'> & { valid: number; failed: F[] }
  matched: boolean
  ready?: { one: string; all: string }
  failLabel: (failure: F) => string
}) {
  return (
    <div className="mt-2 text-sm" data-testid={`iw-check-${i}`}>
      {/* Matched rows are not necessarily changed rows. */}
      {check.failed.length === 0 ? (
        <span className="text-positive">
          {check.valid === 1 ? `✓ The 1 row ${ready.one}` : `✓ All ${fmtCount(check.valid)} rows ${ready.all}`}
        </span>
      ) : (
        <span className="text-negative">
          {rowCount(check.valid)} ready, {fmtCount(check.failed.length)} with problems:{' '}
          {check.failed.slice(0, ERRORS_ON_SCREEN).map(failLabel).join('; ')}
          {check.failed.length > ERRORS_ON_SCREEN && ` … and ${check.failed.length - ERRORS_ON_SCREEN} more`}
        </span>
      )}
      {!matched && check.tracks_changes === false && (
        <Notice tone="caution" className="mt-2">This Table does not keep change history. Imports overwrite existing values, including hand edits.</Notice>
      )}
      {matched && (
        <div className="mt-2 text-ink" data-testid={`iw-check-fields-${i}`}>
          <ImportPreviewFacts report={check} />
        </div>
      )}
      {check.skipped > 0 && (
        <span className="ml-1 text-ink-muted" data-testid={`iw-check-skipped-${i}`}>
          ({rowCount(check.skipped)} {check.skipped === 1 ? 'has' : 'have'} no data in the imported columns and will be
          skipped)
        </span>
      )}
    </div>
  )
}

export function ConfirmUpdates({ total, typed, busy, onTyped, onGo }: {
  total: number
  typed: string
  busy: boolean
  onTyped: (typed: string) => void
  onGo: () => void
}) {
  return (
    <span
      className="mr-2 rounded bg-caution-tint px-2 py-1 text-sm text-caution"
      data-testid="iw-confirm-updates"
    >
      This import will <strong>change {fmtCount(total)} existing rows</strong>. Type{' '}
      <strong>{fmtCount(total)}</strong> to confirm:{' '}
      <input
        className={inputClasses('mx-1 w-24 py-0.5')}
        data-testid="iw-confirm-input"
        aria-label={`Type ${fmtCount(total)} to confirm changing ${fmtCount(total)} rows`}
        value={typed}
        onChange={(e) => onTyped(e.target.value)}
      />
      <button
        className={buttonClasses({ variant: 'primary', className: 'py-0.5 disabled:opacity-40' })}
        data-testid="iw-confirm-go"
        disabled={busy || !confirmsCount(typed, total)}
        onClick={onGo}
      >
        Change {fmtCount(total)} rows
      </button>
    </span>
  )
}

/** `to`: the Tables that already hold these rows, as the person reads them. `mayMatch`: matching is a choice they have.
 *  `why`: what is known of each Table's rows (#1759). */
export function AppendWarning({ rows, to, mayMatch = true, why, acknowledged, busy, onAcknowledge, onGo }: {
  rows: number
  to: string
  mayMatch?: boolean
  why: { to: string; ask: WhyAsk }[]
  acknowledged: boolean
  busy: boolean
  onAcknowledge: (yes: boolean) => void
  onGo: () => void
}) {
  return (
    <div className="rounded bg-caution-tint px-2 py-1 text-sm text-caution" data-testid="iw-append-warning">
      {why.map(({ to, ask }) => ask.why === 'before'
        && `You imported ${ask.file_name ?? 'this file'} into ${to} on ${fmtInstant(ask.at)}, and it added ${rowCount(ask.rows)}. `)}
      {why.some(({ ask }) => ask.why === 'unfinished') && 'An import of this file did not finish, so some or all of its rows may be there already. '}
      Appending adds {fmtCount(rows)} more rows
      {' '}to {to} rather than matching existing rows.
      {' '}{mayMatch ? 'Choose a matching column above instead, or deliberately add another set.' : why.every(({ ask }) => ask.why === 'there') && 'Some or all of them may be there already.'}
      <label className="mx-2 inline-flex items-center gap-1">
        <input type="checkbox" data-testid="iw-append-ack" checked={acknowledged}
          onChange={(e) => onAcknowledge(e.target.checked)} />
        Add another set of rows
      </label>
      <button type="button" data-testid="iw-append-go"
        className={buttonClasses({ variant: 'primary', className: 'py-0.5 disabled:opacity-40' })}
        disabled={busy || !acknowledged}
        onClick={onGo}>
        Append deliberately
      </button>
    </div>
  )
}
