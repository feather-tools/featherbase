import postgres from 'postgres'
import { config } from './config'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { qualifyPlatformSql } from './platform-schema'

export type Sql = postgres.Sql<Record<string, never>>
export type TxSql = postgres.TransactionSql<Record<string, never>>

/** Server NOTICEs (an `if exists` that found nothing, …) are not worth a log line. */
export function ignoreNotice(): void {}

// #541: a whole-number (Int) column is a bigint, and the client hands bigint
// back as text by default, so a saved 13 read back as '13'. Parse it as a
// number; a value past the safe-integer range stays text rather than
// silently losing digits (a save can't write one — Int is bounded there).
// Currency (numeric) stays text on purpose: its precision exceeds a float.
export const BIGINT_AS_NUMBER = {
  to: 20,
  from: [20],
  serialize: (value: unknown) => String(value),
  parse: (text: string) => {
    const n = Number(text)
    return Number.isSafeInteger(n) ? n : text
  },
}

/** Connections to the database, for everything but the app locks (app-lifecycle.ts) and `whileLocked`'s. They are opened
 *  as they are needed, so a quiet server holds few. */
const CONNECTIONS = config.databasePoolSize
/** The most that may hold a lock of one kind at once: the app lock (app-lifecycle.ts), and `whileLocked`'s. Ten, of twenty. */
export const LOCK_CONNECTIONS = Math.floor(CONNECTIONS / 2)

// #2025: with `prepare: false` the client asked Postgres for the types of a statement's values, waited, and only then
// sent them: two trips for every statement with a value. It now remembers the types Postgres gave a statement's text,
// and sends the statement and its values together from the second use on (patches/postgres@4.0.0.patch, `recall`).
// Nothing is prepared, so no plan can go stale (META-004). What it remembers may go out of date (another server changes
// a column), so a statement goes in one trip only where that cannot change the result: text, numbers, true or false,
// nothing and lists of text. A date, JSON and a number written as text are asked as before. The client forgets what it
// knows when it sends a statement that may change a Table; a statement Postgres refuses from remembered types is asked
// the old way. DATABASE_REMEMBER_TYPES=false switches it off. The client of a Data Source never has it.
export const ONE_TRIP = { remember_types: config.databaseRememberTypes }

// The custom type widens the client's generic; the app's Sql type stays the plain one.
const root = postgres(config.databaseUrl, {
  max: CONNECTIONS,
  onnotice: ignoreNotice,
  types: { bigint: BIGINT_AS_NUMBER },
  // META-004: schema sync ALTERs tables at runtime. Cached prepared
  // statements on warm pooled connections then fail with PG 0A000
  // ("cached plan must not change result type") on their next use, so
  // statement caching must stay off in a system that changes its own DDL.
  prepare: false,
  ...ONE_TRIP,
}) as unknown as Sql

// Test sandbox seam (Ecto SQL Sandbox pattern): the exported `sql` delegates
// to the real pool by default; a test harness can swap in a transaction
// handle so every query in the process runs inside one transaction that the
// harness rolls back. While sandboxed, app-level `sql.begin` calls must
// become SAVEPOINTs — a real BEGIN/COMMIT on the sandbox connection would
// commit the outer test transaction.
let delegate: Sql = root
const transactions = new AsyncLocalStorage<Sql>()

// A single SQL connection has a savepoint stack, not parallel sibling scopes.
// Track ownership separately from SQL routing: a lock-only sql.begin must
// still leave global sql outside that transaction (table-copy/source I/O).
interface TransactionScope {
  client: TxSql
  session: object
  open: boolean
  /** How many transactions on connections of their own this one was opened inside of. */
  depth: number
  child?: Promise<unknown>
}
const scopes = new WeakMap<object, TransactionScope>()
const owners = new AsyncLocalStorage<TransactionScope>()

async function ownedTransaction<T>(client: TxSql, fn: (tx: TxSql) => T | Promise<T>, session: object, depth: number): Promise<T> {
  const scope: TransactionScope = { client, session, open: true, depth }
  scopes.set(client, scope)
  return owners.run(scope, async () => {
    let failed = false
    let original: unknown
    let result: T | undefined
    try {
      const work = fn(client)
      result = await (Array.isArray(work) ? Promise.all(work) : work) as T
    }
    catch (error) { failed = true; original = error }
    scope.open = false
    // Never roll back/release a parent while an unawaited child is running.
    // Join it, then refuse the composition rather than commit partial work.
    const child = scope.child
    if (child) {
      await child.catch(() => {})
      if (!failed) throw new Error('Nested transaction helpers must be awaited sequentially')
    }
    if (failed) throw original
    return result as T
  })
}

