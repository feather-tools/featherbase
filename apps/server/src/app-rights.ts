import { z } from 'zod'
import { runAsPlatform } from './agent-context'
import { ADMIN_APP, ADMIN_APP_TITLE, DUTY_WORD, adminPageTitle, needsDutyMessage } from 'shared'
import { sql } from './db'
import { AppError } from './errors'
import { logActivity } from './audit'
import { ADMIN_DUTIES, NEVER_GIVEN_TABLES, adminDutyForRequest } from './admin-duties'
import { isActingSystemActor } from './system-actor'
import { readOnce } from './permission-reads'
import { rightsOnce } from './rights-once'

// #1772: one way to give access. Three steps, and you stop at the first that is enough.
//
//   App    may the person open it at all. An app that declares nothing has one level, Everything.
//   Level  a ready-made set of jobs.
//   Job    one named piece of work: its pages, its records (for each Table: view, add, edit, delete, each no,
//          their own or all) and its actions, together. In code a job is a `duty`: jobs.ts is the background jobs.
//
// Access is given to a person or to a role, and one more job can be given beyond a level. Every Table has a View
// job and a Change job nobody writes. The Admin is an app in the same list, with jobs and no levels
// (admin-duties.ts). Rights only add up; nothing takes one away.
//
// Enforcement is not a second engine. Each job is a role only this file gives, and its record rights are compiled
// into Permission rows, so lists, single rows, search, exports, imports, realtime and connected assistants all
// enforce it through the checks they already make. The one query that says which roles a person holds
// (permissions.ts) follows what was given to them and to their roles, through each level, to its jobs. Actions are
// checked where an action is authorised (app-access.ts), and an Admin page's own requests ask assertAdminRequest.

export const RECORD_VERBS = ['view', 'add', 'edit', 'delete'] as const
export type RecordVerb = (typeof RECORD_VERBS)[number]
export type Reach = 'no' | 'own' | 'all'
const WIDTH: Record<Reach, number> = { no: 0, own: 1, all: 2 }
const wider = (a: Reach, b: Reach): Reach => (WIDTH[a] >= WIDTH[b] ? a : b)
type Rights = Record<RecordVerb, Reach>

const reach = z.enum(['own', 'all'])
const actionName = z.string().regex(/^[a-z][a-z0-9_]{0,60}$/)
const columnName = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/)
const words = (what: string) => z.string().regex(/^[A-Z][A-Za-z0-9]*( [A-Za-z0-9]+){0,4}$/, `A ${what} is named in a few words, like "Approver" or "Decide Claims"`).max(40)
const levelName = words('level')
const dutyName = words(DUTY_WORD.lower)
const recordRights = z.object({ view: reach.optional(), add: z.literal(true).optional(), edit: reach.optional(), delete: reach.optional() }).strict()

/** The manifest's `rights`: the app's jobs, the levels made of them, what its actions are called and change, and
 *  the columns only an action sets. */
export const rightsDeclaration = z.object({
  duties: z.array(z.object({
    name: dutyName,
    /** One line an administrator reads when choosing. */
    summary: z.string().min(1).max(120).optional(),
    /** Addresses of the app's sidebar: the pages this job is done on. */
    pages: z.array(z.string().min(1)).optional(),
    records: z.record(z.string().min(1), recordRights).optional(),
    actions: z.array(actionName).optional(),
    /** Reads the app declares that only this job's holders may ask for. A read no job names is open to everyone
     *  who has the app. */
    reads: z.array(actionName).optional(),
  }).strict()).max(40).optional(),
  levels: z.array(z.object({
    name: levelName,
    summary: z.string().min(1).max(120).optional(),
    /** Another level of this app: this one has every job that one has, and what it adds. */
    includes: levelName.optional(),
    /** Jobs by name, or a Table's own job: `view:<Table>` or `change:<Table>`. */
    duties: z.array(z.string().min(1)).optional(),
  }).strict()).min(1).max(12),
  actions: z.record(actionName, z.object({
    label: z.string().min(1).max(40),
    /** The Table whose record the action is taken on: its button is drawn on that record, for those who may use it. */
    on: z.string().min(1).optional(),
    /** The Tables the action may change for someone who could not edit them by hand. */
    changes: z.array(z.string().min(1)).optional(),
    /** The button shows only while these columns of the record hold one of these values. */
    when: z.record(columnName, z.array(z.string()).min(1)).optional(),
  }).strict()).optional(),
  /** Per Table, the columns no one sets by hand: only an action does. */
  onlyByActions: z.record(z.string().min(1), z.array(columnName).min(1)).optional(),
}).strict()
export type RightsDeclaration = z.infer<typeof rightsDeclaration>

export interface Duty {
  key: string
  name: string
  summary?: string
  /** A job nobody wrote: a Table's View or Change, or the whole of an app that declares nothing. */
  auto: 'view' | 'change' | 'everything' | null
  pages: string[]
  /** Only the Tables the job gives something on. */
  records: Record<string, Rights>
  /** For a Table the job may edit: the only columns it may set. */
  columns: Record<string, string[]>
  /** For a Table the job may view: the only columns it may read. Every column, when the Table is not named. */
  readable?: Record<string, string[]>
  actions: string[]
  /** The app's reads only this job's holders may ask for. */
  reads: string[]
  /** The Admin's: the requests of its pages that no Table grant covers. */
  routes: string[]
}
export interface Level { key: string; name: string; summary?: string; duties: string[] }
export interface DeclaredAction { name: string; label: string; on?: string; changes: string[]; when?: Record<string, string[]> }
export interface RightsModel {
  /** False for an app that declares no rights: it has the one level, Everything. */
  declared: boolean
  levels: Level[]
  duties: Duty[]
  actions: DeclaredAction[]
  tables: string[]
  /** Every read the app declares. One no job names is open to everyone who has the app. */
  reads: string[]
  onlyByActions: Record<string, string[]>
}

interface ManifestForRights {
  name: string
  tables: { name: string; label?: string; columns?: { column_name: string; column_type?: string }[] }[]
  roles?: string[]
  permissions?: { table: string }[]
  actions?: { version: 1; names: string[]; tables: string[] } | { version: 2; operations: Record<string, unknown>; tables: string[] }
  reads?: { operations?: Record<string, unknown> }
  sidebar?: { sections: { items: { address: string; label?: string; children?: { address: string; label?: string }[] }[] }[] }
  rights?: RightsDeclaration
}

