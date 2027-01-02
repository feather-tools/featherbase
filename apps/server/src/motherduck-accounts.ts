// #1346: MotherDuck Accounts, kept in step with MotherDuck's own list of users,
// as the roster sync keeps Employees in step with HR.
//
// - The list comes from GET {MOTHERDUCK_API_BASE}/v1/users with the server's one
//   MOTHERDUCK_TOKEN. Featherbase only ever reads MotherDuck: GET calls only.
//   MotherDuck answers only a token whose role may view all members; without it
//   the run stops and says what to grant.
// - Three statuses. Active: listed and usable. Deprovisioned: listed, but
//   MotherDuck says `is_deprovisioned`. Removed: no longer listed; the row stays,
//   with the day it went. Nothing is ever deleted.
// - An account is linked to its Person when exactly one enabled person has its
//   email. Every other account a person uses gets one ticket (the Tickets app's
//   own create action, as the master sync raises its tickets), assigned to the
//   System Settings' MotherDuck reviewer. Once the account has a Person, by
//   email or by hand, the sync resolves that ticket.
// - #1919: an account the sync finds added, switched off, removed or back is a change (MotherDuck Account Change), and the
//   reviewer is told, once a run, to say who asked and why.
// - #1945: an account that will never have a Person says why (`outside_kind`), and is settled like a linked one. Resigned
//   also says why the account went, and holds only until MotherDuck has it active again.
import { createHash, randomBytes } from 'node:crypto'
import { z } from 'zod'
import { sql } from './db'
import { nameIn } from './person-name'
import { readVariable } from './env'
import { saveDoc } from './document'
import { runAsSystemActor } from './system-actor'
import { runPackageAction } from './runtime-packages'
import { withAppIdentity } from './app-lifecycle'
import { actionTransaction } from './action-transaction'
import { createServiceAccount } from './service-accounts'
import { personLines, type FoundPerson } from './people-directory'
import { DESCRIBE_MS } from './person-standing'
import { recordBeside } from './record-history'
import { publishUserEvent } from './realtime'

export const MOTHERDUCK_ACCOUNT_TABLE = 'MotherDuck Account'
export const MOTHERDUCK_CHANGE_TABLE = 'MotherDuck Account Change'
export const MOTHERDUCK_ACCOUNT_JOB = 'sync_motherduck_accounts'
const TICKETS_APP = 'tickets'
const SYNC_ACCOUNT_LABEL = 'svc-motherduck-sync'

/** A run that cannot go on, said in words an operator can act on. */
export class MotherDuckSyncStop extends Error {}

const userSchema = z.object({
  id: z.string().min(1),
  username: z.string().min(1),
  email: z.string().nullish(),
  first_name: z.string().nullish(),
  last_name: z.string().nullish(),
  is_service_account: z.boolean().nullish(),
  is_deprovisioned: z.boolean().nullish(),
  roles: z.array(z.string()).nullish(),
})
const pageSchema = z.object({ users: z.array(userSchema), next_page_token: z.string().nullish() })
export type MotherDuckUser = z.infer<typeof userSchema>

type Fetch = (url: string, init: RequestInit) => Promise<Response>
// Injectable for the sandboxed suite (no network).
let fetcher: Fetch = fetch
export function _setMotherDuckUsersFetch(f: Fetch | null) {
  fetcher = f ?? fetch
}

