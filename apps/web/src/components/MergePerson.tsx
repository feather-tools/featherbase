// #1952: merging one person's record into another, on the Person page. The manager picks the record to keep, sees the
// two side by side, and confirms; the closed record's page then says where it went, with Undo. The server decides
// everything (apps/server/src/person-merge.ts); this shows what it says.
import { useState, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { MergeInto, MergePreview, MergeSide, MergeState, MergeUndone } from 'shared'
import { Notice, PersonLabel, PersonPicker, buttonClasses, fmtCount, fmtInstant, labelClasses, raisedClasses } from '@featherbase/ui-kit'
import { ApiError, api } from '../lib/api'

const at = (person: string, action: string) => `/api/table/Person/${encodeURIComponent(person)}:${action}`
const said = (err: unknown, otherwise: string) => (err instanceof ApiError ? err.message : otherwise)
const records = (n: number) => `${fmtCount(n)} ${n === 1 ? 'record' : 'records'}`

/** Whether this person's record may be merged, and where it went if it was. Asked only on a Person's page. */
export function useMergeState(person: string, enabled: boolean) {
  return useQuery({ queryKey: ['person-merge', person], queryFn: () => api.get<MergeState>(at(person, 'merges')), enabled })
}

/** One of the two records: who it is, as a link, and what the manager compares. */
function Side({ heading, side }: { heading: string; side: MergeSide }) {
  const facts: [string, ReactNode][] = [
    ['Email', side.email ?? 'None'],
    ['Sign-In Methods', side.sign_ins.map((s) => `${s.method}${s.name ? ` (${s.name})` : ''}${s.waiting ? ', invited' : ''}`).join(', ') || 'None'],
    ['Employee Records', side.employee_codes.join(', ') || (side.employee_record ? 'Yes' : 'None')],
    ['Roles', side.roles.join(', ') || 'None'],
    ['Last Sign-In', side.last_sign_in ? fmtInstant(side.last_sign_in) : 'Never'],
  ]
  return (
    <section aria-label={heading} className="min-w-0 rounded-control bg-subtle p-3" data-testid={`merge-side-${heading.toLowerCase()}`}>
      <h3 className="mb-1 text-xs font-semibold text-ink-subtle">{heading}</h3>
      <PersonLabel rowId={side.id} name={side.name} label={side.label ?? undefined} className="[container-type:normal]" />
      {!side.enabled && <p className="text-xs text-ink-muted">Switched off</p>}
      <dl className="mt-2 space-y-1.5 text-sm">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-ink-subtle">{label}</dt>
            <dd className="wrap-anywhere text-ink">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

/** Asks which record to keep, shows both, and merges on confirm. `onMerged` runs once the page's reads are fresh. */
export function MergeDialog({ person, onClose, onMerged }: { person: string; onClose: () => void; onMerged: (result: MergeInto) => void }) {
  const queryClient = useQueryClient()
  const [other, setOther] = useState<string | null>(null)
  // Whether the record this page shows is the one kept, after all.
  const [swapped, setSwapped] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [closed, kept] = swapped ? [other ?? '', person] : [person, other ?? '']
  const preview = useQuery({
    queryKey: ['person-merge-preview', closed, kept],
    queryFn: () => api.get<MergePreview>(`${at(closed, 'merge_preview')}?into=${encodeURIComponent(kept)}`),
    enabled: Boolean(other), staleTime: 0,
  })
  const data = preview.data

  async function confirm() {
    setBusy(true)
    setError(null)
    try {
      const result = await api.post<MergeInto>(at(closed, 'merge_into'), { into: kept })
      await queryClient.invalidateQueries()
      onMerged(result)
    } catch (err) {
      setError(said(err, 'The merge failed'))
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40" onClick={onClose} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="merge-title" className={raisedClasses('max-h-[90vh] w-full max-w-2xl overflow-y-auto p-4')}
        data-testid="merge-dialog" onClick={(e) => e.stopPropagation()}>
        <h2 id="merge-title" className="mb-2 text-base font-semibold text-ink">Merge Into…</h2>
        <p className="mb-3 text-sm text-ink-muted">
          For one individual who has two records. Everything moves to the record you keep. The other stays, switched off, and leads to it.
        </p>
        <label htmlFor="merge-other" className={labelClasses()}>The Other Record</label>
        <PersonPicker name="merge-other" label="The Other Record" value={other} pickOnly exclude={[person]} inputProps={{ id: 'merge-other' }}
          onChange={(id) => { setOther(id); setSwapped(false); setError(null) }} />
        {preview.isError && <p role="alert" className="mt-3 text-sm text-negative" data-testid="merge-preview-error">{said(preview.error, 'The two records could not be compared')}</p>}
        {data && (
          <>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Side heading="Keep" side={data.keep} />
              <Side heading="Close" side={data.close} />
            </div>
            {data.suggestion === 'keep' && <p className="mt-3 text-sm text-ink-muted" data-testid="merge-suggestion">Suggested: keep {data.keep.name}. The employee record is on it.</p>}
            {data.suggestion === 'swap' && (
              <Notice tone="caution" className="mt-3">
                <span data-testid="merge-suggestion">The employee record is on {data.close.name}. Featherbase suggests keeping that record.</span>{' '}
                <button type="button" onClick={() => setSwapped(!swapped)} className="text-action hover:underline">Keep {data.close.name} Instead</button>
              </Notice>
            )}
            {data.refused && <Notice tone="negative" className="mt-3"><span data-testid="merge-refused">{data.refused}</span></Notice>}
            {data.notes.length > 0 && <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-ink" data-testid="merge-notes">{data.notes.map((note) => <li key={note}>{note}</li>)}</ul>}
            {data.moves.length > 0 && (
              <p className="mt-3 text-sm text-ink-muted" data-testid="merge-moves">
                Moves to {data.keep.name}: {data.moves.map((m) => `${m.what} ${fmtCount(m.rows)}${m.already_there ? ` (${fmtCount(m.already_there)} already there)` : ''}`).join(' · ')}
              </p>
            )}
          </>
        )}
        {error && <p role="alert" className="mt-3 text-sm text-negative" data-testid="merge-error">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={buttonClasses()}>Cancel</button>
          <button type="button" onClick={() => void confirm()} disabled={!data || Boolean(data.refused) || busy} data-testid="merge-confirm"
            className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })}>
            {busy ? 'Merging…' : data && !data.refused ? `Merge Into ${data.keep.name}` : 'Merge'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** On a Person's page: where a merged record went, with Undo; and what the last merge or undo here did. */
export function MergeNotice({ person, state, merged, onChanged }: { person: string; state: MergeState | undefined; merged: MergeInto | null; onChanged: () => void }) {
  const queryClient = useQueryClient()
  const [busy, setBusy] = useState(false)
  const [undone, setUndone] = useState<MergeUndone | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function undo() {
    setBusy(true)
    setError(null)
    try {
      const result = await api.post<MergeUndone>(at(person, 'undo_merge'), {})
      await queryClient.invalidateQueries()
      setUndone(result)
      onChanged()
    } catch (err) {
      setError(said(err, 'The merge could not be undone'))
    } finally {
      setBusy(false)
    }
  }

  const into = state?.merged_into
  const moved = merged && !undone && [merged.kept, merged.closed].includes(person) ? `${records(merged.moved)} moved${merged.left ? `; ${records(merged.left)} it already had stayed` : ''}.` : null
  if (!into && !undone && !(merged && merged.kept === person)) return null
  return (
    <Notice tone={undone?.not_restored.length ? 'caution' : 'info'} className="mb-3">
      <div data-testid="merge-notice">
        {into && <>Merged into <PersonLabel rowId={into.id} name={into.name} label={into.label ?? undefined} layout="inline" className="[container-type:normal]" />{state?.merge && <> by {state.merge.by.name} on {fmtInstant(state.merge.at)}</>}. {moved}</>}
        {!into && !undone && <>Another record was merged into this one. {moved}</>}
        {!into && undone && (undone.not_restored.length
          ? <>The merge was undone. Not put back: {undone.not_restored.map((left) => `${left.what} (${fmtCount(left.rows)})`).join('; ')}.</>
          : <>The merge was undone. Both records are as they were.</>)}
        {into && state?.merge?.may_undo && (
          <button type="button" onClick={() => void undo()} disabled={busy} className={buttonClasses({ className: 'ml-2 disabled:opacity-40' })} data-testid="merge-undo">
            {busy ? 'Undoing…' : 'Undo Merge'}
          </button>
        )}
        {error && <p role="alert" className="mt-1 text-negative" data-testid="merge-undo-error">{error}</p>}
      </div>
    </Notice>
  )
}
