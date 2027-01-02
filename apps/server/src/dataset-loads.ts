// #1977: the one way a dataset is loaded, whichever way its rows are kept.
// Ask its run check for a new run, compare the source's shape with the
// declaration, stream the rows into a load nobody reads yet, check it, and
// make it the active load with one update; then tidy up. A load that fails or
// is refused goes, and the last good one keeps serving. What differs between a
// read-only copy and a JSON dataset is only the store its rows are kept in.
import { randomUUID } from 'node:crypto'
import { sql, whileLocked, withTransaction } from './db'
import { AppError, errorMessage } from './errors'
import { FinalJobFailure, enqueue, registerJob, type JobTrigger } from './jobs'
import { assertStillServing, servingIdentity } from './app-lifecycle'
import { getDriver, getSource } from './sources/registry'
import { datasetSourceReadOnly } from './sources/read-only'
import { getRoles, hasPermission } from './permissions'
import { registerCollectionAction, registerRowAction } from './actions'
import { guardRefusal, type DatasetDeclaration, type DatasetGuard, type GuardCounts } from './app-datasets'
import { activeSnapshot, declaredDataset, forgetMisses, recordMiss, switchingWith, type DeclaredDataset } from './dataset-snapshot'
import { Refusal, refuse } from './dataset-refusal'
import { jsonStore } from './dataset-json-store'
import { copyStore, queueNewLoad } from './read-only-copy'
import { recordAttempt, type Attempt } from './datasets'
import type { SourceRow, SourceTypeFamily } from './sources/types'
import type { SessionUser } from './auth'

export const LOAD_JOB = 'load_dataset'

/** Where a kind of dataset keeps its loads. */
export interface DatasetStore {
  /** Keep the rows under this load's id, out of every reader's sight. Answers how many. */
  write(target: string, dataset: DatasetDeclaration, snapshot: string, chunks: AsyncGenerator<SourceRow[]>): Promise<number>
  /** What the guards read of one load. */
  counts(snapshot: string, guards: readonly DatasetGuard[]): Promise<GuardCounts>
  /** A store whose rows have a key refuses a load that repeats one. */
  checkKeys?(dataset: DatasetDeclaration, snapshot: string): Promise<void>
  /** `source_total`: the load's own total beside the source's. */
  total?(snapshot: string, column: string, expected: string): Promise<{ total: string; same: boolean }>
  /** `keeps_values`: up to six values of the previous load that this one lacks. */
  gone?(previous: string, snapshot: string, column: string): Promise<string[]>
  /** Make a checked load quick to read. */
  ready?(target: string, dataset: DatasetDeclaration, snapshot: string): Promise<void>
  bytes(snapshot: string): Promise<number>
  /** In the swap's own transaction. */
  activated?(target: string, snapshot: string): Promise<void>
  /** Remove one load's rows. */
  drop(snapshot: string): Promise<void>
}

const storeOf = (dataset: DatasetDeclaration): DatasetStore => (dataset.store === 'table' ? copyStore : jsonStore)

export interface LoadOutcome {
  status: 'loaded' | 'unchanged' | 'not_due' | 'refused'
  /** The load made (loaded) or refused. */
  snapshot?: string
  previous?: string | null
  rows?: number
  reason?: string
}

export interface LoadOptions {
  /** Who or what asked, as the load's record names it. */
  trigger?: string
  /** Load whatever the run check says ("Load now"). */
  force?: boolean
  /** Told which dataset stopped the load: of a set, not always the one asked for. */
  onStopped?: (dataset: string) => void
}

const q = (name: string) => `"${name.replace(/"/g, '""')}"`

/** The source families each declared type accepts (#1418, D4). A day may come as a time of day. */
const ACCEPTS: Record<DatasetDeclaration['columns'][number]['type'], readonly SourceTypeFamily[]> = {
  text: ['text'], integer: ['integer'], number: ['integer', 'decimal', 'float'], money: ['integer', 'decimal', 'float'],
  date: ['date', 'timestamp'], boolean: ['boolean'],
}