/** Every user MotherDuck lists, all pages. The token is sent, never logged or returned. */
export async function listMotherDuckUsers(): Promise<MotherDuckUser[]> {
  const token = readVariable('MOTHERDUCK_TOKEN')
  if (!token?.trim()) throw new MotherDuckSyncStop('MOTHERDUCK_TOKEN is not set, so there is no MotherDuck to read')
  const base = (readVariable('MOTHERDUCK_API_BASE') ?? 'https://api.motherduck.com').replace(/\/+$/, '')
  const users: MotherDuckUser[] = []
  let page: string | null = null
  for (let pages = 1; ; pages++) {
    const url = new URL(`${base}/v1/users`)
    url.searchParams.set('limit', '100')
    if (page) url.searchParams.set('page_token', page)
    const res = await fetcher(url.toString(), {
      method: 'GET', headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, signal: AbortSignal.timeout(30_000),
    })
    if (res.status === 401 || res.status === 403)
      throw new MotherDuckSyncStop(`MotherDuck refused to list its users (${res.status}). In MotherDuck, give the role of the account `
        + 'MOTHERDUCK_TOKEN signs in as the permission "View all members" (member_management.view_all_members). Featherbase only reads; it needs no Admin token.')
    if (!res.ok) throw new Error(`MotherDuck answered ${res.status} when asked for its users`)
    const parsed = pageSchema.safeParse(await res.json())
    if (!parsed.success) throw new Error('MotherDuck answered its list of users in a shape this server does not know')
    users.push(...parsed.data.users)
    page = parsed.data.next_page_token || null
    if (!page) return users
    if (pages >= 200) throw new Error('MotherDuck kept answering with more pages; stopped after 200')
  }
}

export interface MotherDuckSyncResult {
  listed: number; added: number; updated: number; removed: number; linked: number
  /** The changes to explain that this run kept (#1919). */
  changes: string[]
  tickets_raised: string[]; tickets_resolved: string[]; ticket_errors: string[]
}

const today = () => new Date().toISOString().slice(0, 10)
// A ticket's revision, as the Tickets app reads it back.
const iso = (v: unknown) => new Date(v as string).toISOString()
const day = (v: unknown) => v ? new Date(v as string).toISOString().slice(0, 10) : ''
const statusOf = (u: MotherDuckUser) => u.is_deprovisioned ? 'Deprovisioned' : 'Active'
const nameOf = (u: MotherDuckUser) => [u.first_name, u.last_name].filter((p) => p?.trim()).join(' ') || null

/** The service account the sync writes and raises tickets as: never a person.
 *  Tickets lets only its support people assign and resolve, so an instance that
 *  wants the review tickets lists this account in Tickets' support_users. */
export async function motherDuckSyncAccount(): Promise<string> {
  return actionTransaction(async () => {
    await sql`select pg_advisory_xact_lock(hashtext('motherduck-sync-account'))`
    const [found] = await sql`select row_id from service_account where lower(label) = lower(${SYNC_ACCOUNT_LABEL})`
    return found ? String(found.row_id) : (await createServiceAccount(SYNC_ACCOUNT_LABEL, ['All'], 'Administrator')).row_id
  })
}

