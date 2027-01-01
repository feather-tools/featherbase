import { useEffect, useId } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Comments, Field, Notice, PersonPicker, RecordLink, RecordStar, Segmented, StatusPill, TextArea, TextInput, cx, fmtDate, labelClasses, type RecordAt } from '@featherbase/ui-kit'
import { OUTSIDE_KINDS, type OutsideKind, type PersonLabel as PersonLabelFacts } from 'shared'
import { ApiError, api } from '../lib/api'
import { useCanReadTable } from '../lib/session'
import { ACCOUNT, Facts, Heading, OpenRecord, Person, Pill, decide, toKnow, whyNot, type Account, type Candidate, type Decided, type Decision } from './MotherDuckParts'

// #1922, #2021: one MotherDuck login, open beside the list: what MotherDuck says of it, who it may belong to with what
// speaks against each, and what is decided. Nothing is linked by picking; it is saved below, with why.

/** What is picked and written on a login and not saved yet. `pick`: a person, Don't Link, or nobody: to be reviewed again.
 *  `other`: someone the names and the email don't lead to, found by hand. */
export interface LoginDraft { pick: string | null; kind: OutsideKind | null; other: string | null; why: string; asked: string | null; ticket: string }
const DONT_LINK = '\u0000dont-link', NOBODY = '\u0000nobody'
const pickOf = (a: Account) => a.person?.id ?? (a.outside_kind ? DONT_LINK : null)
const asItIs = (a: Account): LoginDraft => ({ pick: pickOf(a), kind: a.outside_kind, other: null, why: '', asked: null, ticket: '' })
export const isUnsaved = (a: Account, draft?: LoginDraft) => Boolean(draft) && (draft!.pick !== pickOf(a) || (draft!.pick === DONT_LINK && draft!.kind !== a.outside_kind))

const MATCH = { email: 'Same email', name: 'Same name', near: 'Near name', chosen: 'Your choice' }
const STAFF: Partial<Record<NonNullable<PersonLabelFacts['standing']>, string>> = { current: 'On the staff', left: 'Has left', external: 'Not on the staff list', consultant: 'From outside', vendor: 'From outside', 'group-company': 'From outside' }

function Email({ of: a }: { of: Account }) {
  const { domain } = a
  if (!a.email || !domain.name) return <>{a.email ?? 'MotherDuck has no email for it'}</>
  return <span data-testid="md-email">{a.email.slice(0, a.email.lastIndexOf('@') + 1)}<b className="font-semibold">{domain.name}</b>
    {domain.is === 'outside' ? <span className="text-caution"> · not one of the group’s domains</span>
      : <span className="text-ink-muted"> · {domain.is === 'group' ? domain.company
        : <>no domains are listed yet in <a className="text-action hover:underline" href="/featherbase/admin/table/group-email-domain">Group Email Domains</a></>}</span>}</span>
}

