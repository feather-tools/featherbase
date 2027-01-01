// Picking rows of a list and acting on them all (UI-012, #332): the Admin's list and an app's page draw these
// parts (#1665). One request carries the whole selection, and the server puts each row through a single row's save or
// delete, so each is checked against the person's own permission there; what is offered here is advice.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { keepsDeleted, type RowCapabilities } from 'shared'
import { buttonClasses } from './Button'
import { raisedClasses } from './Card'
import { inputClasses, Select } from './Field'
import { fmtCount } from './format'
import { NO_COLUMN_TYPES, type ListColumnDef } from './list-columns'
import { usePlatform, usePlatformChange } from './platform'
import { usePlatformReads } from './platform-reads'
import { RecordLink } from './RecordLink'
import { useDeletedNotice } from './Retirement'
import { useToastIfAny } from './Toast'
import { failureMessage } from './refusal'
import { isRowsReadOnly, type RowsWritableMeta } from './rows-read-only'
import { rowCapabilitiesPath } from './Tags'

/** The rows picked in a list: none once `scope` (what the list is asked for) changes, and never one that is not among
 *  `shown`, the rows on the page now (undefined while they are on their way). A sort, or a change by someone else, may
 *  move a picked row off the page; it is let go, so nothing is done to a row the person no longer sees picked. */