/** `{name}` in the query takes the run check's value of that name, bound. */
function boundQuery(query: string, runKey: SourceRow | null): { text: string; values: unknown[] } {
  const values: unknown[] = []
  const text = query.replace(/\{([a-z][a-z0-9_]*)\}/g, (_, name: string) => {
    if (!runKey || !Object.hasOwn(runKey, name)) refuse(`the query names {${name}}, which the run check does not answer`)
    values.push(runKey![name])
    return `$${values.length}`
  })
  return { text, values }
}

/** The load being replaced. A copy's Table shows its active load whatever
 *  version it was made under; a JSON load of another declaration is none. */
async function previousLoad(target: string, dataset: DatasetDeclaration): Promise<string | null> {
  if (dataset.store === 'json') return (await activeSnapshot(target))?.row_id ?? null
  const [row] = await sql`select row_id from dataset_snapshot where dataset = ${target} and state = 'active'`
  return row ? String(row.row_id) : null
}

/** Is the dataset's app enabled and not mid-upgrade? */
export async function appServing(app: string): Promise<boolean> {
  const [installed] = await sql`select enabled, activation_pending from installed_app where name = ${app}`
  return !!installed?.enabled && !installed.activation_pending
}

/** Held for the whole of a load, so a dataset loads once at a time; one lock
 *  for the datasets of a set, which load together (app-removal.ts asks for
 *  the same names). */
export function loadLock(target: string): string {
  const entry = declaredDataset(target)
  return entry?.dataset.set ? `dataset-set-load:${entry.app}.${entry.dataset.set}` : `dataset-load:${target}`
}

/** One dataset of a load: what is known of it, then the load made for it. */
interface Member extends DeclaredDataset {
  target: string
  title: string
  store: DatasetStore
  /** The load being replaced. */
  previous: string | null
  /** The run its source names now, and the one it holds. */
  runKey: SourceRow | null
  runKeyText: string | null
  held: string | null
  snapshot?: string
  rows: number
  bytes: number
  loadMs: number
}

/**
 * Load `target` when its run check answers a new run, or always with `force`
 * or when it declares no run check. A refused load (its shape, its key or a
 * guard) answers `refused`; a source that cannot be reached throws, so the
 * job retries. Either way the last good load keeps serving.
 *
 * #2031: a dataset of a set is loaded with the rest of it. Each one with a new
 * run is made and checked out of sight, and they switch in one transaction;
 * when one is refused or fails, none of them switches.
 */
