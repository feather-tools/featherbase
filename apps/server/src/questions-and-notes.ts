// #1654: what is asked, noted and decided, collected from every record its reader can open. What a reader may open is
// decided by the same scoping a list of comments has (query.ts), so nothing here grants anything.
import { tableLabel } from './access-explanation'
import { COMMENT_COLUMNS, peopleIn, repliesTo, shapeComments } from './conversation'
import { sql } from './db'
import { AppError } from './errors'
import { ROW_KEY, getMeta } from './meta'
import { openablePeople } from './people-directory'
import { personLabels } from './person-labels'
import { hiddenNotesLeftOut } from './private-notes'
import { attachedRowScopeCond, scopedWhere } from './query'
import { readableTitles, recordKey, type RecordRef } from './record-titles'
import { readsRow } from './runtime-mail'
import { isBound } from './sources/dispatch'

const LISTS = ['to_me', 'asked', 'notes', 'decisions'] as const
type List = (typeof LISTS)[number]
type Reach = 'followed' | 'all'

const MAX_PAGE = 100

/** What each list holds, before asking what the reader can open. */
function belongs(list: List, reach: Reach, user: string): ReturnType<typeof sql> {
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
  const all = standing(which, user)
  // Someone who may read every Table is given those of an app that is off too, and none of its records opens.
  const tables = (await sql`select distinct ref_table from comment where ${all}`).map((row) => String(row.ref_table))
  const open = await Promise.all(tables.map((table) => getMeta(table).then(() => [table], () => [])))
  const mine = sql`${all} and ref_table = any(${open.flat()}::text[])`
  const { frag } = await attachedRowScopeCond('Comment', user, [])
  const connected = (await sql`select name from table_def where data_source is not null`).map((row) => String(row.name))
  if (!connected.length) return { frag: sql`${mine} and ${frag}` }
  const left = (await recordsOf(sql`${mine} and not ${frag} and ref_table = any(${connected})`)).slice(0, 200)
  return { frag: sql`${mine} and (${frag} or ${on(await opened(left, user))})` }
}

const found = (list: List, reach: Reach, which: ReturnType<typeof sql>, user: string) => (list === 'decisions' && reach === 'all' ? anywhere : concerning)(which, user)
const counted = async ({ frag }: Fragment) => Number((await sql`select count(*)::int as n from comment where ${frag}`)[0]!.n)

/** How many questions wait for this person's answer. */
export const waitingQuestions = async (user: string) => counted(await concerning(sql`kind = 'Question' and asked_of = ${user} and question_state = 'Open'`, user))

/** The number on each list's tab: of questions, only those that still want something done. */
async function counts(reach: Reach, user: string): Promise<Record<List, number>> {
  const [to_me, asked, notes, decisions] = await Promise.all([waitingQuestions(user),
    concerning(sql`${belongs('asked', reach, user)} and question_state <> 'Closed'`, user).then(counted),
    concerning(belongs('notes', reach, user), user).then(counted), found('decisions', reach, belongs('decisions', reach, user), user).then(counted)])
  return { to_me, asked, notes, decisions }
}

export async function questionsAndNotes(input: Record<string, string>, user: string) {
  const list = (input.list ?? 'to_me') as List
  if (!LISTS.includes(list)) throw new AppError('ValidationError', `Choose one of: ${LISTS.join(', ')}`, { list: 'Unknown list' })
  const reach = input.reach === 'all' ? 'all' : 'followed'
  const start = Math.max(0, Math.trunc(Number(input.start)) || 0)
  const limit = Math.min(MAX_PAGE, Math.max(1, Math.trunc(Number(input.limit)) || 50))
  const words = (input.q ?? '').trim()
  const matching: ReturnType<typeof sql> = words ? sql`content ilike ${`%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`}` : sql`true`
  const { frag } = await found(list, reach, belongs(list, reach, user), user)
  const where = sql`${frag} and ${matching}`
  const [rows, [count], tabs] = await Promise.all([
    sql`select ${COMMENT_COLUMNS()}, comment.ref_table, comment.ref_name from comment where ${where} order by ${order(list)} limit ${limit} offset ${start}`,
    sql`select count(*)::int as n from comment where ${where}`,
    counts(reach, user),
  ])
  const replies = await repliesTo(rows.map((row) => String(row.row_id)), user)
  const shaped = await shapeComments([...rows, ...replies], user)
  const records = rows.map((row) => ({ table: String(row.ref_table), row_id: String(row.ref_name) }))
  const titles = await readableTitles(records, user)
  const tables = new Map(await Promise.all([...new Set(records.map((r) => r.table))].map(async (table) => [table, tableLabel(table, (await getMeta(table)).label)] as const)))
  const [labels, openable] = await Promise.all([personLabels(peopleIn(shaped), user), openablePeople(peopleIn(shaped), user)])
  return {
    total: Number(count!.n),
    counts: tabs,
    people: Object.fromEntries(peopleIn(shaped).map((id) => [id, { can_open: openable.has(id), ...(labels.has(id) ? { label: labels.get(id) } : {}) }])),
    items: rows.map((row, i) => ({
      ...shaped[i]!, record: { ...records[i]!, title: titles.get(recordKey(records[i]!)) ?? records[i]!.row_id, table_label: tables.get(records[i]!.table)! },
      replies: shaped.filter((reply) => reply.reply_to === row.row_id),
    })),
  }
}
