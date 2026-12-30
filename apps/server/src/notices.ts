// #1669: the bell. Every notice is written by `writeNotices` and read by `noticesOf` (notice-list.ts). A notice keeps what happened in
// parts: its kind, who it is from, the record or page, the app and a second line. WORDS turns the parts into the row its
// reader sees, when they read it, so a record is called by its name today and is left out once they can't open it.
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { actingNames } from './acting-note'
import { afterDocumentCommit } from './action-transaction'
import { actorNames } from './actor-names'
import { sql } from './db'
import { AppError } from './errors'
import { publishUserEvent } from './realtime'
import type { RecordRef } from './record-titles'
import { NOT_WHILE_ACTING, actingAs, viewingAs } from './view-as-context'

/** What happened, in the words after who did it. {link} is the record or page; {app} the title of the app it is about. */
export const WORDS = {
  Assigned: 'Assigned {link} to you',
  Shared: 'Shared {link} with you',
  Mentioned: 'Mentioned you in a comment on {link}',
  Commented: 'Commented on {link}',
  Asked: 'Asked you a question on {link}',
  'Passed On': 'Passed you a question on {link}',
  'Asked Again': 'Asked you a question again on {link}',
  'Still Waits': 'Still waits for your answer on {link}',
  'Not Answered': 'Has not answered your question on {link} yet',
  Answered: 'Answered your question on {link}',
  Closed: 'Closed a question to you on {link}. No answer is needed.',
  'Access Asked': 'Asked for access to {app}',
  'Access Given': 'You can now open {link}.',
  'Access Declined': 'Your request to open {app} was declined.',
  Explain: 'Say who asked and why: {link}',
  Named: 'Named you when asking for an account',
} as const
export type NoticeKind = keyof typeof WORDS
/** An app's own words, which stand as it wrote them. */
export const APP_SAYS = 'App'
/** The notices that ask something of someone: settled once the question is answered or closed. */
export const ASKS: readonly string[] = ['Asked', 'Passed On', 'Asked Again', 'Still Waits'] satisfies NoticeKind[]
const SETTLED_WITH_IT: readonly string[] = [...ASKS, 'Not Answered' satisfies NoticeKind]

interface NewNotice {
  to: string
  /** Who or what wrote it: a person, a service account, or a job. */
  by: string
  /** The person it is from, where that is not `by`. Null: from its app, or from Featherbase. */
  from?: string | null
  /** The second line. */
  more?: string | null
  record?: RecordRef
  /** The app that sends it or that it is about, and an address by the rule of its sidebar's rows (isSidebarAddress). */
  app?: string
  page?: string
  /** The comment it is about, where that is a question. */
  question?: string
}
type Said = { kind: NoticeKind } | { kind: typeof APP_SAYS; subject: string }

const LONGEST = 140
const short = (words: string) => words.length > LONGEST ? `${words.slice(0, LONGEST - 1)}…` : words
const from = (notice: NewNotice) => notice.from === undefined ? notice.by : notice.from

/** Writes notices, and tells the people's open pages once they are saved. `live` says how, for a caller that commits in
 *  a way of its own (a job). */
export async function writeNotices(notices: readonly (NewNotice & Said)[], { tx = sql, live = whenSaved }: { tx?: typeof sql; live?: (people: string[]) => Promise<void> | void } = {}): Promise<void> {
  if (!notices.length) return
  const acting = await actingNames(tx)
  const names = await actorNames(notices.map(from))
  for (const notice of notices) {
    const who = acting ? `${acting.tester}, acting as ${acting.person},` : names.get(String(from(notice))) ?? 'Someone'
    // For whoever reads the Table itself: the list never uses it for these kinds.
    const words = notice.kind === APP_SAYS ? notice.subject : WORDS[notice.kind].replace('{link}', notice.record ? 'a record' : 'an app').replace('{app}', 'an app')
    const subject = notice.kind === APP_SAYS || from(notice) === null ? words : `${who} ${lowerFirst(words)}`
    await tx`insert into notification_log ${tx({
      row_id: randomBytes(5).toString('hex'), created_by: notice.by, updated_by: notice.by, for_user: notice.to, kind: notice.kind,
      subject: short(subject), body: notice.more || null, ref_table: notice.record?.table ?? null, ref_name: notice.record?.row_id ?? null,
      app: notice.app ?? null, page: notice.page ?? null, from_id: from(notice), acted_by: actingAs()?.tester ?? null, question: notice.question ?? null, read: false,
    } as never)}`
  }
  await live([...new Set(notices.map((notice) => notice.to))])
}
const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1)

/** Tells these people's open pages that their notices changed: never what they say. */
export const tellPages = (people: string[]) => { for (const person of people) publishUserEvent(person, 'notification') }
const whenSaved = (people: string[]) => afterDocumentCommit(async () => tellPages(people))

// ---- Read and unread ----

const gone = () => new AppError('NotFoundError', 'That notice is no longer there')
const askedSchema = z.union([
  z.object({ ids: z.array(z.string().min(1).max(LONGEST)).min(1).max(5000), read: z.boolean() }).strict(),
  z.object({ up_to: z.string().min(1).max(LONGEST), read: z.literal(true) }).strict(),
])

/** Marks some of a person's own notices, or all of them up to the newest one they were shown, so that one arriving
 *  meanwhile stays unread. Answers with those it changed, which is what undoing it sends back. Someone else's notice is
 *  one that was never there. */
export async function markNotices(user: string, body: unknown): Promise<{ ids: string[] }> {
  // The middleware refuses this already while viewing or acting as someone: they would miss the notice.
  if (viewingAs()) throw new AppError('PermissionError', NOT_WHILE_ACTING)
  const parsed = askedSchema.safeParse(body)
  if (!parsed.success) throw new AppError('ValidationError', 'Expected { ids, read } or { up_to, read: true }')
  const asked = parsed.data
  const mine = sql`for_user = ${user}`
  const which = 'ids' in asked ? sql`row_id = any(${asked.ids})`
    : sql`(created_at, row_id) <= (select n.created_at, n.row_id from notification_log n where n.row_id = ${asked.up_to} and n.for_user = ${user})`
  const [found] = await sql`select 1 from notification_log where ${mine} and ${which} limit 1`
  if (!found) throw gone()
  const changed = await sql`update notification_log set read = ${asked.read}, updated_at = now(), updated_by = ${user}
    where ${mine} and ${which} and read <> ${asked.read} returning row_id`
  if (changed.length) await whenSaved([user])
  return { ids: changed.map((row) => String(row.row_id)) }
}

/** A question was answered or closed: what asked it of anyone is read. Passed on: only what asked `person`. */
export async function settleQuestion(question: string, { person, tx = sql }: { person?: string; tx?: typeof sql } = {}): Promise<void> {
  const settled = await tx`update notification_log set read = true, updated_at = now() where question = ${question} and not read
    and kind = any(${SETTLED_WITH_IT}) ${person ? tx`and for_user = ${person}` : tx``} returning for_user`
  if (settled.length) await whenSaved([...new Set(settled.map((row) => String(row.for_user)))])
}