/** One run: list, bring every row in step, link by email, then raise and resolve tickets. */
export async function syncMotherDuckAccounts(): Promise<MotherDuckSyncResult> {
  const users = await listMotherDuckUsers()
  const actor = await motherDuckSyncAccount()
  const result: MotherDuckSyncResult = { listed: users.length, added: 0, updated: 0, removed: 0, linked: 0, changes: [], tickets_raised: [], tickets_resolved: [], ticket_errors: [] }
  await runAsSystemActor(actor, async () => {
    const stored = new Map((await sql`select * from motherduck_account`).map((r) => [String(r.row_id), r]))
    const on = today()
    // The first run finds everyone, which says nothing about why any of them is there.
    const happened = async (account: string, username: string, change_kind: ChangeKind) => {
      if (!stored.size) return
      const answered = change_kind !== 'Back' && stored.get(account)?.outside_kind === 'Resigned'
      const { row_id } = await saveDoc(MOTHERDUCK_CHANGE_TABLE, answered ? { reason: 'Left' } : {}, actor, 'insert', { managedValues: { summary: `${username} · ${change_kind}`, account, change_kind, found_on: on } })
      if (!answered) result.changes.push(String(row_id))
    }
    for (const u of users) {
      const row = stored.get(u.id)
      const fields: Record<string, unknown> = {
        username: u.username, email: u.email?.trim() || null, full_name: nameOf(u),
        roles: (u.roles ?? []).join(', ') || null, service_account: Boolean(u.is_service_account),
        account_status: statusOf(u), removed_on: null,
      }
      if (!row) {
        // Each account with its change, or neither: a run that stops between them would never find the change again.
        await actionTransaction(async () => {
          await saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: u.id }, actor, 'insert', { managedValues: { ...fields, first_listed_on: on } })
          await happened(u.id, u.username, u.is_deprovisioned ? 'Switched Off' : 'Added')
        })
        result.added++
        continue
      }
      // Nothing is written for an account that is as it was, so its Last Updated and history tell of real changes only.
      const changed = Object.entries(fields).some(([k, v]) => k === 'removed_on' ? row[k] != null : String(row[k] ?? '') !== String(v ?? ''))
      if (changed) {
        const back = row.account_status !== statusOf(u) && !u.is_deprovisioned, reopened = back && row.outside_kind === 'Resigned'
        await actionTransaction(async () => {
          // #1945: to be reviewed again, with a ticket of its own: the one before was settled.
          await saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: u.id, updated_at: row.updated_at }, actor, 'upsert', { managedValues: { ...fields, ...(reopened ? { outside_kind: null, review_ticket: null, came_back_on: on } : {}) } })
          if (reopened) await recordBeside(actor, MOTHERDUCK_ACCOUNT_TABLE, u.id, { reason: { about: 'Put back to review', why: 'MotherDuck has the account active again, though it was marked Resigned' } })
          if (row.account_status !== statusOf(u)) await happened(u.id, u.username, u.is_deprovisioned ? 'Switched Off' : 'Back')
        })
        result.updated++
      }
    }
    const listed = new Set(users.map((u) => u.id))
    for (const [id, row] of stored) {
      if (listed.has(id) || row.account_status === 'Removed') continue
      await actionTransaction(async () => {
        await saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: id, updated_at: row.updated_at }, actor, 'upsert', { managedValues: { account_status: 'Removed', removed_on: on } })
        await happened(id, String(row.username), 'Removed')
      })
      result.removed++
    }
    // Before anything else that could stop the run.
    await tellReviewer(actor, result.changes)
    result.linked = await linkByEmail(actor)
  })
  await reviewTickets(actor, result)
  return result
}

type ChangeKind = 'Added' | 'Switched Off' | 'Removed' | 'Back'

const reviewerNow = async (): Promise<string | null> => {
  const [set] = await sql`select value from single_value where table_name = 'System Settings' and field = 'motherduck_reviewer'`
  return set?.value ? String(set.value) : null
}

/** One notice a run to the reviewer, whatever number of accounts changed; it opens the first. */
async function tellReviewer(actor: string, changes: string[]): Promise<void> {
  const reviewer = changes.length ? await reviewerNow() : null
  if (!reviewer) return
  const [first] = await sql`select summary from motherduck_account_change where row_id = ${changes[0]!}`
  const subject = `Say who asked and why: ${changes.length === 1 ? `MotherDuck account ${String(first!.summary)}` : `${changes.length} MotherDuck accounts changed`}`.slice(0, 140)
  await sql`insert into notification_log ${sql({ row_id: randomBytes(5).toString('hex'), created_by: actor, updated_by: actor, for_user: reviewer, subject,
    ref_table: MOTHERDUCK_CHANGE_TABLE, ref_name: changes[0]!, read: false })}`
  publishUserEvent(reviewer, 'notification', { subject })
}

/** A change to an account, as the Link screen lists it: with what has been said of it so far. */
export interface AccountChange {
  row_id: string; account: string; username: string; email: string | null; change_kind: ChangeKind; found_on: string | null; updated_at: string
  reason: string | null; details: string | null; asked_by: { id: string; name: string } | null; our_team: boolean; ticket: string | null
}

