// #1656: a Table's tags. Each is a row of Tag; tag_link says which rows carry it.
import { filterTag, tagKey } from 'shared'
import { isBound } from './sources/dispatch'
import { sql } from './db'
import { saveDoc } from './document'
import { orWhenRefused } from './errors'
import { getMeta, offersTags } from './meta'
import { hideRetired, readFiltered, scopedWhere, type Filter } from './query'
import { COUNT_MS, withinTime } from './table-counts'

/** More than anyone reads through; a tag beyond them is found by a word (`find`). */
const MOST = 500

/** `former`: the keys (tagKey) of the words it had before, so that the list finds it by them. */
export interface TagInUse { row_id: string; tag: string; note?: string; former?: string[]; count: number }

/** On Tag: is the tag that `word` means, however it is spelled, by the word it has or one it had. Within one Table that is
 *  at most one tag: a word given to a tag is no other's old word (controllers/tag.ts). */
export const hasWord = (word: string) => sql`(tag_key = ${tagKey(word)} or ${tagKey(word)} = any(former_keys))`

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
  return { theirs: sql`tag_link.ref_table = ${meta.name} and tag_link.ref_name in (select ${sql(phys('row_id'))}::text from ${sql(table)} where ${where})` }
}

/** The tags a Table's rows carry, the most used first, for whoever is about to tag one. Counted from the rows this person
 *  may read, so a tag that is only on someone else's row, its note and its old words are never told; retired rows are left
 *  out, as in a list, and so are retired tags. With `list`, those on that list's rows, to find them by: a retired tag that
 *  is on one still finds it. `find`: only those with this word in them, the word itself first. `more`: there are others,
 *  not sent. */
export async function tagsInUse(name: string, user: string, list?: Narrowed, find?: string): Promise<{ tags: TagInUse[]; more?: true }> {
  const on = await onTheirRows(name, user, list)
  if (!on) return { tags: [] }
  const key = find?.trim() ? tagKey(find) : ''
  const rows = await readFiltered(list?.filters, () => withinTime<{ row_id: string; tag: string; note: string | null; former_keys: string[]; count: number }[]>(sql`
    select t.row_id, t.tag, t.note, t.former_keys, count(*)::int as count from tag_link join tag t on t.row_id = tag_link.tag_id
    where ${on.theirs} ${list ? sql`` : sql`and t.retired_at is null`}
      and (strpos(t.tag_key, ${key}) > 0 or ${key} = any(t.former_keys))
    group by t.row_id order by t.tag_key = ${key} desc, ${key} = any(t.former_keys) desc, count(*) desc, t.tag_key limit ${MOST + 1}`, COUNT_MS))
  // Too slow to count: nothing is offered, and a tag is typed.
  const tags = (rows ?? []).slice(0, MOST).map(({ row_id, tag, note, former_keys: former, count }) => ({ row_id, tag, ...(note ? { note } : {}), ...(former.length ? { former } : {}), count }))
  return (rows?.length ?? 0) > MOST ? { tags, more: true } : { tags }
}

/** The Table's tag that `typed` means (hasWord); made now when there is none. `picked`: the tag's id where it was
 *  picked from a list, which may show a word it no longer has. The caller has checked that this
 *  person may tag a row of the Table: that is all it takes to make one, and not enough to change one. */
export async function tagNamed(table: string, typed: string, user: string, picked?: string): Promise<{ row_id: string; tag: string }> {
  const [there] = picked ? await sql<{ row_id: string; tag: string }[]>`
    select row_id, tag from tag where ref_table = ${table} and row_id = ${picked}` : []
  if (there) return there
  const find = async () => (await sql<{ row_id: string; tag: string }[]>`
    select row_id, tag from tag where ref_table = ${table} and ${hasWord(typed)}`)[0]
  return await find() ?? orWhenRefused(
    async () => await saveDoc('Tag', { tag: typed, ref_table: table }, user, 'insert', { skipPermissions: true }) as unknown as { row_id: string; tag: string },
    // Someone else made it at the same moment; or the word itself is refused.
    async (refusal) => { const made = await find(); if (made) return made; throw refusal })
}

/** The tags of rows a list has just read for this person, each row's in the order they were added; a row with none is
 *  left out. */
export async function tagsOfRows(name: string, ids: string[]): Promise<Record<string, string[]>> {
  const meta = await getMeta(name)
  const rows = ids.length ? await sql`
    select l.ref_name, array_agg(t.tag order by l.created_at, t.tag) as tags from tag_link l join tag t on t.row_id = l.tag_id
    where l.ref_table = ${meta.view_of ?? meta.name} and l.ref_name in ${sql(ids)} group by l.ref_name` : []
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

/** For each tag these filters name by an old word, or spelled another way: the word it has now. Told only of a tag on a row
 *  this person may read; `seen` are the tags of the rows just read. */
export async function presentWords(name: string, user: string, filters: Filter[], seen: ReadonlySet<string>): Promise<Record<string, string> | undefined> {
  const meta = await getMeta(name)
  const words: Record<string, string> = {}
  for (const word of new Set(filters.flatMap((f) => filterTag(f) ?? []))) {
    const [tag] = await sql<{ row_id: string; tag: string }[]>`
      select row_id, tag from tag where ref_table = ${meta.view_of ?? meta.name} and ${hasWord(word)}`
    if (!tag || tag.tag === word) continue
    if (!seen.has(tag.tag)) {
      const on = await onTheirRows(name, user, { with_retired: true })
      const rows = on && await withinTime<readonly unknown[]>(sql`select 1 from tag_link where ${on.theirs} and tag_link.tag_id = ${tag.row_id} limit 1`, TELL_MS)
      if (!rows?.length) continue
    }
    words[word] = tag.tag
  }
  return Object.keys(words).length ? words : undefined
}
