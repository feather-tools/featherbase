// #1654: the conversation on a record. A comment is plain, a question, a note or a decision; a reply sits in one
// thread under a comment; a question is with one person and is open, answered or closed. Every comment, whoever makes
// it (the Admin, an app's page or its action), is saved by saveDoc, and the Comment controller runs these rules
// inside that save. Passing a question on and closing it add no comment, so they are the two calls here.
import { randomBytes } from 'node:crypto'
import { actingNames } from './acting-note'
import { actionTransaction, afterDocumentCommit } from './action-transaction'
import { agentMark, type AgentMark } from './agent-context'
import { actorNames, namesFor } from './actor-names'
import { withAppIdentity } from './app-lifecycle'
import type { HookContext } from './controllers'
import { sql } from './db'
import { nameOfPerson } from './person-name'
import { getDoc } from './document'
import { AppError, orWhenRefused } from './errors'
import { mentionedPeople } from './mentions'
import { findPeople, offered, openablePeople, personLines, type FoundPerson } from './people-directory'
import { assertPermission, hasPermission } from './permissions'
import { publishDocEvent, publishUserEvent } from './realtime'
import { readsRow } from './runtime-mail'
import { NOT_WHILE_ACTING, actingAs, actingMark, viewingAs } from './view-as-context'
import { storedTable } from './views'

type Row = Record<string, unknown>
type Db = typeof sql
type Record_ = { table: string; row_id: string }

export const FOLLOW_MODES = ['Following', 'Only When Named', 'Muted'] as const
export type FollowMode = (typeof FOLLOW_MODES)[number]

const wrong = (message: string, column?: string) => new AppError('ValidationError', message, column ? { [column]: message } : undefined)
const given = (value: unknown) => value != null && value !== ''
const recordOf = (comment: Row): Record_ => ({ table: String(comment.ref_table), row_id: String(comment.ref_name) })
const notWhileActing = () => { if (actingAs()) throw new AppError('PermissionError', NOT_WHILE_ACTING) }
/** Today, as the reminders count days. */
const today = () => sql`(now() at time zone 'Asia/Kolkata')::date`
const overdue = () => sql`(question_state = 'Open' and needed_by < ${today()})`

/** Acting as someone, a tester changes and takes back what they wrote while acting, and nothing the person wrote
 *  themselves: that would put words in their mouth, or take theirs away, with nothing on the screen to say so. */
async function notThePersonsOwn(comment: unknown, tx: Db) {
  const as = actingAs()
  if (!as) return
  const [made] = await tx`select 1 from act_as_change where session = ${as.session} and ref_table = 'Comment' and ref_name = ${String(comment)} and kind = 'created' limit 1`
  if (!made) throw new AppError('PermissionError', NOT_WHILE_ACTING)
}

/** One line in the record's own history about a comment on it: that it was edited, with the words it had, or deleted,
 *  without them. Nothing about a comment changes unseen (owner, 01-Jan-2027). */
async function noteOnRecord(comment: Row, by: string, note: Record<string, unknown>, tx: Db) {
  const record = recordOf(comment)
  await tx`insert into version ${tx({
    row_id: randomBytes(5).toString('hex'), created_by: by, updated_by: by, submission_status: 'draft', position: 0, ref_table: record.table, ref_name: record.row_id,
    data: { changed: [], comment: note, ...(agentMark() ? { agent: agentMark() } : {}), ...(actingMark() ? { acting: actingMark() } : {}) } as unknown as string,
  })}`
  await afterDocumentCommit(async () => { publishDocEvent(record.table, record.row_id, 'updated') })
}
const kindOf = (comment: Row) => (given(comment.kind) ? String(comment.kind) : 'Comment')

/** A question nobody has answered is taken back: the person asked hears of it, and a notice of it they have not read goes. */
async function takenBack(question: Row, by: string, tx: Db) {
  if (question.kind !== 'Question' || question.question_state !== 'Open' || !given(question.asked_of)) return
  const record = recordOf(question), asked = String(question.asked_of)
  // The notice has no word of which question it was for. With no other question of theirs waiting here, every such
  // notice is this one's. Otherwise only the one written when this question was, so that another's is never taken.
  const [others] = await tx`select count(*)::int as n from comment where row_id <> ${String(question.row_id)} and kind = 'Question' and question_state = 'Open'
    and created_by = ${String(question.created_by)} and asked_of = ${asked} and ref_table = ${record.table} and ref_name = ${record.row_id} and retired_at is null`
  const theirs = tx`for_user = ${asked} and created_by = ${by} and ref_table = ${record.table} and ref_name = ${record.row_id} and read = false and subject like '% has a question for you'`
  if (others!.n === 0) await tx`delete from notification_log where ${theirs}`
  else await tx`delete from notification_log where row_id = (select row_id from notification_log where ${theirs}
    and abs(extract(epoch from created_at - ${question.created_at as Date}::timestamptz)) < 5 order by abs(extract(epoch from created_at - ${question.created_at as Date}::timestamptz)) limit 1)`
  if (await readsRow(asked, record.table, record.row_id))
    await tell(new Map([[asked, `${await writerName(by, tx)} no longer needs an answer from you.`]]), record, by, tx)
}