/** `onDecided` hears what was saved, in words and with what an Undo needs; `onRefused`, that it was not. */
export function MotherDuckLogin({ account: a, at, draft, onDraft, onDecided, onRefused }: {
  account: Account; at: RecordAt; draft?: LoginDraft; onDraft: (draft: LoginDraft | undefined) => void
  onDecided: (words: string, answer: Decided) => void; onRefused: () => void
}) {
  const now = pickOf(a), said = draft ?? asItIs(a), { pick, kind, other, why, asked, ticket } = said, ids = { asked: useId(), belongs: useId() }
  const change = (to: Partial<LoginDraft>) => onDraft({ ...said, ...to })
  const choose = (to: Partial<LoginDraft>) => { save.reset(); change(to) }

  // Checked by the server like the others.
  const found = useQuery({ queryKey: ['motherduck-check', a.row_id, other, a.updated_at], enabled: other !== null, queryFn: () => api.get<Candidate>(`/api/motherduck_accounts/${encodeURIComponent(a.row_id)}/check?person=${encodeURIComponent(other!)}`) })
  const rows: (Omit<Candidate, 'checks'> & { checks?: Candidate['checks'] })[] = [...a.candidates]
  // A program's account is not matched with people, though somebody may have given it one.
  if (a.person && !rows.some((who) => who.person === a.person!.id)) rows.push({ person: a.person.id, name: a.person.name, label: a.person.label, email: null, match: 'chosen' })
  if (other && found.data && !rows.some((who) => who.person === other)) rows.push(found.data)
  const who = rows.find((each) => each.person === pick), dont = pick === DONT_LINK, nobody = pick === NOBODY
  const opensTickets = useCanReadTable('tickets.ticket') ?? false
  const needsWhy = Boolean(who?.checks?.length), unsaved = isUnsaved(a, draft)

  const to = (): { decision: Decision; words: string } => dont ? { decision: { outside_kind: kind }, words: `will not be linked: ${kind}` }
    : nobody ? { decision: { put_back: true }, words: 'is back under To Review' } : { decision: { person: pick }, words: `is linked to ${who!.name}` }
  const save = useMutation({
    mutationFn: () => decide(a, { ...to().decision, why, asked_by: asked, ticket }),
    onSuccess: (answer) => onDecided(`${a.username} ${to().words}`, answer),
    onError: onRefused,
  })
  const fields = save.error instanceof ApiError ? save.error.fields : undefined
  const action = dont ? (kind ? `Save As ${kind}` : 'Save') : nobody ? (a.person ? 'Unlink' : 'Put Back To Review') : `Link To ${who?.name ?? '…'}`
  // The form is at the end of what may be a long list of people: what was just picked is asked about in sight.
  useEffect(() => { if (unsaved) document.getElementById(ids.belongs)?.querySelector('form')?.scrollIntoView?.({ block: 'nearest' }) }, [pick, unsaved])

  const option = (id: string, label: string, children: React.ReactNode) => (
    <label key={id} data-testid={id === DONT_LINK ? 'md-dont-link' : 'md-candidate'} className={cx('flex cursor-pointer gap-3 rounded-control px-3 py-2.5 text-sm', pick === id ? 'bg-action-tint' : 'hover:bg-hover')}>
      {/* Each stands by itself, not in one group of radio buttons: there the arrow keys would change the pick. */}
      <input type="radio" aria-label={label} checked={pick === id} onChange={() => choose({ pick: id })} className="mt-0.5 size-4 shrink-0 accent-[var(--color-action)]" />
      <span className="min-w-0 flex-1">{children}</span>
    </label>
  )
  return (
    <OpenRecord table={ACCOUNT} id={a.row_id} at={at}>
      <div data-testid="md-review" data-username={a.username} className="flex flex-wrap items-center gap-2">
        <h2 className="m-0 min-w-0 text-xl font-semibold wrap-anywhere text-ink">{a.username}</h2><RecordStar table={ACCOUNT} row={a.row_id} name={a.username} size="title" />
        {toKnow(a).map((each) => <Pill key={each.words} of={each} />)}
      </div>
      {a.came_back_on && <p className="m-0 text-sm text-caution">It was marked Resigned, but MotherDuck had it active again on {fmtDate(a.came_back_on)}.</p>}
      <Facts of={[
        ['Name', a.full_name], ['Email', <Email of={a} />], ['Roles', a.roles],
        ['In MotherDuck', `${a.account_status}, ${a.first_listed_on ? `since ${fmtDate(a.first_listed_on)}` : 'not known since when'}${a.service_account ? '. A program uses it' : ''}`],
        ['Ticket', a.review_ticket && <><RecordLink table="tickets.ticket" canOpen={opensTickets} rowId={a.review_ticket} name={a.review_ticket} /> <span className="text-ink-muted">· {now ? 'the sync closes it on its daily run' : 'the sync closes it once this is decided'}</span></>],
      ]} />

      <section id={ids.belongs} aria-label="Who it belongs to"><Heading>Who It Belongs To</Heading>
        {!rows.length && <p className="m-0 px-3 pb-1 text-sm text-ink-muted">Neither the name nor the email leads to anyone.</p>}
        <div role="radiogroup" aria-label="Who it belongs to">
          {rows.map((each) => option(each.person, each.name, <>
            <span className="flex items-start justify-between gap-3"><span className="min-w-0 flex-1"><Person who={{ ...each, id: each.person }} layout="stacked" /></span><span className="shrink-0 text-xs text-ink-muted">{MATCH[each.match]}</span></span>
            <span className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">{(each.label?.standing && STAFF[each.label.standing]) ?? 'Staff list: not known'}{each.checks && <> · {each.email ?? (each.email_kept ? 'Email not shown to you' : 'No email')}</>}
              {each.checks?.length === 0 && <StatusPill tone="positive">Checks pass</StatusPill>}
              {each.checks?.map((check) => <span key={check.words} data-testid="md-check" data-tone={check.tone} className={cx('rounded-control px-2 py-0.5 font-medium wrap-anywhere', check.tone === 'wrong' ? 'bg-negative-tint text-negative' : 'bg-caution-tint text-caution')}>{check.words}</span>)}</span>
          </>))}
          {option(DONT_LINK, 'Don’t link it', <>
            <span className="flex flex-wrap items-center gap-2 text-ink">Don’t link it{!now && a.domain.is === 'outside' && <StatusPill tone="caution">Suggested</StatusPill>}</span>
            <span className="block text-xs text-ink-muted">They resigned, or it is a consultant’s, a vendor’s, shared or a program’s.</span></>)}
        </div>
        <div className="px-3 pt-2">
          <PersonPicker name="someone-else" label="Someone else" placeholder="Someone else: name or email" value={null} floating pickOnly inputProps={{ 'aria-label': 'Someone else' }} onChange={(id) => { if (id) choose({ other: id, pick: id }) }} />
          {found.isError && <Notice tone="negative">This person could not be checked.</Notice>}
        </div>

        {/* Also with nothing else picked: why it is not linked, and where that is changed. */}
        {dont && <div className="px-3 pt-3"><span className={labelClasses()}>Why It Will Not Be Linked</span>
          <Segmented label="Why it will not be linked" value={kind ?? ''} onChange={(each) => choose({ kind: each as OutsideKind })} options={OUTSIDE_KINDS.map((each) => ({ value: each, label: each }))} className="max-w-full !w-fit flex-wrap" />
          {!kind && <p className="m-0 mt-1.5 text-sm text-ink-muted">Pick one.</p>}
          {kind === 'Resigned' && a.account_status === 'Active' && <p className="m-0 mt-1.5 text-sm text-caution">This login still works. Switch it off in MotherDuck too.</p>}</div>}
        {unsaved && (
          <form aria-label="Your decision" className="mt-3 flex flex-col gap-3 rounded-card bg-subtle p-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            {now && <p className="m-0 text-sm text-ink" data-testid="md-now">Now {a.person ? `linked to ${a.person.name}` : `not linked: ${a.outside_kind}`}.</p>}
            <Field label={dont ? 'Note (Optional)' : needsWhy ? 'Reason' : 'Reason (Optional)'} hint={needsWhy ? 'The checks don’t all agree with this pick, so say why it is right.' : undefined} error={fields?.why}>
              <TextArea rows={2} value={why} required={needsWhy} onChange={(e) => change({ why: e.target.value })} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <div><label htmlFor={ids.asked} className={labelClasses()}>Asked By (Optional)</label><PersonPicker name="asked-by" label="Asked by" value={asked} floating pickOnly inputProps={{ id: ids.asked }} onChange={(id) => change({ asked: id })} /></div>
              <Field label="Ticket (Optional)" error={fields?.ticket}><TextInput value={ticket} placeholder="Its number, or a link" onChange={(e) => change({ ticket: e.target.value })} /></Field>
            </div>
            {save.isError && !fields?.why && !fields?.ticket && <Notice tone="negative">{whyNot(save.error)}</Notice>}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" variant={who?.checks?.some((check) => check.tone === 'wrong') ? 'danger' : 'primary'} loading={save.isPending} disabled={dont ? !kind : !nobody && (!who || (needsWhy && !why.trim()))}>{action}</Button>
              <Button variant="secondary" disabled={save.isPending} onClick={() => { save.reset(); onDraft(undefined) }}>Cancel</Button>
            </div>
            <p className="m-0 text-xs text-ink-muted">What you save goes into the login’s history, with why, who asked and the ticket.</p>
          </form>
        )}
        {now && !unsaved && <div className="px-3 pt-3"><Button variant="secondary" className="min-h-8 px-3 !text-sm" onClick={() => choose({ pick: NOBODY })}>{a.person ? 'Unlink' : 'Put Back To Review'}</Button></div>}
      </section>
      {/* On a narrow panel its row of filters is wider than the panel: it scrolls by itself. */}
      <div className="[&_[aria-label=Show]]:max-w-full [&_[aria-label=Show]]:overflow-x-auto"><Comments table={ACCOUNT} row={a.row_id} changedAt={a.updated_at} /></div>
    </OpenRecord>
  )
}
