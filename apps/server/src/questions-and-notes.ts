// #1654: what is asked, noted and decided, collected from every record its reader can open. What a reader may open is
// decided by the same scoping a list of comments has (query.ts), so nothing here grants anything.
import { COMMENT_COLUMNS, repliesTo, shapeComments } from './conversation'
import { sql } from './db'
import { AppError } from './errors'
import { getMeta } from './meta'
import { hiddenNotesLeftOut } from './private-notes'
import { attachedRowScopeCond } from './query'
import { readableTitles, recordKey } from './record-titles'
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

/** The comments of `which` on records the reader can open. A list of comments leaves out a record kept in a connected
 *  database where the reader's rows are narrowed; the few such records these lists name are opened one by one. */
async function readable(which: ReturnType<typeof sql>, user: string): Promise<{ frag: ReturnType<typeof sql> }> {
  const { frag } = await attachedRowScopeCond('Comment', user, [])
  const mine = sql`${which} and reply_to is null and retired_at is null and ${hiddenNotesLeftOut('Comment', 'comment', user)}`
  const connected: string[] = []
  for (const { ref_table } of await sql`select distinct ref_table from comment where ${mine} and not ${frag}`) {
    const meta = await getMeta(String(ref_table)).catch(() => null)
    if (meta && isBound(meta)) connected.push(meta.name)
  }
  if (!connected.length) return { frag: sql`${mine} and ${frag}` }
  const opened: { table: string; row_id: string }[] = []
  for (const record of await sql`select ref_table, ref_name from comment where ${mine} and not ${frag} and ref_table = any(${connected})
    group by 1, 2 order by max(created_at) desc limit 200`)
    if (await readsRow(user, String(record.ref_table), String(record.ref_name))) opened.push({ table: String(record.ref_table), row_id: String(record.ref_name) })
  return { frag: sql`${mine} and (${frag} or (ref_table, ref_name) in (select * from unnest(${opened.map((r) => r.table)}::text[], ${opened.map((r) => r.row_id)}::text[])))` }
}

/** How many questions wait for this person's answer. */
export async function waitingQuestions(user: string): Promise<number> {
  const { frag } = await readable(sql`kind = 'Question' and asked_of = ${user} and question_state = 'Open'`, user)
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
  const { frag } = await readable(belongs(list, reach, user), user)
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
