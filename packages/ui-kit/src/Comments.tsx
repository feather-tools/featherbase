// #1654: a record's comments and history, the same conversation in the Admin and on any app's page. It reads and
// writes through the page's PlatformCalls (platform.ts), as Tags does; the server decides who sees what, and what the
// person may do. Conversation.tsx draws it.
import { useEffect, useMemo, useRef, useState } from 'react'
import { Conversation, type ConversationComment, type ConversationPeople, type FollowMode } from './Conversation'
import { changesOf, plainFormat, type ChangeFormat, type ChangeWords, type RecordVersion } from './ConversationChanges'
import type { FoundMention, FoundPerson } from './ConversationParts'
import { Notice } from './Notice'
import { filesPath, useFileCalls, type RecordFile } from './Files'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { rowCapabilitiesPath } from './Tags'
import { unsentWords } from './unsent-words'

/** What every read of comments shows, for usePlatformChange. */
export const COMMENTS_TOPIC = 'comments'
/** Where one record's comments and changes are read. */
export const activityPath = (table: string, row: string) => `/api/activity/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** A record's comments and changes, as GET /api/activity gives them to this viewer. */
export interface RecordActivity {
  created?: { created_by?: string; author_name?: string; created_at?: string }
  comments: ConversationComment[]
  versions: RecordVersion[]
  /** The files put on the record, but not one chosen for a column of it. */
  files?: RecordFile[]
  follow: FollowMode
  people: ConversationPeople
  /** Whose answer this is: the sign-in, and the person it looks as (#1777). */
  viewer?: string
  /** Whose own entries are "Me": the person looking, or the one they act or view as. */
  me?: string
}
interface TableDescription { enable_discussion?: boolean; enable_files?: boolean; columns: { column_name: string; label?: string | null; column_type: string }[] }

/** Reads a record's history, and what the person may do on it, again when the record's own last change moves on. */
export function useRecordChanged(table: string, row: string, changedAt: string | null | undefined) {
  const changed = usePlatformChange()
  const seen = useRef({ record: '', at: changedAt })
  useEffect(() => {
    const record = activityPath(table, row)
    if (seen.current.record === record && seen.current.at && changedAt && seen.current.at !== changedAt) void changed(record, rowCapabilitiesPath(table, row))
    seen.current = { record, at: changedAt }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `changed` is a new function each render
  }, [table, row, changedAt])
}

/** What a person does with a record's comments, as the platform's calls. Every place showing comments has the new
 *  answer when one resolves. */
export function useCommentActions() {
  const calls = usePlatform()
  const changed = usePlatformChange()
  return ({ table, row_id }: { table: string; row_id: string }) => {
    const sent = async <T,>(call: Promise<T>): Promise<T> => {
      // A refusal says why in the platform's words; anything else was not answered, and says no more than that.
      const done = await call.catch((err: { status?: number }) => { throw err.status ? err : new Error('That did not go through. Try again.') })
      await changed(COMMENTS_TOPIC)
      return done
    }
    const save = (values: Record<string, unknown>) => sent(calls.post<{ reply_as?: string | null }>('/api/save_row', { table: 'Comment', row: values }))
    const on = `/api/conversation/${encodeURIComponent(table)}/${encodeURIComponent(row_id)}`
    const question = (id: string) => `/api/questions/${encodeURIComponent(id)}`
    const find = async <T,>(query: string, more = '') => (await calls.get<{ people: T[] }>(`${on}/people?q=${encodeURIComponent(query)}${more}`)).people
    return {
      onComment: (comment: object) => save({ ref_table: table, ref_name: row_id, ...comment }),
      onReply: (id: string, reply: object) => save({ ref_table: table, ref_name: row_id, reply_to: id, ...reply }),
      onEdit: (comment: ConversationComment, edit: object) => save({ row_id: comment.row_id, updated_at: comment.updated_at, ...edit }),
      onPassOn: (id: string, pass: object) => sent(calls.post(`${question(id)}/pass_on`, pass)),
      onClose: (id: string, no_longer_needed?: string) => sent(calls.post(`${question(id)}/close`, { no_longer_needed })),
      onMakeTicket: (id: string, title: string) => sent(calls.post(`/api/comments/${encodeURIComponent(id)}/ticket`, { title })),
      onFollow: (mode: FollowMode) => sent(calls.post(`${on}/follow`, { mode })),
      findPeople: (query: string) => find<FoundPerson>(query),
      findMentions: (query: string) => find<FoundMention>(query, '&for=mention'),
    }
  }
}

/** One record's comments and history. `changedAt`: the record's updated_at where the page has it, so a change made
 *  elsewhere on the page shows here at once. `words`: a column or value
 *  the page has its own name for. `format`: how the page writes every value, where it has its own way.
 *  `start`: for a page whose record is made by the first thing said about it (#2009). While `row` is null there is
 *  nothing to read, and `start` makes the record and answers its id. Give each such record a `key` of its own. */
export function Comments({ row, start, ...rest }: CommentsOf & { row: string | null; start?: () => Promise<string> }) {
  const [started, setStarted] = useState<string | null>(null)
  const id = row ?? started
  return id === null ? <NothingSaid table={rest.table} start={start} onStarted={setStarted} /> : <RecordComments {...rest} row={id} />
}
interface CommentsOf { table: string; changedAt?: string | null; words?: ChangeWords; format?: ChangeFormat }

/** The panel of a record not made yet. What a person is writing stays until it is saved, so the record's own comments
 *  take its place only then; one made for words that were refused is used for the next try. */
function NothingSaid({ table, start, onStarted }: { table: string; start?: () => Promise<string>; onStarted: (row: string) => void }) {
  const commentActions = useCommentActions()
  const made = useRef<Promise<string> | null>(null)
  const on = async () => {
    const row_id = await (made.current ??= start!().catch((err) => { made.current = null; throw err }))
    return { row_id, ...commentActions({ table, row_id }) }
  }
  const first = async (act: (record: Awaited<ReturnType<typeof on>>) => Promise<unknown>) => { const record = await on(); await act(record); onStarted(record.row_id) }
  const none = async () => undefined
  return (
    <Conversation comments={[]} changes={[]} follow="Only When Named" mayComment={start !== undefined}
      onComment={(comment) => first((record) => record.onComment(comment))} onFollow={(mode) => first((record) => record.onFollow(mode))}
      findPeople={async (query) => (await on()).findPeople(query)} findMentions={async (query) => (await on()).findMentions(query)}
      onReply={none} onEdit={none} onPassOn={none} onClose={none} onMakeTicket={none}
    />
  )
}

function RecordComments({ table, row, changedAt, words: own, format }: CommentsOf & { row: string }) {
  const commentActions = useCommentActions()
  useRecordChanged(table, row, changedAt)
  // Its tags are part of its history: whoever changes one, this page's own included, is heard live.
  const activity = usePlatformRead<RecordActivity>(activityPath(table, row), { topics: [COMMENTS_TOPIC, filesPath(table, row)], live: { table, row } })
  const { attach, remove, open: openFile } = useFileCalls(table, row)
  const may = usePlatformRead<{ comment?: boolean; upload?: boolean }>(rowCapabilitiesPath(table, row))
  const described = usePlatformRead<TableDescription>(`/api/table/${encodeURIComponent(table)}:meta`)
  // A Table may have its discussion switched off: what was said stays readable, and nothing more is offered.
  const open = described.data?.enable_discussion === true
  const words = useMemo(() => {
    const plain = format ?? plainFormat(described.data?.columns)
    return own ? { ...plain, label: (column: string) => own.label?.(column) ?? plain.label(column), value: (column: string, value: unknown) => own.value?.(column, value) ?? plain.value(column, value) } : plain
  }, [format, own, described.data])

  const viewer = activity.data?.viewer
  const unsent = useMemo(() => unsentWords(viewer, table, row), [viewer, table, row])

  if (!activity.data) return activity.error
    ? <Notice tone="negative">Comments and history could not be read.</Notice>
    : <p className="text-sm text-ink-muted">Loading…</p>

  const { comments, versions, created, follow, people, files = [] } = activity.data
  // A file is part of what people say, so a Table that offers comments takes files here, even one with no Attachments of
  // its own. The server says who may add one.
  const takesFiles = (open || described.data?.enable_files === true) && may.data?.upload === true
  const { onComment, ...actions } = commentActions({ table, row_id: row })
  return (
    // what is being written belongs to its record and its writer: another of either starts with their own
    <Conversation key={`${viewer}/${table}/${row}`} unsent={unsent}
      comments={open ? comments : comments.map((comment) => ({ ...comment, may: [] }))}
      changes={changesOf(versions, created, words, people)} follow={follow} people={people}
      mayComment={open && may.data?.comment === true} me={activity.data.me}
      files={{ files, open: openFile, ...(takesFiles && { attach, remove }) }}
      onComment={onComment} {...actions}
    />
  )
}
