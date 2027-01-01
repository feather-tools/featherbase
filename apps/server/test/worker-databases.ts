// A Postgres database for each Vitest worker (#1981), so test files run side
// by side. Files that shared one database took each other's queued jobs and
// waited for each other's row locks.
//
//   featherbase_test_<checkout>_template      migrated once, kept until the migrations change
//   featherbase_test_<checkout>_<run>_w<n>    worker n's copy of it, dropped when the run ends
//   …_w<n>_ext                                its outside database, for a test that asks (external-database.ts)
//   <temp folder>/featherbase_test_<checkout>_<run>_w/<n>    the files uploaded to it, dropped with it
//
// <checkout> comes from this folder and <run> is the run's process, so two
// checkouts, or two runs in one checkout, never meet. DATABASE_URL says which
// Postgres they are made on; the database it names is not written to.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { hostname, tmpdir } from 'node:os'
import { join } from 'node:path'
import postgres from 'postgres'

/** What a worker needs to find its database; global set-up hands it over. */
export interface WorkerDatabases {
  /** DATABASE_URL as the run was given it. */
  url: string
  checkout: string
  template: string
  /** A worker's database is this and its number. */
  prefix: string
}

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`

export function databaseUrl(url: string, database: string): string {
  const named = new URL(url)
  named.pathname = `/${database}`
  return named.toString()
}

export function namesFor(url: string, checkout = join(import.meta.dirname, '../../..'), run = process.pid): WorkerDatabases {
  const own = `featherbase_test_${createHash('sha256').update(`${hostname()}\0${checkout}`).digest('hex').slice(0, 8)}`
  return { url, checkout, template: `${own}_template`, prefix: `${own}_${run}_w` }
}

/** What the template is built from. */
function migrationsFingerprint(): string {
  const folder = join(import.meta.dirname, '../migrations')
  const hash = createHash('sha256')
  for (const file of readdirSync(folder).sort()) hash.update(`${file}\0`).update(readFileSync(join(folder, file))).update('\0')
  return hash.digest('hex')
}

/** One connection to the server's `postgres` database: nothing is copied from it, and one place to hold the locks. */
async function asAdmin<T>(url: string, work: (admin: postgres.Sql) => Promise<T>): Promise<T> {
  const admin = postgres(databaseUrl(url, 'postgres'), { max: 1, onnotice: () => {}, prepare: false })
  try { return await work(admin) } finally { await admin.end({ timeout: 5 }) }
}

/** Has the template ready, building it again when the migrations are not the ones it was built from. */
export async function prepareTemplate(
  { url, checkout, template }: WorkerDatabases, build: (url: string) => Promise<void>, fingerprint = migrationsFingerprint(),
): Promise<void> {
  const note = JSON.stringify({ host: hostname(), checkout, migrations: fingerprint })
  await asAdmin(url, async (admin) => {
    // Held alone: no other run builds, and no worker copies, meanwhile. The connection's end lets go of it.
    await admin`select pg_advisory_lock(hashtext(${template}))`
    const [built] = await admin`select shobj_description(oid, 'pg_database') as note from pg_database where datname = ${template}`
    if (built?.note === note) return
    await admin.unsafe(`drop database if exists ${quote(template)} with (force)`)
    await admin.unsafe(`create database ${quote(template)}`)
    await build(databaseUrl(url, template))
    // Last, so that a build which stopped halfway is never taken for a finished one.
    await admin.unsafe(`comment on database ${quote(template)} is '${note.replaceAll("'", "''")}'`)
  })
}

// What is written outside any sandbox, so that one file's rows would reach the next one on its database:
//   background_job           jobs a run killed partway left queued; the next drainJobs() counts them
//   user_event               the app's own trail; eventSummary reads only the newest 800
//   instance_settings_apply  a settings file the CLI tests apply for real (#465 D5) keeps its fields locked
//   request_log              written for every call (#1468)
const OUTLIVE_A_FILE = ['background_job', 'user_event', 'instance_settings_apply', 'request_log']

export async function emptyWhatOutlivesAFile(url: string): Promise<void> {
  const db = postgres(url, { max: 1, onnotice: () => {}, prepare: false })
  try {
    for (const table of OUTLIVE_A_FILE) await db`delete from ${db(`featherbase.${table}`)}`
  } finally { await db.end({ timeout: 5 }) }
}

/** Worker `worker`'s database: copied from the template for its first file, and emptied of what the last one left for each after. */
export async function workerDatabase({ url, template, prefix }: WorkerDatabases, worker: number | string): Promise<string> {
  const name = `${prefix}${worker}`
  await asAdmin(url, async (admin) => {
    if ((await admin`select 1 from pg_database where datname = ${name}`).length) return emptyWhatOutlivesAFile(databaseUrl(url, name))
    await admin`select pg_advisory_lock_shared(hashtext(${template}))`
    await admin.unsafe(`create database ${quote(name)} template ${quote(template)}`)
  })
  return databaseUrl(url, name)
}

/** Where worker `worker`'s uploads go: its database's File rows are about these and no other worker's. */
export const workerStorage = ({ prefix }: WorkerDatabases, worker: number | string) => join(tmpdir(), prefix, String(worker))

function isRunning(pid: number): boolean {
  try { process.kill(pid, 0); return true }
  catch (error) { return (error as NodeJS.ErrnoException).code === 'EPERM' }
}

/** The end of a run: its databases go, and its uploads. */
export async function dropWorkerDatabases({ url, prefix }: WorkerDatabases): Promise<void> {
  rmSync(join(tmpdir(), prefix), { recursive: true, force: true })
  await asAdmin(url, async (admin) => {
    for (const { datname } of await admin`select datname from pg_database where starts_with(datname, ${prefix})`)
      await admin.unsafe(`drop database if exists ${quote(String(datname))} with (force)`)
  })
}

/** What nobody will use again: the databases of this checkout's killed runs, and the templates of checkouts that are gone. */
export async function dropLeftovers({ url, template }: WorkerDatabases): Promise<void> {
  const own = template.replace(/template$/, '')
  await asAdmin(url, async (admin) => {
    const databases = await admin`select datname, shobj_description(oid, 'pg_database') as note from pg_database where starts_with(datname, 'featherbase_test_')`
    for (const { datname, note } of databases) {
      const run = String(datname).startsWith(own) ? /^(\d+)_w/.exec(String(datname).slice(own.length))?.[1] : undefined
      if ((run && !isRunning(Number(run))) || (/_[0-9a-f]{8}_template$/.test(String(datname)) && note && itsCheckoutIsGone(String(note))))
        await admin.unsafe(`drop database if exists ${quote(String(datname))} with (force)`)
    }
  })
}

/** Only for a checkout of this machine: another one's folder can't be seen from here. A comment this file did not write says nothing. */
function itsCheckoutIsGone(note: string): boolean {
  try {
    const { host, checkout } = JSON.parse(note) as { host: string; checkout: string }
    return host === hostname() && !existsSync(checkout)
  } catch { return false }
}
