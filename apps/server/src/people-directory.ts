// The people directory: how a person is found and named (person-rename, #1771). A person's id is opaque (`psn_…`), so
// wherever a human reads it the name is shown instead, and a person is found by what is shown.
//
// Everyone signed in finds and names anyone here, with no right to read the Person Table, so what it answers is fixed:
// the name, the email and, only for people who share a name, the job and store. Whoever may be told who a person is reads
// their full line instead (#1810; person-labels.ts `describable` decides). It takes text or ids and nothing else.
// No caller can ask it for another column, filter or order, and it matches and sorts only by what it shows. Reading
// Person itself is the generic read path's, as the viewer; nothing here widens that. Whoever may read a person's
// username or employee code there finds them by it here too (`knownBy`).
import { sql } from './db'
import { AppError } from './errors'
import { scopedWhere } from './query'
import { getMeta } from './meta'
import { assertPermission, getRolesMany } from './permissions'
import { serviceAccountName } from './actor-names'
import { readsRestricted } from './person-identifiers'
import { needsEmail, personLine, personMetaText, type NamedPerson, type PersonLabel } from 'shared'
import { knownOnRecords } from './person-codes'
import { DESCRIBE_WAIT_MS, describable, personLabels, within } from './person-labels'
import { describePeople } from './person-standing'

const MAX_NAMES = 500
const UNNAMED = 'Unnamed person'

/** A person's display name: full name, else @username — never an address
 *  (an address is personal data the name surfaces travel to), else
 *  "Unnamed person". */
export function displayName(r: Record<string, unknown>): string {
  return String(r.full_name ?? '').trim() || (r.username ? `@${String(r.username)}` : UNNAMED)
}

/** #912: the caller's own name, which their session already shows them
 *  (whoami), so no Person read permission is involved. */
export async function ownDisplayName(user: string): Promise<string> {
  const [person] = await sql`select * from person where row_id = ${user}`
  const [account] = await sql`select label, display_name from service_account where row_id = ${user}`
  return person ? displayName(person) : account ? serviceAccountName(account) : UNNAMED
}

/** Which people the directory answers this viewer about. A person who is signed in: everyone. An automation, or a step
 *  of the system: those whose name and email it may read in Person. Someone who isn't signed in: null, nobody. Wrapped, for a query that is awaited is a query that is run. */
async function peopleFor(viewer: string) {
  if (viewer === 'Guest') return null
  const [person] = await sql`select 1 from person where row_id = ${viewer} and enabled`
  if (person) return { only: sql`true` }
  const scoped = await readableTable('Person', viewer, [])
  return scoped && ['full_name', 'email'].every((column) => scoped.cols.has(column) && !scoped.creatorColumns.has(column))
    ? { only: sql`row_id in (select row_id from ${sql(scoped.table)} where ${scoped.where as ReturnType<typeof sql>})` } : null
}

/** The people offered: working accounts, never a built-in, merged-away or retired one. A service account is no person. */
export const offered = () => sql`enabled and not coalesce(built_in, false) and replaced_by is null and retired_at is null`
/** A name as two people share it: whatever the letter case and spacing. */
export const nameKey = () => sql`lower(regexp_replace(trim(full_name), '\\s+', ' ', 'g'))`

/** A Table read as `viewer`; null when they may not read it at all. */
async function readableTable(table: string, viewer: string, filters: Parameters<typeof scopedWhere>[2]) {
  try {
    return await scopedWhere(table, viewer, filters)
  } catch (error) {
    if (error instanceof AppError && error.type === 'PermissionError') return null
    throw error
  }
}

/** The full names of these people, whoever they are now: someone switched off or merged away keeps their name on old
 *  records. A person without one maps to "". Nobody is asked whether they may know: `principalNames` does that. */
export async function fullNames(ids: string[]): Promise<Map<string, string>> {
  const rows = ids.length ? await sql`select row_id, full_name from person where row_id = any(${ids})` : []
  return new Map(rows.map((r) => [String(r.row_id), String(r.full_name ?? '').trim()]))
}

