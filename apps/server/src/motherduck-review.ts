// #1922: reviewing a MotherDuck login before it is linked. A login was once linked to an employee because their names read
// alike, though its email was at another company. So each person it may belong to comes with checks in plain words, made
// here, and a pick the checks disagree with is saved only with a reason. What is decided is the account's own row; why is
// told in its history (record-history.ts), beside the change.
import { OUTSIDE_KINDS, type OutsideKind, type PersonLabel } from 'shared'
import { actionTransaction } from './action-transaction'
import { sql } from './db'
import { getDoc, saveDoc } from './document'
import { AppError } from './errors'
import { MOTHERDUCK_ACCOUNT_TABLE, MOTHERDUCK_CHANGE_TABLE, answerLeft, nameKey } from './motherduck-accounts'
import { nameIn } from './person-name'
import { personLabels } from './person-labels'
import { peopleDescriberState } from './person-standing'
import { recordBeside } from './record-history'

/** One check, in words. `wrong`: it speaks against the pick; `unsure`: nothing speaks for it. `short`: two or three words
 *  for it, where a list has no room for more. */
export interface Check { tone: 'wrong' | 'unsure'; short: string; words: string }
/** Where the login's email is: at one of the group's domains, outside it, or not to be told. */
export interface EmailDomain { name: string | null; is: 'group' | 'outside' | 'unknown'; company?: string }
/** `email_kept`: they have an email, which this viewer may not read; the checks still compare it. */
export interface Candidate { person: string; name: string; label?: PersonLabel; email: string | null; email_kept?: true; match: 'email' | 'name' | 'near' | 'chosen'; checks: Check[] }
export interface ReviewedAccount {
  row_id: string; username: string; full_name: string | null; email: string | null; roles: string | null
  account_status: string; service_account: boolean; outside_kind: OutsideKind | null; review_ticket: string | null
  first_listed_on: string | null; updated_at: string
  /** Marked Resigned, then active again in MotherDuck from this day; null once somebody decides. */
  came_back_on: string | null
  domain: EmailDomain
  /** Questions on its record that nobody has answered. */
  open_questions: number
  person: { id: string; name: string; label?: PersonLabel } | null
  /** Who it may belong to, the likeliest first; its own person among them. None for a program's account. */
  candidates: Candidate[]
}

/** The screen asks about every suggested and linked person at once, so it gives the app that describes them longer than a
 *  list of ten does. */
const SCREEN_WAIT_MS = 1000
const NEAR = 6
const letters = (name: string | null) => (name ?? '').toLowerCase().replace(/[^a-z]/g, '')

/** `describes`: an app says who is on the staff, so a person it says nothing of is not known, which is not "no". */
interface Rules { domains: Map<string, string>; staffRoles: string[]; describes: boolean }
async function rules(): Promise<Rules> {
  const [domains, [roles], describer] = await Promise.all([
    sql`select domain, legal_company from group_email_domain where retired_at is null`,
    sql`select value from single_value where table_name = 'System Settings' and field = 'motherduck_staff_roles'`,
    peopleDescriberState(),
  ])
  return { describes: describer !== 'none', domains: new Map(domains.map((d) => [String(d.domain), String(d.legal_company)])),
    staffRoles: String(roles?.value ?? '').split(',').map((role) => role.trim().toLowerCase()).filter(Boolean) }
}

function domainOf(email: string | null, { domains }: Rules): EmailDomain {
  const name = email?.includes('@') ? email.trim().toLowerCase().split('@').at(-1)! : null
  if (!name || !domains.size) return { name, is: 'unknown' }
  return domains.has(name) ? { name, is: 'group', company: domains.get(name)! } : { name, is: 'outside' }
}

type Account = { full_name: string | null; email: string | null; roles: string | null; domain: EmailDomain }
/** `differs`: MotherDuck has a full name for the login, and it is not this person's. */
type Found = Omit<Candidate, 'checks' | 'label'> & { label?: PersonLabel; differs?: boolean }
const wordsOf = (name: string) => name.toLowerCase().split(/[^a-z]+/).filter((word) => word.length > 2)

/** #1772: whoever holds the job Link MotherDuck Accounts reviews without reading people. A label has the email only of
 *  someone its viewer may read. */
const emailKept = (who: Found): boolean => Boolean(who.email && !who.label?.email)