/** Every change to an account: those nobody has explained yet, and the others. */
export async function accountChanges(): Promise<{ changes: AccountChange[]; explained: AccountChange[] }> {
  const rows = await sql`select c.row_id, c.account, a.username, a.email, c.change_kind, c.found_on::text as found_on, c.updated_at,
      c.reason, c.details, c.asked_by, c.our_team, c.ticket, p.full_name, p.display_name
    from motherduck_account_change c join motherduck_account a on a.row_id = c.account left join person p on p.row_id = c.asked_by
    where c.retired_at is null order by c.found_on desc nulls last, lower(a.username), c.created_at`
  const all = rows.map(({ full_name, display_name, ...r }) => ({ ...r, updated_at: iso(r.updated_at), our_team: Boolean(r.our_team),
    asked_by: r.asked_by ? { id: String(r.asked_by), name: nameIn({ full_name, display_name }) || String(r.asked_by) } : null }) as unknown as AccountChange)
  return { changes: all.filter((each) => !each.reason), explained: all.filter((each) => each.reason) }
}

/** #1945: somebody resigned, which is why their account was switched off or removed: says so on every such change since it
 *  last came that nobody has explained. What somebody entered stays. Answers with the changes it explained. */
export async function answerLeft(user: string, account: string, said: { asked_by?: string | null; ticket?: string } = {}): Promise<{ row_id: string; updated_at: string }[]> {
  const open = await sql`select c.row_id, c.updated_at, c.asked_by, c.ticket from motherduck_account_change c
    where c.account = ${account} and c.change_kind in ('Switched Off', 'Removed') and c.reason is null and c.retired_at is null
      and not exists (select 1 from motherduck_account_change later where later.account = c.account and later.change_kind in ('Added', 'Back') and later.created_at > c.created_at)
    order by c.created_at, c.row_id`
  const answered = []
  for (const change of open) {
    const saved = await saveDoc(MOTHERDUCK_CHANGE_TABLE, { row_id: change.row_id, updated_at: change.updated_at, reason: 'Left',
      ...(said.asked_by && !change.asked_by ? { asked_by: said.asked_by } : {}), ...(said.ticket && !change.ticket ? { ticket: said.ticket } : {}) }, user)
    answered.push({ row_id: String(change.row_id), updated_at: iso(saved.updated_at) })
  }
  return answered
}

/** Exactly one person with the account's email (a leaver too; never one merged into
 *  another) is who uses it: link it. Never overwrites a link, nor links a login that came back after its person resigned
 *  (#1945): somebody decides about that one. */
async function linkByEmail(actor: string): Promise<number> {
  const sure = await sql`
    select a.row_id, a.updated_at, min(p.row_id) as person from motherduck_account a
    join person p on p.replaced_by is null and p.email is not null and lower(trim(p.email)) = lower(trim(a.email))
    where a.person is null and a.outside_kind is null and a.came_back_on is null and a.email is not null and not a.service_account
    group by a.row_id, a.updated_at having count(*) = 1`
  for (const a of sure)
    await saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: a.row_id, updated_at: a.updated_at, person: a.person }, actor)
  return sure.length
}

/** The key a username is matched on: its letters, without the `ea_` prefix. */
export const nameKey = (username: string) => username.replace(/^ea_/i, '').toLowerCase().replace(/[^a-z]/g, '')

/** People whose name each username reads as, for the reviewer to choose from. */
export async function suggestedPeople(usernames: string[]): Promise<Map<string, FoundPerson[]>> {
  const keys = [...new Set(usernames.map(nameKey))]
  // Three letters at least: a shorter key reads as everyone.
  const rows = keys.length ? await sql`select k.key, p.row_id, p.full_name, p.display_name, p.email from unnest(${keys}::text[]) as k(key)
    cross join lateral (select row_id, full_name, display_name, email from person where replaced_by is null and full_name is not null
      and length(k.key) >= 3 and exists (select 1 from unnest(array[full_name, display_name]) as known(name)
        where regexp_replace(lower(known.name), '[^a-z]', '', 'g') like k.key || '%')
      order by lower(full_name) collate "C", row_id limit 6) p order by k.key, lower(p.full_name) collate "C", p.row_id` : []
  const byKey = new Map<string, FoundPerson[]>()
  const read = (r: (typeof rows)[number]) => `${String(r.key)}\u0000${String(r.full_name).trim().toLowerCase()}`
  for (const r of rows)
    byKey.set(String(r.key), [...(byKey.get(String(r.key)) ?? []),
      { row_id: String(r.row_id), name: nameIn(r), full_name: String(r.full_name).trim(), email: (r.email as string | null) || null, sharing: rows.filter((o) => read(o) === read(r)).length }])
  return new Map(usernames.map((u) => [u, byKey.get(nameKey(u)) ?? []]))
}