export const mayComment = (user: string) => orWhenRefused(async () => { await assertPermission(user, 'Comment', 'create'); return true }, () => false)

/** Someone a question can be with: a working account that can open the record and comment on it. */
async function canBeAsked(person: string, record: Record_): Promise<boolean> {
  const [found] = await sql`select 1 from person where row_id = ${person} and ${offered()}`
  return found !== undefined && await readsRow(person, record.table, record.row_id) && await mayComment(person)
}
async function assertCanBeAsked(person: string, record: Record_, column: string) {
  if (!(await canBeAsked(person, record))) throw wrong('That person can\'t open this record and comment on it, so they can\'t be asked. Choose someone who can.', column)
}

// ---- The rules of a comment, run inside its save ----

/** A new comment, before it is written. Its record was already opened as the writer. */
export async function checkNewComment({ row, user, tx }: HookContext): Promise<void> {
  row.kind = given(row.kind) ? row.kind : 'Comment'
  row.question_state = null
  row.files = await filesNamed(row, tx)
  if (given(row.reply_to)) await checkReply(row, user, tx)
  else if (given(row.reply_as)) throw wrong('Asking again names the question', 'reply_to')
  await checkAsked(row, user, tx)
}

/** What a question says of whom it is for and when. Anything else says neither. A day it had already may have passed. */
async function checkAsked(row: Row, user: string, tx: Db, was?: Row): Promise<void> {
  if (row.kind !== 'Question') {
    if (given(row.asked_of) || given(row.needed_by)) throw wrong('Only a question names a person and a date', 'kind')
    return
  }
  if (!given(row.asked_of)) throw wrong('Say who the question is for', 'asked_of')
  if (String(row.asked_of) === user) throw wrong('A question is for someone else', 'asked_of')
  await assertCanBeAsked(String(row.asked_of), recordOf(row), 'asked_of')
  if (given(row.needed_by) && plain(row.needed_by) !== plain(was?.needed_by)) {
    const [day] = await tx`select ${plain(row.needed_by)}::date < ${today()} as passed`
    if (day!.passed) throw wrong('That day has passed. Choose today or a later day.', 'needed_by')
  }
  row.question_state = 'Open'
}

const MOST_FILES = 50
/** #1896: the files a comment is about, by their ids: only files put on the same record, and not one in a column of it,
 *  which has readers of its own. Whether a reader sees them is asked each time they are listed (record-files.ts). */
async function filesNamed(row: Row, tx: Db): Promise<string[] | null> {
  if (!given(row.files)) return null
  const ids = [...new Set(Array.isArray(row.files) ? row.files : [null])]
  if (!ids.length) return null
  if (ids.length > MOST_FILES || !ids.every((id) => typeof id === 'string')) throw wrong(`Name at most ${MOST_FILES} files by their ids`, 'files')
  const [found] = await tx`select count(*)::int as n from file where row_id = any(${ids as string[]}) and ref_column is null
    and ref_table = ${await storedTable(String(row.ref_table))} and ref_name = ${String(row.ref_name)}`
  if (found!.n !== ids.length) throw wrong('A file this comment names is not on this record', 'files')
  return ids as string[]
}

/** Whether a reply from this person would answer this comment. */
const answers = (comment: Row, user: string) => comment.kind === 'Question' && comment.question_state === 'Open' && String(comment.created_by) !== user