/** Of these people, those whose record the viewer may open, with their username where the viewer may read it. */
export async function openablePeople(ids: string[], viewer: string): Promise<Map<string, string | null>> {
  const scoped = ids.length ? await readableTable('Person', viewer, [['row_id', 'in', ids]]) : null
  if (!scoped) return new Map()
  const username = scoped.cols.has('username') ? scoped.readExpression('username') : sql`null::text`
  const rows = await sql`select row_id, ${username} as username from ${sql(scoped.table)} where ${scoped.where as ReturnType<typeof sql>}`
  return new Map(rows.map((r) => [String(r.row_id), (r.username as string | null) || null]))
}

/** Display names for principal ids, for anyone signed in. An id that names nobody maps to null, and the caller shows a
 *  neutral placeholder, never the opaque id. A person without a name reads as "Unnamed person", or as their @username
 *  to a viewer who may read that. A service account is shown by its name. */
export async function principalNames(ids: unknown, viewer: string): Promise<Record<string, string | null>> {
  if (!Array.isArray(ids) || ids.some((i) => typeof i !== 'string'))
    throw new AppError('ValidationError', 'Expected { ids: [...] }', { ids: 'a list of ids' })
  const wanted = [...new Set(ids as string[])].slice(0, MAX_NAMES)
  const out: Record<string, string | null> = Object.fromEntries(wanted.map((id) => [id, null]))
  if (!wanted.length) return out
  const theirs = await peopleFor(viewer)
  if (theirs) {
    const named = await sql`select row_id from person where row_id = any(${wanted}) and ${theirs.only}`
    const names = await fullNames(named.map((r) => String(r.row_id)))
    const handles = await openablePeople([...names].flatMap(([id, name]) => (name ? [] : [id])), viewer)
    for (const [id, full_name] of names) out[id] = displayName({ full_name, username: handles.get(id) })
  }
  // #1224: the name an admin gave an account shows to those who may read
  // Service Account; anyone else gets "Automation (<label>)", no more than the
  // label this lookup has always returned.
  // Read as the viewer, rows and columns alike (Codex adversarial round 2):
  // only a display name they could read through the Table counts.
  const accounts = await sql`select row_id, label from service_account where row_id in ${sql(wanted)}`
  const given = new Map<string, unknown>()
  const scoped = accounts.length ? await readableTable('Service Account', viewer, [['row_id', 'in', accounts.map((a) => String(a.row_id))]]) : null
  if (scoped?.cols.has('display_name'))
    for (const r of await sql`select row_id, ${scoped.readExpression('display_name')} as display_name
      from ${sql(scoped.table)} where ${scoped.where as ReturnType<typeof sql>}`)
      given.set(String(r.row_id), r.display_name)
  for (const r of accounts)
    out[String(r.row_id)] = serviceAccountName({ label: r.label, display_name: given.get(String(r.row_id)) })
  return out
}

/** #1810: each of these people as a page that shows one person needs them: name, who they are where the viewer may be told,
 *  and whether their record opens. Asked once for a whole page; an id that names nobody is left out. */
export async function namedPeople(ids: unknown, viewer: string): Promise<Record<string, NamedPerson>> {
  const names = await principalNames(ids, viewer)
  const named = Object.entries(names).filter((entry): entry is [string, string] => entry[1] !== null)
  const wanted = named.map(([id]) => id)
  const twins = await sharingAName(wanted, viewer)
  const [labels, openable] = await Promise.all([personLabels([...wanted, ...twins.keys()], viewer), openablePeople(wanted, viewer)])
  // As in a list to choose from (personLines): the email only where two people would read the same.
  const alike = new Set([...needsEmail([...twins].map(([id, p]) => ({ id, ...p, person: labels.get(id) })))].flatMap((p) => (p.email ? [p.id] : [])))
  return Object.fromEntries(named.map(([id, name]) => {
    const label = alike.has(id) ? { ...labels.get(id), email: twins.get(id)!.email! } : labels.get(id)
    return [id, { id, name, ...(label ? { label } : {}), ...(alike.has(id) ? { alike: true as const } : {}), can_open: openable.has(id) }]
  }))
}

/** Of the people offered, those who share a name with one of these, these included, each with their email: what looking
 *  for that name answers anyone signed in. */
