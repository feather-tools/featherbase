// Reads beyond one GET (platform.ts), for the kit's list (#1665): several at once, when how many is known only while
// drawing; a question asked by POST; and rows' names, asked in batches. They are kept in the same store as
// usePlatformRead's, so they share its answers and stay as fresh: a change to a topic, the window's focus and a change
// of person read them again.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react'
import { storeOf, usePlatform, type PlatformCalls } from './platform'

/** One read as it stands: its last answer, and its refusal if the newest try was refused. */
export interface PlatformAnswer<T> { data: T | undefined; error: Error | undefined }

/** The error to show for a read: an answer already shown stays when a later read merely fails (a dropped connection as
 *  the window regains focus, an answer cut off); a refusal takes it away. */
export function standingError(data: unknown, error: Error | undefined): Error | undefined {
  const status = (error as { status?: number } | undefined)?.status
  return data !== undefined && !(status && status >= 400 && status < 500) ? undefined : error
}

interface Question { key: string; topics?: readonly string[]; ask?: () => Promise<unknown> }

function useQuestions<T>(questions: Question[]): { answers: PlatformAnswer<T>[]; refresh: () => void } {
  const store = storeOf(usePlatform())
  const keys = JSON.stringify(questions.map((q) => q.key))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reads = useMemo(() => questions.map((q) => store.entry(q.key, q.topics, q.ask)), [store, keys])
  const subscribe = useMemo(() => (changed: () => void) => {
    for (const read of reads) read.listeners.add(changed)
    return () => {
      for (const read of reads) read.listeners.delete(changed)
      // One more question asked is a new subscription, which keeps the others shown: only a read nobody took up again
      // is read afresh when next shown.
      queueMicrotask(() => { for (const read of reads) if (!read.listeners.size) read.stale = true })
    }
  }, [reads])
  // The entries are changed in place; this stamp is what React compares.
  useSyncExternalStore(subscribe, () => reads.map((r) => `${r.seen}:${r.out ? 1 : 0}:${r.stale ? 1 : 0}`).join())
  useEffect(() => {
    for (const read of reads) if (read.seen === 0 || read.stale) void store.load(read.path, false)
  })
  return {
    answers: reads.map((r) => ({ data: r.data as T | undefined, error: r.error })),
    refresh: () => { for (const read of reads) void store.load(read.path) },
  }
}

/** Several GETs, in the order asked, each shared with every component that reads the same path. */
export function usePlatformReads<T>(paths: string[], topics?: readonly string[]): PlatformAnswer<T>[] {
  return useQuestions<T>(paths.map((path) => ({ key: path, topics }))).answers
}

/** Questions the platform answers by POST (a count, a grouped count): reads all the same, asked again as one is. */
export function usePlatformAsks<T>(asks: { path: string; body: unknown }[], topics?: readonly string[]): PlatformAnswer<T>[] {
  const calls = usePlatform()
  return useQuestions<T>(asks.map(({ path, body }) => ({
    key: `POST ${path} ${JSON.stringify(body)}`, topics, ask: () => calls.post(path, body),
  }))).answers
}

export interface RowRef { table: string; row_id: string }
const refKey = (r: RowRef) => `${r.table}\u0000${r.row_id}`

/** The platform names at most this many rows in one request. */
const NAMES_AT_ONCE = 100
interface Waiting { ref: RowRef; answer: ((title: string | null) => void)[]; refuse: ((error: unknown) => void)[] }
const waiting = new WeakMap<PlatformCalls, Map<string, Waiting>>()

