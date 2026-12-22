// #1654: a record's comments and history, the same conversation in the Admin and on any package's page. It reads and
// writes through the page's PlatformCalls (platform.ts), as Tags does; the server decides who sees what, and what the
// person may do. Conversation.tsx draws it.
import { useMemo } from 'react'
import { Conversation, type ConversationComment, type ConversationPeople, type FollowMode } from './Conversation'
import { changesOf, plainFormat, type ChangeFormat, type RecordVersion } from './ConversationChanges'
import type { FoundMention, FoundPerson } from './ConversationParts'
import { Notice } from './Notice'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { rowCapabilitiesPath } from './Tags'

/** What every read of comments shows, for usePlatformChange. */
export const COMMENTS_TOPIC = 'comments'
/** Where one record's comments and changes are read. */
export const activityPath = (table: string, row: string) => `/api/activity/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** A record's comments and changes, as GET /api/activity gives them to this viewer. */
export interface RecordActivity {
  created?: { created_by?: string; author_name?: string; created_at?: string }
  comments: (ConversationComment & { updated_at: string })[]
  versions: RecordVersion[]
  follow: FollowMode
  people: ConversationPeople
}
interface TableDescription { enable_discussion?: boolean; columns: { column_name: string; label?: string | null; column_type: string; hidden?: boolean }[] }

/** One record's comments and history. `format`: how the page writes values, where it has its own way. */
export function Comments({ table, row, format }: { table: string; row: string; format?: ChangeFormat }) {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const activity = usePlatformRead<RecordActivity>(activityPath(table, row), { topics: [COMMENTS_TOPIC] })
  const may = usePlatformRead<{ comment?: boolean }>(rowCapabilitiesPath(table, row))
  const described = usePlatformRead<TableDescription>(`/api/table/${encodeURIComponent(table)}:meta`)
  // A Table may have its discussion switched off: what was said stays readable, and nothing more is offered.
  const open = described.data?.enable_discussion === true
  const words = useMemo(() => format ?? plainFormat(described.data?.columns), [format, described.data])

  if (!activity.data) return activity.error
    ? <Notice tone="negative">Comments and history could not be read.</Notice>
    : <p className="text-sm text-ink-muted">Loading…</p>

  const { comments, created, follow, people } = activity.data
  // A hidden column is the Table's own bookkeeping: that the record was edited is said, its values are not.
  const hidden = new Set(described.data?.columns.filter((column) => column.hidden).map((column) => column.column_name))
  const versions = activity.data.versions.map((version) => ({ ...version, data: version.data && { ...version.data, changed: version.data.changed?.filter(([column]) => !hidden.has(column)) } }))
  /** Sends a change; every place showing comments has the new answer when it resolves. */
  const sent = async (call: Promise<unknown>) => {
    // A refusal says why in the platform's words; anything else was not answered, and says no more than that.
    await call.catch((err: { status?: number }) => { throw err.status ? err : new Error('That did not go through. Try again.') })
    await changed(COMMENTS_TOPIC)
  }
  const save = (values: Record<string, unknown>) => sent(calls.post('/api/save_row', { table: 'Comment', row: values }))
  const on = `/api/conversation/${encodeURIComponent(table)}/${encodeURIComponent(row)}`
  const question = (id: string) => `/api/questions/${encodeURIComponent(id)}`
  const find = async <T,>(query: string, more = '') => (await calls.get<{ people: T[] }>(`${on}/people?q=${encodeURIComponent(query)}${more}`)).people
  return (
    <Conversation
      comments={open ? comments : comments.map((comment) => ({ ...comment, may: [] }))}
      changes={changesOf(versions, created, words, people)} follow={follow} people={people}
      mayComment={open && may.data?.comment === true}
      onComment={(comment) => save({ ref_table: table, ref_name: row, ...comment })}
      onReply={(id, reply) => save({ ref_table: table, ref_name: row, reply_to: id, ...reply })}
      onEdit={(id, edit) => save({ row_id: id, updated_at: comments.find((c) => c.row_id === id)!.updated_at, ...edit })}
      onPassOn={(id, pass) => sent(calls.post(`${question(id)}/pass_on`, pass))}
      onClose={(id) => sent(calls.post(`${question(id)}/close`))}
      onFollow={(mode) => sent(calls.post(`${on}/follow`, { mode }))}
      findPeople={(query) => find<FoundPerson>(query)}
      findMentions={(query) => find<FoundMention>(query, '&for=mention')}
    />
  )
}
