import { useId } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button, Comments, Field, Notice, PersonPicker, RecordLink, RecordList, Select, StatusPill, TextArea, TextInput, fmtDate, groupedBy, labelClasses, noGroups, type DoneChange, type ListHeader, type ListPlace, type RecordAt } from '@featherbase/ui-kit'
import { ApiError, api } from '../lib/api'
import { useCanReadTable } from '../lib/session'
import { ACCOUNT, Facts, Heading, OpenRecord, RowName, whyNot, type Drafts } from './MotherDuckParts'

// #1919, #2021: the changes the MotherDuck sync found, those nobody has explained first. MotherDuck says only that an
// account came or went; whoever knows says here who asked, and why. A ticket is asked for where our team made the change,
// never required: the change has already happened.

const CHANGE = 'MotherDuck Account Change'

export interface MotherDuckChange {
  row_id: string; account: string; username: string; email: string | null; change_kind: 'Added' | 'Switched Off' | 'Removed' | 'Back'; found_on: string | null; updated_at: string
  reason: string | null; details: string | null; asked_by: { id: string; name: string } | null; our_team: boolean; ticket: string | null
}
/** What is being said of a change. */
export type Said = { reason: string; details: string; asked_by: string | null; our_team: boolean; ticket: string }

/** The reasons that fit: an account that came needs other words than one that went. */
const REASONS = { came: ['Needs Access', 'Shared Login', 'Other'], went: ['Left', 'Shared Login', 'No Longer Needed', 'Security', 'Other'] }
const came = (kind: MotherDuckChange['change_kind']) => kind === 'Added' || kind === 'Back'
const found = (c: MotherDuckChange) => (c.found_on ? fmtDate(c.found_on) : 'Before changes were kept')
const nameOf = (c: MotherDuckChange) => `${c.username} · ${c.change_kind}`
/** What somebody has entered so far, which is there to go on from (#1953). */
const soFar = (c: MotherDuckChange): Said => ({ reason: c.reason ?? '', details: c.details ?? '', asked_by: c.asked_by?.id ?? null, our_team: c.our_team, ticket: c.ticket ?? '' })
const save = (row: string, said: Said, updated_at: string) =>
  api.patch<{ updated_at: string }>(`/api/table/${encodeURIComponent(CHANGE)}/${encodeURIComponent(row)}`, { ...said, reason: said.reason || null, details: said.details || null, ticket: (said.our_team && said.ticket) || null, updated_at })

export function MotherDuckChanges({ changes, drafts, place, onMove, header, settled, onSaid, onRefused, openLogin }: {
  changes: MotherDuckChange[]; drafts: Drafts<Said>; place: ListPlace; onMove: (to: Partial<ListPlace>, replace: boolean) => void; header: ListHeader; settled: unknown
  onSaid: (done: DoneChange) => void; onRefused: () => void; openLogin: { href: (account: string) => string; go: (account: string) => void }
}) {
  return (
    <RecordList<MotherDuckChange> name="motherduck-changes" table={CHANGE} label="MotherDuck Accounts" rows={changes} nameOf={nameOf} recordLabel="Account change"
      place={place} onMove={onMove} start={{ layout: 'table', group: 'reason' }} opensFirst={false} whenGone="close" header={header} settled={settled}
      columns={[
        { name: 'login', label: 'Login', sort: (c) => c.username, cell: (c) => <RowName table={CHANGE} row={c.row_id} name={c.username} /> },
        { name: 'what', label: 'What Changed', width: '8.5rem', sort: (c) => c.change_kind, cell: (c) => <span className="block truncate">{c.change_kind}</span> },
        { name: 'found', label: 'Found On', width: '7.5rem', shows: (room) => room.width > 620, kind: 'date', newestFirst: true, sort: (c) => c.found_on, cell: (c) => <span className="block truncate" title={found(c)}>{found(c)}</span> },
        { name: 'why', label: 'Reason', width: '10rem', sort: (c) => c.reason ?? '', cell: (c) => <Why of={c} /> },
      ]}
      groupings={[groupedBy({ name: 'reason', label: 'Reason', by: (c) => (c.reason ? 'Explained' : 'Needs A Reason'), order: ['Needs A Reason', 'Explained'] }), noGroups()]}
      search={(c) => [c.username, c.email, c.change_kind, c.reason, c.details, c.ticket]} searchLabel="Search login, change or reason"
      card={(c) => <span className="grid min-w-0 flex-1 gap-1"><RowName table={CHANGE} row={c.row_id} name={c.username} /><span className="text-xs text-ink-muted">{c.change_kind} · {found(c)}</span><span className="text-xs"><Why of={c} /></span></span>}
      record={(c, at) => <ChangeRecord change={c} at={at} draft={drafts.of(c.row_id)} onDraft={(draft) => drafts.keep(c.row_id, draft)} onSaid={onSaid} onRefused={onRefused} openLogin={openLogin} />}
      empty={{ title: 'No changes', body: 'Accounts that come, go or are switched off appear here.' }}
      missing={{ title: 'This change is not here', body: 'The link may be wrong.' }} />
  )
}

