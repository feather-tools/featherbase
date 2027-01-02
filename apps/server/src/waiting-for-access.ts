// #429, #955: who is waiting for access, per app. A person waits for an app
// only after opening it without access: an installed app's pages, or
// Featherbase itself. Opening it records one Access Request row;
// System Managers list them, get one email per person and app, and one
// reminder a day later. A request goes once the person can open that app,
// however they came to.
import { FEATHERBASE_ADMIN_DESTINATION, appHref } from 'shared'
import { onOneConnection, sql, withTransaction } from './db'
import { nameIn } from './person-name'
import { logActivity } from './audit'
import { acceptIntroduction } from './introductions'
import { queueEmail, type MailMessage } from './email'
import { actionTransaction } from './action-transaction'
import { writeNotices } from './notices'
import { addresses, recipient, recordUndeliveredNotice, systemManagerEmails, systemManagers, type Recipient } from './system-notice'
import { config } from './config'
import { adminLinkOrigin } from './instance-addresses'
import { canUseAdmin } from './landing'
import { accessApprovers, appCatalog, appsUserMayOpen, canOpenApp, servedApp, type InstalledApps } from './runtime-packages'
import { listInstalledApps } from './apps'
import { rememberRolesOf } from './permissions'
import { errorMessage } from './errors'

export const ALERT_SUBJECT = 'Someone is waiting for access'
export const REMINDER_SUBJECT = 'Still waiting for access'
/** Alerts across the whole instance per day; past it, one line in the log. */
export const DAILY_ALERT_CAP = 20
/** How long a request waits before System Managers are reminded, once. */
export const REMINDER_AFTER_HOURS = 24
/** The alert row's actor: the system, not a person (the person is the target). */
const ALERT_ACTOR = 'system'
/** The day the cap counts: India's, whatever the database session's zone. */
const ALERT_DAY_ZONE = 'Asia/Kolkata'
const WAITING_PATH = '/featherbase/admin/waiting-for-access'

/** Featherbase itself: the Admin. */
export const FEATHERBASE_APP = { name: 'featherbase', title: 'Featherbase' } as const

interface AccessTarget {
  name: string
  title: string
}

/** The app `name` names, as a person can ask for it: Featherbase, or an
 *  installed app whose pages are served here. Null for anything else, which
 *  nobody can ask for. */
export async function accessTarget(name: string): Promise<AccessTarget | null> {
  if (name === FEATHERBASE_APP.name) return FEATHERBASE_APP
  return servedApp(name)
}

/** Can `person` open `app` now: the same rule as the page they opened. */
export async function canOpen(person: string, app: string, installed?: InstalledApps): Promise<boolean> {
  if (app !== FEATHERBASE_APP.name) return canOpenApp(person, app, installed)
  return canUseAdmin(person)
}

/** Why `person` is not waiting for `app`, or null when they are: they can open
 *  it, or it is Featherbase and they can open some app. One rule for asking and
 *  for settling (#1204): a request goes once this answers. */
async function whyNotWaiting(person: string, app: string, installed?: InstalledApps): Promise<'open' | 'apps' | null> {
  if (await canOpen(person, app, installed)) return 'open'
  // Only apps open to everyone (a grant to All earns no Admin): shown them, and nobody is told.
  if (app === FEATHERBASE_APP.name && (await appsUserMayOpen(person, installed)).size) return 'apps'
  return null
}

/** What `person` is told instead of waiting for `target`, or null when they
 *  are waiting for it. */
async function notWaiting(person: string, target: AccessTarget): Promise<AccessAnswer | null> {
  const state = await whyNotWaiting(person, target.name)
  if (state !== 'apps') return state && { state, title: target.title }
  const apps = (await appCatalog(person)).map(({ name, title, href }) => ({ name, title, href }))
  return { state, title: target.title, apps }
}

/** #1938: how many requests are checked at once. An app's gate runs in a
 *  transaction that takes one of the ten places for reads (db.ts, #1974), so other reads keep theirs. */
const CHECKED_AT_ONCE = 3

/** Removes every request whose person is no longer waiting for its app, or
 *  who can no longer sign in. Run before the list is counted, so the count,
 *  the list and the reminder agree with what each person can open right now. */
