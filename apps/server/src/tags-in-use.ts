// #1656: the tags a Table's rows carry, the most used first, for whoever is about to tag one. Counted from the rows this
// person may read, so a tag that is only on someone else's row is never told; retired rows are left out, as in a list.
// Spellings of one tag are counted together (tagKey), under the one most rows have.
import { tagKey } from 'shared'
import { isBound } from './sources/dispatch'
import { sql } from './db'
import { getMeta, offersTags } from './meta'
import { hideRetired, readFiltered, scopedWhere, type Filter } from './query'
import { COUNT_MS, skipRefused, withinTime } from './table-counts'

/** More than anyone reads through; a tag beyond them is found by a word (`find`). */
const MOST = 500

/** A list never waits longer than this to learn whether it has tags. */
const TELL_MS = 300

/** What a list of the Table is narrowed by (#1867). */
interface Narrowed { filters?: Filter[]; with_retired?: boolean }

/** Which tags are on rows this person may read, or null where that can't be told. In an object: awaiting a piece of SQL
 *  on its own would run it. `list`: only on the rows this list of it holds. */
async function onTheirRows(name: string, user: string, list?: Narrowed) {
  const named = await getMeta(name)
  // A view's rows are its base's, and whoever tags one is offered the whole Table's tags; a list of the view, its own.
  const meta = named.view_of ? await getMeta(named.view_of) : named
  // A settings Table is one row, and an outside source's rows can't be joined with their tags here.
  if (meta.kind === 'settings' || isBound(meta)) return null
  const { table, where, phys } = await scopedWhere(list ? name : meta.name, user, hideRetired(meta, list?.filters ?? [], list?.with_retired))
  return { theirs: sql`ref_table = ${meta.name} and ref_name in (select ${sql(phys('row_id'))}::text from ${sql(table)} where ${where})` }
}

/** `find`: only those with this word in them, the word itself first. `more`: there are others, not sent. */
export async function tagsInUse(name: string, user: string, list?: Narrowed, find?: string): Promise<{ tags: { tag: string; count: number }[]; more?: true }> {
  const on = await onTheirRows(name, user, list)
  if (!on) return { tags: [] }
  const key = find?.trim() ? tagKey(find) : ''
  const rows = await readFiltered(list?.filters, () => withinTime<{ tag: string; count: number }[]>(sql`
    select mode() within group (order by tag) as tag, count(*)::int as count from tag_link
    where ${on.theirs} and strpos(tag_key, ${key}) > 0
    group by tag_key order by tag_key = ${key} desc, count(*) desc, tag_key limit ${MOST + 1}`, COUNT_MS))
  // Too slow to count: nothing is offered, and a tag is typed.
  const tags = (rows ?? []).slice(0, MOST).map(({ tag, count }) => ({ tag, count }))
  return (rows?.length ?? 0) > MOST ? { tags, more: true } : { tags }
}

/** `typed` as the rows this person may read already spell it; as typed when none has it, or it can't be told in time. */
export async function spelledAsInUse(name: string, typed: string, user: string): Promise<string> {
  // Whoever a row is only shared with may tag it, and not read the Table: theirs stays as typed.
  const on = await onTheirRows(name, user).catch((error: unknown) => skipRefused(error, false))
  if (!on) return typed
  const rows = await withinTime<{ tag: string | null }[]>(sql`
    select mode() within group (order by tag) as tag from tag_link where tag_key = ${tagKey(typed)} and ${on.theirs}`, COUNT_MS)
  return rows?.[0]?.tag ?? typed
}

/** The tags of rows a list has just read for this person, each row's in the order they were added; a row with none is
 *  left out. */
export async function tagsOfRows(name: string, ids: string[]): Promise<Record<string, string[]>> {
  const meta = await getMeta(name)
  const rows = ids.length ? await sql`
    select ref_name, array_agg(tag order by created_at, tag) as tags from tag_link
    where ref_table = ${meta.view_of ?? meta.name} and ref_name in ${sql(ids)} group by ref_name` : []
  return Object.fromEntries(rows.map((r) => [r.ref_name as string, r.tags as string[]]))
}

/** Whether any row of this list that this person may read carries a tag, whatever they narrowed it to. A Table with no
 *  tags costs one look in the index; where some are, and none is on the rows just read (`seen`), one more read. Not told
 *  in time counts as none, so that it never tells of a tag they may not see. */
export async function hasTags(name: string, user: string, seen: boolean, with_retired?: boolean): Promise<boolean> {
  const meta = await getMeta(name)
  if (!offersTags(meta) || isBound(meta)) return false
  if (seen) return true
  const [any] = await sql`select 1 from tag_link where ref_table = ${meta.view_of ?? meta.name} limit 1`
  const on = any && await onTheirRows(name, user, { with_retired })
  if (!on) return false
  const rows = await withinTime<readonly unknown[]>(sql`select 1 from tag_link where ${on.theirs} limit 1`, TELL_MS)
  return Boolean(rows?.length)
}
