import { AsyncLocalStorage } from 'node:async_hooks'
import postgres from 'postgres'
import { config } from './config'
import { ignoreNotice, LOCK_CONNECTIONS, ONE_TRIP, slowWaits, sql } from './db'
import { AppError } from './errors'

// A separate pool holds the operation-length lock: document work needs its
// ordinary pool after COMMIT for assignment rules and after_commit hooks.
// Taking both connections from one pool can deadlock under saturation.
const locks = postgres(config.databaseUrl, {
  max: LOCK_CONNECTIONS, onnotice: ignoreNotice, prepare: false, ...ONE_TRIP,
  // CLI migrations also use document operations; released lock connections
  // must not keep those short-lived processes alive after their main pool ends.
  idle_timeout: 1,
})
interface LifecycleScope {
  exclusive: boolean
  provisioning?: string
  /** #1970: each app's installation as first read under this operation's shared lock; gone once the lock is. */
  installations?: Map<string, Promise<InstallationRow | undefined>>
}
type InstallationRow = Record<'enabled' | 'activation_pending' | 'package_version' | 'migration_ledger', unknown>
const scope = new AsyncLocalStorage<LifecycleScope>()
/** Requests waiting for the app lock now, and the line that says a slow wait for it. */
let waiting = 0
const sayLockWait = slowWaits('a request', 'the app lock')
/** #1211: an agent's call through /mcp speaks each app's installed version,
 *  read at the check itself (under the lifecycle lock), never a snapshot. */
const INSTALLED = Symbol('installed application versions')
const clientVersion = new AsyncLocalStorage<Map<string, string> | typeof INSTALLED>()
export const activeApps = new Set<string>()