/** One row's title for this person, null when they may not read it. Every title asked for together goes in one POST. */
function askTitle(calls: PlatformCalls, ref: RowRef): Promise<string | null> {
  return new Promise((answer, refuse) => {
    let batch = waiting.get(calls)
    if (!batch) {
      waiting.set(calls, batch = new Map())
      queueMicrotask(() => {
        const all = [...waiting.get(calls)!.values()]
        waiting.delete(calls)
        for (let i = 0; i < all.length; i += NAMES_AT_ONCE) {
          const some = all.slice(i, i + NAMES_AT_ONCE)
          calls.post<{ titles?: (RowRef & { title: string })[]; late?: string[] }>('/api/row_titles', { rows: some.map((w) => w.ref) }).then((got) => {
            const titles = new Map((got?.titles ?? []).map((t) => [refKey(t), t.title]))
            for (const w of some) {
              // #1960: its app was or is being updated under this page: whether the person may read the row isn't known.
              if (got?.late?.includes(w.ref.table)) w.refuse.forEach((r) => r(new Error('The name could not be read because of an update')))
              else w.answer.forEach((a) => a(titles.get(refKey(w.ref)) ?? null))
            }
          }, (error: unknown) => { for (const w of some) w.refuse.forEach((r) => r(error)) })
        }
      })
    }
    const one = batch.get(refKey(ref)) ?? { ref, answer: [], refuse: [] }
    one.answer.push(answer)
    one.refuse.push(refuse)
    batch.set(refKey(ref), one)
  })
}

/** These rows' titles for this person, in the same order: undefined while one comes or when it could not be read,
 *  null when they may not read the row. */
export function useRowTitles(refs: RowRef[]): (string | null | undefined)[] {
  const calls = usePlatform()
  return useQuestions<string | null>(refs.map((ref) => ({
    key: `title ${refKey(ref)}`, topics: [`list:${ref.table}`], ask: () => askTitle(calls, ref),
  }))).answers.map((a) => a.data)
}

/** The titles of any number of rows at once, for a file: by `table` and `row_id` as titleKey joins them, null for a row
 *  this person may not read. Rejects when one could not be asked. */
export async function readRowTitles(calls: PlatformCalls, refs: RowRef[]): Promise<Map<string, string | null>> {
  const each = new Map(refs.map((ref) => [refKey(ref), ref]))
  return new Map(await Promise.all([...each].map(async ([key, ref]) => [key, await askTitle(calls, ref)] as const)))
}
export const titleKey = refKey

/** One GET that keeps its last answer drawn while the next path's comes, and is read again when `refreshedAt` (when a
 *  screen last read the rows it goes with) moves on. `about` says whose answer it is: another's is never kept. */
export function useSteadyRead<T>(path: string | null, { topics, about = '', refreshedAt = 0 }: { topics?: readonly string[]; about?: string; refreshedAt?: number }): PlatformAnswer<T> {
  const { answers: [now], refresh } = useQuestions<T>(path === null ? [] : [{ key: path, topics }])
  const last = useRef<{ about: string; data: T } | undefined>(undefined)
  if (now?.data !== undefined) last.current = { about, data: now.data }
  const seenAt = useRef(refreshedAt)
  useEffect(() => {
    const was = seenAt.current
    seenAt.current = refreshedAt
    if (was && was !== refreshedAt) refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshedAt])
  // Where the next read is refused, the last one's answer was to another question: it is not drawn as this one's.
  const kept = !now?.error && last.current?.about === about ? last.current.data : undefined
  return { data: now?.data ?? kept, error: now?.error }
}

/** The address of a page of a Table's rows, as this person may read them. */
export function rowsPath(table: string, ask: {
  filters?: unknown[]; fields?: string[]; order_by?: string; limit_start?: number; limit_page_length?: number
}): string {
  const query = new URLSearchParams()
  if (ask.filters?.length) query.set('filters', JSON.stringify(ask.filters))
  if (ask.fields?.length) query.set('fields', JSON.stringify(ask.fields))
  if (ask.order_by) query.set('order_by', ask.order_by)
  if (ask.limit_start != null) query.set('limit_start', String(ask.limit_start))
  if (ask.limit_page_length != null) query.set('limit_page_length', String(ask.limit_page_length))
  return `/api/table/${encodeURIComponent(table)}${query.size ? `?${query}` : ''}`
}

export const metaPath = (table: string) => `/api/table/${encodeURIComponent(table)}:meta`
export const backlinksPath = (table: string) => `/api/table/${encodeURIComponent(table)}:backlinks`