export function useRowSelection(scope: string, shown: string[] | undefined) {
  const [picked, select] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => select(new Set()), [scope])
  const onPage = new Set(shown)
  const seen = [...picked].filter((id) => onPage.has(id))
  const selected: ReadonlySet<string> = seen.length === picked.size ? picked : new Set(seen)
  const letGo = shown !== undefined && selected !== picked
  useEffect(() => {
    if (letGo) select(selected)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [letGo])
  function toggle(id: string) {
    select((was) => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  return { selected, select, toggle }
}

/** The square box that picks one row; `title` names it (#514). */
export function SelectRow({ title, selected, onToggle }: { title: string; selected: boolean; onToggle: () => void }) {
  return (
    <label className="cursor-pointer">
      <input type="checkbox" aria-label={`Select ${title}`} data-testid="row-check" checked={selected} onChange={onToggle} />
    </label>
  )
}

/** The box in the heading that picks every row on the page, or none. */
export function SelectAllRows({ ids, selected, onSelect }: { ids: string[]; selected: ReadonlySet<string>; onSelect: (next: ReadonlySet<string>) => void }) {
  return (
    <label className="cursor-pointer">
      <input
        type="checkbox"
        aria-label="Select all rows"
        data-testid="select-all"
        checked={ids.length > 0 && ids.every((id) => selected.has(id))}
        onChange={(e) => onSelect(new Set(e.target.checked ? ids : []))}
      />
    </label>
  )
}

/** A refused row: its name as the list showed it, and why. */
interface Refused { row: { id: string; name: string }; why: string }
/** What the bar says after a change. `lasting`: some rows may have changed, so the list is read again and it is said even
 *  if no refused row is left on the page to stay picked. */
interface Said { lead: string; refused: Refused[]; lasting: boolean }
type Refusal = { message: string; fields?: Record<string, string>; row?: string }
/** A row a change on a connected Table could not make (#332). */
type FailedRow = Refusal & { row_id: string }

const UNEDITABLE = new Set(['Sub-table', 'Attach', 'Attach Image', 'JSON'])
type BulkColumn = ListColumnDef & { read_only?: boolean; hidden?: boolean }

export function BulkBar({ table, scope, meta, selected, onSelect, nameOf, onChanged, more }: {
  table: string
  /** What the list is asked for, as useRowSelection takes it. */
  scope: string
  meta: RowsWritableMeta & { columns: BulkColumn[]; name?: string; kind?: string | null; system?: boolean | null }
  selected: ReadonlySet<string>
  onSelect: (next: ReadonlySet<string>) => void
  /** A picked row's name as the list shows it. */
  nameOf: (id: string) => string
  /** The rows just changed or deleted, for a screen that keeps them elsewhere too. */
  onChanged?: (done: { deleted: boolean; ids: string[] }) => Promise<unknown> | void
  /** A screen's own actions on the selection, after the bar's. */
  more?: (busy: boolean) => ReactNode
}) {
  const calls = usePlatform()
  const change = usePlatformChange()
  const at = encodeURIComponent(table)
  const readOnly = isRowsReadOnly(meta)
  const sayDeleted = useDeletedNotice()
  const toasts = useToastIfAny() !== null
  // A mixed selection still reaches the server, which decides on each row; nothing is offered that no picked row allows.
  const access = usePlatformReads<RowCapabilities>(readOnly ? [] : [...selected].map((id) => rowCapabilitiesPath(table, id)), [`list:${table}`])
  const canDelete = access.some((a) => a.data?.delete)
  // #1966: rows that are kept and come back. The server says so of each picked row; until it has, the Table's kind does.
  const keeps = access.length > 0 && access.every((a) => a.data?.keeps ?? keepsDeleted({ ...meta, name: meta.name ?? table }))
  // Without a question only where Undo can be offered: a page with no toasts asks first, as it says what will happen.
  const atOnce = keeps && toasts
  const canEdit = access.some((a) => a.data?.write)
  const [field, setField] = useState('')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<Said | null>(null)
  // #327: deleting asks first, like deleting one row or the whole Table.
  const [confirming, setConfirming] = useState(false)
  const deleteButton = useRef<HTMLButtonElement>(null)
  // Escape closes it wherever focus has wandered, and focus goes back to the Delete that opened it.
  useEffect(() => {
    if (!confirming || busy) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setConfirming(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirming, busy])
  useEffect(() => {
    if (!confirming) return
    const opener = deleteButton.current
    return () => opener?.focus()
  }, [confirming])
  // Tells `send` once the bar has let the rows go that it is done with, or is gone itself.
  const drawn = useRef<(() => void) | null>(null)
  useEffect(() => { drawn.current?.(); drawn.current = null })
  useEffect(() => () => drawn.current?.(), [])
  // What was asked and said is about the rows picked then.
  const none = selected.size === 0
  useEffect(() => {
    if (none) setConfirming(false)
    setSaid((was) => (was?.lasting && none ? was : null))
  }, [none])
  useEffect(() => setSaid(null), [scope])

  const columns = meta.columns.filter((c) => !NO_COLUMN_TYPES.has(c.column_type) && !UNEDITABLE.has(c.column_type) && !c.read_only && !c.hidden)
  // #540: a refusal names each refused field by its label, and why.
  const words = (refusal: Refusal) => failureMessage(refusal, (name) => meta.columns.find((c) => c.column_name === name)?.label ?? name)

  // #332: one request for the whole selection. On a platform Table it is all-or-nothing, so a refusal means no row
  // changed. A connected Table's rows are tried one by one; the ones that failed stay selected, named with their reasons.
  async function send(action: 'bulk-edit' | 'bulk-delete', body: Record<string, unknown>) {
    const ids = [...selected]
    const names = new Map(ids.map((id) => [id, nameOf(id)]))
    const row = (id: string) => ({ id, name: names.get(id) ?? id })
    const deleted = action === 'bulk-delete'
    setBusy(true)
    setSaid(null)
    try {
      const result = await calls.post<{ changed?: number; deleted?: number; failed?: FailedRow[]; already_deleted?: string[] }>(`/api/table/${at}:${action}`, { rows: ids, ...body })
      const failed = result.failed ?? []
      const kept = new Set(failed.map((f) => f.row_id))
      const read = () => Promise.all([onChanged?.({ deleted, ids: ids.filter((id) => !kept.has(id)) }), change(`list:${table}`)])
      const done = (deleted ? result.deleted : result.changed) ?? 0
      // The rows done with are no longer picked before the list is read again: asking what may be done to a row just
      // deleted would only be refused.
      onSelect(kept)
      setConfirming(false)
      if (failed.length) setSaid({
        lead: `${fmtCount(done)} of ${fmtCount(done + failed.length)} ${deleted ? 'deleted' : 'changed'}.`,
        refused: failed.map((f) => ({ row: row(f.row_id), why: words(f) })),
        lasting: true,
      })
      await new Promise<void>((resolve) => { drawn.current = resolve })
      await read()
      // What this Delete deleted: not a row that was deleted before it, which Undo must leave as it was.
      const before = new Set(result.already_deleted ?? [])
      const gone = ids.filter((id) => !kept.has(id) && !before.has(id))
      if (deleted && keeps && gone.length) sayDeleted(table, gone.map(row), () => onChanged?.({ deleted: false, ids: gone }))
    } catch (error) {
      const refusal = refusedWhole(error, deleted, row)
      setSaid(refusal)
      // An answer that never came does not say what was done: the list is read again.
      if (refusal.lasting) await Promise.all([onChanged?.({ deleted, ids: [] }), change(`list:${table}`)])
    } finally {
      setBusy(false)
      setConfirming(false)
    }
  }
  function refusedWhole(error: unknown, deleted: boolean, row: (id: string) => { id: string; name: string }): Said {
    const refusal = error as Partial<Refusal> & { type?: string }
    // Only the platform's own refusals carry a type; anything else (the network) has no words worth showing.
    if (!refusal?.type || !refusal.message) return { lead: deleted ? 'Bulk delete failed' : 'Bulk edit failed', refused: [], lasting: true }
    // The message names the refused row by its id; the row is shown as a link in its place.
    const cut = refusal.row ? refusal.message.indexOf(`${refusal.row}: `) : -1
    if (cut < 0) return { lead: words(refusal as Refusal), refused: [], lasting: false }
    const why = words({ message: refusal.message.slice(cut + refusal.row!.length + 2), fields: refusal.fields })
    return { lead: refusal.message.slice(0, cut).trim(), refused: [{ row: row(refusal.row!), why }], lasting: false }
  }
  function edit() {
    const type = columns.find((c) => c.column_name === field)?.column_type
    const sent: unknown = type === 'Check' ? ['1', 'true', 'yes'].includes(value.trim().toLowerCase()) : value === '' ? null : value
    void send('bulk-edit', { values: { [field]: sent } })
  }

  if (readOnly || (none && !said)) return null
  const saying = said && (
    <span className="text-xs text-negative" role="alert" data-testid="bulk-error">
      {said.lead}
      {said.refused.map(({ row, why }, i) => (
        <span key={row.id}>{i ? '; ' : ' '}<RecordLink table={table} rowId={row.id} name={row.name} canOpen="ask" />: {why}</span>
      ))}
    </span>
  )
  if (none) return <div className="mb-3">{saying}</div>
  return (
    <>
      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 p-4" onClick={() => !busy && setConfirming(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-delete-title"
            className={raisedClasses('w-full max-w-md p-4')}
            data-testid="bulk-delete-dialog"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="bulk-delete-title" className="mb-2 text-base font-semibold text-ink">
              Delete {fmtCount(selected.size)} row{selected.size === 1 ? '' : 's'}?
            </h2>
            <p className="mb-3 text-sm text-ink-muted">
              {keeps ? 'They leave the list, and stay under Status: Deleted, where each can be restored.' : 'The selected rows will be permanently deleted. This cannot be undone.'}
            </p>
            <div className="flex justify-end gap-2">
              <button autoFocus type="button" onClick={() => setConfirming(false)} disabled={busy} className={buttonClasses()} data-testid="bulk-delete-cancel">
                Cancel
              </button>
              <button type="button" onClick={() => void send('bulk-delete', {})} disabled={busy}
                className={buttonClasses({ variant: 'danger', className: 'disabled:opacity-40' })} data-testid="bulk-delete-confirm">
                {busy ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="mb-3 flex flex-wrap items-center gap-3 rounded-control bg-action-tint px-3 py-2 text-sm" data-testid="bulk-bar">
        <span className="font-medium text-ink" data-testid="bulk-count">{fmtCount(selected.size)} selected</span>
        {canDelete && (
          <button type="button" ref={deleteButton} onClick={() => (atOnce ? void send('bulk-delete', {}) : setConfirming(true))} disabled={busy} className={buttonClasses({ variant: 'danger' })} data-testid="bulk-delete">
            Delete rows
          </button>
        )}
        <button type="button" onClick={() => onSelect(new Set())} disabled={busy} className={buttonClasses()}>Clear selection</button>
        {canEdit && (
          <span className="flex flex-wrap items-center gap-2">
            <Select value={field} onChange={(e) => setField(e.target.value)} className="w-40" aria-label="Field to edit" data-testid="bulk-edit-field">
              <option value="">Edit field…</option>
              {columns.map((c) => <option key={c.column_name} value={c.column_name}>{c.label ?? c.column_name}</option>)}
            </Select>
            {field && (
              <>
                <input value={value} onChange={(e) => setValue(e.target.value)} placeholder="New value" className={inputClasses('w-40')} aria-label="New value" data-testid="bulk-edit-value" />
                <button type="button" onClick={edit} disabled={busy} className={buttonClasses({ variant: 'primary' })} data-testid="bulk-edit-apply">Apply</button>
              </>
            )}
          </span>
        )}
        {more?.(busy)}
        {saying}
      </div>
    </>
  )
}