/** The people a username reads as, as a ticket for `reviewer` lists them: what is written there is what they may be told.
 *  With no reviewer set, the names and email addresses alone. */
async function candidates(username: string, reviewer: string | null): Promise<string[]> {
  const people = (await suggestedPeople([username])).get(username) ?? []
  return (await personLines(people, reviewer ?? 'Guest', { wait: DESCRIBE_MS })).map((p) => `- ${p.label}`)
}

async function ticketAction<T>(actor: string, operation: string, payload: Record<string, unknown>, key: string): Promise<T> {
  const [installed] = await sql`select package_version from installed_app where name = ${TICKETS_APP} and enabled`
  if (!installed) throw new MotherDuckSyncStop('the Tickets app is not installed and on, so no ticket was raised')
  try {
    const answer = await runAsSystemActor(actor, () => withAppIdentity(TICKETS_APP, String(installed.package_version),
      () => runPackageAction(TICKETS_APP, operation, { idempotencyKey: key, payload }, actor))) as { result: T }
    return answer.result
  } catch (error) {
    if (/Only support|Not authorized/.test(String(error)))
      throw new MotherDuckSyncStop(`Tickets refused the MotherDuck sync's service account (${actor}): add it to the Tickets setting support_users, so it may assign and close its review tickets`)
    throw error
  }
}

/** One ticket step for one account. A stop (Tickets refuses the sync, or is not
 *  on) ends the ticket work for this run; any other error is noted and the
 *  next account goes on. */
async function attempt(result: MotherDuckSyncResult, account: unknown, step: () => Promise<void>): Promise<boolean> {
  try {
    await step()
    return true
  } catch (error) {
    result.ticket_errors.push(error instanceof MotherDuckSyncStop ? error.message : `${String(account)}: ${String(error).slice(0, 200)}`)
    return !(error instanceof MotherDuckSyncStop)
  }
}

const UMBRELLA_TITLE = 'MotherDuck accounts to link to people'
// #1463: where a review ticket's work is done; the screen highlights the account it names.
const LINK_SCREEN = '/featherbase/admin/link-motherduck-accounts'
const openLink = (account?: string) => ({ label: 'Link in Featherbase', href: account ? `${LINK_SCREEN}?account=${encodeURIComponent(account)}` : LINK_SCREEN })
const OPEN = (column: string) => sql`${sql(column)} not in ('Resolved', 'Closed')`

/** #1397: the one umbrella ticket the review tickets sit under, found by the marker in its
 *  details whatever its state, never by its title. */
async function findUmbrella(actor: string) {
  const [found] = await sql`select t.row_id, t.updated_at, t.ticket_state, t.assigned_to from tickets.ticket t join tickets.request r on r.row_id = t.row_id
    where t.created_by = ${actor} and r.details_json::jsonb ? 'motherduck_umbrella' order by t.created_at, t.row_id limit 1`
  return found
}