// A transaction holds a connection until it ends, and much of what it runs asks on another one: `sql` inside a
// `sql.begin` is not part of it, nor is a transaction opened there. Were every connection held by a transaction that waits
// for another, none could end, and the server would answer nobody again. So fewer may be open at once than there are
// connections, at each depth: the first number for those opened on their own, the next for those opened inside one of them.
// What is left over is always free to answer. The others wait their turn, holding nothing.
//
// So a slow write holds its place for as long as it runs, and five of them hold up every other write; reads go on. And a
// transaction must not hold a row that others want while it opens another one inside: those others may fill the inner
// places, waiting for that row. Nothing does so today. Give inner work the connection it is on (usingTransaction) instead.
//
// #1974: an app's read is a transaction too, and has places of its own (withReadTransaction). It took a save's place, so
// more than five open reads waited for each other, and one opening of an app's page starts more than five. A read asks
// everything on its own connection and opens nothing beside it, so it never waits for a save's place, nor a save for a
// read's. The places add up to two fewer than the connections: 5 + 2 + 1 for saves, 10 for reads, and 2 always free for
// what a save asks beside its transaction. Ten, because a request holds the app lock on one of ten connections
// (app-lifecycle.ts): more reads than that are never open. When the reads' places are full the next read waits its turn,
// holding none of these connections.
//
// Those are the places of a server's twenty connections. A smaller pool (DATABASE_POOL_SIZE) has the same shares: eight has
// 2 + 1 + 1 for saves, 2 for reads and 2 free.
const WRITES_AT_ONCE = [4, 10, 20].map((share) => Math.max(1, Math.floor(CONNECTIONS / share)))
const READS_AT_ONCE = CONNECTIONS - WRITES_AT_ONCE.reduce((sum, places) => sum + places, 0) - 2
/** What is remembered between two lines about one kind of wait. */
interface Said { unsaid: number; longest: number; saidAt: number }
const saids: Said[] = []
const nothingSaid = (): Said => { const said = { unsaid: 0, longest: 0, saidAt: -Infinity }; saids.push(said); return said }
interface Turn { kind: 'write' | 'read'; free: number; waiting: (() => void)[]; said: Said }
const turnOf = (kind: Turn['kind'], free: number): Turn => ({ kind, free, waiting: [], said: nothingSaid() })
const turns = WRITES_AT_ONCE.map((free) => turnOf('write', free))
const readTurn = turnOf('read', READS_AT_ONCE)
/** A wait longer than this is said in the log: that many are open at once, and the others are held up. */
const SLOW_WAIT_MS = 200
/** At most one line in this long for each kind of wait; the line counts the slow waits it left unsaid. */
const SAY_EVERY_MS = 10_000

function sayWait(said: Said, who: string, what: string, waited: number, now: number, waiting: number): void {
  if (waited <= SLOW_WAIT_MS) return
  said.unsaid++
  said.longest = Math.max(said.longest, waited)
  if (now - said.saidAt < SAY_EVERY_MS) return
  const others = said.unsaid - 1
  console.warn(`[db] ${who} waited ${said.longest} ms for ${what}; ${waiting} more are waiting`
    + (others ? ` (the longest of ${said.unsaid} waits over ${SLOW_WAIT_MS} ms since the last line)` : ''))
  Object.assign(said, { unsaid: 0, longest: 0, saidAt: now })
}

/** #1974: a kind of wait that is said in the log as a turn's is: slow ones only, one line in ten seconds. Call what it
 *  gives with how long one waited, in ms, and how many still wait. */
export function slowWaits(who: string, what: string): (waited: number, waiting: number) => void {
  const said = nothingSaid()
  return (waited, waiting) => sayWait(said, who, what, Math.round(waited), performance.now(), waiting)
}

/** For a test: as a server that has said nothing about waits yet. */
export function _forgetWaitsSaid(): void {
  for (const said of saids) Object.assign(said, { unsaid: 0, longest: 0, saidAt: -Infinity })
}

async function rootTransaction<T>(fn: (tx: TxSql) => T | Promise<T>, reads = false): Promise<T> {
  const owner = owners.getStore()
  const depth = owner?.open ? owner.depth + 1 : 0
  // Deeper than that there is one at most, inside the last. A read opened inside a transaction takes that one's kind of place.
  const turn = reads && depth === 0 ? readTurn : turns[depth]
  if (turn && turn.free > 0) turn.free--
  else if (turn) {
    const since = performance.now()
    await new Promise<void>((next) => turn.waiting.push(next))
    const now = performance.now()
    sayWait(turn.said, `a ${turn.kind}`, 'its turn', Math.round(now - since), now, turn.waiting.length)
  }
  try { return await root.begin((tx) => ownedTransaction(tx, fn, {}, depth)) as T }
  finally {
    const next = turn?.waiting.shift()
    if (next) next()
    else if (turn) turn.free++
  }
}