export async function loadDataset(target: string, opts: LoadOptions = {}): Promise<LoadOutcome> {
  const entry = declaredDataset(target)
  if (!entry) throw new AppError('NotFoundError', `${target} is not a dataset any installed app declares`)
  const { app } = entry
  if (!(await appServing(app))) return { status: 'not_due', reason: `the app ${app} is off or mid-upgrade` }
  // Thrown once the lock is let go: where the lock is a transaction's, throwing
  // inside it would undo the record of the failure.
  let failure: { error: unknown } | undefined
  const outcome = await whileLocked<LoadOutcome | undefined>(loadLock(target), async () => {
    // Recorded before anything is read: an upgrade after this is caught at the swap.
    const identity = await servingIdentity(app)
    const members: Member[] = []
    for (const key of switchingWith(target)) {
      const declared = declaredDataset(key)!
      const [row] = await sql`select title, run_key from dataset where row_id = ${key}`
      if (!row) throw new AppError('NotFoundError', `${key} is not a dataset of this site`)
      const store = storeOf(declared.dataset)
      for (const half of await sql`select row_id from dataset_snapshot where dataset = ${key} and state = 'building'`)
        await failLoad(store, key, String(half.row_id), 'interrupted: the server stopped during the load')
      members.push({ ...declared, target: key, title: String(row.title), store, previous: await previousLoad(key, declared.dataset), runKey: null, runKeyText: null,
        held: row.run_key as string | null, rows: 0, bytes: 0, loadMs: 0 })
    }
    const mine = members.find((m) => m.target === target)!
    // Whichever is at work, so that a failure is told of the right one.
    let at = mine
    let activated = false
    try {
      // Every run check first, and one that several share asked once, so the
      // datasets of a set are all made from the run named at one moment.
      const runs = new Map<string, SourceRow>()
      for (at of members) {
        const { runKey, source } = at.dataset
        if (!runKey) continue
        const asked = JSON.stringify([source, runKey])
        at.runKey = runs.get(asked) ?? await currentRun((await reading(at.dataset)).driver.stream!(await getSource(source), runKey, []))
        runs.set(asked, at.runKey)
        at.runKeyText = JSON.stringify(at.runKey)
      }
      at = mine
      const due = members.filter((m) => opts.force || !m.runKey || !m.previous || m.runKeyText !== m.held)
      // The clock and a check look at the run first: with no new run among
      // those that can tell, a set is left alone, whatever else is in it.
      const looked = members.some((m) => m.runKey) && !opts.force
      if (!due.length || (looked && !due.some((m) => m.runKey || !m.previous))) {
        for (const m of members) await recordAttempt(m.target, { outcome: 'No New Run' })
        return { status: 'unchanged', reason: `the run is unchanged (${mine.runKeyText ?? members.find((m) => m.runKey)!.runKeyText})` }
      }
      for (at of due) await make(at, opts.trigger)
      at = mine
      await assertStillServing(app, identity, () => activate(members, due))
      activated = true
      for (const m of due) {
        await forgetMisses(m.target)
        if (m.dataset.onNewLoad) await queueNewLoad(app, m.dataset.onNewLoad, m.target, m.previous, m.snapshot!)
        await prune(m.store, m.target)
      }
      // A dataset already at the run its set switched to was not loaded again.
      if (!mine.snapshot) return { status: 'loaded', snapshot: mine.previous!, previous: mine.previous, rows: due.reduce((sum, m) => sum + m.rows, 0) }
      return { status: 'loaded', snapshot: mine.snapshot, previous: mine.previous, rows: mine.rows }
    } catch (error) {
      // A load that went live stays live, whatever fails after it.
      if (activated) throw error
      const refused = error instanceof Refusal
      const reason = errorMessage(error)
      opts.onStopped?.(at.target)
      const withIt = `${at.title} did not load, and they switch together: ${reason}`
      for (const m of members) {
        const why = m === at ? reason : withIt
        if (m.snapshot) await failLoad(m.store, m.target, m.snapshot, why)
        // A failure before a load began (the source unreachable, a refused
        // shape) is recorded too: it is why the data is old (review, 28-Nov).
        else if (m === at) {
          m.snapshot = randomUUID()
          await sql`insert into dataset_snapshot (row_id, dataset, state, built_at, triggered_by, error)
            values (${m.snapshot}, ${m.target}, 'failed', clock_timestamp(), ${opts.trigger ?? null}, ${why})`
        }
        await trimFailures(m.target)
        await recordAttempt(m.target, { outcome: refused ? 'Refused' : 'Failed', problem: why })
      }
      if (refused) return { status: 'refused', snapshot: mine.snapshot, reason: `${at.dataset.name}: ${reason}` }
      failure = { error }
    }
  })
  if (!outcome) throw failure!.error
  return outcome
}

/** The dataset's source, when it can be read as a dataset is. */
async function reading(dataset: DatasetDeclaration) {
  const source = await getSource(dataset.source)
  const driver = getDriver(source)
  if (!driver.describe || !driver.stream || !datasetSourceReadOnly(source))
    throw new AppError('NotSetUpError', `Data source ${dataset.source} (${source.engine}) cannot load a dataset`)
  return { source, driver }
}