/** The umbrella, open, for a ticket about to be raised under it: raised once, reopened after. */
async function openUmbrella(actor: string, assignee: string | null): Promise<string> {
  let umbrella = await findUmbrella(actor)
  if (!umbrella) {
    const original = [
      'Every MotherDuck user the daily sync could not link to a person by email has a ticket under this one.',
      'Link each by setting Person on its MotherDuck Account, or say why it will not be linked; its ticket then closes itself, and this one closes when none is left.',
    ].join('\n\n')
    // A stopped run that raised it is found again above, so the key only guards a replay within a run.
    await ticketAction(actor, 'create', { title: UMBRELLA_TITLE, original, details: { motherduck_umbrella: 'accounts', open: openLink() }, ...(assignee ? { raiser: assignee } : {}) },
      `motherduck-umbrella-${today()}`)
    umbrella = await findUmbrella(actor)
  } else if (['Resolved', 'Closed'].includes(String(umbrella.ticket_state))) {
    await ticketAction(actor, 'reopen', { row_id: String(umbrella.row_id), updated_at: iso(umbrella.updated_at), reason: 'A MotherDuck user needs linking to a person again.' },
      `motherduck-umbrella-reopen-${String(umbrella.row_id)}-${iso(umbrella.updated_at)}`)
    umbrella = await findUmbrella(actor)
  }
  return String(umbrella.row_id)
}