/** What speaks against `who` being the one who uses this login. `alike`: how many others it reads as. */
function checksOf(account: Account, who: Found, alike: number, { staffRoles, describes }: Rules): Check[] {
  const checks: Check[] = []
  // Someone from outside has an outside address; only an employee shouldn't.
  const fromOutside = ['consultant', 'vendor', 'external'].includes(who.label?.standing ?? '')
  if (account.domain.is === 'outside' && !fromOutside) checks.push({ tone: 'wrong', short: 'Outside email', words: `The email is at ${account.domain.name}, not one of the group's domains` })
  if (who.label?.standing === 'left') checks.push({ tone: 'unsure', short: 'Has left', words: `${who.name} has left` })
  if (describes && !who.label?.standing) checks.push({ tone: 'unsure', short: 'Staff list not read', words: `Whether ${who.name} is on the staff could not be read just now` })
  if (who.differs && who.match !== 'email' && !wordsOf(account.full_name!).some((word) => wordsOf(who.name).includes(word)))
    checks.push({ tone: 'unsure', short: 'Another name', words: `MotherDuck has the login in the name of ${account.full_name}` })
  const plain = who.match === 'email' || (who.match === 'name' && !who.differs && account.domain.is === 'group' && !alike)
  if (!plain) {
    if (who.match === 'chosen') checks.push({ tone: 'unsure', short: 'Chosen by hand', words: `Neither the name nor the email leads to ${who.name}` })
    else checks.push({ tone: 'unsure', short: who.match === 'name' ? 'Only the name' : 'Near name', words: `Only the name ${who.match === 'name' ? 'matches' : 'is alike'}${alike ? `, and ${alike} ${alike === 1 ? 'other person reads' : 'other people read'} like it` : ''}` })
    if (!who.email) checks.push({ tone: 'unsure', short: 'No email to compare', words: `There is no email for ${who.name} to compare` })
  }
  if (who.email && who.match !== 'email') checks.push({ tone: 'unsure', short: 'Another email', words: `${who.name} has another email here${emailKept(who) ? '' : `: ${who.email}`}` })
  const staffRole = account.domain.is === 'outside' ? (account.roles ?? '').split(',').map((role) => role.trim()).find((role) => staffRoles.includes(role.toLowerCase())) : undefined
  if (staffRole) checks.push({ tone: 'unsure', short: 'Staff role', words: `The login has the staff role ${staffRole}` })
  return checks
}

/** Everyone each login may belong to: whoever has its email, whoever its username or name spells, and whoever's name
 *  begins with the first name in it. */
async function found(logins: { row_id: string; username: string; full_name: string | null; email: string | null; person: string | null }[]): Promise<Map<string, Found[]>> {
  const asked = logins.map((login) => {
    const username = nameKey(login.username), full = letters(login.full_name), first = letters((login.full_name ?? '').trim().split(/\s+/)[0] ?? '')
    return { id: login.row_id, email: login.email?.trim().toLowerCase() || '', username, full, person: login.person ?? '',
      // Three letters at least: fewer read as everyone. A username often ends in an initial: "nilar" is Nila R.
      begins: [...new Set([first, username, username.length > 4 ? username.slice(0, -1) : ''])].filter((key) => key.length >= 3) }
  })
  if (!asked.length) return new Map()
  const rows = await sql`with asked as (select * from jsonb_to_recordset(${asked as unknown as string}::jsonb) as a(id text, email text, username text, "full" text, person text, begins jsonb)),
    people as (select row_id, full_name, display_name, email, array_remove(array[regexp_replace(lower(full_name), '[^a-z]', '', 'g'), regexp_replace(lower(display_name), '[^a-z]', '', 'g')], '') as keys
      from person where replaced_by is null and not built_in and full_name is not null)
    select a.id, a."full" <> '' and (a."full" = any(p.keys)) is not true as differs, p.* from asked a cross join lateral (
      select p.row_id, p.full_name, p.display_name, p.keys, nullif(trim(p.email), '') as email,
        case when a.email <> '' and lower(trim(p.email)) = a.email then 'email' when a.username = any(p.keys) or a."full" = any(p.keys) then 'name'
          when exists (select 1 from unnest(p.keys) k, jsonb_array_elements_text(a.begins) b where k like b || '%') then 'near' else 'chosen' end as match
      from people p) p
    where p.match <> 'chosen' or p.row_id = a.person
    order by a.id, array_position(array['email', 'name', 'near', 'chosen'], p.match), lower(p.full_name) collate "C", p.row_id`
  const byLogin = new Map<string, Found[]>()
  for (const row of rows) {
    const list = byLogin.get(String(row.id)) ?? []
    list.push({ person: String(row.row_id), name: nameIn(row) || String(row.row_id), email: (row.email as string | null) ?? null, match: row.match as Found['match'], differs: row.differs === true })
    byLogin.set(String(row.id), list)
  }
  return byLogin
}

