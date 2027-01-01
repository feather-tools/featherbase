// #1810: which code is a person's, for this viewer. One rule, used by the Person Label, the Person page and the
// searches, so a person shows one code everywhere and is found by either.
//
// A person's codes come from two places. The identifier systems keep some, each with its own sensitivity. The app that
// describes people (Dash, from its Employee rows) says one, asked as the app's own actor: it is the one shown, because
// it is the one people use, to everyone signed in (the owner, 24-Dec-2026). An automation sees it only where it could
// read that very code without us:
//   - it is among the identifiers of the person that it sees in plain, or
//   - it is on a record of the person that it may read: the key or a searched column of a row in a Table whose
//     `person_column` names them (their Employee row), or
//   - it may read everything.
// And never where an identifier system withholds that same code from this viewer, with or without its prefix.
// Otherwise the person's own current code that the viewer may see stands.
import { sameCode } from 'shared'
import { sql } from './db'
import { displayValue, SENSITIVITY, type Sensitivity } from './identifiers'
import { getMeta } from './meta'
import { isPrivileged } from './permissions'
import { readsRestricted } from './person-identifiers'
import { hideRetired, scopedWhere } from './query'
import { keepsRows } from './kept-rows'
import { machineKeys, searchedColumns } from './record-titles'

/** Whether this viewer is a person who signs in, which is who may be told who anyone is: no automation, no step of the
 *  system, and not someone who isn't signed in or is switched off. */
export async function isSignedInPerson(viewer: string): Promise<boolean> {
  // Guest has a Person row of its own, and is nobody signed in.
  return viewer !== 'Guest' && (await sql`select 1 from person where row_id = ${viewer} and enabled`).length > 0
}

/** A person's codes in the identifier systems, as one viewer may see them. */
export interface OwnCodes {
  /** In plain, the latest-joined first. */
  current: string[]
  ended: string[]
  /** Kept from this viewer: restricted without the right to read them, or hidden from everyone. */
  withheld: string[]
}

/** Of these people, those whose restricted identifiers the viewer may read, worked out once and not per person. */
async function restrictedReadable(ids: string[], viewer: string): Promise<Set<string>> {
  // Asked about nobody in particular: may they read everyone's?
  if (await readsRestricted(viewer, '')) return new Set(ids)
  const own = ids.filter((id) => id === viewer)
  if (!(await readsRestricted(viewer))) return new Set(own)
  const added = await sql`select row_id from person where row_id = any(${ids}) and created_by = ${viewer}`
  return new Set([...own, ...added.map((r) => String(r.row_id))])
}

/** Each person's employee codes in the identifier systems. A masked value tells no one apart, so it counts as withheld. */
export async function ownCodes(ids: string[], viewer: string): Promise<Map<string, OwnCodes>> {
  const rows = ids.length ? await sql`
    select i.person_id, i.value, i.value_hint, s.sensitivity, upper_inf(i.valid) as current from person_identifier i
    join identifier_system s on s.row_id = i.system and s.kind = 'employee-record'
    where i.person_id = any(${ids})
    order by i.person_id, upper_inf(i.valid) desc, lower(i.valid) desc nulls last, i.value` : []
  const codes = new Map<string, OwnCodes>()
  if (!rows.length) return codes
  const restricted = await restrictedReadable([...new Set(rows.map((r) => String(r.person_id)))], viewer)
  for (const r of rows) {
    const id = String(r.person_id)
    const sensitivity = r.sensitivity as Sensitivity
    const mine = codes.get(id) ?? { current: [], ended: [], withheld: [] }
    codes.set(id, mine)
    const shown = displayValue({ value: r.value as string | null, value_hint: r.value_hint as string | null }, sensitivity,
      restricted.has(id) && (viewer !== id || sensitivity !== 'Restricted, hidden'))
    if (shown.shown && SENSITIVITY[sensitivity].display === 'full' && shown.value) (r.current ? mine.current : mine.ended).push(shown.value)
    else if (r.value) mine.withheld.push(String(r.value))
  }
  return codes
}