/** One ticket per account a person uses that has no Person; resolved once it has one, or a reason why not. */
async function reviewTickets(actor: string, result: MotherDuckSyncResult): Promise<void> {
  const assignee = await reviewerNow()
  // Every account no ticket is recorded on: a ticket a stopped run raised is
  // found again even if the account was linked since (Codex round 2); a new one
  // is raised only for an account still unlinked and still in MotherDuck.
  const unrecorded = await sql`select row_id, updated_at, username, email, account_status, person, outside_kind, came_back_on from motherduck_account
    where review_ticket is null and not service_account order by username`
  const needsTicket = (a: (typeof unrecorded)[number]) => a.person == null && a.outside_kind == null && a.account_status !== 'Removed'
  // Asked first, not caught: a failed query would end a caller's transaction.
  const [tickets] = await sql`select to_regclass('tickets.ticket') is not null as present`
  if (!tickets?.present) {
    if (unrecorded.some(needsTicket)) result.ticket_errors.push('the Tickets app is not installed and on, so no ticket was raised')
    return
  }
  // #1397: every ticket raised sits under the umbrella, opened (or reopened) only when one is raised.
  let umbrella: string | null = null
  for (const a of unrecorded) {
    const going = await attempt(result, a.username, async () => {
      const title = `Link MotherDuck user ${String(a.username)} to a person`
      // Codex: a run that raised the ticket but stopped before recording it left
      // it open with no account naming it; it is found again, never raised twice.
      // By the account's MotherDuck id in the ticket's details, never its title:
      // a username can be reused by another account (Codex round 3).
      const [orphan] = await sql`select t.row_id from tickets.ticket t join tickets.request r on r.row_id = t.row_id
        where t.created_by = ${actor} and t.ticket_state not in ('Resolved', 'Closed')
          and r.details_json::jsonb ->> 'motherduck_account' = ${String(a.row_id)}
        order by t.created_at, t.row_id limit 1`
      if (!orphan && !needsTicket(a)) return
      const people = orphan ? [] : await candidates(String(a.username), assignee)
      const original = [
        `MotherDuck user ${String(a.username)} is not linked to a person in Featherbase.`,
        ...(a.came_back_on ? ['It was marked Resigned, and MotherDuck has it active again.'] : []),
        `Email in MotherDuck: ${a.email ? String(a.email) : '(none)'}. Status: ${String(a.account_status)}.`,
        people.length ? `People whose name it reads as:\n${people.join('\n')}` : 'No person\'s name reads as this username.',
        `Link it by setting Person on the MotherDuck Account ${String(a.username)}, or say on the Link MotherDuck Accounts screen why it will not be linked. This ticket then closes itself.`,
      ].join('\n\n')
      // Raised for the reviewer: a ticket's request is private to the person it is
      // raised for and Tickets support, and the reviewer must read who it may be.
      if (!orphan) umbrella ??= await openUmbrella(actor, assignee)
      const payload = { title, original, details: { motherduck_account: String(a.row_id), open: openLink(String(a.row_id)) }, ...(assignee ? { raiser: assignee } : {}),
        ...(umbrella ? { parent_ticket: umbrella } : {}) }
      const ticket = orphan ? String(orphan.row_id) : String((await ticketAction<{ ticket: { row_id: string } }>(actor, 'create', payload,
        `motherduck-account-${String(a.row_id)}-${createHash('sha256').update(JSON.stringify([payload, iso(a.updated_at)])).digest('hex').slice(0, 16)}`)).ticket.row_id)
      await runAsSystemActor(actor, () => saveDoc(MOTHERDUCK_ACCOUNT_TABLE, { row_id: a.row_id, updated_at: a.updated_at }, actor, 'upsert',
        { managedValues: { review_ticket: ticket } }))
      if (!orphan) result.tickets_raised.push(ticket)
    })
    if (!going) return
  }
  // Each open review ticket nobody is assigned to goes to the reviewer, this run
  // or a later one; one support has reassigned is left as it is.
  // #1397: the umbrella too, here and not where it is raised: assigning needs support, raising does not.
  const unassigned = await sql`select a.username, t.row_id, t.updated_at from motherduck_account a
    join tickets.ticket t on t.row_id = a.review_ticket
    where a.person is null and t.assigned_to is null and t.ticket_state not in ('Resolved', 'Closed')
    union all select ${UMBRELLA_TITLE}, t.row_id, t.updated_at from tickets.ticket t join tickets.request r on r.row_id = t.row_id
    where t.created_by = ${actor} and r.details_json::jsonb ? 'motherduck_umbrella' and t.assigned_to is null and t.ticket_state not in ('Resolved', 'Closed')`
  // Codex round 2: tickets nobody is given are said, not left silent; they are
  // assigned on the first run after a reviewer is set.
  if (unassigned.length && !assignee)
    result.ticket_errors.push(`no MotherDuck reviewer is set in System Settings, so ${unassigned.length} review tickets are not assigned to anyone`)
  for (const t of assignee ? unassigned : []) {
    const going = await attempt(result, t.username, () => ticketAction(actor, 'edit', { row_id: String(t.row_id), updated_at: iso(t.updated_at), assigned_to: assignee },
      `motherduck-account-assign-${String(t.row_id)}-${iso(t.updated_at)}`))
    if (!going) return
  }
  const linked = await sql`select a.username, a.review_ticket, a.outside_kind, t.updated_at from motherduck_account a
    join tickets.ticket t on t.row_id = a.review_ticket
    where (a.person is not null or a.outside_kind is not null) and t.ticket_state not in ('Resolved', 'Closed')`
  for (const a of linked) {
    await attempt(result, a.username, async () => {
      await ticketAction(actor, 'resolve', { row_id: String(a.review_ticket), updated_at: iso(a.updated_at),
        reason: `MotherDuck user ${String(a.username)} ${a.outside_kind ? `will not be linked to a person: ${String(a.outside_kind)}` : 'is now linked to a person'}.`, reference: `MotherDuck Account ${String(a.username)}` },
        `motherduck-account-resolve-${String(a.review_ticket)}-${iso(a.updated_at)}`)
      result.tickets_resolved.push(String(a.review_ticket))
    })
  }
  // #1463: an open ticket raised before the link (production's, say) gets it, once; the umbrella too.
  const unlinked = await sql`select a.username, a.row_id as account, t.row_id, t.updated_at from motherduck_account a
    join tickets.ticket t on t.row_id = a.review_ticket join tickets.request r on r.row_id = t.row_id
    where not (r.details_json::jsonb ? 'open') and t.ticket_state not in ('Resolved', 'Closed')
    union all select ${UMBRELLA_TITLE}, null, t.row_id, t.updated_at from tickets.ticket t join tickets.request r on r.row_id = t.row_id
    where t.created_by = ${actor} and r.details_json::jsonb ? 'motherduck_umbrella' and not (r.details_json::jsonb ? 'open')
      and t.ticket_state not in ('Resolved', 'Closed')`
  for (const t of unlinked) {
    const going = await attempt(result, t.username, () => ticketAction(actor, 'edit', { row_id: String(t.row_id), updated_at: iso(t.updated_at),
      details: { open: openLink(t.account == null ? undefined : String(t.account)) } }, `motherduck-account-open-link-${String(t.row_id)}-${iso(t.updated_at)}`))
    if (!going) return
  }
  // The umbrella closes when none of its tickets is open; the next one raised opens it again.
  const open = await findUmbrella(actor)
  if (!open || ['Resolved', 'Closed'].includes(String(open.ticket_state))) return
  const [left] = await sql`select count(*)::int as n from tickets.ticket where parent_ticket = ${String(open.row_id)} and ${OPEN('ticket_state')}`
  if (left.n > 0) return
  await attempt(result, UMBRELLA_TITLE, async () => {
    await ticketAction(actor, 'resolve', { row_id: String(open.row_id), updated_at: iso(open.updated_at),
      reason: 'Every MotherDuck user under it is linked to a person, or will not be.', reference: 'MotherDuck Accounts' },
      `motherduck-umbrella-resolve-${String(open.row_id)}-${iso(open.updated_at)}`)
    result.tickets_resolved.push(String(open.row_id))
  })
}