async function sharingAName(ids: string[], viewer: string): Promise<Map<string, { title: string; email: string | null }>> {
  const theirs = ids.length ? await peopleFor(viewer) : null
  if (!theirs) return new Map()
  const rows = await sql`select row_id, full_name, email, count(*) over (partition by ${nameKey()}) as sharing from person
    where ${offered()} and ${theirs.only} and trim(full_name) <> ''
      and ${nameKey()} in (select ${nameKey()} from person where row_id = any(${ids}))`
  return new Map(rows.filter((r) => Number(r.sharing) > 1).map((r) => [String(r.row_id), { title: displayName(r), email: (r.email as string | null) || null }]))
}

/** #963: which of these ids are people the viewer would be offered. */
export async function enabledPeople(ids: string[], viewer: string): Promise<string[]> {
  const wanted = [...new Set(ids)].slice(0, MAX_NAMES)
  const theirs = wanted.length ? await peopleFor(viewer) : null
  if (!theirs) return []
  const rows = await sql`select row_id from person where row_id = any(${wanted}) and ${offered()} and ${theirs.only} order by row_id`
  return rows.map((row) => String(row.row_id))
}

/** The person offered whose email address this is, in any letter case. */
export async function personByEmail(address: string, viewer: string): Promise<string | null> {
  const theirs = await peopleFor(viewer)
  if (!theirs) return null
  const [row] = await sql`select row_id from person where ${offered()} and ${theirs.only} and lower(trim(email)) = lower(${address.trim()}) order by row_id limit 1`
  return row ? String(row.row_id) : null
}

/** The people known by these words, with what matched, as it is shown: a current employee code, or a code on a record of
 *  theirs the viewer may read (person-codes.ts), of those whose line the viewer may be told; else their @username, where
 *  the viewer may read that column in Person. */
export async function knownBy(like: string, viewer: string): Promise<Map<string, string>> {
  const scoped = await readableTable('Person', viewer, [])
  if (!scoped) return new Map()
  const handles = scoped.cols.has('username') ? await sql`select row_id, username from (select row_id, ${scoped.readExpression('username')} as username
    from ${sql(scoped.table)} where ${scoped.where as ReturnType<typeof sql>}) p where '@' || username ilike ${like}` : []
  // Asked about nobody in particular: a right to the restricted values of one's own people only doesn't count.
  const plain = ['Normal', ...(await readsRestricted(viewer, '') ? ['Restricted'] : [])]
  const own = await sql`select i.person_id, min(i.value collate "C") as code from person_identifier i join identifier_system s on s.row_id = i.system and s.kind = 'employee-record'
    where upper_inf(i.valid) and s.sensitivity = any(${plain}) and i.value ilike ${like} group by 1`
  const codes = new Map([...await knownOnRecords(like, viewer), ...own.map((r) => [String(r.person_id), String(r.code)] as const)])
  const told = await describable([...codes.keys()], viewer)
  return new Map([...handles.map((r) => [String(r.row_id), `@${String(r.username)}`] as const), ...[...codes].filter(([id]) => told.has(id))])
}

/** Someone a search found, before anything is said of who they are. */
export interface FoundPerson {
  row_id: string
  name: string
  email: string | null
  /** How many of the people offered have this name. */
  sharing: number
  /** Their email address is all that has these words, so it is shown. */
  by_email?: boolean
  /** The employee code or @username that found them, where their name and email did not: only what the viewer may read. */
  known?: string
}

/** The most people one search answers. */
const MOST_FOUND = 50

/** Finds people by part of their name or email address, for anyone signed in, and by username or employee code for whoever
 *  may read those. Who is found by name or email is the same for everyone. The list is by name and then by email, in an order that doesn't hang on the database's language settings (hence "C"). */