export const levelKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
const actionNames = (manifest: ManifestForRights) =>
  !manifest.actions ? [] : manifest.actions.version === 1 ? manifest.actions.names : Object.keys(manifest.actions.operations)
const noRights = (): Rights => ({ view: 'no', add: 'no', edit: 'no', delete: 'no' })
const allRights = (): Rights => ({ view: 'all', add: 'all', edit: 'all', delete: 'all' })
const titleCase = (name: string) => name.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')

/** The two jobs every Table has without anyone writing them. */
function tableDuties(table: string, label: string): Duty[] {
  return [
    { key: `view:${table}`, name: `View ${label} Records`, auto: 'view', pages: [], records: { [table]: { ...noRights(), view: 'all' } }, columns: {}, actions: [], reads: [], routes: [] },
    { key: `change:${table}`, name: `Change ${label} Records`, auto: 'change', pages: [], records: { [table]: allRights() }, columns: {}, actions: [], reads: [], routes: [] },
  ]
}

/** What a set of jobs allows on each Table, added together. */
export function recordsOf(model: RightsModel, keys: readonly string[]): Record<string, Rights> {
  const records: Record<string, Rights> = {}
  for (const duty of model.duties.filter((d) => keys.includes(d.key)))
    for (const [table, given] of Object.entries(duty.records)) {
      const now = (records[table] ??= noRights())
      for (const verb of RECORD_VERBS) now[verb] = wider(now[verb], given[verb])
    }
  return records
}
/** The actions a set of jobs may use. */
export const actionsOf = (model: RightsModel, keys: readonly string[]) =>
  [...new Set(model.duties.filter((d) => keys.includes(d.key)).flatMap((d) => d.actions))].sort()
export const levelActions = (model: RightsModel, level: Level) => actionsOf(model, level.duties)

/** Whether the app's access is its levels. An app that still declares roles or grants of its own (one not moved
 *  over yet) is left exactly as it was. */
export function usesLevels(manifest: Pick<ManifestForRights, 'rights' | 'roles' | 'permissions'>): boolean {
  return Boolean(manifest.rights) || (!(manifest.permissions ?? []).length && !(manifest.roles ?? []).length)
}

/** Whether an installed app, as its stored row (Installed App) says, is given by level. */
export function givenByLevel(row: Record<string, unknown> | undefined): boolean {
  const manifest = row?.manifest as ManifestForRights | null | undefined
  return Boolean(row?.runtime_package && manifest && Array.isArray(manifest.tables) && usesLevels(manifest))
}

/** The jobs and levels as they are enforced: `includes` followed, every Table's own jobs added. Throws, in words
 *  an app's author can act on, when the declaration can't be true; `featherbase validate` and every install and
 *  upgrade run it. */
export function resolveRights(manifest: ManifestForRights): RightsModel {
  const tables = manifest.tables.map((table) => table.name)
  const actions = actionNames(manifest)
  const reads = Object.keys(manifest.reads?.operations ?? {})
  const rights = manifest.rights
  const auto = manifest.tables.flatMap((table) => tableDuties(table.name, table.label ?? table.name))
  if (!rights)
    return {
      declared: false, tables, reads, onlyByActions: {},
      duties: [{ key: 'everything', name: 'Everything', summary: 'Everything in the app', auto: 'everything', pages: [], columns: {}, reads: [], routes: [],
        records: Object.fromEntries(tables.map((table) => [table, allRights()])), actions }, ...auto],
      levels: [{ key: 'everything', name: 'Everything', summary: 'Everything in the app', duties: ['everything'] }],
      actions: actions.map((name) => ({ name, label: titleCase(name), changes: [] })),
    }
  const fail = (message: string): never => { throw new Error(`rights: ${message}`) }
  const own = (table: string, what: string) => tables.includes(table) || fail(`${what} names ${table}, which is not one of the app's Tables`)
  const columnsOf = (table: string) => manifest.tables.find((t) => t.name === table)?.columns?.map((column) => column.column_name) ?? []
  const addresses = new Set((manifest.sidebar?.sections ?? []).flatMap((section) => section.items.flatMap((item) => [item.address, ...(item.children ?? []).map((child) => child.address)])))
  if ((manifest.permissions ?? []).some((p) => tables.includes(p.table)))
    fail(`an app with levels declares no grants on its own Tables: say it in a ${DUTY_WORD.lower}'s records`)
  if ((manifest.roles ?? []).length) fail('an app with levels declares no roles of its own: a level is what a person is given')

  const duties: Duty[] = []
  for (const declared of rights.duties ?? []) {
    const what = `the ${DUTY_WORD.lower} ${declared.name}`
    const key = levelKey(declared.name)
    if (key === 'everything' || duties.some((d) => d.key === key)) fail(`${what} is declared twice`)
    const records: Record<string, Rights> = {}
    for (const [table, given] of Object.entries(declared.records ?? {})) {
      own(table, what)
      const now: Rights = { view: given.view ?? 'no', add: given.add ? 'all' : 'no', edit: given.edit ?? 'no', delete: given.delete ?? 'no' }
      for (const verb of ['edit', 'delete'] as const)
        if (WIDTH[now[verb]] > WIDTH[now.view]) fail(`${what} may ${verb} ${now[verb] === 'all' ? 'every record' : 'their own records'} of ${table} but not view them`)
      if (RECORD_VERBS.some((verb) => now[verb] !== 'no')) records[table] = now
    }
    for (const action of declared.actions ?? []) if (!actions.includes(action)) fail(`${what} names the action ${action}, which the app does not declare`)
    for (const read of declared.reads ?? []) if (!reads.includes(read)) fail(`${what} names the read ${read}, which the app does not declare`)
    for (const page of declared.pages ?? []) if (!addresses.has(page)) fail(`${what} names the page ${page}, which is not an address in the app's sidebar`)
    duties.push({ key, name: declared.name, ...(declared.summary && { summary: declared.summary }), auto: null, pages: declared.pages ?? [], records,
      columns: {}, actions: [...new Set(declared.actions ?? [])], reads: [...new Set(declared.reads ?? [])], routes: [] })
  }
  duties.push(...auto)
  /** A level names a job by its name, or a Table's own job by its key. */
  const dutyKey = (named: string) => duties.find((d) => (d.auto ? d.key === named : d.name === named))?.key

  const declared = new Map<string, RightsDeclaration['levels'][number]>()
  for (const level of rights.levels) {
    if ([...declared.keys()].some((name) => levelKey(name) === levelKey(level.name))) fail(`the level ${level.name} is declared twice`)
    declared.set(level.name, level)
  }
  const resolved = new Map<string, Level>()
  function resolve(name: string, path: string[]): Level {
    const done = resolved.get(name)
    if (done) return done
    const level = declared.get(name) ?? fail(`the level ${path.at(-1)} includes ${name}, which is not a level of the app`)
    if (path.includes(name)) fail(`the levels ${[...path, name].join(' → ')} include each other`)
    const base = level.includes ? resolve(level.includes, [...path, name]) : undefined
    const held = (level.duties ?? []).map((named) => dutyKey(named) ?? fail(`the level ${name} names the ${DUTY_WORD.lower} ${named}, which the app does not declare`))
    const out: Level = { key: levelKey(name), name, ...(level.summary && { summary: level.summary }), duties: [...new Set([...(base?.duties ?? []), ...held])] }
    resolved.set(name, out)
    return out
  }
  const levels = rights.levels.map((level) => resolve(level.name, []))
  for (const action of actions)
    if (!duties.some((duty) => duty.actions.includes(action)))
      fail(`no ${DUTY_WORD.lower} may use the action ${action}: name it in a ${DUTY_WORD.lower}'s actions, or nobody but a System Manager can use it`)
  for (const [name, facts] of Object.entries(rights.actions ?? {})) {
    if (!actions.includes(name)) fail(`it describes the action ${name}, which the app does not declare`)
    if (facts.on) own(facts.on, `the action ${name}`)
    for (const table of facts.changes ?? []) {
      own(table, `the action ${name}`)
      if (!manifest.actions?.tables.includes(table)) fail(`the action ${name} changes ${table}, which the app's actions do not list among their Tables`)
    }
    if (facts.when && !facts.on) fail(`the action ${name} says when it shows but not on which Table's record`)
    for (const column of Object.keys(facts.when ?? {}))
      if (!columnsOf(facts.on!).includes(column)) fail(`the action ${name} shows by the column ${column}, which ${facts.on} does not have`)
  }
  for (const [table, columns] of Object.entries(rights.onlyByActions ?? {})) {
    own(table, 'onlyByActions')
    for (const column of columns) if (!columnsOf(table).includes(column)) fail(`onlyByActions names the column ${column}, which ${table} does not have`)
  }
  // The order an administrator reads them in: as the jobs first name them.
  const inOrder = [...new Set([...duties.flatMap((duty) => duty.actions), ...actions])]
  return {
    declared: true, levels, duties, tables, reads, onlyByActions: rights.onlyByActions ?? {},
    actions: inOrder.map((name) => {
      const facts = rights.actions?.[name]
      return { name, label: facts?.label ?? titleCase(name), ...(facts?.on && { on: facts.on }), changes: facts?.changes ?? [], ...(facts?.when && { when: facts.when }) }
    }),
  }
}

