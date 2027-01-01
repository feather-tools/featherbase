// #1997: how many queries a call made, and how long it waited for the database. The client publishes every query it sends
// (Node's diagnostics channels, `postgres:query`), on the async context of whoever asked, so the count belongs to the
// call in hand: no query changes, no caller passes a counter along, and a query written tomorrow is counted too.
import { AsyncLocalStorage } from 'node:async_hooks'
import { tracingChannel } from 'node:diagnostics_channel'
import { _getRootSql } from './db'

/** What one call, or one run of a job, asked of Featherbase's own database. */
export class QueryCount {
  queries = 0
  private open = 0
  private openSince = 0
  private waited = 0
  /** `keep` is given each query's text: for a test, which says what was asked. The Request Log never has it. */
  constructor(private readonly keep?: (text: string) => void) {}

  /** The time with a query under way, so queries awaited together are not added up. It includes the wait for a free
   *  connection, and opening and ending transactions, which are not counted as queries. */
  get databaseMs(): number {
    return this.waited + (this.open ? performance.now() - this.openSince : 0)
  }

  started(text: string): void {
    if (this.open++ === 0) this.openSince = performance.now()
    if (TRANSACTION.test(text)) return
    this.queries++
    this.keep?.(text)
  }

  ended(): void {
    if (--this.open === 0) this.waited += performance.now() - this.openSince
  }
}

// How many of these a call makes says how it is nested, not what it asks.
const TRANSACTION = /^\s*(begin|commit|rollback|savepoint|release)\b/i

// The counts a query adds to: the call's own, and those of the calls it was made inside of.
const counting = new AsyncLocalStorage<readonly QueryCount[]>()

/** Count into `count` what `fn` asks. Inside another count, both count it. */
export function countingQueries<T>(count: QueryCount, fn: () => T): T {
  return counting.run([...(counting.getStore() ?? []), count], fn)
}

/** What `fn` asks is not the call's own, and is counted for nobody. */
export function uncounted<T>(fn: () => T): T {
  return counting.exit(fn)
}

/** What the client publishes for a query, of what is used here. */
export interface PublishedQuery { query: string | null; database: string }

// A data source on PostgreSQL uses the same client; it reads another database.
const ours = (_getRootSql().options as unknown as { database: string }).database
export const isOurs = (published: PublishedQuery): boolean => published.database === ours
const underWay = new WeakMap<object, readonly QueryCount[]>()

tracingChannel<PublishedQuery, PublishedQuery>('postgres:query').subscribe({
  start(published) {
    const counts = counting.getStore()
    if (!counts || !isOurs(published)) return
    underWay.set(published, counts)
    for (const count of counts) count.started(published.query ?? '')
  },
  asyncEnd(published) {
    for (const count of underWay.get(published) ?? []) count.ended()
  },
  end() {},
  asyncStart() {},
  error() {},
})
