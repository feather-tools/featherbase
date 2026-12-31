import { useEffect, useId, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Comments, Field, Notice, PersonLabel, PersonPicker, RecordLink, Segmented, StatusPill, TextArea, TextInput, cardClasses, cx, fmtDate, labelClasses, type StatusTone } from '@featherbase/ui-kit'
import { OUTSIDE_KINDS, type OutsideKind, type PersonLabel as PersonLabelFacts } from 'shared'
import { ApiError, api } from '../lib/api'

// #1922: one MotherDuck login under review: what MotherDuck says of it, who it may belong to, what speaks against the one
// picked, and what is decided. Nothing is linked by picking; it is saved below, with why.

export interface Check { tone: 'wrong' | 'unsure'; words: string }
export interface Candidate { person: string; name: string; label?: PersonLabelFacts; email: string | null; email_kept?: true; match: 'email' | 'name' | 'near' | 'chosen'; checks: Check[] }
export interface Account {
  row_id: string; username: string; full_name: string | null; email: string | null; roles: string | null
  account_status: 'Active' | 'Deprovisioned' | 'Removed'; service_account: boolean; outside_kind: OutsideKind | null; review_ticket: string | null
  first_listed_on: string | null; updated_at: string; came_back_on: string | null
  domain: { name: string | null; is: 'group' | 'outside' | 'unknown'; company?: string }
  open_questions: number
  person: { id: string; name: string; label?: PersonLabelFacts } | null
  candidates: Candidate[]
}
export interface Decided { person: string | null; outside_kind: OutsideKind | null; words: string }

const STATUS_TONE: Record<Account['account_status'], StatusTone> = { Active: 'neutral', Deprovisioned: 'caution', Removed: 'missing' }
const MATCH = { email: 'Same email', name: 'Same name', near: 'Near name', chosen: 'Your choice' }
const DONT_LINK = 'dont-link'

/** What MotherDuck says of the login's account: a resigned person's that still works is a warning (#1945). */
export function statusOf(account: Account): { tone: StatusTone; words: string } {
  return account.outside_kind === 'Resigned' && account.account_status === 'Active' ? { tone: 'caution', words: 'Still active in MotherDuck' }
    : { tone: STATUS_TONE[account.account_status], words: account.account_status }
}

/** The one thing to know of a login before opening it. */
export function chipOf(account: Account): { tone: StatusTone; words: string } | null {
  if (account.open_questions) return { tone: 'opportunity', words: 'Question open' }
  if (account.service_account || account.outside_kind) return null
  if (account.came_back_on) return { tone: 'caution', words: 'Back after Resigned' }
  if (account.domain.is === 'outside') return { tone: 'caution', words: `Outside email: ${account.domain.name}` }
  const first = account.person ? account.candidates.find((who) => who.person === account.person!.id) : account.candidates[0]
  return first && !first.checks.length ? { tone: 'positive', words: 'Checks pass' } : null
}

const Heading = ({ children }: { children: string }) => <h3 className="text-xs font-semibold text-ink-subtle">{children}</h3>

function Login({ account }: { account: Account }) {
  const [before, domain] = [account.email?.slice(0, account.email.lastIndexOf('@') + 1), account.domain.name]
  const outside = account.domain.is === 'outside', status = statusOf(account)
  return (
    <section aria-label="The MotherDuck login" className={cardClasses('flex flex-col gap-2 p-4 text-sm')}>
      <Heading>The MotherDuck login</Heading>
      <div className="flex flex-wrap items-center gap-2 text-lg font-semibold"><RecordLink table="MotherDuck Account" rowId={account.row_id} name={account.username} />
        {status.words !== 'Active' && <StatusPill tone={status.tone}>{status.words}</StatusPill>}</div>
      {account.came_back_on && <p className="text-caution">It was marked Resigned, but MotherDuck had it active again on {fmtDate(account.came_back_on)}.</p>}
      {account.full_name && <div>{account.full_name}</div>}
      <div data-testid="md-email" className={cx('rounded-control p-2 wrap-anywhere', outside ? 'bg-caution-tint text-caution' : 'bg-fill')}>
        {account.email && domain ? <>{before}<b className="font-semibold">{domain}</b></> : 'MotherDuck has no email for it'}
        {domain && <div className="text-xs">{outside ? 'Not one of the group’s domains' : account.domain.is === 'group' ? account.domain.company
          : <>No domains are listed yet in <a className="text-action hover:underline" href="/featherbase/admin/table/group-email-domain">Group Email Domains</a></>}</div>}
      </div>
      {account.roles && <div className="text-ink-muted wrap-anywhere">Roles: {account.roles}</div>}
      <div className="text-ink-muted">{account.first_listed_on ? `In MotherDuck since ${fmtDate(account.first_listed_on)}` : 'Not known since when'}</div>
      {account.review_ticket && <div className="text-ink-muted">Ticket <RecordLink table="tickets.ticket" rowId={account.review_ticket} name={account.review_ticket} /></div>}
    </section>
  )
}