// Connections that only hold a lock; none is open while no lock is held.
// Ten, as before #1974 raised the connections above: copies that wait on their sources gain nothing from more.
const lockHolders = postgres(config.databaseUrl, { max: LOCK_CONNECTIONS, onnotice: ignoreNotice, prepare: false, idle_timeout: 1, ...ONE_TRIP })

/**
 * Runs `work` while no other server or call runs work under the same `name`; they wait. `work` is in no transaction, so it
 * may take minutes (reading a source) and commits as it goes. The lock is held on a connection of its own, not in a
 * `sql.begin`: that would take one of the few places above, and five such copies would stop every save until one ends, or
 * for ever while an app is installed, since each then waits for the app lock held by a request that waits for a place.
 */
export async function whileLocked<T>(name: string, work: () => Promise<T>): Promise<T> {
  const holder = onOneConnection() ? sql : lockHolders
  return await holder.begin(async (lock) => {
    await lock`select pg_advisory_xact_lock(hashtext(${name}))`
    return work()
  }) as T
}

// #448: work to run once the outermost app transaction has ended, committed
// or rolled back. Until then other connections still read what was there
// before, so a cache cleared inside the transaction can be refilled with it.
const endings = new AsyncLocalStorage<(() => void)[]>()

/** Run `fn` once the transaction this call is inside has ended (and so its
 *  change is visible to every connection, or gone). Outside one, nothing is
 *  pending and `fn` is not run. */
export function whenTransactionEnds(fn: () => void): void {
  endings.getStore()?.push(fn)
}

async function endingTransaction<T>(begin: () => Promise<T>): Promise<T> {
  if (endings.getStore()) return begin()
  const pending: (() => void)[] = []
  try {
    return await endings.run(pending, begin)
  } finally {
    for (const fn of pending) fn()
  }
}

// postgres keeps native savepoints until the root transaction ends. Enclose
// its scoped client (including its query-error tracking) in a savepoint we
// release, freeing all descendant subtransaction locks after each operation.
async function releasedSavepoint<T>(current: TxSql, fn: (tx: TxSql) => T | Promise<T>): Promise<T> {
  let bound = scopes.get(current)
  if (!bound) {
    bound = { client: current, session: {}, open: true, depth: 0 }
    scopes.set(current, bound)
  }
  const owner = owners.getStore()
  const parent = owner?.session === bound.session ? owner : bound
  if (!bound.open || !parent.open || parent.child)
    throw new Error('Nested transaction helpers must be awaited sequentially inside their transaction')
  const work = savepoint(parent.client, tx => ownedTransaction(tx, fn, parent.session, parent.depth))
  parent.child = work
  try { return await work }
  finally { parent.child = undefined }
}

async function savepoint<T>(current: TxSql, fn: (tx: TxSql) => Promise<T>): Promise<T> {
  const name = `nested_${randomUUID().replaceAll('-', '')}`
  await current.unsafe(`savepoint ${name}`)
  let failed = false
  let original: unknown
  try {
    const result = await current.savepoint(async tx => {
      try { return await fn(tx) }
      catch (error) { failed = true; original = error; throw error }
    })
    await current.unsafe(`release savepoint ${name}`)
    return result as T
  } catch (error) {
    try {
      await current.unsafe(`rollback to savepoint ${name}`)
      await current.unsafe(`release savepoint ${name}`)
    } catch { /* A lost connection must not replace the original failure. */ }
    throw failed ? original : error
  }
}

// An app install composes normal metadata and document operations atomically.
// Nested begin calls remain savepoints; never swap the process-wide delegate.
// Like `sql.begin`, work deferred with whenTransactionEnds runs only once the
// outermost transaction has ended.
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return openedTransaction(fn, false)
}

/** #1974: withTransaction for work that changes nothing others wait for, such as an app's read: it takes a read's place,
 *  not a save's. Only for work that asks everything on this connection and opens no transaction beside it. */
export async function withReadTransaction<T>(fn: () => Promise<T>): Promise<T> {
  return openedTransaction(fn, true)
}

async function openedTransaction<T>(fn: () => Promise<T>, reads: boolean): Promise<T> {
  const current = transactions.getStore() ?? delegate
  const run = (tx: TxSql) => transactions.run(tx as unknown as Sql, fn)
  return endingTransaction(() => (current !== root ? releasedSavepoint(current as unknown as TxSql, run) : rootTransaction(run, reads)) as Promise<T>)
}

/** `look` in no more than `ms` of the database's time in all; undefined when that ran out. `inTime`, called before a
 *  statement, gives it what is left. */