const checked = (account: Account, { differs, ...who }: Found, all: Found[], set: Rules): Candidate =>
  ({ ...who, ...(emailKept(who) ? { email: null, email_kept: true as const } : {}), checks: checksOf(account, { ...who, differs }, all.filter((other) => other.person !== who.person && other.match !== 'chosen').length, set) })

/** Every account as the review shows it, or the one asked for. */
export async function reviewedAccounts(viewer: string, only?: string): Promise<ReviewedAccount[]> {
  const [rows, set] = await Promise.all([sql`select a.*, p.full_name as person_full_name, p.display_name as person_display_name,
      (select count(*)::int from comment c where c.ref_table = ${MOTHERDUCK_ACCOUNT_TABLE} and c.ref_name = a.row_id and c.kind = 'Question' and c.question_state = 'Open') as open_questions
    from motherduck_account a left join person p on p.row_id = a.person where ${only === undefined ? sql`true` : sql`a.row_id = ${only}`} order by lower(a.username), a.row_id`, rules()])
  const people = await found(rows.filter((r) => !r.service_account).map((r) => ({ row_id: String(r.row_id), username: String(r.username), full_name: r.full_name as string | null, email: r.email as string | null, person: r.person as string | null })))
  // The likeliest few, and always the person it has.
  const shown = new Map(rows.map((r) => [String(r.row_id), (people.get(String(r.row_id)) ?? []).filter((who, i) => i < NEAR || who.person === r.person)]))
  const labels = await personLabels([...new Set([...rows.map((r) => String(r.person ?? '')).filter(Boolean), ...[...shown.values()].flat().map((who) => who.person)])], viewer, SCREEN_WAIT_MS)
  const day = (value: unknown) => (value ? new Date(value as string).toISOString().slice(0, 10) : null)
  return rows.map((r) => {
    const id = String(r.row_id), account = { full_name: (r.full_name as string | null) ?? null, email: (r.email as string | null) ?? null, roles: (r.roles as string | null) ?? null, domain: domainOf(r.email as string | null, set) }
    const label = (person: string) => (labels.has(person) ? { label: labels.get(person)! } : {})
    return {
      row_id: id, username: String(r.username), ...account,
      account_status: String(r.account_status), service_account: Boolean(r.service_account), outside_kind: (r.outside_kind as OutsideKind | null) ?? null,
      review_ticket: (r.review_ticket as string | null) ?? null, first_listed_on: day(r.first_listed_on), came_back_on: day(r.came_back_on),
      updated_at: new Date(r.updated_at as string).toISOString(), open_questions: Number(r.open_questions),
      person: r.person ? { id: String(r.person), name: nameIn({ full_name: r.person_full_name, display_name: r.person_display_name }) || String(r.person), ...label(String(r.person)) } : null,
      candidates: shown.get(id)!.map((who) => checked(account, { ...who, ...label(who.person) }, people.get(id) ?? [], set)),
    }
  })
}

/** One person, whoever they are, checked against one login: "Someone else" on the screen, and every pick as it is saved. */
export async function checkedPick(viewer: string, id: string, person: string): Promise<Candidate> {
  const [row] = await sql`select row_id, username, full_name, email, roles from motherduck_account where row_id = ${id}`
  const [known] = await sql`select row_id, full_name, display_name, nullif(trim(email), '') as email from person where row_id = ${person} and replaced_by is null and not built_in`
  if (!row || !known) throw new AppError('NotFoundError', row ? 'There is no such person' : 'There is no such MotherDuck account')
  const login = { row_id: id, username: String(row.username), full_name: row.full_name as string | null, email: row.email as string | null, person }
  const [set, people, labels] = await Promise.all([rules(), found([login]), personLabels([person], viewer, SCREEN_WAIT_MS)])
  const all = people.get(id) ?? [], who = all.find((each) => each.person === person)!
  return checked({ full_name: login.full_name, email: login.email, roles: row.roles as string | null, domain: domainOf(login.email, set) }, { ...who, ...(labels.has(person) ? { label: labels.get(person)! } : {}) }, all, set)
}

/** A change to the account that a decision explained, as of then. */
export type Answered = { row_id: string; updated_at: string }
/** A person, or why it will never have one, or `put_back`: neither, to be reviewed again. Or `undo` (#2021): the last
 *  decision taken back, with the changes it had `answered`. */
export interface Decision { person?: string | null; outside_kind?: OutsideKind | null; put_back?: boolean; undo?: { answered: Answered[] }; why?: string; asked_by?: string | null; ticket?: string; updated_at: string }

const stamp = (value: unknown) => new Date(value as string).toISOString()

/** What the newest change recorded of a row replaced, by column. */
async function replaced(table: string, id: string): Promise<Record<string, unknown>> {
  const [last] = await sql`select data->'changed' as changed from version where ref_table = ${table} and ref_name = ${id} and jsonb_array_length(data->'changed') > 0 order by created_at desc, row_id limit 1`
  return Object.fromEntries(((last?.changed ?? []) as [string, unknown, unknown][]).map(([column, from]) => [column, from]))
}

