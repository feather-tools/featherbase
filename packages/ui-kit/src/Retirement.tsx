// #859 (ADR 0019), #1660: retiring a record takes it out of use without deleting it, and it can be put back. These
// parts are the same in the Admin and on any package's page (#1653): they read and write through the page's
// PlatformCalls (platform.ts). The server owns every rule (the delete right to retire, the write right to reactivate,
// a reason required); these only ask and show.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { RowPeople, RowPerson } from 'shared'
import { buttonClasses } from './Button'
import { raisedClasses } from './Card'
import { inputClasses, labelClasses } from './Field'
import { fmtInstant } from './format'
import { Writes } from './LookOnly'
import { ActingBy } from './PersonLabel'
import { RecordLink } from './RecordLink'
import { STARS_TOPIC } from './RecordStar'
import { StatusPill } from './StatusPill'
import { rowCapabilitiesPath } from './Tags'
import { TOP_LAYER_COVER, useTopLayerCover } from './TopLayer'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'

const enc = encodeURIComponent
/** The topic of every read that shows any of a Table's records, such as a list of them. */
export const tableRecordsPath = (table: string) => `/api/table/${enc(table)}`
/** Where one record is read. */
export const recordPath = (table: string, row: string) => `${tableRecordsPath(table)}/${enc(row)}`

/** What a record holds about its own retirement. */
export interface RetiredRecord { retired_at?: unknown; retired_by?: unknown; retired_reason?: unknown; updated_at?: unknown }

/** Sends a retirement or a reactivation. Every kit read in the window of the record, of what may be done to it, of its
 *  Table's lists (tableRecordsPath) or of its history draws the change; so do the person's stars, where a retired
 *  record is no longer to do. After a refusal they are read again too: someone else may have changed it first. */
function useRetirementCall(table: string, row: string) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  return async (action: 'retire' | 'reactivate', body: object) => {
    const drawn = () => changed(recordPath(table, row), rowCapabilitiesPath(table, row), tableRecordsPath(table),
      `/api/activity/${enc(table)}/${enc(row)}`, STARS_TOPIC)
    await calls.post(`${recordPath(table, row)}:${action}`, body).catch((err: unknown) => {
      if (refused(err)) void drawn()
      throw err
    })
    await drawn()
  }
}

/** A refusal says why in the platform's words; anything else was not answered. */
const refused = (err: unknown) => !!(err as { status?: number }).status
const words = (err: unknown, otherwise: string) => (refused(err) ? (err as Error).message : otherwise)

/** The page's own refresh after a change that has already been made: if it fails, the change has not. */
async function tellPage(tell?: () => unknown) {
  try { await tell?.() } catch (err) { console.error('The page did not refresh after a retirement', err) }
}

/** Puts a retired record back in use. It rejects with the platform's refusal. */
export function useReactivate(table: string, row: string): () => Promise<void> {
  const send = useRetirementCall(table, row)
  return () => send('reactivate', {})
}

export function RetiredBadge({ className }: { className?: string }) {
  // A border as well as the tint: on the form's own grey header the tint alone
  // all but vanished (verifier, #859).
  return <StatusPill tone="missing" className={`border border-ink-subtle ${className ?? ''}`}><span data-testid="retired-badge">Retired</span></StatusPill>
}

/** Who retired the record: named to anyone who may read the record (#1224), a link where this person may open them, and
 *  marked when a tester did it while acting as them (#1496). */
function RetiredBy({ table, row, id, at }: { table: string; row: string; id: string; at: string }) {
  const calls = usePlatform()
  const [who, setWho] = useState<Partial<RowPerson>>()
  // The server says of each person whether they may be opened; a service account goes by its Table.
  const account = id.startsWith('svc_')
  const readable = usePlatformRead<{ tables: string[] }>(account ? '/api/navigable_tables' : null)
  useEffect(() => {
    let shown = true
    const read = async (): Promise<Partial<RowPerson>> => {
      const people = await calls.post<RowPeople>('/api/row_people', { table, rows: [row], columns: ['retired_by'] }).catch(() => ({}) as RowPeople)
      const person = people[row]?.retired_by
      if (person) return person
      // A record reached only through a share is not among a list's rows; its people are still named.
      const { names } = await calls.post<{ names: Record<string, string | null> }>('/api/people/actor_names', { table, ids: [id] }).catch(() => ({ names: {} as Record<string, string | null> }))
      return { name: names[id] ?? undefined }
    }
    void read().then((person) => { if (shown) setWho(person) })
    return () => { shown = false }
  }, [calls, table, row, id, at])

  // An id people never see (psn_…, svc_…) is never shown: it waits for its name.
  const name = who?.name ?? (account || id.startsWith('psn_') ? (who ? 'Unnamed person' : '…') : id)
  const canOpen = account ? readable.data?.tables.includes('Service Account') : who?.can_open
  return (
    <>
      <span className="font-medium text-ink" data-testid="principal-name">
        <RecordLink table={account ? 'Service Account' : 'Person'} rowId={id} name={name} canOpen={!!who?.name && !!canOpen} />
      </span>
      {who?.acting && <ActingBy tester={who.acting.tester} person={name} />}
    </>
  )
}

/** "Retired <when> by <who> — <why>", under a retired record's heading; nothing for a record in use. `record`: the
 *  record as the page holds it. */
