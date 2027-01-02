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
import { activeSnapshot, declaredDataset, forgetMisses, recordMiss } from './dataset-snapshot'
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

/** Held for the whole of a load, so a dataset loads once at a time. */
export const loadLock = (target: string) => `dataset-load:${target}`

/**
 * Load `target` when its run check answers a new run, or always with `force`
 * or when it declares no run check. A refused load (its shape, its key or a
 * guard) answers `refused`; a source that cannot be reached throws, so the
 * job retries. Either way the last good load keeps serving.
 */
export async function loadDataset(target: string, opts: LoadOptions = {}): Promise<LoadOutcome> {
  const entry = declaredDataset(target)
  if (!entry) throw new AppError('NotFoundError', `${target} is not a dataset any installed app declares`)
  const { app, dataset, version } = entry
  const store = storeOf(dataset)
  if (!(await appServing(app))) return { status: 'not_due', reason: `the app ${app} is off or mid-upgrade` }
  return whileLocked(loadLock(target), async () => {
    // Recorded before anything is read: an upgrade after this is caught at the swap.
    const identity = await servingIdentity(app)
    const [row] = await sql`select run_key from dataset where row_id = ${target}`
    if (!row) throw new AppError('NotFoundError', `${target} is not a dataset of this site`)
    for (const half of await sql`select row_id from dataset_snapshot where dataset = ${target} and state = 'building'`)
      await failLoad(store, target, String(half.row_id), 'interrupted: the server stopped during the load')
    const done = async (attempt: Attempt, outcome: LoadOutcome) => {
      await recordAttempt(target, attempt)
      return outcome
    }
    let snapshot: string | undefined
    let activated = false
    try {
      const source = await getSource(dataset.source)
      const driver = getDriver(source)
      if (!driver.describe || !driver.stream || !datasetSourceReadOnly(source))
        throw new AppError('NotSetUpError', `Data source ${dataset.source} (${source.engine}) cannot load a dataset`)
      const previous = await previousLoad(target, dataset)
      const runKey = dataset.runKey ? await currentRun(driver.stream(source, dataset.runKey, [])) : null
      const runKeyText = runKey ? JSON.stringify(runKey) : null
      if (runKey && previous && runKeyText === row.run_key && !opts.force)
        return done({ outcome: 'No New Run' }, { status: 'unchanged', reason: `the run is unchanged (${runKeyText})` })

      const { text, values } = boundQuery(dataset.query, runKey)
      checkShape(dataset, await describeOrRefuse(() => driver.describe!(source, text, values)))
      snapshot = randomUUID()
      await sql`insert into dataset_snapshot (row_id, dataset, definition_version, state, built_at, triggered_by)
        values (${snapshot}, ${target}, ${version}, 'building', clock_timestamp(), ${opts.trigger ?? null})`
      const t0 = Date.now()
      const rows = await store.write(target, dataset, snapshot, driver.stream(source, selectText(dataset, text), values))
      const loadMs = Date.now() - t0
      if (rows === 0) refuse('the query returned no rows; the last good load is kept')
      await store.checkKeys?.(dataset, snapshot)
      await checkGuards(store, dataset, snapshot, previous, async (column) => {
        // One row, always: an aggregate. An empty source has no total, which is 0.
        let total: unknown = null
        for await (const [first] of driver.stream!(source, `select cast(sum(${q(column)}) as varchar) as total from (${text}) as source`, values)) total = first.total
        return String(total ?? 0)
      })
      await store.ready?.(target, dataset, snapshot)
      const bytes = await store.bytes(snapshot)
      await assertStillServing(app, identity, () => activate(store, target, snapshot!, { rows, bytes, loadMs, runKey: runKeyText }))
      activated = true
      await forgetMisses(target)
      if (dataset.onNewLoad) await queueNewLoad(app, dataset.onNewLoad, target, previous, snapshot)
      await prune(store, target)
      return { status: 'loaded', snapshot, previous, rows }
    } catch (error) {
      // A load that went live stays live, whatever fails after it.
      if (activated) throw error
      const reason = errorMessage(error)
      // A failure before a load began (the source unreachable, a refused
      // shape) is recorded too: it is why the data is old (review, 28-Nov).
      if (snapshot) await failLoad(store, target, snapshot, reason)
      else {
        snapshot = randomUUID()
        await sql`insert into dataset_snapshot (row_id, dataset, state, built_at, triggered_by, error)
          values (${snapshot}, ${target}, 'failed', clock_timestamp(), ${opts.trigger ?? null}, ${reason})`
      }
      await trimFailures(target)
      const refused = error instanceof Refusal
      await recordAttempt(target, { outcome: refused ? 'Refused' : 'Failed', problem: reason })
      if (refused) return { status: 'refused', snapshot, reason: `${dataset.name}: ${reason}` }
      throw error
    }
  })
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

/** The swap: one update of the registry, readers see one load or the other. */
async function activate(store: DatasetStore, target: string, snapshot: string, made: { rows: number; bytes: number; loadMs: number; runKey: string | null }): Promise<void> {
  await withTransaction(async () => {
    await sql`update dataset_snapshot set state = 'superseded', updated_at = now() where dataset = ${target} and state = 'active'`
    await sql`update dataset_snapshot set state = 'active', activated_at = clock_timestamp(), row_count = ${made.rows}, bytes = ${made.bytes},
      load_ms = ${made.loadMs}, updated_at = now() where row_id = ${snapshot}`
    await store.activated?.(target, snapshot)
    await recordAttempt(target, { outcome: 'Loaded', rows: made.rows, runKey: made.runKey })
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
    and job_status in ('queued', 'running') and payload->>'dataset' = ${target} order by job_status desc limit 1`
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
  try {
    // Who asked, or that the clock did, is what the registry records as having caused the load.
    outcome = await loadDataset(target, { trigger: payload.requested_by ? String(payload.requested_by) : ctx.job.trigger, force: payload.force === true })
  } catch (error) {
    if (ctx.job.lastTry) await alertDatasetProblem(target, errorMessage(error))
    throw error
  }
  if (outcome.status === 'refused') {
    ctx.refuse(`Load refused: ${outcome.reason}`)
    await alertDatasetProblem(target, outcome.reason!)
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
  return {
    app: entry.app,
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