/** A reply joins the thread's first comment, held until the save ends, so two answers can't both be the one. */
async function checkReply(row: Row, user: string, tx: Db) {
  const find = async (id: string) => (await tx`select * from comment where row_id = ${id} for update`)[0] as Row | undefined
  let first = await find(String(row.reply_to))
  if (first?.reply_to) first = await find(String(first.reply_to))
  if (!first || first.ref_table !== row.ref_table || first.ref_name !== row.ref_name)
    throw wrong('The comment you are replying to is not on this record', 'reply_to')
  row.reply_to = first.row_id
  if (row.kind !== 'Comment') throw wrong('A reply is a plain comment', 'kind')
  if (row.reply_as !== 'Ask Again') {
    // #1794: nobody says that a reply is an answer: the first one to a waiting question is, unless its asker wrote it.
    row.reply_as = answers(first, user) ? 'Answer' : null
    if (row.reply_as) notWhileActing()
    return
  }
  notWhileActing()
  if (first.kind !== 'Question') throw wrong('Only a question can be asked again', 'reply_as')
  if (String(first.created_by) !== user) throw new AppError('PermissionError', 'Only the person who asked can ask again')
  if (first.question_state !== 'Answered') throw new AppError('ConflictError', 'Only a question somebody replied to can be asked again')
}

const plain = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : given(value) ? String(value) : ''
const differs = (row: Row, was: Row, columns: readonly string[]) => columns.find((column) => plain(row[column]) !== plain(was[column]))

/** Whether anybody has done something with a question yet. Until then its writer may ask it another way (#1936). */
export const untouched = async (ids: string[], tx: Db = sql): Promise<Set<string>> => new Set(!ids.length ? [] : (await tx`
  select row_id from comment q where row_id = any(${ids}) and kind = 'Question' and question_state = 'Open'
    and not exists (select 1 from question_pass p where p.comment = q.row_id)
    and not exists (select 1 from comment r where r.reply_to = q.row_id and r.reply_as is not null)`).map((q) => String(q.row_id)))

/** An edit changes a comment's words. Its writer may also change the files it is about, what it is, and whom a question is
 *  for and by when, as long as nobody has answered it or passed it on; the rest is settled when it is written. */
export async function checkEditedComment({ row, old, user, tx }: HookContext): Promise<void> {
  const was = old!
  await notThePersonsOwn(was.row_id, tx)
  const settled = differs(row, was, ['reply_to', 'reply_as', 'question_state'])
  if (settled) throw wrong('This can\'t be changed once the comment is written', settled)
  const mine = String(was.created_by) === user
  if (JSON.stringify(row.files ?? null) !== JSON.stringify(was.files ?? null)) {
    if (!mine) throw new AppError('PermissionError', 'Only its writer changes the files a comment is about')
    row.files = await filesNamed(row, tx)
  }
  const asks = differs(row, was, ['kind', 'asked_of', 'needed_by'])
  if (asks) {
    if (!mine) throw new AppError('PermissionError', 'Only its writer changes what a comment is')
    if (given(was.reply_to)) throw wrong('A reply is a plain comment', asks)
    // As with passing on and closing: nobody withdraws or moves a question in another's name.
    if (was.kind === 'Question') notWhileActing()
    // Held, so that an answer on its way is either before this or after it.
    await tx`select 1 from comment where row_id = ${String(was.row_id)} for update`
    if (was.kind === 'Question' && !(await untouched([String(was.row_id)], tx)).size)
      throw wrong('Someone has answered this question or passed it on, so only its words can change', asks)
    // What it no longer is asks nobody anything.
    if (was.kind === 'Question' && row.kind !== 'Question') Object.assign(row, { asked_of: null, needed_by: null, question_state: null })
    await checkAsked(row, user, tx, was)
  }
  if (row.ref_table !== was.ref_table || row.ref_name !== was.ref_name) {
    const [reply] = await tx`select 1 from comment where reply_to = ${String(was.row_id)} limit 1`
    if (reply || given(was.reply_to) || was.kind === 'Question') throw wrong('A thread stays on its record', 'ref_name')
  }
}

/** Once an edit is written: whoever a question is for now is told, as with a new one, and it leaves the list it was in. */
export async function settleEditedComment({ row, old, user, tx }: HookContext): Promise<void> {
  if (!old) return
  // Out of the conversation: checkDeletedComment has said so.
  if (row.retired_at && !old.retired_at) return
  const words = row.content !== old.content, kinds = kindOf(row) !== kindOf(old)
  if (words || kinds) await noteOnRecord(row, user, { action: 'edited', id: String(row.row_id), kind: kindOf(row),
    ...(words ? { was: old.content, now: row.content } : {}), ...(kinds ? { was_kind: kindOf(old) } : {}) }, tx)
  if (!differs(row, old, ['kind', 'asked_of', 'needed_by'])) return
  const [before, now] = [plain(old.asked_of), plain(row.asked_of)]
  if (before && before !== now) await takenBack(old, user, tx)
  // Asked another way, it is reminded of again. The Table's own columns do not have this one, so a save leaves it.
  await tx`update comment set reminded_at = null where row_id = ${String(row.row_id)}`
  if (now && now !== before) await tell(new Map([[now, `${await writerName(user, tx)} has a question for you`]]), recordOf(row), user, tx)
  await questionMoved([before, now].filter(Boolean), user)
}

