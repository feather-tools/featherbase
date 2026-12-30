import { useId, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button, Field, Notice, PersonPicker, RecordLink, Select, TextArea, TextInput, fmtDate, labelClasses } from '@featherbase/ui-kit'
import { ApiError, api } from '../lib/api'

// #1919: the changes the MotherDuck sync found and nobody has explained yet. MotherDuck says only that an account came or
// went; whoever knows says here who asked, and why. A ticket is asked for where our team made the change, never required:
// the change has already happened.

const TABLE = 'MotherDuck Account Change'

export interface MotherDuckChange { row_id: string; account: string; username: string; email: string | null; change_kind: 'Added' | 'Switched Off' | 'Removed' | 'Back'; found_on: string | null; updated_at: string }

/** The reasons that fit: an account that came needs other words than one that went. */
const REASONS = { came: ['Needs Access', 'Shared Login', 'Other'], went: ['Left', 'Shared Login', 'No Longer Needed', 'Security', 'Other'] }
const came = (kind: MotherDuckChange['change_kind']) => kind === 'Added' || kind === 'Back'

export function MotherDuckChanges({ changes, onSaved }: { changes: MotherDuckChange[]; onSaved: () => void }) {
  // Explained on this page: they stay, in one line, with what was said.
  const [said, setSaid] = useState<Record<string, { change: MotherDuckChange; words: string }>>({})
  const open = changes.filter((change) => !said[change.row_id])
  return (
    <>
      <p className="text-sm text-ink-muted">MotherDuck says that these accounts changed, not why. What you say is kept with the account.</p>
      {!open.length && !Object.keys(said).length && <p className="text-sm text-ink-muted">Every change has a reason.</p>}
      <ul className="divide-y divide-border rounded-card border border-border bg-surface empty:hidden">
        {Object.entries(said).map(([id, { change, words }]) => (
          <li key={id} data-testid="md-change-said" className="bg-positive-tint px-4 py-3 text-sm text-positive"><RecordLink table={TABLE} rowId={id} name={`${change.username} · ${change.change_kind}`} /> · {words}</li>
        ))}
        {open.map((change) => <Change key={change.row_id} change={change} onSaid={(words) => { setSaid((was) => ({ ...was, [change.row_id]: { change, words } })); onSaved() }} />)}
      </ul>
    </>
  )
}

function Change({ change, onSaid }: { change: MotherDuckChange; onSaid: (words: string) => void }) {
  const qc = useQueryClient()
  const [reason, setReason] = useState(''), [details, setDetails] = useState(''), [askedBy, setAskedBy] = useState<string | null>(null)
  const askedId = useId()
  const [ourTeam, setOurTeam] = useState(false), [ticket, setTicket] = useState('')
  const save = useMutation({
    mutationFn: () => api.patch(`/api/table/${encodeURIComponent(TABLE)}/${encodeURIComponent(change.row_id)}`,
      { reason, details, asked_by: askedBy, our_team: ourTeam, ticket: ourTeam ? ticket : null, updated_at: change.updated_at }),
    onSuccess: () => {
      onSaid(`${reason}${ourTeam && !ticket.trim() ? ' · no ticket yet' : ''}`)
      void qc.invalidateQueries({ queryKey: ['doc', TABLE, change.row_id] })
    },
  })
  const wrong = save.error instanceof ApiError ? save.error : undefined
  const other = reason === 'Other'
  return (
    <li data-testid="md-change" data-username={change.username} className="flex flex-col gap-3 px-4 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="min-w-0"><b className="font-medium"><RecordLink table="MotherDuck Account" rowId={change.account} name={change.username} /></b>{change.email && <span className="text-ink-muted"> · {change.email}</span>}</span>
        <span className="text-ink-muted">{change.change_kind}{change.found_on ? ` · found ${fmtDate(change.found_on)}` : ' · before changes were kept'}</span>
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (reason) save.mutate() }}>
        <Field label="Reason"><Select value={reason} onChange={(e) => setReason(e.target.value)} required>
          <option value="">Choose a reason</option>
          {REASONS[came(change.change_kind) ? 'came' : 'went'].map((each) => <option key={each}>{each}</option>)}
        </Select></Field>
        <div><label htmlFor={askedId} className={labelClasses()}>Asked by</label>
          <PersonPicker name="asked_by" label="Asked by" value={askedBy} floating pickOnly onChange={(id) => setAskedBy(id)} inputProps={{ id: askedId }} /></div>
        <div className="sm:col-span-2"><Field label={other ? 'Details' : 'Details (optional)'} error={wrong?.fields?.details}>
          <TextArea rows={2} value={details} required={other} onChange={(e) => setDetails(e.target.value)} placeholder="What somebody reading this later should know" /></Field></div>
        <label className="flex min-h-control items-center gap-2 self-start text-sm text-ink"><input type="checkbox" className="size-4 accent-[var(--color-action)]" checked={ourTeam} onChange={(e) => setOurTeam(e.target.checked)} />Our team made this change</label>
        {ourTeam && <Field label="Ticket" hint="Its number, or a link to it. You can save without one and add it later."><TextInput value={ticket} onChange={(e) => setTicket(e.target.value)} /></Field>}
        {save.isError && !wrong?.fields?.details && <div className="sm:col-span-2"><Notice tone="negative">{wrong ? wrong.message : 'This was not saved.'}</Notice></div>}
        <div className="flex justify-end sm:col-span-2"><Button type="submit" variant="primary" disabled={!reason} loading={save.isPending}>Save Reason</Button></div>
      </form>
    </li>
  )
}