// ---- what is installed here ----

interface InstalledRights { app: string; title: string; summary?: string; model: RightsModel; changes: LevelChange[]; pageTitles: Record<string, string> }
export interface LevelChange { level: string; duty: string; held: boolean; changed_by: string; changed_at: string }

/** The Admin as an app: its own jobs (admin-duties.ts), and View and Change for each Table the site made itself.
 *  The platform's own Tables are given only through a named job. */
async function adminRights(): Promise<InstalledRights> {
  const made = await sql`select name, label from table_def d where owner_app is null and not d.system and kind = 'table' and not system_written
    and not decides_scope and archived_at is null and (to_jsonb(d)->'access_policy' is null or to_jsonb(d)->'access_policy' = 'null'::jsonb) order by name`
  const tables = made.map((r) => ({ name: String(r.name), label: String(r.label ?? r.name) })).filter((t) => !NEVER_GIVEN_TABLES.has(t.name))
  const named: Duty[] = ADMIN_DUTIES.map((duty) => ({
    key: duty.key, name: duty.name, summary: duty.summary, auto: null, pages: duty.pages, columns: duty.columns, ...(duty.readable && { readable: duty.readable }), actions: [], reads: [], routes: duty.routes,
    records: Object.fromEntries(Object.entries(duty.records).map(([table, given]) => [table, { ...noRights(), ...given }])),
  }))
  return {
    app: ADMIN_APP, title: ADMIN_APP_TITLE, summary: "The platform's own pages and Tables", changes: [],
    pageTitles: Object.fromEntries(ADMIN_DUTIES.flatMap((duty) => duty.pages).map((slug) => [slug, adminPageTitle(slug) ?? slug])),
    model: { declared: true, levels: [], actions: [], reads: [], onlyByActions: {},
      duties: [...named, ...tables.flatMap((t) => tableDuties(t.name, t.label))],
      tables: [...new Set([...ADMIN_DUTIES.flatMap((duty) => Object.keys(duty.records)), ...tables.map((t) => t.name)])] },
  }
}

/** The app's jobs and levels as this site enforces them: the app's own, with the site's changes on top. Null for
 *  an app that is not installed, or whose access is still its own roles and grants. */
export function installedRights(app: string): Promise<InstalledRights | null> {
  // Asked about each person waiting for an app (#1970): once for a read, like their Tables' other facts.
  // And once for a request (#2013): every page, file and list of apps asks it. A check that asks again on purpose does.
  const key = JSON.stringify(['app rights', app])
  return readOnce(key, () => rightsOnce(key, () => readRights(app)))
}
async function readRights(app: string): Promise<InstalledRights | null> {
  if (app === ADMIN_APP) return adminRights()
  const [row] = await sql`select manifest, runtime_package from installed_app where name = ${app} and runtime_package`
  if (!givenByLevel(row)) return null
  const manifest = row!.manifest as ManifestForRights & { title?: string; summary?: string }
  const model = resolveRights(manifest)
  // A Table the app declares may be a line-item Table, which follows its parent, or not here yet.
  const real = new Set((await sql`select name from table_def where name in ${sql(model.tables.length ? model.tables : [''])} and kind = 'table'`).map((r) => String(r.name)))
  model.tables = model.tables.filter((table) => real.has(table))
  model.duties = model.duties.filter((duty) => !duty.auto || duty.auto === 'everything' || Object.keys(duty.records).every((table) => real.has(table)))
  for (const duty of model.duties) duty.records = Object.fromEntries(Object.entries(duty.records).filter(([table]) => real.has(table)))
  for (const level of model.levels) level.duties = level.duties.filter((key) => model.duties.some((d) => d.key === key))
  const rows = await sql`select level, duty, held, changed_by, changed_at from featherbase.app_level_change where app = ${app} order by level, duty`
  const changes: LevelChange[] = []
  for (const change of rows) {
    const level = model.levels.find((l) => l.key === change.level)
    const duty = String(change.duty)
    if (!level || !model.duties.some((d) => d.key === duty) || level.duties.includes(duty) === change.held) continue
    level.duties = change.held ? [...level.duties, duty] : level.duties.filter((key) => key !== duty)
    changes.push({ level: level.key, duty, held: Boolean(change.held), changed_by: String(change.changed_by), changed_at: new Date(change.changed_at as string).toISOString() })
  }
  const pageTitles = Object.fromEntries((manifest.sidebar?.sections ?? []).flatMap((section) => section.items.flatMap((item) => [item, ...(item.children ?? [])]))
    .map((row) => [row.address, row.label ?? row.address]))
  return { app, title: manifest.title ?? app, ...(manifest.summary && { summary: manifest.summary }), model, changes, pageTitles }
}