/** A thread never loses its start. Removing a question's only answer opens it again. */
export async function checkDeletedComment({ row, user, tx }: HookContext): Promise<void> {
  const [replies] = await tx`select count(*)::int as n from comment where reply_to = ${String(row.row_id)}`
  if (replies!.n > 0) throw wrong(`This comment can't be deleted: it has ${replies!.n} ${replies!.n === 1 ? 'reply' : 'replies'}`)
  await notThePersonsOwn(row.row_id, tx)
  // Its words go with it, also the ones an earlier edit put in the record's history: that it was edited stays.
  const record = recordOf(row)
  await tx`update version set data = data #- '{comment,was}' #- '{comment,now}' where ref_table = ${record.table} and ref_name = ${record.row_id} and data->'comment'->>'id' = ${String(row.row_id)}`
  await noteOnRecord(row, user, { action: 'deleted', kind: kindOf(row) }, tx)
  if (row.kind === 'Question') {
    notWhileActing()
    await takenBack(row, user, tx)
    await questionMoved([row.asked_of], user)
  }
  if (row.reply_as !== 'Answer') return
  notWhileActing()
  const [settled] = await tx`select 1 from comment q where row_id = ${String(row.reply_to)} and question_state = 'Closed' and no_longer_needed is null
    and not exists (select 1 from comment a where a.reply_to = q.row_id and a.reply_as = 'Answer' and a.row_id <> ${String(row.row_id)})`
  if (settled) throw wrong('This is the answer to a question that was marked as answered, so it stays. You can still edit it.')
  const [reopened] = await tx`update comment q set question_state = 'Open' where row_id = ${String(row.reply_to)} and question_state = 'Answered'
    and not exists (select 1 from comment a where a.reply_to = q.row_id and a.reply_as = 'Answer' and a.row_id <> ${String(row.row_id)})
    returning asked_of, created_by`
  if (reopened) await questionMoved([reopened.created_by, reopened.asked_of], user)
}

/** After a comment is written: move its question on, follow the record, and tell the people it concerns.
 *  `mentioned` are the people its words name. */
export async function settleNewComment({ row, user, tx }: HookContext, mentioned: string[]): Promise<void> {
  const record = recordOf(row)
  if (!actingAs())
    await tx`insert into conversation_follow ${tx({ ref_table: record.table, ref_name: record.row_id, person: user, mode: 'Following' })} on conflict do nothing`
  const who = await writerName(user, tx)
  // One notice a person, the most telling first. A question reaches its people whatever they follow or mute.
  const told = new Map<string, string>()
  if (row.kind === 'Question') told.set(String(row.asked_of), `${who} has a question for you`)
  if (row.reply_as) {
    const answered = row.reply_as === 'Answer'
    const [question] = await tx`update comment set question_state = ${answered ? 'Answered' : 'Open'} where row_id = ${String(row.reply_to)} returning asked_of, created_by`
    const to = String(answered ? question!.created_by : question!.asked_of)
    if (to !== user && await readsRow(to, record.table, record.row_id)) told.set(to, answered ? `${who} answered your question` : `${who} asked you again`)
    await questionMoved([question!.created_by, question!.asked_of], user)
  }
  const modes = new Map((await tx`select person, mode from conversation_follow where ref_table = ${record.table} and ref_name = ${record.row_id}`)
    .map((f) => [String(f.person), f.mode as FollowMode]))
  for (const person of mentioned)
    if (!told.has(person) && modes.get(person) !== 'Muted') told.set(person, `${who} mentioned you in a comment`)
  const followers = [...modes].filter(([person, mode]) => mode === 'Following' && person !== user && !told.has(person)).map(([person]) => person)
  // Each follower is asked whether they still open the record, so not while the record and its thread are held.
  if (followers.length) await afterDocumentCommit(async () => {
    const still = new Map<string, string>()
    for (const person of followers) if (await readsRow(person, record.table, record.row_id)) still.set(person, `${who} commented on a record you follow`)
    await tell(still, record, user, sql)
  })
  await tell(told, record, user, tx)
}

/** #1469: a notice about something done while acting names the tester, acting as the person. */
async function writerName(user: string, tx: Db): Promise<string> {
  const acting = await actingNames(tx)
  if (acting) return `${acting.tester}, acting as ${acting.person},`
  const [account] = await tx`select label from service_account where row_id = ${user}`
  return String((await nameOfPerson(user, tx as typeof sql)) ?? account?.label ?? user)
}