/** #2021: takes back the decision the account was last saved with. What it was before is read from its history, not taken
 *  from the page; whoever it was linked to was checked, or given a reason for, when that was decided. Saved as of
 *  `updated_at`, so what somebody else has changed since stays, and the whole Undo is refused. */
async function undoDecision(user: string, id: string, updated_at: string, answered: Answered[]): Promise<{ updated_at: string; answered: Answered[] }> {
  return actionTransaction(async () => {
    const now = await getDoc(MOTHERDUCK_ACCOUNT_TABLE, id, user), was = await replaced(MOTHERDUCK_ACCOUNT_TABLE, id)
    if (stamp(now.updated_at) !== stamp(updated_at)) throw new AppError('ConflictError', `${String(now.username)} has been changed since, so it was not undone`)
    if (!('person' in was) && !('outside_kind' in was)) throw new AppError('ValidationError', 'There is no decision to undo')
    const before = { person: 'person' in was ? was.person : now.person, outside_kind: 'outside_kind' in was ? was.outside_kind : now.outside_kind }
    // Refused if they are gone, or were replaced, since.
    if (before.person) await checkedPick(user, id, String(before.person))
    // A login that came back after Resigned waits for somebody to decide again: the sync does not link it by itself.
    const saved = await saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: id, updated_at, ...before }, user, 'upsert', { managedValues: { came_back_on: was.came_back_on ?? null } })
    for (const change of answered) {
      const [row] = await sql`select updated_at from motherduck_account_change where row_id = ${change.row_id} and account = ${id} and reason = 'Left'`
      // What somebody has said on it since stays.
      if (row && stamp(row.updated_at) === stamp(change.updated_at))
        await saveDoc(MOTHERDUCK_CHANGE_TABLE, { row_id: change.row_id, updated_at: row.updated_at, ...(await replaced(MOTHERDUCK_CHANGE_TABLE, change.row_id)) }, user)
    }
    await recordBeside(user, MOTHERDUCK_ACCOUNT_TABLE, id, { reason: { about: before.person ? 'Linked' : before.outside_kind ? `Marked ${String(before.outside_kind)}` : 'Put back to review', why: 'The decision before this was undone' } })
    return { updated_at: stamp(saved.updated_at), answered: [] }
  })
}

/** Saves whose login it is, or why it is not linked, with why, who asked and the ticket in the account's history.
 *  Answers with what an Undo of it needs. */
export async function decideAccount(user: string, id: string, decision: Decision): Promise<{ updated_at: string; answered: Answered[] }> {
  if (decision.undo) return undoDecision(user, id, decision.updated_at, decision.undo.answered)
  const { person = null, outside_kind = null, updated_at } = decision
  const [why, ticket] = [decision.why?.trim(), decision.ticket?.trim()]
  if ([person, outside_kind, decision.put_back].filter(Boolean).length > 1) throw new AppError('ValidationError', 'A login has a person, is not linked, or is put back to review: one of them')
  if (!person && !decision.put_back && !(outside_kind && OUTSIDE_KINDS.includes(outside_kind)))
    throw new AppError('ValidationError', 'Say why it will not be linked', { outside_kind: 'Say why it will not be linked' })
  // Asked with a reason too: it refuses somebody who is not there, or was replaced.
  const checks = person ? (await checkedPick(user, id, person)).checks : []
  if (!why && checks.length)
    throw new AppError('ValidationError', 'The checks don\'t all agree with this pick. Say why it is right.', { why: 'Say why it is right' })
  return actionTransaction(async () => {
    const before = await getDoc(MOTHERDUCK_ACCOUNT_TABLE, id, user)
    // Before the save, which answers it too, not knowing who asked.
    const answered = outside_kind === 'Resigned' ? await answerLeft(user, id, { asked_by: decision.asked_by, ticket }) : []
    const saved = await saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: id, updated_at, person, outside_kind }, user, 'upsert', { managedValues: { came_back_on: null } })
    const about = person ? 'Linked' : outside_kind ? `Marked ${outside_kind}` : before.person ? 'Unlinked' : 'Put back to review'
    if (why || decision.asked_by || ticket)
      await recordBeside(user, MOTHERDUCK_ACCOUNT_TABLE, id, { reason: { about, ...(why ? { why } : {}), ...(decision.asked_by ? { asked_by: decision.asked_by } : {}), ...(ticket ? { ticket } : {}) } })
    return { updated_at: stamp(saved.updated_at), answered }
  })
}