/** The role one job is compiled into, and the role that only marks a level as held. No one is given either by
 *  hand: permissions.ts gives them from what was given here, and ignores a role of this shape ticked on a person. */
export const dutyRole = (app: string, duty: string) => `${app}:${duty}`
const COMPILED_ROLE = /^[a-z][a-z0-9_]{0,30}:/
const isAsked = async (person: string) => isActingSystemActor(person) || (await (await import('./permissions')).isPrivileged(person))

/** The jobs of the app this person holds today, through what was given to them and to their roles. */
export async function heldDuties(person: string, app: string): Promise<string[]> {
  const { getRoles } = await import('./permissions')
  const prefix = `${app}:`
  return (await getRoles(person)).filter((role) => role.startsWith(prefix) && !role.startsWith(`${prefix}=`)).map((role) => role.slice(prefix.length))
}

/** Whether the person has the app today. System Managers are not asked: they use everything. */
export async function hasApp(person: string, app: string): Promise<boolean> {
  const { getRoles } = await import('./permissions')
  return (await getRoles(person)).some((role) => role.startsWith(`${app}:`))
}

/** The actions of the app this person may use today: those of the jobs they hold. */
export async function usableActions(person: string, app: string): Promise<Set<string>> {
  const rights = await installedRights(app)
  if (!rights) return new Set()
  return new Set(actionsOf(rights.model, await heldDuties(person, app)))
}

/** The app's reads this person may not ask for, each with the jobs that would open it: a read a job names, when
 *  they hold none of the jobs that name it. Nothing for a System Manager, or in an app not given by level. */
export async function closedReads(person: string, app: string): Promise<Map<string, string[]>> {
  const rights = await installedRights(app)
  const closed = new Map<string, string[]>()
  if (!rights || await isAsked(person)) return closed
  const held = new Set(await heldDuties(person, app))
  for (const read of rights.model.reads) {
    const naming = rights.model.duties.filter((duty) => duty.reads.includes(read))
    if (naming.length && !naming.some((duty) => held.has(duty.key))) closed.set(read, naming.map((duty) => duty.name))
  }
  return closed
}

/** The app's pages closed to this person: a sidebar address a job names, when they hold none of the jobs that name
 *  it. The address is as the app declares it (`?view=x`, `#x`, or a path). */
export async function closedPages(person: string, app: string): Promise<{ address: string; title: string; needs: string[] }[]> {
  const rights = await installedRights(app)
  if (!rights || await isAsked(person)) return []
  const held = new Set(await heldDuties(person, app))
  const closed = []
  for (const address of new Set(rights.model.duties.flatMap((duty) => duty.pages))) {
    const naming = rights.model.duties.filter((duty) => duty.pages.includes(address))
    if (!naming.some((duty) => held.has(duty.key))) closed.push({ address, title: rights.pageTitles[address] ?? address, needs: naming.map((duty) => duty.name) })
  }
  return closed
}

/** What an app's refusal says when a job would open the read. */
export async function readRefusal(person: string, app: string, read: string): Promise<string | null> {
  const needs = (await closedReads(person, app)).get(read)
  return needs ? needsDutyMessage(needs, (await installedRights(app))!.title) : null
}

/** Every job a person holds, by app: what the shell draws from. */
export async function dutiesByApp(roles: readonly string[]): Promise<Record<string, string[]>> {
  const held: Record<string, string[]> = {}
  for (const role of roles) {
    const at = role.indexOf(':')
    if (!COMPILED_ROLE.test(role) || role[at + 1] === '=') continue
    ;(held[role.slice(0, at)] ??= []).push(role.slice(at + 1))
  }
  return held
}

/** A request one of the Admin's pages makes: a System Manager's, or whoever holds the job that names it. The
 *  refusal names that job. */
export async function assertAdminRequest(user: string, route: string): Promise<void> {
  const duty = adminDutyForRequest(route)
  if (!duty) throw new Error(`No job answers ${route}`)
  if (await isAsked(user)) return
  if ((await heldDuties(user, ADMIN_APP)).includes(duty.key)) return
  throw new AppError('PermissionError', needsDutyMessage(duty.name, ADMIN_APP_TITLE))
}

// ---- compiling jobs into the grants every route already checks ----

type Operations = { read?: '*' | string[]; create?: '*' | string[]; update?: '*' | string[]; delete?: true }
interface Grant { table: string; role: string; scope_mode: 'all' | 'creator'; operations: Operations }

function grantsFor(role: string, table: string, record: Rights, writable: '*' | string[], readable: '*' | string[] = '*'): Grant[] {
  const grants: Grant[] = []
  for (const [scope, want] of [['all', 'all'], ['creator', 'own']] as const) {
    const operations: Operations = {}
    if (record.view === want) operations.read = readable
    if (record.add === want) operations.create = writable
    if (record.edit === want) operations.update = writable
    if (record.delete === want) operations.delete = true
    if (Object.keys(operations).length) grants.push({ table, role, scope_mode: scope, operations })
  }
  return grants
}

/** Bring the app's compiled roles and grants in step with its jobs, its levels, the site's changes and what was
 *  given. Nothing is compiled for a job nobody holds, so an app nobody was given leaves no role and no grant. */
