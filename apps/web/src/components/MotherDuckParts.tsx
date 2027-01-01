import { useState, type ReactNode } from 'react'
import { Button, IconButton, PersonLabel, RecordLink, StatusPill, X, cx, type RecordAt, type StatusTone } from '@featherbase/ui-kit'
import type { OutsideKind, PersonLabel as PersonLabelFacts } from 'shared'
import { ApiError, api } from '../lib/api'
import { useCanReadTable } from '../lib/session'

// #1396, #1922, #2021: what the two lists of Link MotherDuck Accounts share: a login as the server answers it, the one
// thing to know of it, how it is decided, and the parts both open records are drawn with.

export const ACCOUNT = 'MotherDuck Account'

export interface Check { tone: 'wrong' | 'unsure'; short: string; words: string }
/** `email_kept`: they have an email, which the viewer may not read (#1772). */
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

export const STATUSES = ['To Review', 'Linked', 'Not Linked', 'Service Accounts'] as const
export const standsUnder = (a: Account): (typeof STATUSES)[number] => (a.service_account ? 'Service Accounts' : a.person ? 'Linked' : a.outside_kind ? 'Not Linked' : 'To Review')

/** Who it is linked to with nothing more said: its best match, where nothing speaks against that. One that came back after
 *  its person resigned is looked at by itself. */
export const plainMatch = (a: Account): Candidate | undefined => {
  const [best] = a.candidates
  return standsUnder(a) === 'To Review' && !a.came_back_on && best && !best.checks.length ? best : undefined
}

/** What to know of a login, the most important first: the list says the first, the open login all of them. */
export function toKnow(a: Account): { tone: StatusTone; words: string }[] {
  const all: { tone: StatusTone; words: string }[] = [], review = standsUnder(a) === 'To Review', [best] = a.candidates
  if (a.open_questions) all.push({ tone: 'opportunity', words: 'Question open' })
  if (a.outside_kind === 'Resigned' && a.account_status === 'Active') all.push({ tone: 'caution', words: 'Still active in MotherDuck' })
  if (review && a.came_back_on) all.push({ tone: 'caution', words: 'Back after Resigned' })
  if (a.account_status !== 'Active') all.push({ tone: a.account_status === 'Removed' ? 'missing' : 'caution', words: a.account_status })
  const its = a.person ? a.candidates.find((who) => who.person === a.person!.id) : best
  if ((review || a.person) && a.domain.is === 'outside' && (!its || its.checks.length)) all.push({ tone: 'caution', words: 'Outside email' })
  else if (review) all.push(!best ? { tone: 'caution', words: 'No match' } : best.checks[0] ? { tone: 'caution', words: best.checks[0].short } : { tone: 'positive', words: 'Checks pass' })
  return all
}

// ---- Deciding

export interface Decision { person?: string | null; outside_kind?: OutsideKind | null; put_back?: boolean; why?: string; asked_by?: string | null; ticket?: string }
/** What the server says of a decision it saved: what an Undo of it is asked with. */
export interface Decided { updated_at: string; answered: { row_id: string; updated_at: string }[] }
const decidePath = (a: Account) => `/api/motherduck_accounts/${encodeURIComponent(a.row_id)}/decide`
export const decide = (a: Account, to: Decision) => api.post<Decided>(decidePath(a), { ...to, updated_at: a.updated_at })
export const undoDecision = (a: Account, { updated_at, answered }: Decided) => api.post(decidePath(a), { undo: { answered }, updated_at })

/** Why something was not saved, in words. */
export const whyNot = (error: unknown) => (!(error instanceof ApiError) ? 'This was not saved.'
  : error.status === 409 && /modified after you loaded/.test(error.message) ? 'Somebody else changed it meanwhile, so nothing was saved. This is how it is now.' : error.message)

/** What is being written on each record here and not saved yet. It stays while the person looks at other records, closes this
 *  one or gives it the whole page. */
export interface Drafts<T> { of: (id: string) => T | undefined; keep: (id: string, draft: T | undefined) => void }
export function useDrafts<T>(): Drafts<T> {
  const [all, setAll] = useState<Record<string, T | undefined>>({})
  return { of: (id: string) => all[id], keep: (id: string, draft: T | undefined) => setAll((was) => ({ ...was, [id]: draft })) }
}

// ---- Drawn

/** The list's own name for a row: a click on it opens the row here, as anywhere else in the row; a new tab, its record. */
export const RowName = ({ table, row, name }: { table: string; row: string; name: string }) =>
  <span className="block min-w-0 truncate [&_a]:text-ink"><RecordLink table={table} rowId={row} name={name} onNavigate={() => undefined} /></span>

/** #1772: whoever holds the job may open neither people nor tickets: those are words for them, here and in both records. */
export const Person = ({ who, layout = 'inline' }: { who: { id: string; name: string; label?: PersonLabelFacts }; layout?: 'inline' | 'stacked' }) =>
  <PersonLabel rowId={who.id} name={who.name} label={who.label} canOpen={useCanReadTable('Person') ?? false} layout={layout} className="w-full" />

export const Pill = ({ of }: { of?: { tone: StatusTone; words: string } }) => of && <StatusPill tone={of.tone}>{of.words}</StatusPill>

/** An open record: the line above it says what it is, and has the whole page and close. */
export function OpenRecord({ table, id, at, children }: { table: string; id: string; at: RecordAt; children: ReactNode }) {
  return <>
    <div className="flex min-h-13 shrink-0 items-center gap-2 px-5 pt-1">
      <span className="min-w-0 flex-1 truncate text-sm"><RecordLink table={table} rowId={id} name={table} /></span>
      {!at.phone && <Button variant="quiet" className="min-h-8 shrink-0 px-3 !text-sm whitespace-nowrap" onClick={() => at.setFull(!at.full)}>{at.full ? 'Back To The List' : 'Open Full Page'}</Button>}
      <IconButton label="Close" testid="close" onClick={at.close}><X size={17} aria-hidden /></IconButton>
    </div>
    <div className="min-h-0 flex-1 overflow-auto px-5 pb-6">
      <div className={cx('flex flex-col gap-5', at.full && 'mx-auto w-full max-w-4xl')}>{children}</div>
    </div>
  </>
}

export const Heading = ({ children }: { children: string }) => <h3 className="m-0 mb-2 text-base font-semibold text-ink">{children}</h3>

/** What is known of the record, one line each; a line with nothing to say is left out. */
export const Facts = ({ of }: { of: [string, ReactNode][] }) => (
  <dl className="m-0 grid grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
    {of.filter(([, says]) => says).map(([label, says]) => <div key={label} className="contents"><dt className="text-ink-muted">{label}</dt><dd className="m-0 min-w-0 wrap-anywhere text-ink">{says}</dd></div>)}
  </dl>
)