/** #1397: review tickets raised before the umbrella (or taken out of it), still open, under no parent.
 *  A dry run lists them; `apply` files each under the umbrella, opening it if need be. */
export async function fileReviewTicketsUnderUmbrella(apply: boolean): Promise<{ umbrella: string | null; tickets: string[]; filed: string[]; errors: string[] }> {
  const [installed] = await sql`select to_regclass('tickets.ticket') is not null as present`
  if (!installed?.present) return { umbrella: null, tickets: [], filed: [], errors: ['the Tickets app is not installed, so there are no review tickets to file'] }
  const actor = await motherDuckSyncAccount()
  const loose = await sql`select t.row_id, t.updated_at from motherduck_account a join tickets.ticket t on t.row_id = a.review_ticket
    where t.parent_ticket is null and ${OPEN('ticket_state')} order by t.row_id`
  const tickets = loose.map((t) => String(t.row_id))
  const known = await findUmbrella(actor)
  if (!apply || !loose.length) return { umbrella: known ? String(known.row_id) : null, tickets, filed: [], errors: [] }
  const [reviewer] = await sql`select value from single_value where table_name = 'System Settings' and field = 'motherduck_reviewer'`
  const filed: string[] = []
  // A ticket Tickets refuses stops the run with its reason; those filed stay filed, and a rerun files the rest.
  return runAsSystemActor(actor, async () => {
    const umbrella = await openUmbrella(actor, reviewer?.value ? String(reviewer.value) : null)
    for (const t of loose) {
      await ticketAction(actor, 'edit', { row_id: String(t.row_id), updated_at: iso(t.updated_at), parent_ticket: umbrella },
        `motherduck-umbrella-file-${String(t.row_id)}-${iso(t.updated_at)}`)
      filed.push(String(t.row_id))
    }
    return { umbrella, tickets, filed, errors: [] }
  })
}

export function formatUmbrellaFiling(r: Awaited<ReturnType<typeof fileReviewTicketsUnderUmbrella>>, apply: boolean): string {
  const lines = [`MotherDuck umbrella: ${r.umbrella ?? 'none yet (raised on --apply)'} · ${r.tickets.length} open review tickets under no parent${r.tickets.length ? `: ${r.tickets.join(', ')}` : ''}`]
  if (apply) lines.push(`filed ${r.filed.length} under ${r.umbrella ?? 'no umbrella'}`)
  for (const e of r.errors) lines.push(`not filed: ${e}`)
  lines.push(apply ? 'motherduck umbrella: applied' : 'motherduck umbrella: dry run; nothing was changed')
  return lines.join('\n')
}

export function formatMotherDuckSync(r: MotherDuckSyncResult): string {
  return `MotherDuck accounts: ${r.listed} listed · ${r.added} added · ${r.updated} updated · ${r.removed} removed · ${r.linked} linked by email`
    + ` · ${r.tickets_raised.length} tickets raised · ${r.tickets_resolved.length} resolved · ${r.ticket_errors.length} tickets not handled`
}
