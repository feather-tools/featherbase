// #1814: the reads of a scope provider asked about many people at once. Each person's run still reads one thing at a
// time; once every run waits (or none has moved for a moment), the waiting reads are answered together: one that several ask for is read
// once, and lists that differ only in whose rows they want ("person = X") become one list, handed out by that column.
// Every run gets exactly the rows its own list would have read, in the same order.
import type { AppScopeProviderContext } from 'shared'

type ListArgs = NonNullable<Parameters<AppScopeProviderContext['documents']['list']>[1]>
type Row = Record<string, unknown>
type Answer = { json: string } | { error: unknown }
/** A list's filter that names whose rows it wants. */
interface Slot { at: number; column: string; values: string[] }
interface Listing { key: string; table: string; args: ListArgs; slot: Slot | null }
interface Ask { key: string; work: Listing | (() => Promise<unknown>); settle: (answer: Answer) => void }

/** The most rows one list answers with (getList's own limit). */
const MOST_ROWS = 500
/** How long the waiting reads wait for the runs still busy. A run may itself wait for another's (a promise or a lock
 *  kept in the provider), so they never wait for good: answered early, a read is only shared by fewer. */
const STALL_MS = 5

/** What tells two reads apart, down to a value JSON alone would lose (undefined and NaN both read as null). */
const keyOf = (parts: unknown) => JSON.stringify(parts, (_name, value: unknown) =>
  value === undefined || typeof value === 'bigint' || (typeof value === 'number' && !Number.isFinite(value)) ? `\u0000${typeof value} ${String(value)}` : value)

function slotOf(args: ListArgs): Slot | null {
  if (args.limit_start || !Array.isArray(args.filters)) return null
  // A limit no list accepts (2.5, NaN) is left to the list to refuse.
  if (!Number.isInteger(Math.min(args.limit_page_length ?? 20, MOST_ROWS))) return null
  for (const [at, filter] of args.filters.entries()) {
    const [column, operator, value] = (Array.isArray(filter) ? filter : []) as unknown as [string, string, unknown]
    const values = operator === '=' ? [value] : operator === 'in' && Array.isArray(value) ? value : []
    if (values.length && values.every((v) => typeof v === 'string')) return { at, column, values: values as string[] }
  }
  return null
}

export interface SharedScopeReads {
  list(table: string, args: ListArgs): Promise<Row[]>
  /** Any other read, done once for everyone who asks for the same `key`. */
  once<T>(key: readonly unknown[], work: () => Promise<T>): Promise<T>
  /** One person's run has ended: the others no longer wait for it. */
  done(): void
}

/** Shared reads for `running` people's runs, each asking for one read at a time and then `done`. */
export function sharedScopeReads(running: number, read: (table: string, args: ListArgs) => Promise<Row[]>): SharedScopeReads {
  const answers = new Map<string, Answer>()
  let waiting: Ask[] = []
  let answering = false
  let stall: ReturnType<typeof setTimeout> | undefined

  async function answer(key: string, work: () => Promise<unknown>) {
    try { answers.set(key, { json: JSON.stringify(await work()) }) } catch (error) { answers.set(key, { error }) }
  }

  /** Lists alike but for whose rows they want, as one list. */
  async function answerLists(lists: Listing[]): Promise<void> {
    const [{ key, table, args, slot }] = lists
    if (lists.length === 1 || !slot) return answer(key, () => read(table, args))
    const { at, column } = slot
    const wanted = args.fields?.length ? args.fields : ['row_id']
    const anyones = new Set(lists.flatMap((list) => list.slot!.values))
    const filters = args.filters!.map((filter, i) => (i === at ? [column, 'in', [...anyones]] : filter)) as ListArgs['filters']
    let rows: Row[]
    try {
      rows = await read(table, { ...args, filters, fields: [...new Set([...wanted, column])], limit_page_length: MOST_ROWS })
    } catch (error) {
      for (const list of lists) answers.set(list.key, { error })
      return
    }
    // A full answer may have left rows out: ask for fewer people's at a time, down to each list on its own.
    if (rows.length >= MOST_ROWS) {
      const half = Math.ceil(lists.length / 2)
      await answerLists(lists.slice(0, half))
      return answerLists(lists.slice(half))
    }
    // A column that does not match as plain text (a number, a date) cannot be handed out by its text.
    if (!rows.every((row) => anyones.has(row[column] as string))) {
      for (const list of lists) await answerLists([list])
      return
    }
    for (const list of lists) {
      const theirs = new Set(list.slot!.values)
      const limit = Math.max(args.limit_page_length ?? 20, 1)
      await answer(list.key, async () => rows.filter((row) => theirs.has(row[column] as string)).slice(0, limit)
        .map((row) => (wanted.includes(column) ? row : { ...row, [column]: undefined })))
    }
  }

  /** Answer what waits: at once when every run still going waits, or when nothing has moved for a moment. */
  function next(): void {
    clearTimeout(stall)
    if (answering || !waiting.length) return
    if (waiting.length >= running) void answerWaiting()
    else stall = setTimeout(() => void answerWaiting(), STALL_MS)
  }

  /** One read at a time, whoever asks meanwhile. */
  async function answerWaiting(): Promise<void> {
    answering = true
    const asks = waiting
    waiting = []
    const lists = new Map<string, Listing[]>()
    for (const { key, work } of new Map(asks.map((ask) => [ask.key, ask])).values()) {
      if (answers.has(key)) continue // answered while this one waited
      if (typeof work === 'function') { await answer(key, work); continue }
      const { table, args, slot } = work
      const alike = slot ? keyOf([table, { ...args, filters: args.filters!.map((filter, i) => (i === slot.at ? [slot.column] : filter)) }]) : key
      lists.set(alike, [...(lists.get(alike) ?? []), work])
    }
    for (const alike of lists.values()) await answerLists(alike)
    for (const { key, settle } of asks) settle(answers.get(key)!)
    answering = false
    next()
  }

  async function ask(key: string, work: Ask['work']): Promise<unknown> {
    const given = answers.get(key) ?? await new Promise<Answer>((settle) => {
      waiting.push({ key, work, settle })
      next()
    })
    if ('error' in given) throw given.error
    return JSON.parse(given.json) // each run gets rows of its own
  }

  return {
    list: (table, args) => {
      const key = keyOf(['list', table, args])
      return ask(key, { key, table, args, slot: slotOf(args) }) as Promise<Row[]>
    },
    once: <T>(key: readonly unknown[], work: () => Promise<T>) => ask(keyOf(key), work) as Promise<T>,
    done() {
      running--
      next()
    },
  }
}