/** Whoever has a question in a list sees it move, once it has; the event itself says nothing. */
const questionMoved = (people: unknown[], by: string) => afterDocumentCommit(async () => {
  for (const person of new Set(people.map(String))) if (person !== by) publishUserEvent(person, 'conversation')
})

async function tell(told: Map<string, string>, record: Record_, by: string, tx: Db) {
  const notices = [...told].map(([person, words]) => ({ person, subject: words.length > 140 ? `${words.slice(0, 139)}…` : words }))
  for (const { person, subject } of notices)
    await tx`insert into notification_log (row_id, created_by, updated_by, for_user, subject, ref_table, ref_name, read)
      values (${randomBytes(5).toString('hex')}, ${by}, ${by}, ${person}, ${subject}, ${record.table}, ${record.row_id}, false)`
  // RT-003: once the notice exists, so the unread count the event asks for includes it.
  if (notices.length) await afterDocumentCommit(async () => { for (const { person, subject } of notices) publishUserEvent(person, 'notification', { subject }) })
}

// ---- Passing on, closing, following ----

/** Runs `change` on a question the user can open, held until it is done. */
async function onQuestion(id: string, user: string, change: (question: Row) => Promise<void>): Promise<{ row_id: string }> {
  notWhileActing()
  await actionTransaction(async () => {
    await getDoc('Comment', id, user)
    const [question] = await sql`select * from comment where row_id = ${id} for update`
    if (question?.kind !== 'Question' || question.retired_at) throw wrong('This is not a question')
    await change(question)
    const [after] = await sql`select asked_of from comment where row_id = ${id}`
    await afterDocumentCommit(async () => publishDocEvent('Comment', id, 'updated'))
    await questionMoved([question.created_by, question.asked_of, after!.asked_of], user)
  })
  return { row_id: id }
}

export function passQuestionOn(id: string, input: { to?: unknown; words?: unknown }, user: string) {
  const to = typeof input.to === 'string' ? input.to : ''
  const words = typeof input.words === 'string' ? input.words.trim() : ''
  if (!to) throw wrong('Say who to pass the question to', 'to')
  return onQuestion(id, user, async (question) => {
    if (String(question.asked_of) !== user) throw new AppError('PermissionError', 'Only the person the question is with can pass it on')
    if (question.question_state === 'Closed') throw new AppError('ConflictError', 'This question needs no answer any more')
    if (question.question_state !== 'Open') throw new AppError('ConflictError', 'This question is already answered')
    if (to === user) throw wrong('The question is already with you', 'to')
    if (to === String(question.created_by)) throw wrong('That person asked the question. Reply to them instead.', 'to')
    const record = recordOf(question)
    await assertCanBeAsked(to, record, 'to')
    await sql`insert into question_pass ${sql({ comment: id, from_person: user, to_person: to, words: words || null })}`
    await sql`update comment set asked_of = ${to} where row_id = ${id}`
    await tell(new Map([[to, `${await writerName(user, sql)} passed a question on to you`]]), record, user, sql)
  })
}

/** Its asker closes a question once it is answered. With `no_longer_needed`, the words on why or none, they close one that
 *  still waits instead; one answered meanwhile stays, so the answer is read first (#1787). */
export function closeQuestion(id: string, input: { no_longer_needed?: unknown }, user: string) {
  const unanswered = typeof input.no_longer_needed === 'string'
  const words = unanswered ? String(input.no_longer_needed).trim() : null
  return onQuestion(id, user, async (question) => {
    if (String(question.created_by) !== user) throw new AppError('PermissionError', 'Only the person who asked can say it is answered or no longer needed')
    if (question.question_state === 'Closed') throw new AppError('ConflictError', 'This question is already settled')
    if (unanswered) await assertPermission(user, 'Comment', 'create')
    if (unanswered && question.question_state !== 'Open') throw new AppError('ConflictError', 'Someone has replied to this question now. Read it, then mark it as answered.')
    if (!unanswered && question.question_state !== 'Answered') throw new AppError('ConflictError', 'Nobody has replied to this question yet')
    await sql`update comment set question_state = 'Closed', no_longer_needed = ${words} where row_id = ${id}`
    const [record, asked] = [recordOf(question), String(question.asked_of)]
    if (unanswered && await readsRow(asked, record.table, record.row_id))
      await tell(new Map([[asked, `${await writerName(user, sql)} no longer needs an answer from you${words ? `: ${words}` : '.'}`]]), record, user, sql)
  })
}

