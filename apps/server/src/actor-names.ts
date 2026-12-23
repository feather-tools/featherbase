// #1224: who did something, by name — the one place an actor id becomes words.
// An actor is whoever is recorded as doing a thing the viewer is already
// allowed to see: who gave a role, set a limit, shared a row, wrote a version
// or comment. Who did it is not secret from the people who see it done, so a
// person's DISPLAY NAME is returned without the viewer's Person read
// permission. Nothing else about them is: never an address, never another
// column. #1771: anyone signed in may ask for a person's name anyway
// (people-directory.ts), so what is still judged here is an automation's given
// name, and the @username of a person who has no name: callers pass only ids
// taken from rows the viewer may already read.
import { SYSTEM_ACTOR_LABELS } from 'shared'
import { sql } from './db'
import { AppError } from './errors'
import { scopedWhere } from './query'
import { canRetire, tableRelation } from './table-engine'
import { getMeta } from './meta'
import { isBound } from './sources/dispatch'
import { displayName, fullNames, openablePeople, principalNames } from './people-directory'
import { ROSTER_LINK_ACTOR } from './roster-link-actor'
import { DECLARATION_ACTOR_PREFIX, INSTANCE_SETTINGS_ACTOR } from './managed-settings'

/** System steps, as a reader says them. Not people, not service accounts. */
export const ACTOR_LABELS: Readonly<Record<string, string>> = {
  ...SYSTEM_ACTOR_LABELS,
  [ROSTER_LINK_ACTOR]: 'Staff roster sync',
  // #1264 verifier: the instance's own settings file, applied at start-up.
  [INSTANCE_SETTINGS_ACTOR]: 'Instance settings',
  Administrator: 'Administrator',
}

export { serviceAccountName } from './service-account-name'
import { serviceAccountName } from './service-account-name'

/** Names for actor ids: people (full name), service accounts, system
 *  steps. A person without a name reads as their @username, which is for
 *  whoever sees what they DID; for people a record only names, see `namesFor`. An id that names nobody is absent from the map; the caller decides
 *  what to show (never the opaque id). */
export async function actorNames(ids: Iterable<unknown>, viewer?: string): Promise<Map<string, string>> {
  const wanted = [...new Set([...ids].filter((id): id is string => typeof id === 'string' && id !== ''))]
  const out = new Map<string, string>()
  if (!wanted.length) return out
  for (const id of wanted) if (ACTOR_LABELS[id]) out.set(id, ACTOR_LABELS[id])
  // #1505: an app writing the rows it declares reads as that app.
  for (const id of wanted) if (id.startsWith(DECLARATION_ACTOR_PREFIX)) {
    const app = id.slice(DECLARATION_ACTOR_PREFIX.length)
    out.set(id, `${(await import('./runtime-packages')).packageTitle(app) ?? app} app`)
  }
  const rows = await sql`
    select row_id, full_name, username, null::text as label, null::text as display_name, 'person' as kind
    from person where row_id = any(${wanted})
    union all
    select row_id, null, null, label, display_name, 'service_account' from service_account where row_id = any(${wanted})`
  const nameless = rows.filter((r) => r.kind === 'person' && r.username && !String(r.full_name ?? '').trim()).map((r) => String(r.row_id))
  const handles = viewer && nameless.length ? await openablePeople(nameless, viewer) : undefined
  for (const r of rows) {
    // Administrator reads as that until it is given a name, not as someone unnamed.
    if (r.kind === 'person' && !String(r.full_name ?? '').trim() && !r.username && out.has(String(r.row_id))) continue
    out.set(String(r.row_id), r.kind === 'person' ? displayName({ full_name: r.full_name, username: viewer ? handles?.get(String(r.row_id)) : r.username }) : serviceAccountName(r))
  }
  return out
}

/** Names on a record: of those who did something to it (`actors`), and of the people it only names (`chosen`: assigned,
 *  shared with, asked, put in a column). Anyone can be chosen by anyone (#1771), so a chosen person without a name
 *  reads as "Unnamed person" unless the viewer may read their username. */
export async function namesFor(viewer: string, actors: Iterable<unknown>, chosen: Iterable<unknown>): Promise<Map<string, string>> {
  return new Map([...await actorNames(chosen, viewer), ...await actorNames(actors)])
}

/** #1224 (Codex adversarial round 1): an app names people (#1771), and of the
 *  automations only those that ACTED on its own data — who created or last
 *  changed one of its Tables' rows, or made, changed or decided one of its
 *  change proposals. Any other id maps to null. System steps are names, not
 *  people, and always read as their phrase. */