export function withAppClientVersion<T>(version: string, fn: () => Promise<T>) {
  const identities = new Map<string, string>()
  for (const entry of version ? version.split(',') : []) {
    const identity = entry.trim()
    const match = /^([a-z][a-z0-9_]{0,30})@(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(identity)
    if (!match || identities.has(match[1]))
      throw new AppError('ValidationError', 'Expected distinct application@version identities; reload the client')
    identities.set(match[1], identity)
  }
  return clientVersion.run(identities, fn)
}

/** #1211: an agent has no loaded client to go stale, so its calls through
 *  /mcp (marked in-process by runAsAgent, never by a header) are checked
 *  against each app's installed version. Browser requests keep their header. */
export function withInstalledAppVersions<T>(fn: () => Promise<T>) {
  return clientVersion.run(INSTALLED, fn)
}

/** #559: platform-internal work done on an app's behalf (its scope provider)
 *  runs as that app's verified installed version, whatever the request named
 *  for it. The request's identities for every other app are kept. */
export function withAppIdentity<T>(app: string, version: string, fn: () => Promise<T>) {
  const supplied = clientVersion.getStore()
  // A trusted in-process call has no HTTP identities to correct; an agent's
  // already speaks every app's installed version.
  if (supplied === undefined || supplied === INSTALLED) return fn()
  const identities = new Map(supplied)
  identities.set(app, `${app}@${version}`)
  return clientVersion.run(identities, fn)
}

// Identity discovery grants no data access. Never infer a request's version here.
export async function activeRuntimeVersions(): Promise<string[]> {
  const rows = await sql`select name, package_version from installed_app
    where runtime_package and enabled and not activation_pending and package_version is not null
    order by name`
  return rows.filter(row => activeApps.has(row.name)).map(row => `${row.name}@${row.package_version}`)
}

/** #1265: an operation that outlives the request it started in (a streamed
 *  answer): it takes its own shared lock rather than leaning on the request's,
 *  which ends when the handler returns. */
export function appOperationApart<T>(fn: () => Promise<T>): Promise<T> {
  return scope.exit(() => appOperation(fn))
}

export async function appOperation<T>(fn: () => Promise<T>, exclusive = false): Promise<T> {
  const current = scope.getStore()
  if (current) {
    if (exclusive && !current.exclusive)
      throw new AppError('ConflictError', 'An app lifecycle change cannot run inside a data operation')
    return fn()
  }
  // #1974: in a flood this is where requests wait: for one of the lock's ten connections, or behind an install.
  const since = performance.now()
  let waits = true
  waiting++
  const arrived = () => { if (waits) { waits = false; waiting-- } }
  return locks.begin(async (tx) => {
    try {
      if (exclusive) await tx`select pg_advisory_xact_lock(296, 1)`
      else await tx`select pg_advisory_xact_lock_shared(296, 1)`
    } finally { arrived() }
    sayLockWait(performance.now() - since, waiting)
    // Only the exclusive lock changes an installation, so under the shared one each is read once (#1970).
    const held: LifecycleScope = exclusive ? { exclusive } : { exclusive, installations: new Map() }
    // Work that outlives the operation (a streamed answer) no longer holds the lock: it asks again.
    try { return await scope.run(held, fn) }
    finally { held.installations = undefined }
  }).finally(arrived) as Promise<T>
}

/** `owner`'s installation: read once for an operation under the shared lifecycle lock, since nothing can install,
 *  upgrade, switch off or remove an app while that lock is held; read each time anywhere else. */
function installation(owner: string): Promise<InstallationRow | undefined> {
  const read = async () => (await sql`select enabled, activation_pending, package_version, migration_ledger from installed_app where name = ${owner}`)[0] as InstallationRow | undefined
  const known = scope.getStore()?.installations
  if (!known) return read()
  let row = known.get(owner)
  if (!row) {
    row = read()
    known.set(owner, row)
    // A failed read is not kept: the next caller asks again.
    row.catch(() => known.delete(owner))
  }
  return row
}

/** #625 (E5): the installed version and artifact an app is serving now. An
 *  outbound read records it before its handler runs outside every lock. */
export async function servingIdentity(app: string): Promise<string> {
  const [row] = await sql`select package_version, artifact_digest from installed_app where name = ${app}`
  return `${String(row?.package_version)}:${String(row?.artifact_digest)}`
}

/** #625 (E5): after an outbound handler ran outside every lock, is its app
 *  still enabled, active and serving the version it was authorized under?
 *  Checked under the shared lifecycle lock, before anything it produced is
 *  answered; `then` (its view records) runs under that same lock, only when
 *  the check passes, so nothing is written for an app changed meanwhile. */
export function assertStillServing(app: string, identity: string, then: () => Promise<void>): Promise<void> {
  return appOperation(async () => {
    const [installed] = await sql`select enabled, activation_pending, package_version from installed_app where name = ${app}`
    if (installed?.enabled && (installed.activation_pending || (await import('./runtime-packages')).runsBefore(app, String(installed.package_version)))) throw new AppUpdatingError()
    if (!installed?.enabled || !activeApps.has(app))
      throw new AppError('PermissionError', `App ${app} is disabled or unavailable`)
    if (await servingIdentity(app) !== identity) throw siteUpdated()
    await then()
  })
}

export interface DeployLockWait { attemptSeconds: number; pauseSeconds: number; attempts: number }

/** #971: how a deploy waits for the exclusive lifecycle lock: 585 seconds in
 *  all. A waiting attempt stalls every new request behind it (Postgres queues
 *  them; deploy-instance.test.ts proves it), so an attempt is short and the
 *  pause equal to it: people get at least half the time, and a normal request
 *  finishes within one attempt. Railway sets no pre-deploy limit by default. */
export const DEPLOY_LOCK_WAIT: DeployLockWait = { attemptSeconds: 15, pauseSeconds: 15, attempts: 20 }

class DeployLockBusy extends Error {}

/** Who holds the shared lifecycle lock, for the log: a failed try names them. */
async function lifecycleLockHolders(): Promise<string> {
  const [row] = await locks`select count(*)::int as n, coalesce(ceil(extract(epoch from max(clock_timestamp() - a.xact_start))), 0)::int as oldest
    from pg_locks l join pg_stat_activity a on a.pid = l.pid
    where l.locktype = 'advisory' and l.classid = 296 and l.objid = 1 and l.granted
      and l.database = (select oid from pg_database where datname = current_database())`
  return `${row.n} live request${row.n === 1 ? '' : 's'} or job${row.n === 1 ? '' : 's'}, the oldest running for ${row.oldest} seconds`
}

/** #943: an instance deploy holds the exclusive lifecycle lock from before its
 *  transaction takes any lock until it ends, so it never waits for live
 *  requests while holding a row they wait for: nested app operations (install,
 *  discovery, the settings apply) then run inside it.
 *  #971: each try is its own transaction, so a pause holds nothing and nothing
 *  queues behind it. Only the wait for this lock is retried: a lock wait inside
 *  `fn` is the deploy's own failure and has changed nothing, so it just fails. */
export async function instanceDeployOperation<T>(fn: () => Promise<T>, wait: DeployLockWait, log: (line: string) => void = () => {}): Promise<T> {
  if (scope.getStore()) throw new Error('An instance deploy cannot run inside another app operation')
  const started = Date.now()
  const elapsed = () => Math.ceil((Date.now() - started) / 1000)
  for (let attempt = 1; ; attempt++) {
    try {
      return await locks.begin(async (tx) => {
        try {
          await tx.unsafe(`set local lock_timeout = '${Math.ceil(wait.attemptSeconds * 1000)}ms'`)
          await tx`select pg_advisory_xact_lock(296, 1)`
        } catch (error) {
          if ((error as { code?: string }).code === '55P03') throw new DeployLockBusy()
          throw error
        }
        log(`Deploy: lifecycle lock taken on try ${attempt}, after ${elapsed()} seconds`)
        return scope.run({ exclusive: true }, fn)
      }) as T
    } catch (error) {
      if (!(error instanceof DeployLockBusy)) throw error
    }
    const holders = await lifecycleLockHolders()
    const last = attempt >= wait.attempts
    log(`Deploy: try ${attempt} of ${wait.attempts}: the live server is still busy (${holders})${last ? '' : `; trying again in ${wait.pauseSeconds} seconds`}`)
    if (last) throw new Error(`The live server kept the apps busy for ${elapsed()} seconds, so the deploy did not start; nothing changed. Deploy again.`)
    await new Promise((resolve) => setTimeout(resolve, wait.pauseSeconds * 1000))
  }
}

export function provisionApp<T>(name: string, fn: () => Promise<T>): Promise<T> {
  return appOperation(() => scope.run({ exclusive: true, provisioning: name }, fn), true)
}

/** #1764: refused because the app is switched off or can't run here, and for no other reason. */
export class AppUnavailableError extends AppError {
  constructor(message: string) { super('PermissionError', message) }
}

/** #912: refused like any unavailable app (403, audited), but answered with
 *  its plain reason, never as a bare "Application access refused". */
export class AppNotRunningError extends AppUnavailableError {}

/** #1960: an app whose new version is in place, and this server does not run it yet: between a release's database step
 *  and the new server, or in the middle of an upgrade. It is back in a moment, so nothing says it is switched off. */
export class AppUpdatingError extends AppUnavailableError {
  constructor() {
    super('The site is being updated. It will be back in a moment.')
    this.type = 'SiteUpdatingError'
  }
}

/** #1960: refused because the page was opened before an update; only a page loaded again can go on. */
const siteUpdated = () => new AppError('SiteUpdatedError', 'The site was just updated. Load the page again to go on.')

/** #1764: `work` on one of several apps' Tables, or `instead` where that Table's app is switched off or can't run
 *  here: an unavailable app stops only itself. Every other failure is thrown on. Not for work that changes or removes
 *  what the app's rows may point at: that must refuse. */
export async function orWhenAppUnavailable<T, R>(work: () => Promise<T>, instead: () => R | Promise<R>): Promise<T | R> {
  try {
    return await work()
  } catch (error) {
    if (error instanceof AppUnavailableError) return instead()
    throw error
  }
}

/** The installed app `owner`, refused unless it is switched on, activated and running here. With
 *  `uninstalledOk`, an owner with no installation passes: there is nothing to switch off. */
async function switchedOn(owner: string, uninstalledOk = false) {
  const installed = await installation(owner)
  if (!installed && uninstalledOk) return undefined
  if (!installed?.enabled) throw new AppUnavailableError(`App ${owner} is disabled or unavailable`)
  if (installed.activation_pending) throw new AppUpdatingError()
  // #912: installed or enabled by another process while this one ran: start
  // it now, or say plainly why it cannot run here (not an access refusal).
  if (!activeApps.has(owner)) {
    const apps = await import('./apps')
    if (!(await apps.activateInstalledApp(owner))) throw new AppNotRunningError(await apps.whyAppNotRunning(owner))
  } else if ((await import('./runtime-packages')).runsBefore(owner, String(installed.package_version))) throw new AppUpdatingError()
  return installed
}

/** ADR 0037: whether `app`'s rules on another's Table run in this save or delete, read from its
 *  installation as an app's own Tables are (#912): on, and started here if another process switched
 *  it on; or switched off, or not installed, and resting. One that is on but cannot run here refuses. */
export async function ruleAppRuns(app: string): Promise<boolean> {
  if (scope.getStore()?.provisioning === app) return true
  try {
    return (await switchedOn(app, true)) !== undefined
  } catch (error) {
    // Being updated (#1960): the rules this server has go on running until the new one is up.
    if (error instanceof AppUpdatingError) return activeApps.has(app)
    if (error instanceof AppNotRunningError || !(error instanceof AppError) || error.type !== 'PermissionError') throw error
    return false
  }
}

/** ADR 0037 (row 22's gap): a plainly named Table an app took over (#1524) refuses while that app is
 *  switched off, as its prefixed Tables do. No page-version check: the Table is read from every page. */
export async function assertAdoptedTableAvailable(owner: string | null | undefined): Promise<void> {
  if (!owner || scope.getStore()?.provisioning === owner) return
  await switchedOn(owner, true)
}

/** #1764: these Tables without those whose app is switched off or can't run here. Each app is asked once. */
export async function ofAvailableApps<T extends { name: string; owner_app: string | null }>(tables: readonly T[]): Promise<T[]> {
  const answers = new Map<string, boolean>()
  const out: T[] = []
  for (const table of tables) {
    const prefixed = table.name.includes('.')
    const app = prefixed ? table.name.split('.')[0]! : table.owner_app
    const key = `${app} ${prefixed}`
    if (!answers.has(key))
      answers.set(key, await orWhenAppUnavailable(async () => {
        if (prefixed) await switchedOn(app!)
        else await assertAdoptedTableAvailable(app)
        return true
      }, () => false))
    if (answers.get(key)) out.push(table)
  }
  return out
}

export async function assertAppAvailable(name: string, exactClientIdentity = false): Promise<void> {
  if (!name.includes('.')) return
  const owner = name.split('.')[0]
  if (scope.getStore()?.provisioning === owner) return
  const installed = (await switchedOn(owner))!
  const snapshot = clientVersion.getStore()
  // An agent's call speaks the version installed now, so it passes both checks.
  if (snapshot === INSTALLED) return
  const supplied = snapshot
  // The declared boundary requires an exact HTTP identity even on first install.
  // Trusted in-process calls have no HTTP client snapshot; legacy CRUD is unchanged.
  if (supplied === undefined || supplied.get(owner) === `${owner}@${installed.package_version}`) return
  if (exactClientIdentity && !supplied.has(owner)) throw new AppError('PermissionError', 'Application access refused')
  if (exactClientIdentity || (installed.migration_ledger as unknown[]).length > 0) throw siteUpdated()
}
