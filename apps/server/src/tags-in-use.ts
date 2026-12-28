// #1656: a Table's tags. Each is a row of Tag; tag_link says which rows carry it.
import { tagKey } from 'shared'
import { isBound } from './sources/dispatch'
import { sql } from './db'
import { saveDoc } from './document'
import { orWhenRefused } from './errors'
import { getMeta } from './meta'
import { hideRetired, scopedWhere } from './query'
import { COUNT_MS, withinTime } from './table-counts'

/** More than anyone reads through; a tag beyond them can still be typed. */
const MOST = 500

export interface TagInUse { row_id: string; tag: string; note?: string; count: number }

/** The tags a Table's rows carry, the most used first, for whoever is about to tag one. Counted from the rows this person
 *  may read, so a tag that is only on someone else's row, and its note, are never told; retired rows are left out, as in
 *  a list, and so are retired tags. */
export async function tagsInUse(name: string, user: string): Promise<TagInUse[]> {
  const named = await getMeta(name)
  // A view's rows are its base's, and their tags the whole Table's.
  const meta = named.view_of ? await getMeta(named.view_of) : named
  // A settings Table is one row, and an outside source's rows can't be joined with their tags here.
  if (meta.kind === 'settings' || isBound(meta)) return []
  const { table, where, phys } = await scopedWhere(meta.name, user, hideRetired(meta, []))
  const rows = await withinTime<{ row_id: string; tag: string; note: string | null; count: number }[]>(sql`
    select t.row_id, t.tag, t.note, count(*)::int as count from tag_link l join tag t on t.row_id = l.tag_id
    where l.ref_table = ${meta.name} and t.retired_at is null
      and l.ref_name in (select ${sql(phys('row_id'))}::text from ${sql(table)} where ${where})
    group by t.row_id order by count(*) desc, t.tag_key limit ${MOST}`, COUNT_MS)
  // Too slow to count: nothing is offered, and a tag is typed.
  return rows ? rows.map(({ row_id, tag, note, count }) => ({ row_id, tag, ...(note ? { note } : {}), count })) : []
}

/** The Table's tag that `typed` is, however it is spelled; made now when it has none. `picked`: the tag's id where it was
 *  picked from a list, which may show a word it no longer has. The caller has checked that this
 *  person may tag a row of the Table: that is all it takes to make one, and not enough to change one. */
export async function tagNamed(table: string, typed: string, user: string, picked?: string): Promise<{ row_id: string; tag: string }> {
  const [there] = picked ? await sql<{ row_id: string; tag: string }[]>`
    select row_id, tag from tag where ref_table = ${table} and row_id = ${picked}` : []
  if (there) return there
  const find = async () => (await sql<{ row_id: string; tag: string }[]>`
    select row_id, tag from tag where ref_table = ${table} and tag_key = ${tagKey(typed)}`)[0]
  return await find() ?? orWhenRefused(
    async () => await saveDoc('Tag', { tag: typed, ref_table: table }, user, 'insert', { skipPermissions: true }) as unknown as { row_id: string; tag: string },
    // Someone else made it at the same moment; or the word itself is refused.
    async (refusal) => { const made = await find(); if (made) return made; throw refusal })
}