export async function followConversation(record: Record_, mode: unknown, user: string): Promise<{ follow: FollowMode }> {
  if (!FOLLOW_MODES.includes(mode as FollowMode)) throw wrong(`Choose one of: ${FOLLOW_MODES.join(', ')}`, 'mode')
  await getDoc(record.table, record.row_id, user)
  await sql`insert into conversation_follow ${sql({ ref_table: record.table, ref_name: record.row_id, person: user, mode: mode as string })}
    on conflict (ref_table, ref_name, person) do update set mode = excluded.mode, updated_at = now()`
  return { follow: mode as FollowMode }
}

export async function followOf(record: Record_, user: string): Promise<FollowMode> {
  const [found] = await sql`select mode from conversation_follow where ref_table = ${record.table} and ref_name = ${record.row_id} and person = ${user}`
  return (found?.mode as FollowMode | undefined) ?? 'Only When Named'
}

/** People to ask on this record: those the user may find who can open it and comment on it. */
export async function peopleToAsk(record: Record_, q: string, user: string) {
  await getDoc(record.table, record.row_id, user)
  const people: FoundPerson[] = []
  for (const person of await findPeople(q, user, 50)) {
    if (people.length === 10) break
    if (person.row_id !== user && await canBeAsked(person.row_id, record)) people.push(person)
  }
  const open = await openablePeople(people.map((person) => person.row_id), user)
  return (await personLines(people, user)).map((line) => ({ ...line, can_open: open.has(line.row_id) }))
}

/** People to name with an @. `mention` is what to write after the @: their Full Name, with their email address where others
 *  share it. `sharing` is how many people that still leaves: a mention that could mean several reaches nobody
 *  (controllers/comment.ts). Nobody is offered by an address alone. */
export async function peopleToMention(record: Record_, q: string, user: string) {
  await getDoc(record.table, record.row_id, user)
  const people = (await findPeople(q, user, 50)).filter((person) => person.full_name).slice(0, 6)
  const lines = await personLines(people, user)
  return people.map((person, i) => {
    const apart = person.sharing > 1 && person.email
    return { ...lines[i]!, mention: `[${person.full_name}${apart ? ` (${person.email})` : ''}]`, sharing: apart ? 1 : person.sharing }
  })
}

// ---- What a reader is shown ----

/** The columns shapeComments needs, whatever else a query adds. */
export const COMMENT_COLUMNS = () => sql`comment.row_id, comment.content, comment.created_by, comment.created_at, comment.updated_at, comment.kind, comment.reply_to, comment.reply_as,
  comment.asked_of, comment.needed_by::text as needed_by, comment.question_state, comment.no_longer_needed, comment.files, ${overdue()} as overdue`

export const TICKETS_APP = 'tickets'
const TICKET = 'tickets.ticket'

/** Runs `work` on Tickets' records as its installed version, since a comment's page may be any app's and names only
 *  its own; `without` is the answer where Tickets isn't installed and on. */
export async function withTickets<T>(work: () => Promise<T>, without: T): Promise<T> {
  const [on] = await sql`select package_version from installed_app where name = ${TICKETS_APP} and enabled and not activation_pending`
  return on ? withAppIdentity(TICKETS_APP, String(on.package_version), work) : without
}

/** Whether this person can turn a comment into a ticket: they may comment and raise tickets, and Tickets is on. */
export const mayMakeTickets = (user: string): Promise<boolean> => actingAs() ? Promise.resolve(false)
  : withTickets(async () => await mayComment(user) && await hasPermission(user, TICKET, 'create'), false)

/** The tickets each comment became, of those this person may open. */
async function ticketsFrom(comments: string[], user: string) {
  const made = comments.length ? await sql`select comment, ticket from comment_ticket where comment = any(${comments}) order by made_at, ticket` : []
  const found = new Map<string, { table: string; row_id: string; name: string; status: string }[]>()
  if (made.length) await withTickets(async () => { for (const { comment, ticket } of made) {
    if (!await readsRow(user, TICKET, String(ticket))) continue
    const doc = await getDoc(TICKET, String(ticket), user)
    found.set(String(comment), [...(found.get(String(comment)) ?? []), { table: TICKET, row_id: String(ticket), name: String(doc.title), status: String(doc.ticket_state) }])
  } }, undefined)
  return found
}

/** #1955: whether two entries of a history were made by one hand: both by a person, or both by the same agent. An agent
 *  is told by its token's label, since one that signed in gets a new token, with a new id, every hour (agent-auth.ts);
 *  the id only adds a token whose owner renamed it. */
