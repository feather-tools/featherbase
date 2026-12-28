// #1669: the bell. Every notice is written by `writeNotices` and read by `noticesOf` (notice-list.ts). A notice keeps what happened in
// parts: its kind, who it is from, the record or page, the app and a second line. WORDS turns the parts into the row its
// reader sees, when they read it, so a record is called by its name today and is left out once they can't open it.
import { randomBytes } from 'node:crypto'
import { actingNames } from './acting-note'
import { afterDocumentCommit } from './action-transaction'
import { actorNames } from './actor-names'
import { sql } from './db'
import { publishUserEvent } from './realtime'
import type { RecordRef } from './record-titles'
import { actingAs } from './view-as-context'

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
    const subject = notice.kind === APP_SAYS ? notice.subject : `${who} ${lowerFirst(WORDS[notice.kind].replace('{link}', 'a record'))}`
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