export async function settleAccessRequests(): Promise<void> {
  const rows = await sql`
    select r.row_id, r.person, r.app_name,
      coalesce(p.enabled and p.replaced_by is null, false) as live
    from access_request r left join person p on p.row_id = r.person`
  const settled: string[] = []
  const letIn = new Map<string, string>()
  // #1970: inside an app's read, everyone's roles come in one round trip; each check then finds its person's there.
  await rememberRolesOf(rows.filter((row) => row.live).map((row) => String(row.person)))
  // #1970: the installed apps are listed once for the whole pass, not again for each request.
  let listed: Promise<InstalledApps> | undefined
  const check = async (row: (typeof rows)[number]) => {
    const why = row.live ? await whyNotWaiting(String(row.person), String(row.app_name), await (listed ??= listInstalledApps())) : null
    if (row.live && !why) return
    settled.push(String(row.row_id))
    if (why === 'open') letIn.set(String(row.row_id), String(row.person))
  }
  // Inside a transaction (an app listing who waits for it) they take turns.
  const together = onOneConnection() ? 1 : CHECKED_AT_ONCE
  for (let at = 0; at < rows.length; at += together) await Promise.all(rows.slice(at, at + together).map(check))
  // Given on their Person, or by the app itself: somebody has let them in, as an approval does.
  for (const person of letIn.values()) await acceptIntroduction(person, 'Administrator')
  // #1669: told by whoever's removal it was, so once, however they came to have it.
  if (settled.length) await actionTransaction(async () => {
    const gone = await sql`delete from access_request where row_id in ${sql(settled)} returning row_id, person, app_name`
    await writeNotices(gone.filter((row) => letIn.has(String(row.row_id))).map((row) => {
      const app = String(row.app_name)
      return { to: String(row.person), by: 'Administrator', from: null, kind: 'Access Given', app, page: app === FEATHERBASE_APP.name ? FEATHERBASE_ADMIN_DESTINATION.href : appHref(app) }
    }))
  })
}

export async function countWaitingForAccess(): Promise<number> {
  await settleAccessRequests()
  const [row] = await sql`select count(*)::int as n from access_request where declined_at is null`
  return Number(row.n)
}

export interface AccessAnswer {
  /** `open`: they can open it after all. `waiting`: an admin has been told.
   *  `declined`: an admin declined it (#1173); nobody is told again. */
  state: 'open' | 'waiting' | 'apps' | 'declined'
  title: string
  /** `apps`: the apps they can open, each open to everyone (#659: none of them is theirs). */
  apps?: { name: string; title: string; href: string }[]
}

/** `person` opened `app` without access, as far as the page knew: record
 *  their request and, the first time, tell the System Managers. Null when
 *  `app` names nothing a person can ask for, or `person` is a built-in
 *  account. Never throws for mail. */
/**
 * #1222: what a person's access to `app` is, asking nothing: while a tester
 * views as them, nothing is filed in their name (or the tester's). Null when
 * they can't open it and have never asked.
 */
export async function peekAccess(person: string, app: string): Promise<AccessAnswer | null> {
  const target = await accessTarget(app)
  if (!target) return null
  const answer = await notWaiting(person, target)
  if (answer) return answer
  const [held] = await sql`select declined_at from access_request where person = ${person} and app_name = ${target.name}`
  if (!held) return null
  return { state: held.declined_at ? 'declined' : 'waiting', title: target.title }
}

export async function requestAccess(person: string, app: string): Promise<AccessAnswer | null> {
  const target = await accessTarget(app)
  if (!target) return null
  const answer = await notWaiting(person, target)
  if (answer) return answer
  // A built-in account (Administrator, Guest) is nobody to give a role to:
  // it asks for nothing, and an app's address shows it as unavailable.
  const [{ built_in: builtIn }] = await sql`select coalesce(built_in, false) as built_in from person where row_id = ${person}`
  if (builtIn) return null
  const made = await actionTransaction(async () => {
    const [request] = await sql`
    insert into access_request (row_id, person, email, app, app_name, created_by, updated_by)
    select substr(md5(random()::text || clock_timestamp()::text), 1, 10), p.row_id, p.email, ${target.title}, ${target.name}, p.row_id, p.row_id
    from person p where p.row_id = ${person}
    on conflict (person, app_name) do nothing
    returning row_id`
    if (request) await tellDeciders(person, target)
    return request !== undefined
  })
  if (made) await alertAccessRequest(person, target)
  else {
    const [held] = await sql`select declined_at from access_request where person = ${person} and app_name = ${target.name}`
    if (held?.declined_at) return { state: 'declined', title: target.title }
  }
  return { state: 'waiting', title: target.title }
}