/** Make one load, out of every reader's sight, and check it. */
async function make(m: Member, trigger?: string): Promise<void> {
  const { dataset, store, target } = m
  const { source, driver } = await reading(dataset)
  const { text, values } = boundQuery(dataset.query, m.runKey)
  checkShape(dataset, await describeOrRefuse(() => driver.describe!(source, text, values)))
  const snapshot = randomUUID()
  await sql`insert into dataset_snapshot (row_id, dataset, definition_version, state, built_at, triggered_by)
    values (${snapshot}, ${target}, ${m.version}, 'building', clock_timestamp(), ${trigger ?? null})`
  m.snapshot = snapshot
  const t0 = Date.now()
  m.rows = await store.write(target, dataset, snapshot, driver.stream!(source, selectText(dataset, text), values))
  m.loadMs = Date.now() - t0
  if (m.rows === 0) refuse('the query returned no rows; the last good load is kept')
  await store.checkKeys?.(dataset, snapshot)
  await checkGuards(store, dataset, snapshot, m.previous, async (column) => {
    // One row, always: an aggregate. An empty source has no total, which is 0.
    let total: unknown = null
    for await (const [first] of driver.stream!(source, `select cast(sum(${q(column)}) as varchar) as total from (${text}) as source`, values)) total = first.total
    return String(total ?? 0)
  })
  await store.ready?.(target, dataset, snapshot)
  m.bytes = await store.bytes(snapshot)
}

/** The run check's one row. */
async function currentRun(chunks: AsyncGenerator<SourceRow[]>): Promise<SourceRow> {
  const rows: SourceRow[] = []
  for await (const chunk of chunks) {
    rows.push(...chunk)
    if (rows.length > 1) break
  }
  if (rows.length !== 1) refuse(`the run check answered ${rows.length > 1 ? 'more than one row' : 'no row'}; it names one run`)
  return rows[0]
}

/** A query that names a column the source no longer has fails to describe:
 *  that is the shape check's refusal too, naming the column (Postgres says
 *  `column "x" does not exist`, DuckDB `column "x" not found`). */
async function describeOrRefuse<T>(describe: () => Promise<T>): Promise<T> {
  try {
    return await describe()
  } catch (error) {
    const [, column] = /column "?([^"\s]+)"? (?:does not exist|not found)/i.exec(errorMessage(error)) ?? []
    if (column) refuse(`the source has no column ${column.split('.').pop()} (renamed or removed?). The last good load is kept`)
    throw error
  }
}

/** #1418, D4: every declared column is in the source, as a kind of value its type takes. */
function checkShape(dataset: DatasetDeclaration, shape: { name: string; type: string; family: SourceTypeFamily }[]): void {
  const source = new Map(shape.map((c) => [c.name, c]))
  const problems: string[] = []
  for (const column of dataset.columns) {
    const found = source.get(column.name)
    if (!found) problems.push(`the source has no column ${column.name} (renamed or removed?)`)
    else if (!ACCEPTS[column.type].includes(found.family)) problems.push(`${column.name} is ${found.type} in the source, not ${column.type}`)
  }
  // An exact total cannot be checked against a float sum.
  for (const guard of dataset.guard ?? [])
    if (guard.kind === 'source_total' && source.get(guard.column!)?.family === 'float')
      problems.push(`${guard.column} is ${source.get(guard.column!)!.type} in the source, so its total cannot be checked exactly; make it a decimal there or drop the source_total guard`)
  if (problems.length) refuse(`${problems.join('; ')}. The last good load is kept`)
}

/** The declared columns, in order; a day is cut to its date at the source. */
function selectText(dataset: DatasetDeclaration, text: string): string {
  return `select ${dataset.columns.map((c) => (c.type === 'date' ? `cast(${q(c.name)} as date) as ${q(c.name)}` : q(c.name))).join(', ')} from (${text}) as source`
}

