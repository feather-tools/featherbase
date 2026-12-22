// #488 (design D3): where a person lands after any sign-in — password,
// delegated, sign-up or Google. It replaced a single role check that sent
// report viewers to the report. A person lands where they can do something:
//
//   1. on an app's address, a person who can open that app stays;
//   2. else, a person who can use Admin is handed to the Admin address;
//   3. on the Admin address, a person who cannot use Admin but can open an app
//      that has an address is handed to that address;
//   4. else, the no-access page (on an app's address: the app's own refusal).
//
// "Handed" means the browser-bound round trip in oauth.ts: a one-minute
// ticket sends the browser to the target's /api/handoff/start, which sets its
// nonce cookie and sends it back to the source's /api/handoff/bind, which
// mints the code redeemed at the target's /featherbase/oauth-callback.
import { appHref } from 'shared'
import type { SessionUser } from './auth'
import { config } from './config'
import { ADMIN, adminAddress, matchAddress, type InstanceAddress } from './instance-addresses'
import { mintHandoffTicket } from './oauth'
import { sql } from './db'
import { asNameList, declaresOwnPages } from './installed-app-ledger'
import { getRoles, isPrivileged, tableAccessFor } from './permissions'
import { appCatalog, appEntryTable } from './runtime-packages'

/** What a sign-in answer carries besides the session: a path on this address
 *  to open (`landing`), or a URL on another address to go to (`handoff`).
 *  Neither means the Admin, which shows the no-access page to someone who
 *  cannot use it. */
interface Landing {
  landing?: string
  handoff?: string
}

/** Can this person use Admin at all: manage it, or reach some Table in it
 *  through a role of their own (tableAccessFor's `admin` is the rule).
 *  The same facts /api/whoami's capabilities draw the shell from. */
export async function canUseAdmin(person: string): Promise<boolean> {
  const roles = await getRoles(person)
  if (person === 'Administrator' || roles.includes('System Manager')) return true
  return (await tableAccessFor(person, roles)).admin
}

/** Can this person open the app an address opens: an installed app is open
 *  to whoever its catalog lists, and to no one while it is disabled or not
 *  loaded here. */
export async function canOpenApp(person: string, app: string): Promise<boolean> {
  return (await appCatalog(person)).some((entry) => entry.name === app)
}

function handTo(session: SignedInSession, here: InstanceAddress, target: InstanceAddress, next?: string): Landing {
  const ticket = mintHandoffTicket(session.token, here.host, target.host, next)
  return { handoff: `${target.address}/api/handoff/start?ticket=${encodeURIComponent(ticket)}` }
}

/** The session a sign-in just issued on this address. */
interface SignedInSession {
  token: string
  user: SessionUser
}

/** The landing for `session`, just signed in on `host`. `handOff: false` is
 *  for a session that was itself just handed over: it stays where it is,
 *  so two addresses can never pass a person back and forth. */
export async function landingAfterSignIn(session: SignedInSession, host: string, { handOff = true } = {}): Promise<Landing> {
  const list = config.instanceAddresses
  const here = matchAddress(list, host)
  const person = session.user.row_id

  // An app's address.
  if (here && here.opens !== ADMIN) {
    if (await canOpenApp(person, here.opens)) return { landing: appHref(here.opens) }
    if (handOff && list && (await canUseAdmin(person))) return handTo(session, here, adminAddress(list))
    return { landing: appHref(here.opens) }
  }

  // #659's landing, kept by ADR 0030 until modules replace it: someone whose own roles reach only a
  // package with pages of its own goes there, handed to its address where it has one. The Admin is
  // open to them too, when they choose it.
  const home = await packageHome(person)
  if (home) {
    const entry = here && list && handOff ? list.find((e) => e.opens === home) : undefined
    return entry ? handTo(session, here!, entry) : { landing: appHref(home) }
  }

  if (await canUseAdmin(person)) return {}

  // The Admin address: an app that has an address, in the list's order.
  if (here && list && handOff)
    for (const entry of list)
      if (entry.opens !== ADMIN && (await canOpenApp(person, entry.opens))) return handTo(session, here, entry)

  return {}
}

/** #659: the package a person belongs in, when every grant a role of their own holds is a package's:
 *  on one of its Tables or read-only copies, or a grant the package itself ships, for a package with
 *  pages of its own. A Table it hands to Featherbase's pages (`records`, #1340) is Featherbase's. One
 *  they can open through a role of their own, the first by title when they have several. A System
 *  Manager belongs in the Admin. An app open to everyone (All) is no one's in particular, so it never
 *  claims a person. Chosen from the catalog, so the platform names no app (ADR 0011). */
export async function packageHome(person: string): Promise<string | undefined> {
  if (await isPrivileged(person)) return undefined
  const { readableByOwnRole, ownReach } = await tableAccessFor(person, await getRoles(person))
  if (!ownReach.length) return undefined
  const rows = (await sql`select name, tables, runtime_package, manifest from installed_app`).filter(declaresOwnPages)
  const handed = new Set(rows.flatMap((row) => Object.keys((row.manifest as { records?: Record<string, unknown> } | null)?.records ?? {})))
  const withPages = new Set(rows.map((row) => String(row.name)))
  const packageTables = new Set(rows.flatMap((row) => asNameList(row.tables)))
  // Its Tables in the ledger, its copies (owned by it, never in the ledger), and grants it made itself.
  const packages = (grant: (typeof ownReach)[number]) => !handed.has(grant.table) && (packageTables.has(grant.table)
    || (grant.tableApp !== null && withPages.has(grant.tableApp)) || (grant.grantApp !== null && withPages.has(grant.grantApp)))
  if (!ownReach.every(packages)) return undefined
  const [first] = (await appCatalog(person))
    .filter((entry) => readableByOwnRole.includes(appEntryTable(entry.name) ?? ''))
    .sort((a, b) => a.title.localeCompare(b.title) || a.name.localeCompare(b.name))
  return first?.name
}

const ADMIN_ROOT = '/featherbase/admin'

/** #489: "Open Admin" in the shared top bar. On an app's address, the same
 *  hand-off a sign-in uses, to the Admin address: bound to `session`, the
 *  credential this request was made with, so only the browser holding it as
 *  its sid cookie on this address can complete it. Where this host is itself
 *  the Admin (the Admin address, an unlisted host, or no list at all), the
 *  Admin's own path. Null for a person who cannot use Admin. */
export async function openAdminFor(session: SignedInSession, host: string, next?: unknown): Promise<Landing | null> {
  if (!(await canUseAdmin(session.user.row_id))) return null
  const list = config.instanceAddresses
  const here = matchAddress(list, host)
  const at = adminPath(next)
  if (list && here && here.opens !== ADMIN) return handTo(session, here, adminAddress(list), at)
  return { landing: at ?? ADMIN_ROOT }
}

/** #1385: a page of Featherbase's own to open once in the Admin (from the command bar on an app's address):
 *  a plain path under /featherbase/, never another origin, a protocol-relative or backslash path, or one
 *  with control characters. Anything else is dropped, and the Admin's home opens. */
export function adminPath(next: unknown): string | undefined {
  if (typeof next !== 'string' || next.length > 2000 || !next.startsWith('/featherbase/')) return undefined
  if (next.includes('\\') || next.includes('//') || /[\u0000-\u001f\u007f]/.test(next)) return undefined
  return next
}