export async function syncAppRights(app: string): Promise<void> {
  const prefix = `${app}:`
  // The Admin is not an installed app: its compiled grants are the platform's own.
  const owner = app === ADMIN_APP ? null : app
  // One rebuild of an app's grants at a time: two changes at once must not leave the wider of the two behind.
  await sql`select pg_advisory_xact_lock(hashtext(${`app-rights:${app}`}))`
  const gone = await sql`delete from permission where starts_with(role, ${prefix}) and owner_app is not distinct from ${owner} returning row_id`
  if (gone.length) await sql`delete from featherbase.permission_column where parent in ${sql(gone.map((r) => String(r.row_id)))}`
  await sql`delete from featherbase.app_level_duty where app = ${app}`
  const rights = await installedRights(app)
  const grants: Grant[] = []
  // The Admin's Tables come and go (archived, made a Table that decides access): a job on one that is no longer
  // givable ends, and does not return by itself when the Table does.
  if (rights && app === ADMIN_APP)
    await sql`delete from featherbase.app_grant where app = ${app} and kind = 'duty' and not (thing = any(${rights.model.duties.map((duty) => duty.key)}::text[]))`
  if (rights) {
    const { model } = rights
    for (const level of model.levels)
      for (const duty of ['', ...level.duties])
        await sql`insert into featherbase.app_level_duty (app, level, duty) values (${app}, ${level.key}, ${duty})`
    const { getMeta } = await import('./meta')
    const writable = async (duty: Duty, table: string): Promise<'*' | string[]> => {
      const kept = model.onlyByActions[table] ?? []
      const only = duty.columns[table]
      if (!only && !kept.length) return '*'
      const all = (await getMeta(table)).columns.map((column) => column.column_name)
      return all.filter((name) => !kept.includes(name) && (!only || only.includes(name)))
    }
    const given = await sql`select distinct kind, thing from featherbase.app_grant where app = ${app}`
    const held = new Set<string>()
    for (const row of given) {
      if (row.kind === 'duty') held.add(String(row.thing))
      else for (const key of model.levels.find((l) => l.key === row.thing)?.duties ?? []) held.add(key)
    }
    for (const duty of model.duties.filter((d) => held.has(d.key)))
      for (const [table, record] of Object.entries(duty.records))
        if (model.tables.includes(table)) grants.push(...grantsFor(dutyRole(app, duty.key), table, record, await writable(duty, table), duty.readable?.[table] ?? '*'))
  }
  const roles = [...new Set(grants.map((grant) => grant.role))]
  const { provisionGrants } = await import('./apps')
  // What people gave, compiled again: an agent's change of a Table leads here, and it may write no grant itself (#1925).
  if (grants.length) await runAsPlatform(() => provisionGrants({ name: app, roles, runtime_package: owner !== null }, grants as never))
  await sql`delete from role where starts_with(row_id, ${prefix}) and not (row_id = any(${roles}::text[]))
    and not exists (select 1 from permission where permission.role = role.row_id)`
}

// ---- giving, changing and explaining ----

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), 'That is not a day').nullish()
const to = { person: z.string().min(1).optional(), role: z.string().min(1).optional(), app: z.string().min(1) }
const giveSchema = z.object({ ...to, level: z.string().min(1).optional(), reason: z.string().trim().max(300).nullish(), ends_on: day }).strict()
const allowSchema = z.object({ ...to, duty: z.string().min(1), reason: z.string().trim().max(300).nullish(), ends_on: day }).strict()
const changeSchema = z.object({ app: z.string().min(1), level: z.string().min(1), duty: z.string().min(1), held: z.boolean() }).strict()

function parsed<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new AppError('ValidationError', result.error.issues[0]?.message ?? 'Expected an access change')
  return result.data
}
async function rightsOf(app: string): Promise<InstalledRights> {
  const rights = await installedRights(app)
  if (!rights) throw new AppError('ValidationError', `${app} is not an app whose access is given by level on this site`)
  return rights
}
async function realPerson(person: string) {
  const [row] = await sql`select full_name, email from person where row_id = ${person}`
  if (!row) throw new AppError('ValidationError', 'No such person')
  return row
}
interface Holder { kind: 'person' | 'role'; id: string }
/** Who is given: one person, or one role of the site. Never one of the platform's own roles: System Manager has
 *  everything already, and All and Guest are held by everyone. */
async function holderOf(input: { person?: string; role?: string }): Promise<Holder> {
  if (Boolean(input.person) === Boolean(input.role)) throw new AppError('ValidationError', 'Say one person, or one role')
  if (input.person) { await realPerson(input.person); return { kind: 'person', id: input.person } }
  const role = input.role!
  const { PLATFORM_ROLES } = await import('./permissions')
  if (PLATFORM_ROLES.includes(role) || COMPILED_ROLE.test(role)) throw new AppError('ValidationError', `${role} is one of the platform's own roles: it is not given an app or a ${DUTY_WORD.lower}`)
  if (!(await sql`select 1 from role where row_id = ${role}`).length) throw new AppError('ValidationError', 'No such role')
  return { kind: 'role', id: role }
}
const say = (holder: Holder) => (holder.kind === 'role' ? `the role ${holder.id}` : holder.id)

/** Give a person or a role an app, or change their level in it. With no level named, the app's first (its lowest). */
export async function giveApp(actor: string, input: unknown) {
  const { app, level, reason, ends_on, ...who } = parsed(giveSchema, input)
  const rights = await rightsOf(app)
  const holder = await holderOf(who)
  if (!rights.model.levels.length) throw new AppError('ValidationError', `${rights.title} has no levels: give a ${DUTY_WORD.lower} instead`)
  const chosen = level ? rights.model.levels.find((l) => l.key === level) : rights.model.levels[0]
  if (!chosen) throw new AppError('ValidationError', `${rights.title} has no level ${level}`)
  await sql`delete from featherbase.app_grant where holder_kind = ${holder.kind} and holder = ${holder.id} and app = ${app} and kind = 'level'`
  await sql`insert into featherbase.app_grant (holder_kind, holder, app, kind, thing, reason, ends_on, given_by)
    values (${holder.kind}, ${holder.id}, ${app}, 'level', ${chosen.key}, ${reason || null}, ${ends_on ?? null}, ${actor})`
  await syncAppRights(app)
  await logActivity(actor, `app_given ${app}: ${say(holder)} as ${chosen.name}${ends_on ? ` until ${ends_on}` : ''}`.slice(0, 140))
  return { ...who, app, level: chosen.key }
}