const sameHand = (a: AgentMark | null | undefined, b: AgentMark | null | undefined) =>
  a && b ? a.token_label === b.token_label || a.token_id === b.token_id : !a && !b

/** #1955: which comments an agent wrote (`agent`), and whose words the other hand changed since (`edited`): an agent those
 *  written by hand or by another agent, or a person those an agent wrote. Words back as their writer left them are not
 *  edited. Read from each comment's own history, which the server alone writes and marks as it does any change
 *  (document.ts, #1083 D8), so nobody can set or clear it. */
async function writtenVia(comments: string[]) {
  const entries = comments.length ? await sql<{ ref_name: string; created: boolean; changed: [string, unknown, unknown][] | null; agent: AgentMark | null; at: Date }[]>`
    select ref_name, coalesce(data->>'created' = 'true', false) as created, data->'changed' as changed, data->'agent' as agent, created_at as at from version
    where ref_table = 'Comment' and ref_name = any(${comments}) order by created_at` : []
  const found = new Map<string, { agent?: AgentMark; edited?: { agent: AgentMark } | { by_hand: true }; edited_at?: Date }>()
  for (const { ref_name, agent } of entries.filter((entry) => entry.created)) if (agent) found.set(ref_name, { agent })
  /** Each comment's words as its writer last left them. */
  const left = new Map<string, unknown>()
  for (const { ref_name, agent, changed } of entries.filter((entry) => !entry.created)) {
    const words = changed?.find(([column]) => column === 'content')
    if (!words) continue
    const [, from, to] = words
    if (!left.has(ref_name)) left.set(ref_name, from)
    const agentWrote = found.get(ref_name)?.agent
    const wrote = agentWrote ? { agent: agentWrote } : {}
    if (to === left.get(ref_name)) found.set(ref_name, wrote)
    else if (sameHand(agent, agentWrote)) left.set(ref_name, to)
    else found.set(ref_name, { ...wrote, edited: agent ? { agent } : { by_hand: true } })
  }
  // When its words, or what it is, last changed: said beside it, whoever changed it.
  for (const { ref_name, changed, at } of entries.filter((entry) => !entry.created))
    if (changed?.some(([column]) => column === 'content' || column === 'kind')) found.set(ref_name, { ...found.get(ref_name), edited_at: at })
  return found
}

/** Comments the user may read, as every screen gets them: what each is, its question, and what this user may do. While
 *  only viewing as someone that is nothing, as for every Table (#1222). */