/** The guards the app declared. A declaration names a guard only where its store can check it. */
async function checkGuards(store: DatasetStore, dataset: DatasetDeclaration, snapshot: string, previous: string | null,
  sourceTotal: (column: string) => Promise<string>): Promise<void> {
  const guards = dataset.guard ?? []
  const counted = guards.filter((g) => g.kind !== 'source_total' && g.kind !== 'keeps_values')
  if (counted.length) {
    const refusal = guardRefusal(dataset.name, counted, await store.counts(snapshot, counted), previous ? await store.counts(previous, counted) : null)
    if (refusal) refuse(refusal.slice(dataset.name.length + 2))
  }
  for (const guard of guards) {
    if (guard.kind === 'source_total') {
      const expected = await sourceTotal(guard.column!)
      const loaded = await store.total!(snapshot, guard.column!, expected)
      if (!loaded.same) refuse(`${guard.column} totals ${loaded.total} here but ${expected} in the source`)
    }
    if (guard.kind === 'keeps_values' && previous) {
      const gone = await store.gone!(previous, snapshot, guard.column!)
      if (gone.length) {
        const shown = gone.slice(0, 5).join(', ') + (gone.length > 5 ? ' and more' : '')
        refuse(`${guard.column} ${shown} ${gone.length === 1 ? 'is' : 'are'} missing from the new load`)
      }
    }
  }
}

/** The swap: one transaction, so a reader of any of them sees them all before
 *  it or all after it. Those already at the run are only told it was looked at. */
async function activate(members: readonly Member[], made: readonly Member[]): Promise<void> {
  await withTransaction(async () => {
    // One moment for all that switch here.
    const [{ at }] = await sql`select clock_timestamp()::text as at`
    for (const m of members) {
      if (!made.includes(m)) {
        await recordAttempt(m.target, { outcome: 'No New Run' })
        continue
      }
      await sql`update dataset_snapshot set state = 'superseded', updated_at = now() where dataset = ${m.target} and state = 'active'`
      const [live] = await sql`update dataset_snapshot set state = 'active', activated_at = ${at as string}::timestamptz, row_count = ${m.rows}, bytes = ${m.bytes},
        load_ms = ${m.loadMs}, updated_at = now() where row_id = ${m.snapshot!} and state = 'building' returning row_id`
      if (!live) throw new Error('the load was given up before it could switch')
      await m.store.activated?.(m.target, m.snapshot!)
      await recordAttempt(m.target, { outcome: 'Loaded', rows: m.rows, runKey: m.runKeyText })
    }
  })
}

/** Only a load still being made: never one that went live. */
async function failLoad(store: DatasetStore, target: string, snapshot: string, reason: string): Promise<void> {
  const [failed] = await sql`update dataset_snapshot set state = 'failed', error = ${reason}, updated_at = now()
    where row_id = ${snapshot} and dataset = ${target} and state = 'building' returning row_id`
  if (failed) await store.drop(snapshot)
}

/** The last ten failures are the record of why the data is old; older ones go. */
async function trimFailures(target: string): Promise<void> {
  await sql`delete from dataset_snapshot where row_id in (select row_id from dataset_snapshot where dataset = ${target} and state = 'failed'
    order by built_at desc offset 10)`
}

/** Keep the active load and the one before it (#1418, D7); older ones go
 *  whole. A drop waits at most two seconds for a long read and is otherwise
 *  left for the next load. */
async function prune(store: DatasetStore, target: string): Promise<void> {
  const old = await sql`select row_id from dataset_snapshot where dataset = ${target} and state = 'superseded'
    order by activated_at desc offset 1`
  for (const row of old) {
    try {
      await withTransaction(async () => {
        await sql`select set_config('lock_timeout', '2s', true)`
        await store.drop(String(row.row_id))
        await sql`delete from dataset_snapshot where row_id = ${String(row.row_id)}`
      })
    } catch (error) {
      console.warn(`[dataset] ${target}: an old load stays until the next one: ${errorMessage(error)}`)
    }
  }
  await trimFailures(target)
}

// ------------------------------------------------------------- asking for a load