export async function findPeople(q: string, viewer: string, limit = 10): Promise<FoundPerson[]> {
  const theirs = await peopleFor(viewer)
  if (!theirs) return []
  const all = q.trim() === ''
  const like = `%${q.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const known = all ? new Map<string, string>() : await knownBy(like, viewer)
  const rows = await sql`
    select row_id, trim(full_name) as name, email, ${nameKey()} as key,
      coalesce(full_name ilike ${like}, false) as named, coalesce(email ilike ${like}, false) as addressed from person
    where ${offered()} and ${theirs.only}
      and (${all}::boolean or full_name ilike ${like} or email ilike ${like} or row_id = any(${[...known.keys()]}))
    order by coalesce(nullif(${nameKey()}, ''), lower(email)) collate "C", lower(email) collate "C", row_id collate "C"
    limit ${Math.min(Math.max(Math.trunc(limit) || 10, 1), MOST_FOUND)}`
  const keys = [...new Set(rows.map((r) => r.key).filter(Boolean))]
  const shared = new Map((keys.length ? await sql`select ${nameKey()} as key, count(*)::int as people from person
    where ${offered()} and ${theirs.only} and ${nameKey()} = any(${keys}) group by 1` : []).map((r) => [String(r.key), Number(r.people)]))
  return rows.map((r) => ({ row_id: String(r.row_id), name: String(r.name ?? ''), email: (r.email as string | null) || null, sharing: shared.get(String(r.key)) ?? 1,
    ...(!all && !r.named && r.addressed ? { by_email: true } : {}),
    ...(!r.named && !r.addressed && known.has(String(r.row_id)) ? { known: known.get(String(r.row_id))! } : {}) }))
}

/** Each person found in one line, as every list of people to choose from shows them (#1810). Whoever may be told who they
 *  are reads their full line. Anyone else reads the name and email and, only for people who share a name, the job and
 *  store, where an app says what those are (#1267). */
export async function personLines(found: FoundPerson[], viewer: string, { wait = DESCRIBE_WAIT_MS, labels: given }: { wait?: number; labels?: Map<string, PersonLabel> } = {}): Promise<{ row_id: string; label: string }[]> {
  const labels = given ?? await personLabels(found.map((p) => p.row_id), viewer, wait)
  const alike = found.filter((p) => p.sharing > 1 && !labels.has(p.row_id)).map((p) => p.row_id)
  // An app that is off, late or failing says nothing: the email still tells them apart.
  const described = alike.length ? await within(wait, describePeople(alike)) : null
  const told = found.map((p) => ({ ...p, title: p.name, person: labels.has(p.row_id) ? { ...labels.get(p.row_id), ...(p.email ? { email: p.email } : {}) } : undefined }))
  const same = needsEmail(told.filter((p) => p.person))
  return told.map((p) => {
    if (p.person) return { row_id: p.row_id, label: personLine(p.name, p.person, { withEmail: p.by_email || same.has(p), also: p.known }) }
    const standing = described?.get(p.row_id)
    const job = standing?.status === 'current' ? standing.jobs[0] : undefined
    const apart = job && { role: job.business_role?.name ?? job.job, ...(job.site ? { place: job.site.name } : {}) }
    return { row_id: p.row_id, label: [personLine(p.name, p.email ? { email: p.email } : undefined), personMetaText(apart), p.known].filter(Boolean).join(' · ') }
  })
}

/** The person picker's answer: a short list, however many are asked for. */
export async function pickPeople(q: string, viewer: string, limit = 10): Promise<{ row_id: string; label: string }[]> {
  return personLines(await findPeople(q, viewer, Math.min(limit || 10, 20)), viewer)
}

/** A protected workspace exposes only its admitted people's display names.
 * This never grants access to Person records or their contact information. */
export async function tableMembers(table: string, viewer: string) {
  const meta = await getMeta(table)
  if (!meta.access_policy) throw new AppError('PermissionError', 'This Table has no member directory')
  await assertPermission(viewer, table, 'read')
  const people = await sql`select row_id, full_name, username from person where enabled and replaced_by is null`
  // #1298: everyone's roles in one query, exactly as getRoles gives each one.
  const held = await getRolesMany(people.map((person) => String(person.row_id)))
  const policy = meta.access_policy
  const members = people
    .filter((person) => policy.roles.some((role) => held.get(String(person.row_id))?.includes(role)))
    .map((person) => ({ row_id: String(person.row_id), full_name: displayName(person) }))
  return members.sort((a, b) => a.full_name.localeCompare(b.full_name) || a.row_id.localeCompare(b.row_id))
}