/** Take an app from a person or a role: their level and every job they were given in it. */
/** Whose grant is taken back: the holder as named, whether or not it still exists, so a leftover can be removed. */
function namedHolder(input: { person?: string; role?: string }): Holder {
  if (Boolean(input.person) === Boolean(input.role)) throw new AppError('ValidationError', 'Say one person, or one role')
  return input.person ? { kind: 'person', id: input.person } : { kind: 'role', id: input.role! }
}

export async function takeApp(actor: string, input: unknown) {
  const { app, ...who } = parsed(z.object(to).strict(), input)
  const holder = namedHolder(who)
  const gone = await sql`delete from featherbase.app_grant where holder_kind = ${holder.kind} and holder = ${holder.id} and app = ${app} returning 1`
  await syncAppRights(app)
  if (gone.length) await logActivity(actor, `app_taken ${app}: ${say(holder)}`.slice(0, 140))
  return { ...who, app }
}

/** Give a person or a role one job. In an app with levels it is one more job beyond their level: they must have
 *  the app, and the reason is required. In an app with no levels (the Admin) a job is what is given. */
export async function allowDuty(actor: string, input: unknown) {
  const { app, duty: key, reason, ends_on, ...who } = parsed(allowSchema, input)
  const rights = await rightsOf(app)
  const holder = await holderOf(who)
  const duty = rights.model.duties.find((d) => d.key === key)
  if (!duty) throw new AppError('ValidationError', `${rights.title} has no ${DUTY_WORD.lower} ${key}`)
  if (rights.model.levels.length) {
    if (!reason) throw new AppError('ValidationError', `Say why this ${DUTY_WORD.lower} is allowed beyond their level`)
    // A role's job counts for each holder of the role who has the app; a person must have it already.
    if (holder.kind === 'person' && !(await hasApp(holder.id, app)))
      throw new AppError('ValidationError', `Give them ${rights.title} first: this is one more ${DUTY_WORD.lower} beyond a level`)
  }
  await sql`insert into featherbase.app_grant (holder_kind, holder, app, kind, thing, reason, ends_on, given_by)
    values (${holder.kind}, ${holder.id}, ${app}, 'duty', ${duty.key}, ${reason || null}, ${ends_on ?? null}, ${actor})
    on conflict (holder_kind, holder, app, kind, thing) do update set reason = excluded.reason, ends_on = excluded.ends_on,
      given_by = excluded.given_by, given_at = now()`
  await syncAppRights(app)
  await logActivity(actor, `app_job_given ${app}: ${say(holder)} may ${duty.name}${ends_on ? ` until ${ends_on}` : ''}`.slice(0, 140))
  return { ok: true }
}

export async function removeDuty(actor: string, input: unknown) {
  const { app, duty, ...who } = parsed(z.object({ ...to, duty: z.string().min(1) }).strict(), input)
  const holder = namedHolder(who)
  const gone = await sql`delete from featherbase.app_grant
    where holder_kind = ${holder.kind} and holder = ${holder.id} and app = ${app} and kind = 'duty' and thing = ${duty} returning 1`
  await syncAppRights(app)
  if (gone.length) await logActivity(actor, `app_job_taken ${app}: ${say(holder)} no longer has ${duty}`.slice(0, 140))
  return { ok: true }
}

/** Change which jobs a level holds on this site. Setting it back to what the app says removes the change. */
export async function changeLevel(actor: string, input: unknown) {
  const change = parsed(changeSchema, input)
  const rights = await rightsOf(change.app)
  const [row] = await sql`select manifest from installed_app where name = ${change.app} and runtime_package`
  const appsOwn = row ? resolveRights(row.manifest as ManifestForRights).levels.find((l) => l.key === change.level) : undefined
  const level = rights.model.levels.find((l) => l.key === change.level)
  const duty = rights.model.duties.find((d) => d.key === change.duty)
  if (!level || !appsOwn) throw new AppError('ValidationError', `${rights.title} has no level ${change.level}`)
  if (!duty) throw new AppError('ValidationError', `${rights.title} has no ${DUTY_WORD.lower} ${change.duty}`)
  if (appsOwn.duties.includes(duty.key) === change.held)
    await sql`delete from featherbase.app_level_change where app = ${change.app} and level = ${change.level} and duty = ${duty.key}`
  else
    await sql`insert into featherbase.app_level_change (app, level, duty, held, changed_by)
      values (${change.app}, ${change.level}, ${duty.key}, ${change.held}, ${actor})
      on conflict (app, level, duty) do update set held = excluded.held, changed_by = excluded.changed_by, changed_at = now()`
  await syncAppRights(change.app)
  await logActivity(actor, `app_level_changed ${change.app}: ${level.name} ${change.held ? 'now holds' : 'no longer holds'} ${duty.name}`.slice(0, 140))
  return { ok: true }
}

/** Put a level back to what the app says. */
export async function resetLevel(actor: string, input: unknown) {
  const { app, level } = parsed(z.object({ app: z.string().min(1), level: z.string().min(1) }).strict(), input)
  const gone = await sql`delete from featherbase.app_level_change where app = ${app} and level = ${level} returning 1`
  await syncAppRights(app)
  if (gone.length) await logActivity(actor, `app_level_reset ${app}: ${level} is as the app says again`.slice(0, 140))
  return { ok: true }
}

/** When an app is uninstalled: what was given in it and the site's changes all go with it. */
export async function forgetAppRights(app: string): Promise<void> {
  await sql`delete from featherbase.app_grant where app = ${app}`
  await sql`delete from featherbase.app_level_change where app = ${app}`
  await syncAppRights(app)
}

/** Whether what was given still counts today, by the site's own day: the same day the server enforces by. */
const inForce = (given: { in_force: boolean } | undefined) => given?.in_force ?? true
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A day as every screen writes it: 23-Dec-2026. */
const sayDay = (iso: string) => `${iso.slice(8, 10)}-${MONTHS[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`
const dayOf = (value: unknown) => (value == null ? null : (value instanceof Date ? value.toISOString() : String(value)).slice(0, 10))

async function labels(tables: string[]) {
  const rows = tables.length ? await sql`select name, label from table_def where name in ${sql(tables)}` : []
  return new Map(rows.map((r) => [String(r.name), String(r.label ?? r.name)]))
}
async function names(people: string[]) {
  const rows = people.length ? await sql`select row_id, full_name, email from person where row_id in ${sql([...new Set(people)])}` : []
  return new Map(rows.map((r) => [String(r.row_id), { name: String(r.full_name ?? r.email ?? r.row_id), email: r.email == null ? null : String(r.email) }]))
}