const Why = ({ of: c }: { of: MotherDuckChange }) => (c.reason ? <span className="block truncate">{c.reason}</span> : <StatusPill tone="caution">Needs a reason</StatusPill>)

function ChangeRecord({ change: c, at, draft, onDraft, onSaid, onRefused, openLogin }: {
  change: MotherDuckChange; at: RecordAt; draft?: Said; onDraft: (draft: Said | undefined) => void; onSaid: (done: DoneChange) => void; onRefused: () => void
  openLogin: { href: (account: string) => string; go: (account: string) => void }
}) {
  const said = draft ?? soFar(c), change = (to: Partial<Said>) => onDraft({ ...said, ...to }), askedId = useId(), opensPeople = useCanReadTable('Person') ?? false, other = said.reason === 'Other'
  const saving = useMutation({
    mutationFn: () => save(c.row_id, said, c.updated_at),
    onSuccess: ({ updated_at }) => {
      const before = soFar(c)
      onDraft(undefined)
      onSaid({ words: `${nameOf(c)}: ${said.reason}${said.our_team && !said.ticket.trim() ? ' · no ticket yet' : ''}`, undo: async () => {
        try { await save(c.row_id, before, updated_at) } catch (error) {
          throw new Error(error instanceof ApiError && error.status === 409 ? `${nameOf(c)} has been changed since, so it was not undone` : whyNot(error))
        }
      } })
    },
    onError: onRefused,
  })
  const wrong = saving.error instanceof ApiError ? saving.error.fields : undefined
  return (
    <OpenRecord table={CHANGE} id={c.row_id} at={at}>
      <h2 className="m-0 text-xl font-semibold wrap-anywhere text-ink" data-testid="md-change" data-username={c.username}>{nameOf(c)}</h2>
      <Facts of={[
        ['Login', <RecordLink table={ACCOUNT} rowId={c.account} name={c.username} href={openLogin.href(c.account)} onNavigate={() => openLogin.go(c.account)} />], ['Email', c.email], ['Found On', found(c)],
        ...(c.reason ? [['Reason', c.reason], ['Details', c.details], ['Asked By', c.asked_by && <RecordLink table="Person" canOpen={opensPeople} rowId={c.asked_by.id} name={c.asked_by.name} />],
          ['Made By', c.our_team && 'Our team'], ['Ticket', c.ticket ?? (c.our_team && 'No ticket yet')]] as [string, React.ReactNode][] : []),
      ]} />
      {!c.reason && <section aria-label="Why it changed"><Heading>Why It Changed</Heading>
        <p className="m-0 mb-2 text-sm text-ink-muted">MotherDuck says that this account changed, not why. What you say is kept with the account.</p>
        <form className="grid grid-cols-2 gap-3 rounded-card bg-subtle p-4" onSubmit={(e) => { e.preventDefault(); if (said.reason) saving.mutate() }}>
          <Field label="Reason"><Select value={said.reason} onChange={(e) => change({ reason: e.target.value })} required>
            <option value="">Choose a reason</option>
            {REASONS[came(c.change_kind) ? 'came' : 'went'].map((each) => <option key={each}>{each}</option>)}
          </Select></Field>
          <div><label htmlFor={askedId} className={labelClasses()}>Asked By</label><PersonPicker name="asked_by" label="Asked by" value={said.asked_by} floating pickOnly inputProps={{ id: askedId }} onChange={(id) => change({ asked_by: id })} /></div>
          <div className="col-span-2"><Field label={other ? 'Details' : 'Details (Optional)'} error={wrong?.details}>
            <TextArea rows={2} value={said.details} required={other} placeholder="What somebody reading this later should know" onChange={(e) => change({ details: e.target.value })} /></Field></div>
          <label className="flex min-h-control items-center gap-2 self-start text-sm text-ink"><input type="checkbox" className="size-4 accent-[var(--color-action)]" checked={said.our_team} onChange={(e) => change({ our_team: e.target.checked })} />Our team made this change</label>
          {said.our_team ? <Field label="Ticket (Optional)" hint="Its number, or a link to it. You can save without one and add it later." error={wrong?.ticket}><TextInput value={said.ticket} onChange={(e) => change({ ticket: e.target.value })} /></Field> : <span />}
          {saving.isError && !wrong?.details && !wrong?.ticket && <div className="col-span-2"><Notice tone="negative">{whyNot(saving.error)}</Notice></div>}
          <div className="col-span-2"><Button type="submit" variant="primary" loading={saving.isPending} disabled={!said.reason || (other && !said.details.trim())}>Save Reason</Button></div>
        </form></section>}
      <div className="[&_[aria-label=Show]]:max-w-full [&_[aria-label=Show]]:overflow-x-auto"><Comments table={CHANGE} row={c.row_id} changedAt={c.updated_at} /></div>
    </OpenRecord>
  )
}
