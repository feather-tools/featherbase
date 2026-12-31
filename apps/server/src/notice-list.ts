// #1669: a person's notices as they are shown (notices.ts says how they are kept). The server decides it all here, for the
// one who asks: the words, the record's name today, and whether what it is about opens for them.
import { FEATHERBASE_ADMIN_DESTINATION, NOTICES_AT_ONCE, NOTICES_MOST, adminPageNeedsManage, adminPathTitle, appHref, sidebarAddressUnder, type Notice, type Notices } from 'shared'
import { actorNames } from './actor-names'
import { orWhenAppUnavailable, withInstalledAppVersions } from './app-lifecycle'
import { sql } from './db'
import { AppError } from './errors'
import { getMeta } from './meta'
import { canUseAdmin } from './landing'
import { APP_SAYS, ASKS, WORDS, type NoticeKind } from './notices'
import { openablePeople } from './people-directory'
import { isPrivileged } from './permissions'
import { personLabels } from './person-labels'
import { recordKey, type RecordRef } from './record-titles'
import { rowTitlesWithin } from './row-titles'
import { appCatalog, packageTitle, sidebarLabel } from './runtime-packages'
import { viewingAs } from './view-as-context'

/** How long a connected database is waited for. */
const OUTSIDE_WAIT_MS = 1500
type Row = Record<string, unknown>

/** A person's notices, newest first. Only ever their own: `user` is who the request runs as. */
export async function noticesOf(user: string, asked?: string): Promise<Notices> {
  const limit = Math.min(NOTICES_MOST, Math.max(1, Math.trunc(Number(asked)) || NOTICES_AT_ONCE))
  const [rows, unread] = await Promise.all([
    sql`select row_id, created_at, created_by, kind, subject, body, ref_table, ref_name, app, page, from_id, acted_by, read from notification_log
      where for_user = ${user} order by created_at desc, row_id desc limit ${limit + 1}`,
    unreadNotices(user),
  ])
  // The bell is the platform's, on every app's page: a page loaded before an upgrade names the records too.
  return { notices: await withInstalledAppVersions(() => shape(rows.slice(0, limit), user)), unread, earlier: rows.length > limit, may_mark: !viewingAs() }
}

export async function unreadNotices(user: string): Promise<number> {
  const [row] = await sql`select count(*)::int as n from notification_log where for_user = ${user} and not read`
  return Number(row!.n)
}

/** A Table that is gone is closed to everyone; any other refusal is its caller's. */
const notThere = (error: unknown) => { if (error instanceof AppError && error.type === 'NotFoundError') return false; throw error }
const recordOf = (row: Row): RecordRef | null => row.ref_table && row.ref_name ? { table: String(row.ref_table), row_id: String(row.ref_name) } : null

async function shape(rows: readonly Row[], user: string): Promise<Notice[]> {
  const records = [...new Map(rows.flatMap((row) => recordOf(row) ?? []).map((record) => [recordKey(record), record])).values()]
  const people = [...new Set(rows.flatMap((row) => [row.from_id, row.acted_by].filter(Boolean).map(String)))]
  const [found, names, labels, openable, pageOf] = await Promise.all([
    rowTitlesWithin(user, records, {}, OUTSIDE_WAIT_MS),
    actorNames(people), personLabels(people, user), openablePeople(people, user), pages(rows, user),
  ])
  // Only what this person may open has a title.
  const titles = new Map(found.titles.map((row) => [recordKey(row), row.title]))
  const unknown = new Set(found.late)
  for (const table of new Set(records.filter((record) => !titles.has(recordKey(record))).map((record) => record.table)))
    if (!unknown.has(table) && await orWhenAppUnavailable(() => getMeta(table).then(() => false, notThere), () => true)) unknown.add(table)
  const person = (id: string) => ({ id, name: names.get(id) ?? 'Unknown person', can_open: openable.has(id) })
  return rows.map((row) => {
    const record = recordOf(row)
    const title = record ? titles.get(recordKey(record)) : undefined
    const closed = record !== null && title === undefined && (unknown.has(record.table) ? 'unknown' : 'closed')
    const page = pageOf(row)
    const id = row.from_id ? String(row.from_id) : undefined
    return {
      id: String(row.row_id), at: new Date(row.created_at as string).toISOString(), read: row.read === true, asks: ASKS.includes(String(row.kind)),
      from: id ? { ...person(id), ...(labels.has(id) ? { label: labels.get(id) } : {}),
        ...(row.acted_by ? { tester: person(String(row.acted_by)) } : {}) } : { name: sender(row) },
      words: wordsOf(row, closed), more: closed ? (row.kind === APP_SAYS && closed === 'closed' ? 'You can no longer open the record it is about.' : null) : row.body ? String(row.body) : null,
      link: page ?? (record && title !== undefined ? { record: { ...record, title } } : null),
    }
  })
}