interface GrantRow { holder_kind: 'person' | 'role'; holder: string; kind: 'level' | 'duty'; thing: string; reason: string | null; ends_on: unknown; in_force: boolean; given_by: string; given_at: unknown }
const grantsIn = async (app: string) => (await sql`select holder_kind, holder, kind, thing, reason, ends_on, (ends_on is null or ends_on >= featherbase.instance_today()) as in_force, given_by, given_at from featherbase.app_grant
  where app = ${app} order by given_at, holder`) as unknown as GrantRow[]

async function describeApp(rights: InstalledRights) {
  const { model } = rights
  const label = await labels(model.tables)
  return {
    app: rights.app, title: rights.title, summary: rights.summary ?? null, declared: model.declared,
    tables: model.tables.map((name) => ({ name, label: label.get(name) ?? name, only_by_actions: model.onlyByActions[name] ?? [] })),
    actions: model.actions.map((a) => ({ name: a.name, label: a.label, on: a.on ?? null, changes: a.changes })),
    duties: model.duties.map((duty) => ({ ...duty, summary: duty.summary ?? null, pages: duty.pages.map((slug) => ({ slug, title: rights.pageTitles[slug] ?? slug })) })),
    // What no job names is open to everyone who has the app; the access page says so.
    open_pages: Object.entries(rights.pageTitles).filter(([slug]) => !model.duties.some((duty) => duty.pages.includes(slug))).map(([slug, title]) => ({ slug, title })),
    open_reads: model.reads.filter((read) => !model.duties.some((duty) => duty.reads.includes(read))),
    levels: model.levels.map((level) => ({ ...level, summary: level.summary ?? null, changed: rights.changes.filter((c) => c.level === level.key) })),
  }
}
const briefly = (rights: InstalledRights) => ({
  app: rights.app, title: rights.title, summary: rights.summary ?? null, by_level: true, declared: rights.model.declared,
  levels: rights.model.levels.map((l) => ({ key: l.key, name: l.name, summary: l.summary ?? null })),
  duties: rights.model.duties.map((d) => ({ key: d.key, name: d.name, summary: d.summary ?? null, auto: d.auto })),
})

/** Every app on the site, the Admin first: those given by level or by job, with how many people and roles have
 *  each, and those still given by their own roles. */
export async function accessApps() {
  const installed = await sql`select name, manifest from installed_app where runtime_package order by name`
  const counts = new Map((await sql`select app, count(distinct (holder_kind, holder))::int as holders from featherbase.app_grant
    where ends_on is null or ends_on >= featherbase.instance_today() group by app`).map((r) => [String(r.app), Number(r.holders)]))
  const apps = [{ ...briefly(await adminRights()), people: counts.get(ADMIN_APP) ?? 0 }]
  for (const row of installed) {
    const rights = await installedRights(String(row.name))
    const manifest = row.manifest as { title?: string; summary?: string } | null
    apps.push(rights
      ? { ...briefly(rights), people: counts.get(rights.app) ?? 0 }
      : { app: String(row.name), title: manifest?.title ?? String(row.name), summary: manifest?.summary ?? null, by_level: false, declared: false, levels: [], duties: [], people: 0 })
  }
  return apps
}

/** One app: its jobs, its levels as sets of jobs, and the people and roles who have it. */
export async function appAccess(app: string) {
  const rights = await rightsOf(app)
  const given = await grantsIn(app)
  const who = await names(given.flatMap((r) => [r.given_by, ...(r.holder_kind === 'person' ? [r.holder] : [])]))
  const dutyName = (key: string) => rights.model.duties.find((d) => d.key === key)?.name ?? null
  const holders = [...new Map(given.map((r) => [`${r.holder_kind}/${r.holder}`, r])).values()]
  return {
    ...(await describeApp(rights)),
    holders: holders.map((h) => {
      const own = given.filter((r) => r.holder_kind === h.holder_kind && r.holder === h.holder)
      const level = own.find((r) => r.kind === 'level')
      return {
        holder_kind: h.holder_kind, holder: h.holder,
        name: h.holder_kind === 'role' ? h.holder : who.get(h.holder)?.name ?? h.holder, email: h.holder_kind === 'role' ? null : who.get(h.holder)?.email ?? null,
        level: level?.thing ?? null, level_name: level ? rights.model.levels.find((l) => l.key === level.thing)?.name ?? null : null,
        reason: level?.reason ?? null, ends_on: dayOf(level?.ends_on), in_force: inForce(level),
        given_by: level ? who.get(level.given_by)?.name ?? level.given_by : null,
        duties: own.filter((r) => r.kind === 'duty').map((r) => ({ duty: r.thing, name: dutyName(r.thing), reason: r.reason, ends_on: dayOf(r.ends_on), in_force: inForce(r),
          given_by: who.get(r.given_by)?.name ?? r.given_by })),
      }
    }),
  }
}

/** The roles of the site a person holds that an app or a job can be given to. */
async function givableRoles(person: string): Promise<string[]> {
  const { directRoles, PLATFORM_ROLES } = await import('./permissions')
  return (await directRoles(person)).filter((role) => !COMPILED_ROLE.test(role) && !PLATFORM_ROLES.includes(role))
}

/** One person: every app on the site, and what they hold in each, themselves and through their roles. */
export async function personAccess(person: string) {
  const who = await realPerson(person)
  const roles = await givableRoles(person)
  const given = (await sql`select app, holder_kind, holder, kind, thing, reason, ends_on, (ends_on is null or ends_on >= featherbase.instance_today()) as in_force, given_by, given_at from featherbase.app_grant
    where (holder_kind = 'person' and holder = ${person}) or (holder_kind = 'role' and holder = any(${roles}::text[])) order by given_at`) as unknown as (GrantRow & { app: string })[]
  const givers = await names(given.map((r) => r.given_by))
  const { isPrivileged } = await import('./permissions')
  return {
    person, name: String(who.full_name ?? who.email ?? person), email: who.email == null ? null : String(who.email),
    system_manager: await isPrivileged(person), roles,
    apps: (await accessApps()).map((app) => {
      const here = given.filter((r) => r.app === app.app)
      const own = here.find((r) => r.holder_kind === 'person' && r.kind === 'level')
      const dutyName = (key: string) => app.duties.find((d) => d.key === key)?.name ?? key
      return { ...app, people: undefined,
        held: own ? { level: own.thing, level_name: app.levels.find((l) => l.key === own.thing)?.name ?? null, reason: own.reason,
          ends_on: dayOf(own.ends_on), in_force: inForce(own), given_by: givers.get(own.given_by)?.name ?? own.given_by,
          given_at: new Date(own.given_at as string).toISOString() } : null,
        // Everything else that reaches them here: jobs of their own, and what their roles were given.
        also: here.filter((r) => r !== own).map((r) => ({ through_role: r.holder_kind === 'role' ? r.holder : null, kind: r.kind,
          name: r.kind === 'level' ? app.levels.find((l) => l.key === r.thing)?.name ?? r.thing : dutyName(r.thing), ends_on: dayOf(r.ends_on), in_force: inForce(r) })) }
    }),
  }
}