export function RetiredNotice({ table, row, record, className = 'mb-3' }: { table: string; row: string; record: RetiredRecord; className?: string }) {
  if (record.retired_at == null) return null
  return (
    <p className={`${className} text-sm wrap-anywhere text-ink-muted`} data-testid="retired-notice">
      Retired {fmtInstant(String(record.retired_at))} by{' '}
      {record.retired_by
        ? <RetiredBy key={String(record.retired_by)} table={table} row={row} id={String(record.retired_by)} at={`${String(record.retired_at)} ${String(record.updated_at)}`} />
        : <span className="font-medium text-ink">someone</span>}
      {record.retired_reason ? <> — <span className="text-ink" data-testid="retired-reason">{String(record.retired_reason)}</span></> : null}
    </p>
  )
}

/** Asks for the reason, then retires the record. `name`: the record's readable name, `kind`: what it is ("Task").
 *  `onSubmit` runs as it is sent. `onRetired` runs once it is retired, before the question closes, for a page that
 *  keeps the record elsewhere too. */
export function RetireDialog({ table, row, name, kind, onClose, onSubmit, onRetired }: {
  table: string; row: string; name: ReactNode; kind?: string
  onClose: () => void; onSubmit?: () => void; onRetired?: () => unknown
}) {
  const send = useRetirementCall(table, row)
  const cover = useRef<HTMLDivElement>(null)
  useTopLayerCover(cover)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const ready = reason.trim().length > 0 && !busy
  // Heard on the document: a click on the question's own words leaves the focus outside it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  async function retire() {
    setBusy(true)
    setError(null)
    onSubmit?.()
    try {
      await send('retire', { reason: reason.trim() })
      await tellPage(onRetired)
      onClose()
    } catch (err) {
      setError(words(err, 'Retire failed'))
      setBusy(false)
    }
  }

  return (
    <div
      ref={cover}
      className={`${TOP_LAYER_COVER} z-50 flex items-center justify-center bg-scrim/40`}
      onClick={() => !busy && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="retire-row-title"
        className={raisedClasses('w-full max-w-md p-4')}
        data-testid="retire-row-dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="retire-row-title" className="mb-2 text-base font-semibold text-ink">Retire {kind && `${kind}: `}{name}?</h2>
        <p className="mb-3 text-sm text-ink-muted">
          It stays, with its history, but lists and pickers stop offering it. You can reactivate it later.
        </p>
        <Writes>
          <label htmlFor="retire-reason" className={labelClasses()}>Reason</label>
          <textarea
            id="retire-reason"
            autoFocus
            required
            maxLength={1000}
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            data-testid="retire-reason"
            className={inputClasses('mb-3 w-full')}
            placeholder="Why it is out of use"
          />
        </Writes>
        {error && <p role="alert" className="mb-3 text-sm text-negative" data-testid="retire-row-error">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={buttonClasses()} data-testid="retire-row-cancel">Cancel</button>
          <Writes>
            <button
              type="button"
              onClick={() => void retire()}
              disabled={!ready}
              className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })}
              data-testid="retire-row-confirm"
            >
              {busy ? 'Retiring…' : 'Retire'}
            </button>
          </Writes>
        </div>
      </div>
    </div>
  )
}

interface RecordRetirementProps {
  table: string
  row: string
  /** The record's readable name, for the question asked before retiring it. */
  name: string
  /** What the record is ("Task"), ahead of its name in that question. */
  kind?: string
  /** Runs after each change, for a page that keeps its records elsewhere (its own list, say). */
  onChange?: () => unknown
}

/** One record's retirement, for a package's page: Retire while it is in use; once retired, who retired it, when and
 *  why, and Reactivate. Each is offered only when the server says this person may do it to this record. A record in
 *  use that this person may not retire shows nothing. */
export function RecordRetirement(props: RecordRetirementProps) {
  // Another record starts afresh: an open question or a refusal belongs to the record it was about.
  return <OneRetirement key={JSON.stringify([props.table, props.row])} {...props} />
}

function OneRetirement({ table, row, name, kind, onChange }: RecordRetirementProps) {
  const record = usePlatformRead<RetiredRecord>(recordPath(table, row), { topics: [tableRecordsPath(table)] })
  const may = usePlatformRead<{ retire?: boolean; reactivate?: boolean }>(rowCapabilitiesPath(table, row))
  const reactivate = useReactivate(table, row)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function putBack() {
    setBusy(true)
    setError(null)
    try {
      await reactivate()
      await tellPage(onChange)
    } catch (err) {
      setError(words(err, 'Reactivate failed'))
    }
    setBusy(false)
  }

  if (!record.data) return record.error ? <p role="alert" className="text-sm text-negative">Whether this is retired could not be read.</p> : null
  const retired = record.data.retired_at != null
  const mayRetire = !retired && may.data?.retire === true
  const mayReactivate = retired && may.data?.reactivate === true
  if (!retired && !mayRetire && !asking && !error) return null
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="record-retirement">
      {retired && <RetiredBadge />}
      <RetiredNotice table={table} row={row} record={record.data} className="min-w-0" />
      <Writes>
        {mayRetire && <button type="button" onClick={() => { setError(null); setAsking(true) }} className={buttonClasses()} data-testid="record-retire">Retire</button>}
        {mayReactivate && <button type="button" onClick={() => void putBack()} disabled={busy} className={buttonClasses({ className: 'disabled:opacity-40' })} data-testid="record-reactivate">Reactivate</button>}
      </Writes>
      {error && <p role="alert" className="text-sm text-negative" data-testid="record-retirement-error">{error}</p>}
      {asking && <RetireDialog table={table} row={row} name={name} kind={kind} onClose={() => setAsking(false)} onRetired={onChange} />}
    </div>
  )
}