/** `unknown`: a connected database has not said in time whether they may open it, or its app is switched off, so nothing of
 *  it is told. */
type Closed = false | 'closed' | 'unknown'

/** The words, in two where what it is about stands between them. */
function wordsOf(row: Row, closed: Closed): Notice['words'] {
  const words = WORDS[row.kind as NoticeKind] as string | undefined
  if (!words) {
    // An app's own words stay. One from before #1669 may name its record in them.
    if (!closed) return [String(row.subject ?? '')]
    if (row.kind) return [String(row.subject)]
    return [closed === 'closed' ? 'About a record you can no longer open' : 'About a record that can’t be shown just now']
  }
  if (closed) {
    const bare = words.replace('{link}', 'a record')
    return [closed === 'unknown' ? bare : `${bare.replace(/\.$/, '')}. You can no longer open it.`]
  }
  // Removing an app takes its page away, so its name stands where the link was.
  const [before, after] = (row.page || row.ref_table ? words : words.replace('{link}', '{app}')).replace('{app}', appTitle(row)).split('{link}')
  return after === undefined ? [before!] : [before!, after]
}

/** The app a notice is about, by its title today. */
const appTitle = ({ app }: Row) => app === 'featherbase' ? 'Featherbase' : app ? packageTitle(String(app)) ?? String(app) : 'an app that was removed'

/** Who a notice without a person is from. */
function sender(row: Row): string {
  if (Object.hasOwn(WORDS, String(row.kind))) return 'Featherbase'
  if (row.app) return packageTitle(String(row.app)) ?? String(row.app)
  return row.kind === APP_SAYS ? 'An app that was removed' : 'Featherbase'
}

const path = (address: string) => address.replace(/[?#].*$/, '')
/** The page each notice names, as its reader finds it: called what the app's sidebar calls it, and a link only where it
 *  opens for them. */
async function pages(rows: readonly Row[], user: string): Promise<(row: Row) => Extract<Notice['link'], { page: unknown }> | null> {
  if (!rows.some((row) => row.page)) return () => null
  const [catalog, admin, manages] = await Promise.all([appCatalog(user), canUseAdmin(user), isPrivileged(user)])
  return (row) => {
    if (!row.page) return null
    const href = sidebarAddressUnder(row.app ? appHref(String(row.app)) : '/', String(row.page))
    const adminPage = /^\/featherbase\/admin(?:\/([^/?#]+))?/.exec(href)
    if (adminPage) {
      const opens = admin && (manages || !adminPageNeedsManage(adminPage[1] ?? ''))
      return { page: { label: adminPathTitle(href) ?? FEATHERBASE_ADMIN_DESTINATION.label, href: opens ? href : null } }
    }
    const app = path(href).split('/')[1]!
    if (app === 'featherbase') return { page: { label: 'Featherbase', href } }
    const entry = catalog.find((found) => found.name === app)
    return { page: { label: (row.kind === 'Access Given' ? undefined : sidebarLabel(app, href)) ?? packageTitle(app) ?? 'a page that is gone', href: entry ? href : null } }
  }
}