export async function appActorNames(app: string, ids: unknown): Promise<Record<string, string | null>> {
  const wanted = Array.isArray(ids)
    ? [...new Set(ids.filter((id): id is string => typeof id === 'string' && id !== ''))].slice(0, 500) : []
  const out: Record<string, string | null> = Object.fromEntries(wanted.map((id) => [id, null]))
  if (!wanted.length) return out
  const people = await fullNames(wanted)
  const acted = new Set(wanted.filter((id) => people.get(id) || ACTOR_LABELS[id] || id.startsWith(DECLARATION_ACTOR_PREFIX)))
  const asked = wanted.filter((id) => !acted.has(id))
  const tables = !asked.length ? [] : await sql`
    select physical_schema, physical_relation from table_def
    where owner_app = ${app} and physical_schema is not null and physical_relation is not null`
  // Its change proposals, then each of its own Tables: who made, changed or decided them.
  const sources = !asked.length ? [] : [
    sql`select unnest(array[created_by, updated_by, maker, decided_by]) as id from change_proposal where app = ${app}
        and (created_by = any(${asked}) or updated_by = any(${asked}) or maker = any(${asked}) or decided_by = any(${asked}))`,
    ...tables.map((t) => {
      const relation = sql`${sql(String(t.physical_schema))}.${sql(String(t.physical_relation))}`
      return sql`select created_by as id from ${relation} where created_by = any(${asked})
        union select updated_by from ${relation} where updated_by = any(${asked})`
    }),
  ]
  // One after the other: inside a request they share its transaction.
  for (const query of sources) for (const r of await query) acted.add(String(r.id))
  const named = await actorNames(wanted.filter((id) => acted.has(id)))
  for (const id of wanted) if (acted.has(id)) out[id] = named.get(id) ?? null
  return out
}

/** #1224: names for the people who acted on rows of `table` that the viewer
 *  may read — who made, last changed or retired one of those rows, or
 *  archived the Table — even when the viewer may not read Person ("you can
 *  see who did what you can see"). A person's name needs none of this (#1771).
 *  For anyone else, and a person who has no name, the rows are read AS THE
 *  VIEWER (row rules, Data Scope, mandatory privacy); an id that did nothing
 *  there reads as the plain lookup says it. */
export async function actorNamesOn(viewer: string, table: unknown, ids: unknown): Promise<Record<string, string | null>> {
  if (typeof table !== 'string' || !table || !Array.isArray(ids) || ids.some((id) => typeof id !== 'string'))
    throw new AppError('ValidationError', 'Expected { table, ids: [...] }', { table: 'a Table name', ids: 'a list of ids' })
  const asked = [...new Set(ids as string[])].filter(Boolean).slice(0, 500)
  const out = await principalNames(asked, viewer)
  const people = await fullNames(asked)
  const wanted = asked.filter((id) => !people.get(id))
  if (!wanted.length) return out
  // A Table the viewer may not read here, or one that cannot be read this way
  // (source-bound, a settings Table), names nobody.
  const scoped = await scopedWhere(table, viewer, []).catch((error: unknown) => (error instanceof AppError ? null : Promise.reject(error)))
  const acted = new Set(wanted.filter((id) => ACTOR_LABELS[id]))
  // A sub-table's rows are only as visible as their parent's, and the scoped
  // read does not yet apply the parent's Data Scope to them (Codex round 11):
  // they name nobody here (#1244).
  if (scoped && scoped.meta.kind !== 'sub_table') {
    const relation = sql(scoped.table)
    const columns = ['created_by', 'updated_by', ...(canRetire(scoped.meta) ? ['retired_by'] : [])]
    for (const column of columns)
      for (const r of await sql`select distinct ${sql(column)} as id from ${relation}
        where ${scoped.where as ReturnType<typeof sql>} and ${sql(column)} = any(${wanted})`)
        acted.add(String(r.id))
    // A View is read through its base but archived on its own (Codex round 17):
    // the requested name and its base both count.
    for (const r of await sql`select archived_by from table_def where name in ${sql([...new Set([table, scoped.meta.name])])} and archived_by = any(${wanted})`)
      acted.add(String(r.archived_by))
  }
  // Rows shared directly with the viewer are readable without the Table's
  // grant: each is opened as the viewer (getDoc: mandatory access, parent and
  // Data Scope checks), and who made, changed or retired it counts (Codex).
  // Only shared rows whose actor columns hold an id still unnamed are
  // candidates, so no share is skipped by a cap (Codex round 14).
  const pending = () => wanted.filter((id) => !acted.has(id))
  const meta = await getMeta(table).catch(() => null)
  // Only a stored Table has rows of its own to share (Codex round 15: a View or
  // Settings Table has no relation; a sub-table's rows are its parent's).
  const stored = meta && meta.kind === 'table' && !isBound(meta)
  const relation = stored ? await tableRelation(table).catch(() => null) : null
  if (relation && pending().length) {
    const stamps = ['created_by', 'updated_by', ...(canRetire(meta!) ? ['retired_by'] : [])]
    const rows = await sql`select distinct s.share_name from share_in_force s
      join ${sql(relation)} r on r.${sql(meta!.row_key)} = s.share_name
      where s.share_table = ${table} and (s.person = ${viewer} or s.service_account = ${viewer})
        and (${stamps.map((c, i) => sql`${i ? sql`or ` : sql``}r.${sql(c)} = any(${pending()})`)})`
    const { getDoc } = await import('./document')
    for (const row of rows) {
      if (!pending().length) break
      const doc = await getDoc(table, String(row.share_name), viewer).catch(() => null)
      for (const column of stamps)
        if (doc && wanted.includes(String(doc[column]))) acted.add(String(doc[column]))
    }
  }
  const named = await actorNames([...acted])
  for (const id of acted) out[id] = named.get(id) ?? out[id] ?? null
  return out
}