/** A System Manager, or a holder of one of the dataset's load roles. */
async function mayLoad(user: string, loadRoles: readonly string[]): Promise<boolean> {
  if (user === 'Administrator') return true
  const roles = await getRoles(user)
  return roles.includes('System Manager') || loadRoles.some((role) => roles.includes(role))
}

export async function pendingLoad(target: string): Promise<'queued' | 'running' | null> {
  const [pending] = await sql`select row_id, job_status from background_job where method = ${LOAD_JOB}
    and job_status in ('queued', 'running') and payload->>'dataset' = any(${switchingWith(target)}) order by job_status desc limit 1`
  if (!pending) return null
  if (pending.job_status === 'running' && !(await loadHeld(target))) {
    // A load the server stopped during (a deploy, a crash) holds no lock: it
    // is over, so it ends as failed and the dataset can be loaded again (review, 28-Nov).
    await sql`update background_job set job_status = 'failed', error = 'interrupted: the server stopped during the load', updated_at = now()
      where row_id = ${String(pending.row_id)} and job_status = 'running'`
    return null
  }
  return pending.job_status as 'queued' | 'running'
}

/** Whether a load of `target` holds its lock now. */
async function loadHeld(target: string): Promise<boolean> {
  return sql.begin(async (tx) => !(await tx`select pg_try_advisory_xact_lock(hashtext(${loadLock(target)})) as free`)[0].free) as Promise<boolean>
}

/** Queue one load by the clock or a first reader, unless one waits or runs. */
export async function queueLoad(target: string, trigger: JobTrigger): Promise<boolean> {
  if (await pendingLoad(target)) return false
  await enqueue(LOAD_JOB, { dataset: target }, { trigger })
  return true
}

/** Somebody opened a dataset that holds nothing yet: it loads now, not at its next time. */
export async function askFirstLoad(target: string): Promise<void> {
  await recordMiss(target)
  await queueLoad(target, 'demand')
}

/** Queue one load someone asked for; a request while one waits or runs is that load. */
export async function requestLoad(user: SessionUser, target: string, force: boolean): Promise<{ queued: boolean; message: string }> {
  const entry = declaredDataset(target)
  if (!entry) throw new AppError('NotFoundError', `${target} is not a dataset any installed app declares`)
  if (!(await mayLoad(user.row_id, entry.dataset.loadRoles ?? []))) throw new AppError('PermissionError', `Not permitted to load ${target}`)
  const pending = await pendingLoad(target)
  if (pending) return { queued: false, message: pending === 'running' ? 'A load is running now' : 'A load is already waiting to run' }
  // Once: a refused or failed load is pressed again, not retried by itself.
  await enqueue(LOAD_JOB, { dataset: target, force, requested_by: user.row_id }, { maxAttempts: 1, trigger: 'manual' })
  return { queued: true, message: force ? 'The dataset is loading' : 'The check for a new run has started' }
}

registerJob(LOAD_JOB, async (payload, ctx) => {
  const target = String(payload.dataset ?? '')
  if (!declaredDataset(target)) throw new FinalJobFailure(`${target} is not a dataset any installed app declares`)
  const { alertDatasetProblem } = await import('./dataset-alerts')
  let outcome: LoadOutcome
  let stopped = target
  try {
    // Who asked, or that the clock did, is what the registry records as having caused the load.
    outcome = await loadDataset(target, { trigger: payload.requested_by ? String(payload.requested_by) : ctx.job.trigger, force: payload.force === true, onStopped: (dataset) => { stopped = dataset } })
  } catch (error) {
    if (ctx.job.lastTry) await alertDatasetProblem(stopped, errorMessage(error))
    throw error
  }
  if (outcome.status === 'refused') {
    ctx.refuse(`Load refused: ${outcome.reason}`)
    await alertDatasetProblem(stopped, outcome.reason!)
  } else if (outcome.status === 'loaded') ctx.setResult(`Loaded ${outcome.rows} rows as load ${outcome.snapshot}`)
  // The clock looked and there was nothing to do: no record is left (#1978).
  else if (ctx.job.trigger === 'schedule') ctx.leaveNoRecord()
  else ctx.setResult(`Nothing loaded: ${outcome.reason}`)
}, undefined, { ownLifecycleLock: true })

