// #1656: the tags a Table's rows carry, the most used first, for whoever is about to tag one. Counted from the rows this
// person may read, so a tag that is only on someone else's row is never told; retired rows are left out, as in a list.
import { isBound } from './sources/dispatch'
import { sql } from './db'
import { getMeta } from './meta'
import { hideRetired, scopedWhere } from './query'
import { COUNT_MS, withinTime } from './table-counts'

/** More than anyone reads through; a tag beyond them can still be typed. */
const MOST = 500

export async function tagsInUse(name: string, user: string): Promise<{ tag: string; count: number }[]> {
  const named = await getMeta(name)
  // A view's rows are its base's, and their tags the whole Table's.
  const meta = named.view_of ? await getMeta(named.view_of) : named
  // A settings Table is one row, and an outside source's rows can't be joined with their tags here.
  if (meta.kind === 'settings' || isBound(meta)) return []
  const { table, where, phys } = await scopedWhere(meta.name, user, hideRetired(meta, []))
  const rows = await withinTime<{ tag: string; count: number }[]>(sql`
    select tag, count(*)::int as count from tag_link
    where ref_table = ${meta.name} and ref_name in (select ${sql(phys('row_id'))}::text from ${sql(table)} where ${where})
    group by tag order by count(*) desc, tag limit ${MOST}`, COUNT_MS)
  // Too slow to count: nothing is offered, and a tag is typed.
  return rows ? rows.map(({ tag, count }) => ({ tag, count })) : []
}