/** The Tables whose rows are a person's record, each read as `viewer`, with what a row of them is known by: its key,
 *  unless a machine made it, and its searched columns. A Table or column the viewer may not read is left out. */
async function personRecords(viewer: string) {
  const named = await sql`select name from table_def t where kind = 'table' and data_source is null and archived_at is null and name <> 'Person'
    and (person_column is not null or exists (select 1 from metadata_override o where o.table_name = t.name and o.column_name is null and o.property = 'person_column'))`
  const found = await Promise.all(named.map(async ({ name }) => {
    // The setting as it stands, a Metadata Override included; a Table whose app is off has none.
    const column = (await getMeta(String(name)).catch(() => null))?.person_column
    // #1966: a code on a deleted record finds nobody.
    const its = column ? await getMeta(String(name)).catch(() => null) : null
    const scoped = column && its ? await scopedWhere(String(name), viewer, await keepsRows(its) ? hideRetired(its, []) : []).catch(() => null) : null
    if (!column || !scoped?.cols.has(column)) return []
    const { meta, table, where, cols, readExpression } = scoped
    const known = [...(machineKeys(meta.id_pattern) ? [] : [sql`${sql(meta.row_key)}::text`]), ...searchedColumns(meta, cols).map((c) => sql`${readExpression(c)}::text`)]
    return known.length ? [{ table: sql(table), where: where as ReturnType<typeof sql>, person: sql`${readExpression(column)}::text`,
      known: sql`unnest(array[${known.reduce((all, one) => sql`${all}, ${one}`)}])` }] : []
  }))
  return found.flat()
}

/** What each person's own records, as this viewer reads them, are known by. `like`: only what has these words. */
async function onRecords(viewer: string, { ids, like }: { ids?: string[]; like?: string }): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  for (const record of await personRecords(viewer)) {
    const wanted = ids ? sql`person = any(${ids})` : sql`person is not null and code ilike ${like!}`
    const rows = await sql`select person, code from (select ${record.person} as person, ${record.known} as code from ${record.table} where ${record.where}) r
      where ${wanted} and code is not null order by code collate "C"`
    for (const r of rows) out.set(String(r.person), [...(out.get(String(r.person)) ?? []), String(r.code)])
  }
  return out
}

/** The code each person shows this viewer, and their other current ones. `said`: the code the app that describes people
 *  gives, for those it gives one. */
export async function shownCodes(ids: string[], viewer: string, own: Map<string, OwnCodes>, said: Map<string, string>): Promise<Map<string, { code?: string; more: string[] }>> {
  const open = new Map([...said].filter(([id, code]) => !own.get(id)?.withheld.some((kept) => sameCode(kept, code))))
  const all = open.size > 0 && (await isSignedInPerson(viewer) || await isPrivileged(viewer))
  const seen = (id: string) => all || [...(own.get(id)?.current ?? []), ...(own.get(id)?.ended ?? [])].includes(open.get(id)!)
  const asked = [...open.keys()].filter((id) => !seen(id))
  const records = asked.length ? await onRecords(viewer, { ids: asked }) : new Map<string, string[]>()
  return new Map(ids.map((id) => {
    const theirs = open.get(id)
    const { current, ended } = own.get(id) ?? { current: [], ended: [] }
    const code = theirs && (seen(id) || records.get(id)?.includes(theirs)) ? theirs : current[0] ?? ended[0]
    return [id, { ...(code ? { code } : {}), more: current.filter((other) => !code || !sameCode(other, code)) }]
  }))
}

/** The people whose record is known by these words, with what matched, as this viewer reads those records; never by a
 *  code withheld from them. */
export async function knownOnRecords(like: string, viewer: string): Promise<Map<string, string>> {
  const matched = await onRecords(viewer, { like })
  const own = await ownCodes([...matched.keys()], viewer)
  return new Map([...matched].flatMap(([id, codes]) => {
    const code = codes.find((c) => !own.get(id)?.withheld.some((kept) => sameCode(kept, c)))
    return code ? [[id, code] as const] : []
  }))
}