/** Who or what started a load, as its record names it. */
const STARTED: Record<string, string> = { schedule: 'The clock', demand: 'The first person who opened it', manual: 'By hand', retry: 'By hand' }
const ENDED: Record<string, string> = { failed: 'Refused or failed', building: 'Loading' }

/** What the Admin shows on a dataset, for whoever may load it; null for
 *  anyone else, and for a Table that is no dataset (so a list never asks with
 *  a failing request, #1301). */
export async function loadState(user: SessionUser, target: string) {
  const entry = declaredDataset(target)
  if (!entry || !(await mayLoad(user.row_id, entry.dataset.loadRoles ?? []))) return null
  const past = await sql`select row_id, state, built_at, row_count, error, triggered_by from dataset_snapshot
    where dataset = ${target} order by built_at desc limit 10`
  const [row] = await sql`select title, app_title, loads, runs_at, run_key, last_loaded_at, row_count, last_tried_at, last_outcome, last_problem from dataset where row_id = ${target}`
  const others = switchingWith(target).filter((key) => key !== target)
  const together = others.length ? await sql`select row_id, title from dataset where row_id = any(${others}) order by title` : []
  return {
    app: entry.app,
    // #2031: the datasets that switch at the same moment as this one.
    together: together.map((other) => ({ id: String(other.row_id), title: String(other.title) })),
    app_title: row?.app_title ?? entry.app,
    title: row?.title ?? entry.dataset.name,
    source: entry.dataset.source,
    // The bar links a record only for someone who may open it.
    can_open_source: await hasPermission(user.row_id, 'Data Source', 'read'),
    can_open_dataset: await hasPermission(user.row_id, 'Dataset', 'read'),
    loads: row?.loads ?? null,
    runs_at: row?.runs_at ?? null,
    run_check: Boolean(entry.dataset.runKey),
    run: row?.run_key ? JSON.parse(String(row.run_key)) as Record<string, unknown> : null,
    loaded_at: row?.last_loaded_at ? new Date(row.last_loaded_at as string).toISOString() : null,
    rows: row?.row_count == null ? null : Number(row.row_count),
    failed: row?.last_problem ? { at: new Date(row.last_tried_at as string).toISOString(), reason: String(row.last_problem) } : null,
    // A look that found no new run changes nothing else, so it is said (#1977).
    no_new_run_at: row?.last_outcome === 'No New Run' ? new Date(row.last_tried_at as string).toISOString() : null,
    pending: await pendingLoad(target),
    past: past.map((load) => {
      const by = String(load.triggered_by ?? '')
      return {
        load: String(load.row_id), outcome: ENDED[String(load.state)] ?? 'Loaded', at: new Date(load.built_at as string).toISOString(),
        rows: load.row_count == null ? null : Number(load.row_count), reason: load.error == null ? null : String(load.error),
        person: by && !Object.hasOwn(STARTED, by) ? by : null, by: STARTED[by] ?? by,
      }
    }),
  }
}

//   GET /api/table/<copy>:copy_load_state
registerCollectionAction('copy_load_state', {
  effect: 'read',
  description: 'For whoever may load a read-only copy: when it loads, its last load, the run it holds, why the last try failed, and a load waiting or running.',
  handler: ({ table, user }) => loadState(user, table),
})

//   GET /api/table/Dataset/<dataset>:load_state
registerRowAction('load_state', {
  effect: 'read',
  description: 'For whoever may load a dataset: when it loads, its last and past loads, why the last try failed, and a load waiting or running.',
  handler: ({ table, name, user }) => (table === 'Dataset' ? loadState(user, name) : null),
})