export interface WhyLine { kind: 'record' | 'action'; thing: string; label: string; verb: RecordVerb | 'use'; value: Reach; because: string[] }

/** "Why can this person do this?": every job of one app, whether this person holds it and where it comes from
 *  (their level, a role's level, one more job, a level as changed on this site, or being a System Manager), then
 *  each thing they can do with the jobs that give it. */
export async function whyInApp(person: string, app: string) {
  const rights = await rightsOf(app)
  const { model } = rights
  const who = await realPerson(person)
  const roles = await givableRoles(person)
  const reaching = (await grantsIn(app)).filter((r) => (r.holder_kind === 'person' ? r.holder === person : roles.includes(r.holder)))
  const givers = await names([...reaching.map((r) => r.given_by), ...rights.changes.map((c) => c.changed_by)])
  const by = (id: unknown) => givers.get(String(id))?.name ?? String(id)
  const on = (value: unknown) => sayDay(new Date(value as string).toISOString())
  const whom = (r: GrantRow) => (r.holder_kind === 'role' ? `the role ${r.holder}` : 'them')
  const levelsHeld = reaching.filter((r) => r.kind === 'level' && inForce(r))
  const hasApp = model.levels.length ? levelsHeld.length > 0 : reaching.some((r) => inForce(r))
  const { isPrivileged } = await import('./permissions')
  const systemManager = await isPrivileged(person)
  const duties = model.duties.map((duty) => {
    const because: string[] = []
    for (const given of levelsHeld) {
      const level = model.levels.find((l) => l.key === given.thing)
      if (!level?.duties.includes(duty.key)) continue
      const change = rights.changes.find((c) => c.level === level.key && c.duty === duty.key)
      because.push(`The level ${level.name}, given to ${whom(given)}${change ? `, which holds this ${DUTY_WORD.lower} on this site since ${by(change.changed_by)} added it on ${on(change.changed_at)}` : ''}`)
    }
    for (const given of reaching.filter((r) => r.kind === 'duty' && r.thing === duty.key && inForce(r))) {
      if (model.levels.length && !hasApp) continue
      because.push(`${model.levels.length ? `One more ${DUTY_WORD.lower}, given` : 'Given'} to ${whom(given)} by ${by(given.given_by)} on ${on(given.given_at)}${given.ends_on ? `, until ${sayDay(dayOf(given.ends_on)!)}` : ''}${given.reason ? `: ${given.reason}` : ''}`)
    }
    const taken = levelsHeld.flatMap((given) => rights.changes.filter((c) => c.level === given.thing && c.duty === duty.key && !c.held))
    return { key: duty.key, name: duty.name, summary: duty.summary ?? null, auto: duty.auto, held: because.length > 0, because,
      note: !because.length && taken.length ? `Taken out of their level on this site by ${by(taken[0].changed_by)} on ${on(taken[0].changed_at)}` : null }
  })
  const held = model.duties.filter((duty) => duties.find((d) => d.key === duty.key)!.held)
  const label = await labels(model.tables)
  const lines: WhyLine[] = []
  const sm = 'System Manager: can do everything on this site'
  for (const table of model.tables)
    for (const verb of RECORD_VERBS) {
      const giving = held.filter((duty) => (duty.records[table]?.[verb] ?? 'no') !== 'no')
      const value = systemManager ? 'all' : giving.reduce<Reach>((widest, duty) => wider(widest, duty.records[table][verb]), 'no')
      lines.push({ kind: 'record', thing: table, label: label.get(table) ?? table, verb, value, because: [...(systemManager ? [sm] : []), ...giving.map((duty) => duty.name)] })
    }
  for (const action of model.actions) {
    const giving = held.filter((duty) => duty.actions.includes(action.name))
    lines.push({ kind: 'action', thing: action.name, label: action.label, verb: 'use', value: systemManager || giving.length ? 'all' : 'no', because: [...(systemManager ? [sm] : []), ...giving.map((duty) => duty.name)] })
  }
  const own = reaching.find((r) => r.holder_kind === 'person' && r.kind === 'level')
  return {
    person, name: String(who.full_name ?? who.email ?? person), app, title: rights.title, system_manager: systemManager,
    has_app: hasApp, has_levels: model.levels.length > 0,
    held: own ? { level: own.thing, level_name: model.levels.find((l) => l.key === own.thing)?.name ?? null, reason: own.reason, ends_on: dayOf(own.ends_on),
      in_force: inForce(own), given_by: by(own.given_by), given_at: new Date(own.given_at as string).toISOString() } : null,
    levels: model.levels.map((l) => ({ key: l.key, name: l.name, summary: l.summary ?? null })),
    duties,
    // The jobs given to this person themselves, which this screen can take back.
    own_duties: reaching.filter((r) => r.holder_kind === 'person' && r.kind === 'duty').map((r) => ({ duty: r.thing, name: model.duties.find((d) => d.key === r.thing)?.name ?? r.thing,
      reason: r.reason, ends_on: dayOf(r.ends_on), in_force: inForce(r), given_by: by(r.given_by) })),
    lines,
  }
}

/** The actions drawn on one record, for this person: those declared on its Table that they may use and whose
 *  `when` the record meets. The row is one they can read: the caller read it as them. */
export async function recordActions(person: string, table: string, row: Record<string, unknown>, privileged: boolean) {
  const [owner] = await sql`select owner_app from table_def where name = ${table}`
  const app = owner?.owner_app == null ? null : String(owner.owner_app)
  const rights = app ? await installedRights(app) : null
  if (!app || !rights) return []
  const usable = privileged ? null : await usableActions(person, app)
  return rights.model.actions
    .filter((a) => a.on === table && (usable === null || usable.has(a.name)))
    .filter((a) => Object.entries(a.when ?? {}).every(([column, values]) => values.includes(String(row[column] ?? ''))))
    .map((a) => ({ app, action: a.name, label: a.label }))
}