const STAFF: Partial<Record<NonNullable<PersonLabelFacts['standing']>, string>> = { current: 'On the staff', left: 'Has left', external: 'Not on the staff list', consultant: 'From outside', vendor: 'From outside', 'group-company': 'From outside' }

/** Reviews `account`, starting from what it is now. `onDecided` hears what was saved. */
export function MotherDuckReview({ account, onDecided, onSkip, onTouched }: { account: Account; onDecided: (decided: Decided) => void; onSkip?: () => void; /** Whether something is picked or written here that is not saved. */ onTouched: (touched: boolean) => void }) {
  const now = account.person?.id ?? (account.outside_kind ? DONT_LINK : null)
  const [picked, setPicked] = useState<string | null>(now)
  const [kind, setKind] = useState<OutsideKind | null>(account.outside_kind)
  // Someone the names and the email don't lead to, found by hand; checked by the server like the others.
  const [other, setOther] = useState<string | null>(null)
  const [why, setWhy] = useState(''), [askedBy, setAskedBy] = useState<string | null>(null), [ticket, setTicket] = useState('')
  const ids = { other: useId(), asked: useId() }
  const at = `/api/motherduck_accounts/${encodeURIComponent(account.row_id)}`
  const found = useQuery({ queryKey: ['motherduck-check', account.row_id, other], enabled: other !== null, queryFn: () => api.get<Candidate>(`${at}/check?person=${encodeURIComponent(other!)}`) })
  const added = other && found.data && !account.candidates.some((who) => who.person === other) ? [found.data] : []
  const rows = [...account.candidates, ...added]
  const who = rows.find((each) => each.person === picked)
  const same = picked === now && (picked !== DONT_LINK || kind === account.outside_kind)
  const touched = !same || Boolean(why || askedBy || ticket)
  useEffect(() => { onTouched(touched); return () => onTouched(false) }, [touched])
  const needsWhy = Boolean(who?.checks.length), dontLink = picked === DONT_LINK
  const pick = (id: string) => { setPicked(id); save.reset() }

  const save = useMutation({
    mutationFn: (to: Decided) =>
      api.post(`${at}/decide`, { person: to.person, outside_kind: to.outside_kind, put_back: !to.person && !to.outside_kind, why, asked_by: askedBy, ticket, updated_at: account.updated_at }),
    onSuccess: (_answer, to) => onDecided(to),
  })
  const error = save.error instanceof ApiError ? save.error : null

  const row = (each: Candidate) => (
    <tr key={each.person} data-testid="md-candidate" className={cx('border-t border-border align-top', picked === each.person && 'bg-selected')}>
      <td className="p-2"><Button variant={picked === each.person ? 'primary' : 'secondary'} aria-pressed={picked === each.person} aria-label={`Pick ${each.name}`} onClick={() => pick(each.person)}>{picked === each.person ? 'Picked' : 'Pick'}</Button></td>
      {/* In a table cell the label takes the width of its words, not of a container that has none. */}
      <td className="p-2"><PersonLabel rowId={each.person} name={each.name} label={each.label} className="[container-type:normal]" /></td>
      <td className="p-2 text-ink-muted wrap-anywhere">{(each.label?.standing && STAFF[each.label.standing]) ?? 'Staff list: not known'}<div className={cx('text-xs', !each.email && !each.email_kept && 'text-caution')}>{each.email ?? (each.email_kept ? 'Email not shown to you' : 'No email')}</div></td>
      <td className="p-2 text-ink-muted">{MATCH[each.match]}</td>
    </tr>
  )

  return (
    <div data-testid="md-review" data-username={account.username} className="flex min-w-0 flex-1 flex-col gap-4">
      <div className="grid gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <Login account={account} />
        <section aria-label="Who it belongs to" className={cardClasses('min-w-0 overflow-x-auto pt-4 text-sm')}>
          <div className="px-4 pb-2"><Heading>Pick who this login belongs to</Heading></div>
          {rows.length ? <table className="w-full min-w-[28rem] text-left">
            <thead className="text-xs text-ink-subtle"><tr>{['Pick', 'Person', 'Staff list and email', 'Match'].map((word) => <th key={word} scope="col" className="p-2 font-medium">{word}</th>)}</tr></thead>
            <tbody>{rows.map(row)}</tbody>
          </table> : <p className="px-4 pb-4 text-ink-muted">Neither the name nor the email leads to anyone.</p>}
          <div className="border-t border-border p-4"><label htmlFor={ids.other} className={labelClasses()}>Someone else</label>
            <PersonPicker name="someone-else" label="Someone else" value={null} floating pickOnly inputProps={{ id: ids.other }} onChange={(id) => { if (id) { setOther(id); pick(id) } }} />
            {found.isError && <Notice tone="negative">This person could not be checked.</Notice>}</div>
          <div className={cx('flex flex-wrap items-center gap-3 border-t border-border p-4', dontLink && 'bg-selected')}>
            <Button variant={dontLink ? 'primary' : 'secondary'} aria-pressed={dontLink} onClick={() => pick(DONT_LINK)}>Don’t Link</Button>
            {account.domain.is === 'outside' && <StatusPill tone="caution">Suggested</StatusPill>}
            <span className="basis-full text-ink-muted">Nobody here needs it linked: they resigned, or it is a consultant’s, a vendor’s, shared or a program’s.</span>
          </div>
        </section>
      </div>
      {who && (
        <section aria-label="Checks" data-testid="md-checks" className={cardClasses('flex flex-col gap-2 p-4 text-sm')}>
          <Heading>{`Checks on ${who.name}`}</Heading>
          {who.checks.length === 0 ? <p className="text-positive">Nothing speaks against it.</p>
            : <ul className="flex flex-wrap gap-2">{who.checks.map((check) => (
              <li key={check.words} data-tone={check.tone} className={cx('rounded-control px-2.5 py-1.5 font-medium', check.tone === 'wrong' ? 'bg-negative-tint text-negative' : 'bg-caution-tint text-caution')}>
                <span aria-hidden>{check.tone === 'wrong' ? '✕ ' : '! '}</span>{check.words}</li>))}</ul>}
        </section>
      )}
      <div className={cx('grid gap-4', !dontLink && 'lg:grid-cols-2')}>
        <section aria-label="Your decision" className={cardClasses('flex min-w-0 flex-col gap-3 self-start p-4 text-sm')}>
          <Heading>{picked ? `Your pick: ${dontLink ? 'don’t link' : who?.name ?? '…'}` : 'Your pick'}</Heading>
          {!picked ? <p className="text-ink-muted">Pick a person above, or Don’t Link.</p> : (
            <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); save.mutate(dontLink ? { person: null, outside_kind: kind, words: kind ?? '' } : { person: picked, outside_kind: null, words: who?.name ?? '' }) }}>
              {dontLink && <div><span className={labelClasses()}>Why it will not be linked</span>
                <Segmented label="Why it will not be linked" value={kind ?? ''} onChange={(to) => setKind(to as OutsideKind)} options={OUTSIDE_KINDS.map((each) => ({ value: each, label: each }))} />
                {!kind && <p className="mt-1.5 text-sm text-ink-muted">Pick one.</p>}</div>}
              {dontLink && kind === 'Resigned' && account.account_status === 'Active' && <p className="text-caution">This login still works. Switch it off in MotherDuck too.</p>}
              <Field label={dontLink ? 'Note (optional)' : needsWhy ? 'Reason' : 'Reason (optional)'} hint={needsWhy ? 'The checks don’t all agree with this pick, so say why it is right.' : undefined} error={error?.fields?.why}>
                <TextArea rows={2} value={why} required={needsWhy} onChange={(e) => setWhy(e.target.value)} /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label htmlFor={ids.asked} className={labelClasses()}>Asked by (optional)</label><PersonPicker name="asked-by" label="Asked by" value={askedBy} floating pickOnly inputProps={{ id: ids.asked }} onChange={setAskedBy} /></div>
                <Field label="Ticket (optional)" error={error?.fields?.ticket}><TextInput value={ticket} placeholder="Its number, or a link" onChange={(e) => setTicket(e.target.value)} /></Field>
              </div>
              {save.isError && !error?.fields?.why && !error?.fields?.ticket && <Notice tone="negative">{error?.message ?? 'This was not saved.'}</Notice>}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant={who?.checks.some((check) => check.tone === 'wrong') ? 'danger' : 'primary'} loading={save.isPending} disabled={same || (dontLink && !kind) || (needsWhy && !why.trim())}>
                  {dontLink ? kind ? `Save as ${kind}` : 'Save' : `Link to ${who?.name ?? '…'}`}</Button>
                {now && <Button variant="secondary" disabled={save.isPending} onClick={() => save.mutate({ person: null, outside_kind: null, words: 'nothing' })}>{account.person ? 'Unlink' : 'Put Back to Review'}</Button>}
                {onSkip && <Button variant="secondary" onClick={onSkip}>Skip for Now</Button>}
              </div>
              <p className="text-xs text-ink-muted">What you save goes into the login’s history, with why, who asked and the ticket.</p>
            </form>
          )}
        </section>
        <section aria-label="Comments and history" className={cardClasses('min-w-0 p-4')}><Comments table="MotherDuck Account" row={account.row_id} changedAt={account.updated_at} /></section>
      </div>
    </div>
  )
}
