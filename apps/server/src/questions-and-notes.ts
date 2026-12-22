// #1654: what is asked, noted and decided, collected from every record its reader can open. What a reader may open is
// decided by the same scoping a list of comments has (query.ts), so nothing here grants anything.
import { COMMENT_COLUMNS, repliesTo, shapeComments } from './conversation'
import { sql } from './db'
import { AppError } from './errors'
import { ROW_KEY, getMeta } from './meta'
import { hiddenNotesLeftOut } from './private-notes'
import { attachedRowScopeCond, scopedWhere } from './query'
import { readableTitles, recordKey, type RecordRef } from './record-titles'
import { readsRow } from './runtime-mail'
import { isBound } from './sources/dispatch'

const LISTS = ['to_me', 'asked', 'notes', 'decisions'] as const
type List = (typeof LISTS)[number]

const MAX_PAGE = 100

/** What each list holds, before asking what the reader can open. */
function belongs(list: List, reach: 'followed' | 'all', user: string): ReturnType<typeof sql> {
  switch (list) {
    case 'to_me': return sql`kind = 'Question' and asked_of = ${user} and question_state <> 'Closed'`
    case 'asked': return sql`kind = 'Question' and created_by = ${user}`
    case 'notes': return sql`kind = 'Note' and created_by = ${user}`
    case 'decisions': return reach === 'all' ? sql`kind = 'Decision'`
      : sql`kind = 'Decision' and exists (select 1 from conversation_follow f where f.ref_table = comment.ref_table and f.ref_name = comment.ref_name
          and f.person = ${user} and f.mode = 'Following')`
  }
}

/** What waits comes first: to answer in the reader's own list, to close in the list of what they asked. */
const order = (list: List) => list === 'to_me' ? sql`question_state <> 'Open', needed_by nulls last, created_at, row_id`
  : list === 'asked' ? sql`array_position(array['Answered', 'Open', 'Closed'], question_state), needed_by nulls last, created_at, row_id`
  : sql`created_at desc, row_id`

type Fragment = { frag: ReturnType<typeof sql> }
const on = (records: RecordRef[]) => sql`(ref_table, ref_name) in (select * from unnest(${records.map((r) => r.table)}::text[], ${records.map((r) => r.row_id)}::text[]))`

/** Those of these records the reader can open: asked of each Table at once, and one by one where its list leaves a
 *  record out that opening it may still show (one shared with them, or kept in a connected database). */
async function opened(records: RecordRef[], user: string): Promise<RecordRef[]> {
  const byTable = new Map<string, string[]>()
  for (const { table, row_id } of records) byTable.set(table, [...(byTable.get(table) ?? []), row_id])
  const found: RecordRef[] = []
  for (const [table, ids] of byTable) {
    const meta = await getMeta(table).catch(() => null)
    if (!meta) continue
    const scoped = meta.kind === 'table' && !isBound(meta) ? await scopedWhere(table, user, [[ROW_KEY, 'in', ids]]).catch(() => null) : null
    const listed = new Set(scoped ? (await sql`select ${sql(meta.row_key)}::text as id from ${sql(scoped.table)} where ${scoped.where}`).map((row) => String(row.id)) : [])
    for (const row_id of ids) if (listed.has(row_id) || await readsRow(user, table, row_id)) found.push({ table, row_id })
  }
  return found
}

const recordsOf = async (where: ReturnType<typeof sql>) => (await sql`select ref_table, ref_name from comment where ${where} group by 1, 2 order by max(created_at) desc`)
  .map((row) => ({ table: String(row.ref_table), row_id: String(row.ref_name) }))

const standing = (which: ReturnType<typeof sql>, user: string): ReturnType<typeof sql> =>
  sql`${which} and reply_to is null and retired_at is null and ${hiddenNotesLeftOut('Comment', 'comment', user)}`

/** What concerns the reader is on few records, so those are looked up and nothing else is. */
async function concerning(which: ReturnType<typeof sql>, user: string): Promise<Fragment> {
  const mine = standing(which, user)
  return { frag: sql`${mine} and ${on(await opened(await recordsOf(mine), user))}` }
}

/** Every record the reader can open: the scoping a list of comments has. It leaves out a connected database's Table
 *  where the reader's rows are narrowed, so the latest of those are looked up. */
async function anywhere(which: ReturnType<typeof sql>, user: string): Promise<Fragment> {
  const mine = standing(which, user)
  const { frag } = await attachedRowScopeCond('Comment', user, [])
  const connected = (await sql`select name from table_def where data_source is not null`).map((row) => String(row.name))
  if (!connected.length) return { frag: sql`${mine} and ${frag}` }
  const left = (await recordsOf(sql`${mine} and not ${frag} and ref_table = any(${connected})`)).slice(0, 200)
  return { frag: sql`${mine} and (${frag} or ${on(await opened(left, user))})` }
}

/** How many questions wait for this person's answer. */
export async function waitingQuestions(user: string): Promise<number> {
  const { frag } = await concerning(sql`kind = 'Question' and asked_of = ${user} and question_state = 'Open'`, user)
  const [found] = await sql`select count(*)::int as n from comment where ${frag}`
  return Number(found!.n)
}

export async function questionsAndNotes(input: Record<string, string>, user: string) {
  const list = (input.list ?? 'to_me') as List
  if (!LISTS.includes(list)) throw new AppError('ValidationError', `Choose one of: ${LISTS.join(', ')}`, { list: 'Unknown list' })
  const reach = input.reach === 'all' ? 'all' : 'followed'
  const start = Math.max(0, Math.trunc(Number(input.start)) || 0)
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(input.limit)) || 50))
  const words = (input.q ?? '').trim()
  const matching: ReturnType<typeof sql> = words ? sql`content ilike ${`%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}` : sql`true`
  const { frag } = await (list === 'decisions' && reach === 'all' ? anywhere : concerning)(belongs(list, reach, user), user)
  const where = sql`${frag} and ${matching}`
  const [rows, [count], waiting] = await Promise.all([
    sql`select ${COMMENT_COLUMNS()}, comment.ref_table, comment.ref_name from comment where ${where} order by ${order(list)} limit ${limit} offset ${start}`,
    sql`select count(*)::int as n from comment where ${where}`,
    waitingQuestions(user),
  ])
  const replies = await repliesTo(rows.map((row) => String(row.row_id)), user)
  const shaped = await shapeComments([...rows, ...replies], user)
  const records = rows.map((row) => ({ table: String(row.ref_table), row_id: String(row.ref_name) }))
  const titles = await readableTitles(records, user)
  return {
    total: Number(count!.n),
    waiting,
    items: rows.map((row, i) => ({
      ...shaped[i]!, record: { ...records[i]!, title: titles.get(recordKey(records[i]!)) ?? records[i]!.row_id },
      replies: shaped.filter((reply) => reply.reply_to === row.row_id),
    })),
  }
}