export async function withinTime<T>(ms: number, look: (inTime: () => Promise<void>) => Promise<T>): Promise<T | undefined> {
  const ends = performance.now() + ms
  const ranOut = new Error('Out of time')
  try {
    return await withTransaction(async () => {
      const [was] = await sql`select current_setting('statement_timeout') as timeout`
      const limit = async (value: string) => { await sql`select set_config('statement_timeout', ${value}, true)` }
      const inTime = async () => {
        const left = Math.ceil(ends - performance.now())
        if (left <= 0) throw ranOut
        await limit(String(left))
      }
      await inTime()
      const answer = await look(inTime)
      await limit(String(was!.timeout))
      return answer
    })
  } catch (error) {
    // 57014: the database stopped a statement at its limit.
    if (error === ranOut || (error as { code?: string }).code === '57014') return undefined
    throw error
  }
}

/** Bind document helpers to the transaction already owned by a lifecycle hook. */
export function usingTransaction<T>(tx: Sql, fn: () => Promise<T>): Promise<T> {
  return transactions.run(tx, fn)
}

/** The current transaction WITHOUT platform-name
 *  qualification: for SQL that must run as written, such as the .sql
 *  migrations (the baseline names everything in full). */
export function _getUnqualifiedSql(): Sql {
  const tx = transactions.getStore()
  // Outside a transaction a `set local search_path` would not reach the next
  // statement, which the pool may run on another connection.
  if (!tx) throw new Error('_getUnqualifiedSql needs a transaction (withTransaction)')
  return tx
}

/** Whether everything `sql` runs here goes over one connection: a transaction's, whose nested transactions must be
 *  awaited one after another. Otherwise work started together runs on connections of its own. */
export function onOneConnection(): boolean {
  return (transactions.getStore() ?? delegate) !== root
}

/** #625: is this async context inside an app transaction? While it is, `sql`
 *  runs on that transaction's connection, holding its locks; an outbound
 *  read's handler must see false. */
export function inAppTransaction(): boolean {
  return transactions.getStore() !== undefined
}

export function _setSqlDelegate(tx: TxSql | null) {
  delegate = (tx as unknown as Sql) ?? root
}

export function _getRootSql(): Sql {
  return root
}

// #1074: one qualified copy per call site. A tagged template's strings array
// is the same object on every call, and postgres.js caches a query's origin
// stack by that object: a fresh copy per query made it capture a stack trace
// every time, which was about a sixth of an import's time.
const qualifiedStrings = new WeakMap<TemplateStringsArray, TemplateStringsArray>()

function qualifiedClient(client: Sql): Sql {
  // The client itself is the proxy target (it is callable); every call and
  // property read goes through the traps below.
  const qualified = new Proxy(client, {
  apply(_target, _thisArg, args) {
    if (Array.isArray(args[0]) && Object.prototype.hasOwnProperty.call(args[0], 'raw')) {
      const strings = args[0] as unknown as TemplateStringsArray
      let qualified = qualifiedStrings.get(strings)
      if (!qualified) {
        qualified = strings.map(qualifyPlatformSql) as unknown as TemplateStringsArray
        Object.defineProperty(qualified, 'raw', { value: qualified })
        qualifiedStrings.set(strings, qualified)
      }
      return (client as unknown as (...a: unknown[]) => unknown)(qualified, ...args.slice(1))
    }
    return (client as unknown as (...a: unknown[]) => unknown)(...args)
  },
  get(_target, prop) {
    if (prop === 'begin' || prop === 'savepoint') {
      return (name: string | ((tx: TxSql) => unknown), fn?: (tx: TxSql) => unknown) =>
        endingTransaction(() => releasedSavepoint(client as unknown as TxSql,
          tx => (fn ?? name as (tx: TxSql) => unknown)(qualifiedClient(tx as unknown as Sql) as unknown as TxSql)))
    }
    if (prop === 'unsafe') {
      return (query: string, parameters?: unknown[]) =>
        (client.unsafe as unknown as (q: string, p?: unknown[]) => unknown)(
          qualifyPlatformSql(query), parameters,
        )
    }
    const value = (client as never)[prop] as unknown
    return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(client) : value
  },
  })
  const scope = scopes.get(client)
  if (scope) scopes.set(qualified, scope)
  return qualified
}

export const sql: Sql = new Proxy(root, {
  apply(_target, _thisArg, args) {
    const current = qualifiedClient(transactions.getStore() ?? delegate)
    return (current as unknown as (...a: unknown[]) => unknown)(...args)
  },
  get(_target, prop) {
    const current = transactions.getStore() ?? delegate
    if (prop === 'begin') {
      // No caller passes begin() options (an isolation level): only the callback form.
      return (fn: (s: TxSql) => unknown) => {
        const run = (tx: TxSql) => fn(qualifiedClient(tx as unknown as Sql) as unknown as TxSql)
        if (current !== root) return endingTransaction(() => releasedSavepoint(current as unknown as TxSql, run))
        return endingTransaction(() => rootTransaction(run))
      }
    }
    if (current !== root && prop === 'end') return async () => {}
    return (qualifiedClient(current) as never)[prop]
  },
})
