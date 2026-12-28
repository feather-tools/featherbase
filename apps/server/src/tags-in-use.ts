// #1656: the tags a Table's rows carry, the most used first, for whoever is about to tag one. Counted from the rows this
// person may read, so a tag that is only on someone else's row is never told; retired rows are left out, as in a list.
// Spellings of one tag are counted together (tagKey), under the one most rows have.
import { tagKey } from 'shared'
import { isBound } from './sources/dispatch'
import { sql } from './db'
import { getMeta } from './meta'
import { hideRetired, scopedWhere } from './query'
import { COUNT_MS, skipRefused, withinTime } from './table-counts'

/** More than anyone reads through; a tag beyond them can still be typed. */
const MOST = 500

/** Which tags are on rows this person may read, or null where that can't be told. In an object: awaiting a piece of SQL
 *  on its own would run it. */
async function onTheirRows(name: string, user: string) {
  const named = await getMeta(name)
  // A view's rows are its base's, and their tags the whole Table's.
  const meta = named.view_of ? await getMeta(named.view_of) : named
  // A settings Table is one row, and an outside source's rows can't be joined with their tags here.
  if (meta.kind === 'settings' || isBound(meta)) return null
  const { table, where, phys } = await scopedWhere(meta.name, user, hideRetired(meta, []))
  return { theirs: sql`ref_table = ${meta.name} and ref_name in (select ${sql(phys('row_id'))}::text from ${sql(table)} where ${where})` }
}

export async function tagsInUse(name: string, user: string): Promise<{ tag: string; count: number }[]> {
  const on = await onTheirRows(name, user)
  if (!on) return []
  const rows = await withinTime<{ tag: string; count: number }[]>(sql`
    select mode() within group (order by tag) as tag, count(*)::int as count from tag_link
    where ${on.theirs} group by tag_key order by count(*) desc, tag_key limit ${MOST}`, COUNT_MS)
  // Too slow to count: nothing is offered, and a tag is typed.
  return rows ? rows.map(({ tag, count }) => ({ tag, count })) : []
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