// ------------------------------------------------------------------ mail

type Sender = (msg: MailMessage) => Promise<unknown>
let sender: Sender = queueEmail

/** Test seam: swap how alert mail is handed to the transport. */
export function _setAlertSender(fn: Sender | null): void {
  sender = fn ?? queueEmail
}

const linkOrigin = () => adminLinkOrigin(config.instanceAddresses, config.environment) ?? ''
const pageLink = () => `${linkOrigin()}${WAITING_PATH}`

/** #1669: whoever can give the access reads of a new request in the bell, on the page where they give it. */
async function tellDeciders(person: string, target: AccessTarget): Promise<void> {
  const { roles, page } = accessApprovers(target.name)
  const asked = { by: person, kind: 'Access Asked', app: target.name } as const
  await writeNotices([
    ...(await systemManagers()).map((to) => ({ ...asked, to: to.person, page: WAITING_PATH })),
    ...(await approvers(target.name, roles)).map((to) => ({ ...asked, to: to.person, page: page ?? appHref(target.name) })),
  ])
}

/** #1046: the enabled people who hold one of `roles` directly or through an App Role Binding of `app`, System
 *  Managers left out (they are told as such). */
async function approvers(app: string, roles: readonly string[]): Promise<Recipient[]> {
  if (!roles.length) return []
  const rows = await sql`
    select distinct p.row_id, p.email from person p
    join has_role r on r.parent = p.row_id and r.parenttype = 'Person'
    where p.enabled and p.replaced_by is null
      and (r.role in ${sql([...roles])} or r.role in (
        select b.bound_role from app_role_binding b where b.app = ${app} and b.app_role in ${sql([...roles])}))
      and not exists (select 1 from has_role s where s.parent = p.row_id and s.parenttype = 'Person' and s.role = 'System Manager')
    order by 1`
  return rows.map(recipient)
}

/** A name that is still an address shows as its domain only (#429). */
function shownName(name: string | null | undefined): string | null {
  if (!name) return null
  return name.includes('@') ? name.split('@').pop() || null : name
}

/** One email to every enabled System Manager with an address. The cap is
 *  best-effort: requests at the same moment can pass it by a few. A request
 *  past the cap is not mailed now; the page lists it and the reminder names
 *  it. Returns how many were mailed, or 'no recipients' when none has an
 *  address. Never throws: the page must open whatever mail does. */
export async function alertAccessRequest(person: string, target: AccessTarget): Promise<number | 'no recipients'> {
  let delivered: number | 'no recipients' = 0
  try {
    // The activity row, the queued emails and their jobs commit together, or
    // none of them do.
    await withTransaction(async () => {
      const [{ n }] = await sql`
        select count(*)::int as n from activity_log
        where operation like 'access\_alert for %'
          and created_at >= (date_trunc('day', now() at time zone ${ALERT_DAY_ZONE}) at time zone ${ALERT_DAY_ZONE})`
      await logActivity(ALERT_ACTOR, `access_alert for ${person} in ${target.name}`)
      if (Number(n) >= DAILY_ALERT_CAP) {
        if (Number(n) === DAILY_ALERT_CAP)
          console.warn(JSON.stringify({ event: 'waiting_for_access_alert_cap', cap: DAILY_ALERT_CAP, note: 'further alerts today are not emailed; see the Waiting for access page' }))
        return
      }
      const managers = await systemManagerEmails()
      const { roles, page } = accessApprovers(target.name)
      const others = addresses(await approvers(target.name, roles)).filter((to) => !managers.includes(to))
      if (!managers.length && !others.length) {
        await recordUndeliveredNotice('waiting-for-access alert')
        delivered = 'no recipients'
        return
      }
      const [p] = await sql`select full_name, display_name, email from person where row_id = ${person}`
      const body = [
        `Someone opened ${target.title} and has no access to it yet.`,
        '',
        `Name: ${shownName(nameIn(p)) || 'not given'}`,
        `Email domain: ${String(p.email ?? '').split('@')[1] || 'no address'}`,
        `App: ${target.title}`,
        '',
        `Give them a role from the Waiting for access page: ${pageLink()}`,
      ].join('\n')
      for (const to of managers)
        await sender({ to, subject: ALERT_SUBJECT, body, ref_table: 'Person', reference_name: person })
      // #1046: an app's approvers give access on the app's own page.
      const theirs = body.replace(`Give them a role from the Waiting for access page: ${pageLink()}`,
        page ? `See who is waiting, and give them access: ${linkOrigin()}${page}` : `Give them access in ${target.title}.`)
      for (const to of others)
        await sender({ to, subject: ALERT_SUBJECT, body: theirs, ref_table: 'Person', reference_name: person })
      delivered = managers.length + others.length
    })
  } catch (err) {
    console.warn(JSON.stringify({ event: 'waiting_for_access_alert_failed', person, app: target.name, error: errorMessage(err) }))
    return 0
  }
  return delivered
}

