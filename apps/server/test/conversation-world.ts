// #1654: the made-up people and records every conversation test uses. Asha, Ravi and Dev can open both Tables and
// comment; Meena can comment but opens neither.
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { grantRole, makeTable } from './fixtures'
import { sql } from '../src/db'

export const ORDER = 'Conv Order'
export const STORE = 'Conv Store'
const COMMENTER = 'Conv Commenter'
export const READER = 'Conv Reader'

export interface Shaped {
  row_id: string; content: string; created_by: string; author_name: string; kind: string; reply_to: string | null; reply_as: string | null
  question: null | { state: string; no_longer_needed: null | { words: string | null }; with: { row_id: string; name: string }; needed_by: string | null; overdue: boolean; passes: { from: { name: string }; to: { name: string }; words: string | null }[] }
  may: string[]
  /** #1955: the agent that wrote it, and who of the two others changed it since. */
  agent?: { token_id: string; token_label: string }
  edited?: { agent: { token_id: string; token_label: string } } | { by_hand: true }
}
export interface Collected { total: number; counts: Record<'to_me' | 'asked' | 'notes' | 'decisions', number>; people: Record<string, { can_open: boolean }>; items: (Shaped & { record: { table: string; row_id: string; title: string }; replies: Shaped[] })[] }

export async function conversationWorld(admin: TestClient, createUser: CreateUserFn) {
  for (const name of [ORDER, STORE]) await makeTable(admin, { name, title_column: 'title', columns: ['title'] })
  await grantRole(admin, { role: COMMENTER, table: 'Comment', can_read: true, can_create: true, can_write: true, can_delete: true })
  await grantRole(admin, { role: READER, table: [ORDER, STORE], can_read: true })
  const person = (fullName: string, roles: string[]) => createUser({ email: `${fullName.split(' ')[0]!.toLowerCase()}-1654@example.test`, fullName, roles })
  const people = {
    asha: await person('Asha Rao', [COMMENTER, READER]), ravi: await person('Ravi Nair', [COMMENTER, READER]),
    dev: await person('Dev Pillai', [COMMENTER, READER]), meena: await person('Meena Joseph', [COMMENTER]),
  }
  await sql`update person set username = 'ravi-1654' where row_id = ${people.ravi.user!}`
  const made = async (table: string, title: string) => (await admin.post<{ row_id: string }>('/api/save_row', { table, row: { title } })).row_id
  const racks = { table: ORDER, row_id: await made(ORDER, 'Racks') }
  const lakeside = { table: STORE, row_id: await made(STORE, 'Lakeside') }
  return { admin, ...people, racks, lakeside }
}
export type Place = { table: string; row_id: string }

const at = (record: Place) => `${encodeURIComponent(record.table)}/${encodeURIComponent(record.row_id)}`

export const say = async (who: TestClient, record: Place, content: string, more: Record<string, unknown> = {}) =>
  (await who.post<{ row_id: string }>('/api/save_row', { table: 'Comment', row: { ref_table: record.table, ref_name: record.row_id, content, ...more } })).row_id
export const yesterday = () => new Date(Date.now() - 36 * 3_600_000).toISOString().slice(0, 10)
/** Asks a question. `needed_by` a day that has passed: it was asked before that day, as nobody can ask it now. */
export async function ask(who: TestClient, record: Place, of: TestClient, content: string, { needed_by, ...more }: Record<string, unknown> = {}) {
  const passed = typeof needed_by === 'string' && needed_by <= yesterday()
  const question = await say(who, record, content, { kind: 'Question', asked_of: of.user, ...more, ...(needed_by !== undefined && !passed && { needed_by }) })
  if (passed) await sql`update comment set needed_by = ${needed_by} where row_id = ${question}`
  return question
}
export const answer = (who: TestClient, record: Place, question: string, content: string) => say(who, record, content, { reply_to: question })
export const passOn = (who: TestClient, question: string, to: TestClient, words?: string) => who.post(`/api/questions/${question}/pass_on`, { to: to.user, words })
export const close = (who: TestClient, question: string) => who.post(`/api/questions/${question}/close`, {})
/** Closes a question nobody answered; `words` say why, and may be empty. */
export const closeUnanswered = (who: TestClient, question: string, words = '') => who.post(`/api/questions/${question}/close`, { no_longer_needed: words })
export const follow = (who: TestClient, record: Place, mode: string) => who.post(`/api/conversation/${at(record)}/follow`, { mode })

export const activity = (who: TestClient, record: Place) => who.get<{ comments: Shaped[]; follow: string; people: Record<string, { can_open: boolean; name?: string; label?: { code?: string } }>; versions: { data: { changed: [string, unknown, unknown][] } }[] }>(`/api/activity/${at(record)}`)
export const seen = async (who: TestClient, record: Place) => (await activity(who, record)).comments
export const one = async (who: TestClient, record: Place, content: string) => (await seen(who, record)).find((c) => c.content === content)
export const collected = (who: TestClient, list: string, more: Record<string, string> = {}) => who.get<Collected>(`/api/questions_and_notes?${new URLSearchParams({ list, ...more })}`)
export const waiting = async (who: TestClient) => (await who.get<{ count: number }>('/api/questions_and_notes/waiting')).count

/** What each notice to this person says, in alphabetical order: one test's rows share a moment. */
export const toldOf = async (who: TestClient) => (await sql`select subject from notification_log where for_user = ${who.user!}`).map((n) => String(n.subject)).sort()
/** Takes away what lets this person open the orders and stores. */
export const loseAccess = (who: TestClient) => sql`delete from has_role where parent = ${who.user!} and role = ${READER}`