export async function shapeComments(rows: readonly Row[], user: string) {
  const questions = rows.filter((row) => row.kind === 'Question').map((row) => String(row.row_id))
  const passes = questions.length ? await sql`select comment, from_person, to_person, words, passed_at from question_pass where comment = any(${questions}) order by id` : []
  // An @ with a name says whom it names to everyone. One with a username says so only of people this reader may open; to
  // anyone else it stays the words as written, so a comment is no way to find out who has a username.
  const mentioned = await mentionedPeople(rows.map((row) => String(row.content)))
  const open = await openablePeople([...mentioned.values()], user)
  const mentions = (content: string) => [...mentioned].filter(([text, id]) => (text.startsWith('@[') || open.has(id)) && content.includes(text))
    .map(([text, id]) => ({ text, ...person(id), can_open: open.has(id) }))
  const names = await namesFor(user, [...rows.map((row) => row.created_by), ...passes.map((pass) => pass.from_person)],
    [...mentioned.values(), ...rows.map((row) => row.asked_of), ...passes.map((pass) => pass.to_person)])
  // #1469: who really wrote one made by a tester acting as its author.
  const acted = rows.length ? await sql`select ref_name, tester, person, session from act_as_change where ref_table = 'Comment' and kind = 'created' and ref_name in ${sql(rows.map((row) => String(row.row_id)))}` : []
  const actedNames = await actorNames(acted.flatMap((mark) => [mark.tester, mark.person]))
  const nameOf = (id: string) => actedNames.get(id) ?? 'Unknown person'
  const acting = new Map(acted.map((mark) => [String(mark.ref_name), { tester: String(mark.tester), tester_name: nameOf(String(mark.tester)), person: String(mark.person), person_name: nameOf(String(mark.person)) }]))
  const person = (id: unknown) => ({ row_id: String(id), name: names.get(String(id)) ?? 'Unknown person' })
  const via = await writtenVia(rows.map((row) => String(row.row_id)))
  const looking = viewingAs() !== null && !actingAs()
  const commenter = await mayComment(user)
  const [ticketer, became] = await Promise.all([mayMakeTickets(user), ticketsFrom(rows.map((row) => String(row.row_id)), user)])
  const editor = await orWhenRefused(async () => { await assertPermission(user, 'Comment', 'write'); return true }, () => false)
  const remover = await orWhenRefused(async () => { await assertPermission(user, 'Comment', 'delete'); return true }, () => false)
  const waiting = await untouched(questions)
  // While acting: only what was written in this acting session is the tester's to change or take back.
  const madeHere = new Set(acted.filter((mark) => mark.session === actingAs()?.session).map((mark) => String(mark.ref_name)))
  const may = (row: Row) => {
    const theirs = !actingAs() || madeHere.has(String(row.row_id))
    const mine = String(row.created_by) === user && theirs, ownName = row.kind !== 'Question' || !actingAs()
    const is = (state: string) => row.kind === 'Question' && row.question_state === state && !actingAs()
    return [
      // `answer` says that this person's reply is the answer, which nobody gives in another's name.
      ...(commenter && !(actingAs() && answers(row, user)) ? ['reply', ...(answers(row, user) ? ['answer'] : [])] : []),
      ...(!looking && is('Open') && String(row.asked_of) === user ? ['pass_on'] : []),
      ...(!looking && is('Open') && mine && commenter ? ['close_unanswered'] : []),
      ...(!looking && is('Answered') && mine ? ['close', ...(commenter ? ['ask_again'] : [])] : []),
      ...(editor && mine ? ['edit', ...(!row.reply_to && ownName && (row.kind !== 'Question' || waiting.has(String(row.row_id))) ? ['change_kind'] : [])] : []),
      ...(remover && mine && ownName ? ['delete'] : []),
      ...(ticketer ? ['make_ticket'] : []),
    ]
  }
  return rows.map((row) => ({
    row_id: String(row.row_id), content: row.content, created_by: row.created_by, created_at: row.created_at, updated_at: row.updated_at,
    author_name: person(row.created_by).name,
    mentions: mentions(String(row.content)),
    kind: row.kind, reply_to: row.reply_to, reply_as: row.reply_as,
    ...(Array.isArray(row.files) ? { files: row.files as string[] } : {}),
    question: row.kind !== 'Question' ? null : {
      state: row.question_state, with: person(row.asked_of), needed_by: row.needed_by, overdue: row.overdue,
      no_longer_needed: row.no_longer_needed == null ? null : { words: row.no_longer_needed || null },
      passes: passes.filter((pass) => pass.comment === row.row_id)
        .map((pass) => ({ from: person(pass.from_person), to: person(pass.to_person), words: pass.words, at: pass.passed_at })),
    },
    may: may(row),
    ...(became.has(String(row.row_id)) ? { became: became.get(String(row.row_id)) } : {}),
    ...(acting.has(String(row.row_id)) ? { acting: acting.get(String(row.row_id)) } : {}),
    ...via.get(String(row.row_id)),
  }))
}

/** Everyone these comments show, for the labels beside their names. */
export const peopleIn = (comments: Awaited<ReturnType<typeof shapeComments>>): string[] => comments.flatMap(({ created_by, question, acting }) => [
  String(created_by), ...(acting ? [acting.tester, acting.person] : []),
  ...(question ? [question.with.row_id, ...question.passes.flatMap((pass) => [pass.from.row_id, pass.to.row_id])] : []),
])

/** What was replied under these comments. */
export async function repliesTo(ids: string[]) {
  return ids.length ? sql`select ${COMMENT_COLUMNS()} from comment where reply_to = any(${ids}) and retired_at is null order by created_at, row_id` : []
}

// ---- The reminder ----

/** Reminds the asker and the person asked, once, of each question whose day passed without an answer. */
export async function remindUnansweredQuestions(): Promise<number> {
  return actionTransaction(async () => {
    const late = await sql`update comment set reminded_at = now()
      where row_id in (select row_id from comment where kind = 'Question' and ${overdue()} and reminded_at is null and retired_at is null for update skip locked)
      returning ref_table, ref_name, created_by, asked_of`
    for (const question of late) {
      const record = recordOf(question)
      const [asker, asked] = [String(question.created_by), String(question.asked_of)]
      const names = await namesFor(asker, [asker], [asked])
      const told = new Map<string, string>()
      if (await readsRow(asker, record.table, record.row_id)) told.set(asker, `${names.get(asked) ?? 'Nobody'} has not answered your question yet`)
      if (await readsRow(asked, record.table, record.row_id)) told.set(asked, `${names.get(asker) ?? 'Someone'} still waits for your answer to a question`)
      await tell(told, record, 'Administrator', sql)
    }
    return late.length
  })
}