/** The SLA: every request still waiting a day after it was made goes into
 *  one reminder to each System Manager, once. Returns how many requests the
 *  reminder named, or 'no recipients' when no System Manager has an address. */
export async function remindAccessRequests(): Promise<number | 'no recipients'> {
  await settleAccessRequests()
  return withTransaction(async () => {
    const dueWhere = sql`declined_at is null and reminded_at is null and created_at < now() - make_interval(hours => ${REMINDER_AFTER_HOURS})`
    const managers = await systemManagerEmails()
    // With nobody to tell, nothing is marked reminded: a later run, once a
    // System Manager has an address, still names these requests.
    if (!managers.length) {
      const [waiting] = await sql`select 1 from access_request where ${dueWhere} limit 1`
      if (!waiting) return 0
      await recordUndeliveredNotice('waiting-for-access reminder')
      return 'no recipients'
    }
    const due = await sql`update access_request set reminded_at = now() where ${dueWhere} returning person, app, created_at`
    if (!due.length) return 0
    const names = await sql`select row_id, full_name, display_name, email from person where row_id in ${sql(due.map((r) => String(r.person)))}`
    const who = new Map(names.map((p) => [String(p.row_id), shownName(nameIn(p)) || 'not given']))
    const lines = [...due]
      .sort((a, b) => +new Date(a.created_at as string) - +new Date(b.created_at as string))
      .map((r) => `- ${who.get(String(r.person))}, ${r.app as string}`)
    const body = [
      `${due.length === 1 ? 'This request has' : `These ${due.length} requests have`} waited more than a day for access:`,
      '',
      ...lines,
      '',
      `Give them a role from the Waiting for access page: ${pageLink()}`,
    ].join('\n')
    for (const to of managers) await sender({ to, subject: REMINDER_SUBJECT, body })
    return due.length
  })
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!)

/** #1173: what a person whose request was declined is told; never the reason. */
export const DECLINED_LINE = 'An admin declined your request. Ask your manager if you need it.'

/** What an installed app's address shows a person who has just asked for it
 *  by opening it. */
export function noAccessYetPage(title: string, declined = false): string {
  const app = escapeHtml(title)
  if (declined)
    return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>No access to ${app}</title></head>
      <body style="font:16px system-ui;background:#f4f5f6;color:#1c2126;margin:0;padding:8vw"><main data-testid="access-declined" style="max-width:36rem;margin:auto;background:white;border:1px solid #ebeef0;border-radius:8px;padding:2rem">
      <h1>You don't have access to ${app}</h1><p>${DECLINED_LINE}</p>
      <p><a href="/featherbase/login">Sign in as someone else</a></p></main></body></html>`
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>No access to ${app} yet</title></head>
      <body style="font:16px system-ui;background:#f4f5f6;color:#1c2126;margin:0;padding:8vw"><main data-testid="no-access-yet" style="max-width:36rem;margin:auto;background:white;border:1px solid #ebeef0;border-radius:8px;padding:2rem">
      <h1>You don't have access to ${app} yet</h1><p>An admin has been told. Once they give you access, open this page again.</p>
      <p><a href="/featherbase/login">Sign in as someone else</a></p></main></body></html>`
}
