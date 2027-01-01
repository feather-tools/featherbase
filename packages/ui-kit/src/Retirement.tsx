// #859 (ADR 0019), #1660, #1966: a deleted record is kept (retired, inside), so it leaves every list and can be brought
// back. People are only ever told that it is deleted. These parts are the same in the Admin and on any app's page
// (#1653): they read and write through the page's PlatformCalls (platform.ts). The server owns every rule (the delete
// right to delete; the write right, or having deleted it, to restore); these only ask and show.
import { useEffect, useState } from 'react'
import type { RowPeople, RowPerson } from 'shared'
import { buttonClasses } from './Button'
import { fmtCount, fmtInstant } from './format'
import { Writes } from './LookOnly'
import { ActingBy } from './PersonLabel'
import { RecordLink } from './RecordLink'
import { STARS_TOPIC } from './RecordStar'
import { StatusPill } from './StatusPill'
import { rowCapabilitiesPath } from './Tags'
import { useToastIfAny } from './Toast'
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
  return <StatusPill tone="missing" className={`border border-ink-subtle ${className ?? ''}`}><span data-testid="retired-badge">Deleted</span></StatusPill>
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

/** "Deleted <when> by <who>", with the reason if one was given, under a deleted record's heading; nothing for a record in use. `record`: the
 *  record as the page holds it. */
export function RetiredNotice({ table, row, record, className = 'mb-3' }: { table: string; row: string; record: RetiredRecord; className?: string }) {
  if (record.retired_at == null) return null
  return (
    <p className={`${className} text-sm wrap-anywhere text-ink-muted`} data-testid="retired-notice">
      Deleted {fmtInstant(String(record.retired_at))} by{' '}
      {record.retired_by
        ? <RetiredBy key={String(record.retired_by)} table={table} row={row} id={String(record.retired_by)} at={`${String(record.retired_at)} ${String(record.updated_at)}`} />
        : <span className="font-medium text-ink">someone</span>}
      {record.retired_reason ? <> — <span className="text-ink" data-testid="retired-reason">{String(record.retired_reason)}</span></> : null}
    </p>
  )
}

/** Says that records were deleted, and offers Undo, which brings them back (#1966). For any screen that deletes:
 *  the Admin's form and lists, and an app's page. `after`: the screen's own refresh once they are back. */
export function useDeletedNotice() {
  // A page without toasts says nothing: the record is under Deleted in its list, with Restore.
  const toast = useToastIfAny()
  const calls = usePlatform()
  const changed = usePlatformChange()
  return (table: string, rows: { id: string; name: string }[], after?: () => unknown) => toast?.({
    message: <span data-testid="deleted-notice">{rows.length === 1 ? `“${rows[0]!.name}” deleted` : `${fmtCount(rows.length)} records deleted`}</span>,
    action: {
      label: 'Undo',
      async run() {
        try { for (const { id } of rows) await calls.post(`${recordPath(table, id)}:reactivate`, {}) }
        finally {
          await changed(tableRecordsPath(table), `list:${table}`, STARS_TOPIC, ...rows.flatMap(({ id }) => [recordPath(table, id), rowCapabilitiesPath(table, id)]))
          await tellPage(after)
        }
      },
    },
  })
}

interface RecordRetirementProps {
  table: string
  row: string
  /** The record's readable name, said once it is deleted. */
  name: string
  /** Runs after each change, for a page that keeps its records elsewhere (its own list, say). */
  onChange?: () => unknown
}

/** Deleting one record and bringing it back, for an app's page (#1966): Delete while it is in use, which asks nothing
 *  and offers Undo; once deleted, who deleted it and when, and Restore. Each is offered only when the server says this
 *  person may do it to this record. A record in use that this person may not delete shows nothing. */
export function RecordRetirement(props: RecordRetirementProps) {
  // Another record starts afresh: an open question or a refusal belongs to the record it was about.
  return <OneRetirement key={JSON.stringify([props.table, props.row])} {...props} />
}

function OneRetirement({ table, row, name, onChange }: RecordRetirementProps) {
  const record = usePlatformRead<RetiredRecord>(recordPath(table, row), { topics: [tableRecordsPath(table)] })
  const may = usePlatformRead<{ retire?: boolean; reactivate?: boolean }>(rowCapabilitiesPath(table, row))
  const reactivate = useReactivate(table, row)
  const calls = usePlatform()
  const changed = usePlatformChange()
  const sayDeleted = useDeletedNotice()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const read = () => changed(recordPath(table, row), rowCapabilitiesPath(table, row), tableRecordsPath(table), `/api/activity/${enc(table)}/${enc(row)}`, STARS_TOPIC)
  async function remove() {
    setBusy(true)
    setError(null)
    const stamp = record.data?.updated_at
    try {
      // An app's own record is deleted as it was read.
      await calls.delete(`${recordPath(table, row)}${stamp == null ? '' : `?updated_at=${enc(String(stamp))}`}`)
      sayDeleted(table, [{ id: row, name }], onChange)
      await read()
      await tellPage(onChange)
    } catch (err) {
      setError(words(err, 'Delete failed'))
      // Someone else may have changed it first: shown as it is now. The page's own records did not change.
      await read()
    }
    setBusy(false)
  }

  async function putBack() {
    setBusy(true)
    setError(null)
    try {
      await reactivate()
      await tellPage(onChange)
    } catch (err) {
      setError(words(err, 'Restore failed'))
    }
    setBusy(false)
  }

  if (!record.data) return record.error ? <p role="alert" className="text-sm text-negative">Whether this is deleted could not be read.</p> : null
  const retired = record.data.retired_at != null
  const mayRetire = !retired && may.data?.retire === true
  const mayReactivate = retired && may.data?.reactivate === true
  if (!retired && !mayRetire && !error) return null
  return (
    <div className="flex flex-wrap items-center gap-2" data-testid="record-retirement">
      {retired && <RetiredBadge />}
      <RetiredNotice table={table} row={row} record={record.data} className="min-w-0" />
      <Writes>
        {mayRetire && <button type="button" onClick={() => void remove()} disabled={busy} className={buttonClasses({ variant: 'danger', className: 'disabled:opacity-40' })} data-testid="record-retire">Delete</button>}
        {mayReactivate && <button type="button" onClick={() => void putBack()} disabled={busy} className={buttonClasses({ className: 'disabled:opacity-40' })} data-testid="record-reactivate">Restore</button>}
      </Writes>
      {error && <p role="alert" className="text-sm text-negative" data-testid="record-retirement-error">{error}</p>}
    </div>
  )
}
