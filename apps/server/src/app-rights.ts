import { createHash } from 'node:crypto'
import { z } from 'zod'
import { sql } from './db'
import { AppError } from './errors'
import { logActivity } from './audit'
import { readOnce } from './permission-reads'

// #1772: rights inside an app.
//
// A person has a list of apps, and one LEVEL in each. A level is a named set of rights: what its holders may do
// with the app's records (view, add, edit, delete: no, their own, or all), and which of the app's actions they may
// use. An app that declares nothing has one level, Everything. A site may change a level, and may allow one person
// one more thing, with a reason. Rights only add up; nothing takes one away.
//
// Enforcement is not a second engine. Each level a person holds is a role only this file gives, and its record
// rights are compiled into Permission rows, so lists, single rows, search, exports, imports, realtime and
// connected assistants all enforce it through the checks they already make. Actions are checked where an action is
// authorised (app-access.ts), and an action may change the Tables it declares for a person who could not edit them
// by hand (runtime-actions.ts).

export const RECORD_VERBS = ['view', 'add', 'edit', 'delete'] as const
export type RecordVerb = (typeof RECORD_VERBS)[number]
export type Reach = 'no' | 'own' | 'all'
const WIDTH: Record<Reach, number> = { no: 0, own: 1, all: 2 }
const wider = (a: Reach, b: Reach): Reach => (WIDTH[a] >= WIDTH[b] ? a : b)

const reach = z.enum(['own', 'all'])
const actionName = z.string().regex(/^[a-z][a-z0-9_]{0,60}$/)
const columnName = z.string().regex(/^[a-z][a-z0-9_]{0,62}$/)
const levelName = z.string().regex(/^[A-Z][A-Za-z0-9]*( [A-Za-z0-9]+){0,4}$/, 'A level is named in a few words, like "Approver" or "Store Manager"').max(40)
const recordRights = z.object({ view: reach.optional(), add: z.literal(true).optional(), edit: reach.optional(), delete: reach.optional() }).strict()

/** The manifest's `rights`: the app's levels, what its actions are called and change, and the columns only an
 *  action sets. Everything is optional but one level. */
export const rightsDeclaration = z.object({
  levels: z.array(z.object({
    name: levelName,
    /** One line an administrator reads when choosing. */
    summary: z.string().min(1).max(120).optional(),
    /** Another level of this app: this one has everything that one has, and what it adds. */
    includes: levelName.optional(),
    records: z.union([z.literal('all'), z.record(z.string().min(1), recordRights)]).optional(),
    actions: z.union([z.literal('all'), z.array(actionName)]).optional(),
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

export interface Level {
  key: string
  name: string
  summary?: string
  records: Record<string, Record<RecordVerb, Reach>>
  actions: string[]
}
export interface DeclaredAction { name: string; label: string; on?: string; changes: string[]; when?: Record<string, string[]> }
export interface RightsModel {
  /** False for an app that declares no rights: it has the one level, Everything. */
  declared: boolean
  levels: Level[]
  actions: DeclaredAction[]
  tables: string[]
  onlyByActions: Record<string, string[]>
}

interface ManifestForRights {
  name: string
  tables: { name: string; columns?: { column_name: string; column_type?: string }[] }[]
  roles?: string[]
  permissions?: { table: string }[]
  actions?: { version: 1; names: string[]; tables: string[] } | { version: 2; operations: Record<string, unknown>; tables: string[] }
  rights?: RightsDeclaration
}

export const levelKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '_')
const actionNames = (manifest: ManifestForRights) =>
  !manifest.actions ? [] : manifest.actions.version === 1 ? manifest.actions.names : Object.keys(manifest.actions.operations)
const noRights = (): Record<RecordVerb, Reach> => ({ view: 'no', add: 'no', edit: 'no', delete: 'no' })
const titleCase = (name: string) => name.split('_').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')

/** Whether the app's access is its levels. An app that still declares roles or grants of its own (one not moved
 *  over yet) is left exactly as it was. */
export function usesLevels(manifest: ManifestForRights): boolean {
  return Boolean(manifest.rights) || (!(manifest.permissions ?? []).length && !(manifest.roles ?? []).length)
}

/** The levels as they are enforced: `includes` followed, "all" spelled out. Throws, in words an app's author can
 *  act on, when the declaration can't be true; `featherbase validate` and every install and upgrade run it. */
export function resolveRights(manifest: ManifestForRights): RightsModel {
  const tables = manifest.tables.map((table) => table.name)
  const actions = actionNames(manifest)
  const rights = manifest.rights
  if (!rights)
    return {
      declared: false, tables, onlyByActions: {},
      levels: [{ key: 'everything', name: 'Everything', summary: 'Everything in the app', actions,
        records: Object.fromEntries(tables.map((table) => [table, { view: 'all', add: 'all', edit: 'all', delete: 'all' } as Record<RecordVerb, Reach>])) }],
      actions: actions.map((name) => ({ name, label: titleCase(name), changes: [] })),
    }
  const fail = (message: string): never => { throw new Error(`rights: ${message}`) }
  const own = (table: string, what: string) => tables.includes(table) || fail(`${what} names ${table}, which is not one of the app's Tables`)
  const columnsOf = (table: string) => manifest.tables.find((t) => t.name === table)?.columns?.map((column) => column.column_name) ?? []
  if ((manifest.permissions ?? []).some((p) => tables.includes(p.table)))
    fail("an app with levels declares no grants on its own Tables: say it in a level's records")
  if ((manifest.roles ?? []).length) fail('an app with levels declares no roles of its own: a level is what a person is given')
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
    const records: Level['records'] = Object.fromEntries(tables.map((table) => [table, { ...(base?.records[table] ?? noRights()) }]))
    if (level.records === 'all') for (const table of tables) records[table] = { view: 'all', add: 'all', edit: 'all', delete: 'all' }
    else
      for (const [table, given] of Object.entries(level.records ?? {})) {
        own(table, `the level ${name}`)
        const now = records[table]
        if (given.view) now.view = wider(now.view, given.view)
        if (given.add) now.add = 'all'
        if (given.edit) now.edit = wider(now.edit, given.edit)
        if (given.delete) now.delete = wider(now.delete, given.delete)
      }
    for (const [table, now] of Object.entries(records))
      for (const verb of ['edit', 'delete'] as const)
        if (WIDTH[now[verb]] > WIDTH[now.view])
          fail(`the level ${name} may ${verb} ${now[verb] === 'all' ? 'every record' : 'their own records'} of ${table} but not view them`)
    const named = level.actions === 'all' ? actions : level.actions ?? []
    for (const action of named) if (!actions.includes(action)) fail(`the level ${name} names the action ${action}, which the app does not declare`)
    const out: Level = { key: levelKey(name), name, ...(level.summary && { summary: level.summary }), records,
      actions: [...new Set([...(base?.actions ?? []), ...named])].sort() }
    resolved.set(name, out)
    return out
  }
  const levels = rights.levels.map((level) => resolve(level.name, []))
  // The order an administrator reads them in: as the levels first name them, lowest level first.
  const inOrder = [...new Set([...rights.levels.flatMap((level) => (Array.isArray(level.actions) ? level.actions : [])), ...actions])]
  for (const action of actions)
    if (!levels.some((level) => level.actions.includes(action)))
      fail(`no level may use the action ${action}: name it in a level's actions, or nobody but a System Manager can use it`)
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
  return {
    declared: true, levels, tables, onlyByActions: rights.onlyByActions ?? {},
    actions: inOrder.map((name) => {
      const facts = rights.actions?.[name]
      return { name, label: facts?.label ?? titleCase(name), ...(facts?.on && { on: facts.on }), changes: facts?.changes ?? [], ...(facts?.when && { when: facts.when }) }
    }),
  }
}

// ---- what is installed here ----

interface InstalledRights { app: string; title: string; summary?: string; model: RightsModel; changes: LevelChange[] }
export interface LevelChange { level: string; kind: 'record' | 'action'; thing: string; verb: RecordVerb | 'use'; value: Reach; was: Reach; changed_by: string; changed_at: string }

/** The app's levels as this site enforces them: the app's own, with the site's changes on top. Null for an app
 *  that is not installed, or whose access is still its own roles and grants. */
export async function installedRights(app: string): Promise<InstalledRights | null> {
  {
    const [row] = await sql`select manifest from installed_app where name = ${app} and runtime_package`
    const manifest = row?.manifest as (ManifestForRights & { title?: string; summary?: string }) | null | undefined
    if (!manifest || !Array.isArray(manifest.tables) || !usesLevels(manifest)) return null
    const model = resolveRights(manifest)
    // A Table the app declares may be a line-item Table, which follows its parent, or not here yet.
    const real = new Set((await sql`select name from table_def where name in ${sql(model.tables.length ? model.tables : [''])} and kind = 'table'`).map((r) => String(r.name)))
    model.tables = model.tables.filter((table) => real.has(table))
    const rows = await sql`select level, kind, thing, verb, value, changed_by, changed_at from featherbase.app_level_change where app = ${app} order by level, kind, thing, verb`
    const changes: LevelChange[] = []
    for (const change of rows) {
      const level = model.levels.find((l) => l.key === change.level)
      if (!level) continue
      const value = change.value as Reach
      if (change.kind === 'action') {
        if (!model.actions.some((a) => a.name === change.thing)) continue
        const was: Reach = level.actions.includes(String(change.thing)) ? 'all' : 'no'
        if (was === value) continue
        level.actions = value === 'no' ? level.actions.filter((a) => a !== change.thing) : [...level.actions, String(change.thing)].sort()
        changes.push({ level: level.key, kind: 'action', thing: String(change.thing), verb: 'use', value, was, changed_by: String(change.changed_by), changed_at: new Date(change.changed_at as string).toISOString() })
      } else {
        const record = level.records[String(change.thing)]
        const verb = change.verb as RecordVerb
        if (!record || !RECORD_VERBS.includes(verb) || record[verb] === value) continue
        const was = record[verb]
        record[verb] = value
        changes.push({ level: level.key, kind: 'record', thing: String(change.thing), verb, value, was, changed_by: String(change.changed_by), changed_at: new Date(change.changed_at as string).toISOString() })
      }
    }
    return { app, title: manifest.title ?? app, ...(manifest.summary && { summary: manifest.summary }), model, changes }
  }
}

export const levelRole = (app: string, level: string) => `${app}:${level}`
/** The role that carries one person's one extra record right. The SQL in permissions.ts spells the same name. */
export const extraRole = (app: string, person: string, thing: string, verb: string) =>
  `${app}:+${createHash('md5').update(`${person}|${thing}|${verb}`).digest('hex').slice(0, 16)}`

/** Whether the person has the app today. System Managers are not asked: they use everything. */
export async function hasApp(person: string, app: string): Promise<boolean> {
  const [row] = await readOnce(JSON.stringify(['has-app', person, app]), () => sql`
    select 1 from featherbase.app_access where person = ${person} and app = ${app} and (ends_on is null or ends_on >= current_date)`)
  return Boolean(row)
}

/** The actions of the app this person may use today, by their level and by what one person was also allowed. */
export async function usableActions(person: string, app: string): Promise<Set<string>> {
  const rights = await installedRights(app)
  if (!rights) return new Set()
  const [held] = await sql`select level from featherbase.app_access where person = ${person} and app = ${app} and (ends_on is null or ends_on >= current_date)`
  if (!held) return new Set()
  const extra = await sql`select thing from featherbase.app_access_extra
    where person = ${person} and app = ${app} and kind = 'action' and (ends_on is null or ends_on >= current_date)`
  const declared = new Set(rights.model.actions.map((a) => a.name))
  return new Set([...(rights.model.levels.find((l) => l.key === held.level)?.actions ?? []), ...extra.map((r) => String(r.thing))].filter((a) => declared.has(a)))
}

// ---- compiling levels into the grants every route already checks ----

type Operations = { read?: '*'; create?: '*' | string[]; update?: '*' | string[]; delete?: true }
interface Grant { table: string; role: string; scope_mode: 'all' | 'creator'; operations: Operations }

function grantsFor(role: string, table: string, record: Record<RecordVerb, Reach>, writable: '*' | string[]): Grant[] {
  const grants: Grant[] = []
  for (const [scope, want] of [['all', 'all'], ['creator', 'own']] as const) {
    const operations: Operations = {}
    if (record.view === want) operations.read = '*'
    if (record.add === want) operations.create = writable
    if (record.edit === want) operations.update = writable
    if (record.delete === want) operations.delete = true
    if (Object.keys(operations).length) grants.push({ table, role, scope_mode: scope, operations })
  }
  return grants
}

/** Bring the app's compiled roles and grants in step with its levels, the site's changes and what people hold.
 *  Nothing is compiled for a level nobody holds, so an app nobody was given leaves no role and no grant behind. */
export async function syncAppRights(app: string): Promise<void> {
  const prefix = `${app}:`
  // One rebuild of an app's grants at a time: two changes at once must not leave the wider of the two behind.
  await sql`select pg_advisory_xact_lock(hashtext(${`app-rights:${app}`}))`
  const gone = await sql`delete from permission where starts_with(role, ${prefix}) and owner_app = ${app} returning row_id`
  if (gone.length) await sql`delete from featherbase.permission_column where parent in ${sql(gone.map((r) => String(r.row_id)))}`
  const rights = await installedRights(app)
  const grants: Grant[] = []
  if (rights) {
    const writable = async (table: string): Promise<'*' | string[]> => {
      const kept = rights.model.onlyByActions[table]
      if (!kept?.length) return '*'
      const { getMeta } = await import('./meta')
      return (await getMeta(table)).columns.map((column) => column.column_name).filter((name) => !kept.includes(name))
    }
    const held = await sql`select distinct level from featherbase.app_access where app = ${app}`
    for (const { level: key } of held) {
      const level = rights.model.levels.find((l) => l.key === key)
      if (!level) continue
      for (const table of rights.model.tables) grants.push(...grantsFor(levelRole(app, level.key), table, level.records[table] ?? noRights(), await writable(table)))
    }
    const extras = await sql`select person, thing, verb, reach from featherbase.app_access_extra where app = ${app} and kind = 'record'`
    for (const extra of extras) {
      if (!rights.model.tables.includes(String(extra.thing))) continue
      const record = { ...noRights(), [String(extra.verb)]: extra.reach as Reach }
      grants.push(...grantsFor(extraRole(app, String(extra.person), String(extra.thing), String(extra.verb)), String(extra.thing), record, await writable(String(extra.thing))))
    }
  }
  const roles = [...new Set(grants.map((grant) => grant.role))]
  const { provisionGrants } = await import('./apps')
  if (grants.length) await provisionGrants({ name: app, roles, runtime_package: true }, grants as never)
  await sql`delete from role where starts_with(row_id, ${prefix}) and not (row_id = any(${roles}::text[]))
    and not exists (select 1 from permission where permission.role = role.row_id)`
}

// ---- giving, changing and explaining ----

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().startsWith(value), 'That is not a day').nullish()
const giveSchema = z.object({ person: z.string().min(1), app: z.string().min(1), level: z.string().min(1).optional(), reason: z.string().trim().max(300).nullish(), ends_on: day }).strict()
const extraSchema = z.object({
  person: z.string().min(1), app: z.string().min(1), kind: z.enum(['record', 'action']), thing: z.string().min(1),
  verb: z.enum(['view', 'add', 'edit', 'delete', 'use']), reach: z.enum(['own', 'all']).default('all'),
  reason: z.string().trim().min(1, 'Say why this person is allowed this').max(300), ends_on: day,
}).strict()
const changeSchema = z.object({
  app: z.string().min(1), level: z.string().min(1), kind: z.enum(['record', 'action']), thing: z.string().min(1),
  verb: z.enum(['view', 'add', 'edit', 'delete', 'use']), value: z.enum(['no', 'own', 'all']),
}).strict()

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

/** Give a person an app, or change their level in it. With no level named, the app's first (its lowest). */
export async function giveApp(actor: string, input: unknown) {
  const { person, app, level, reason, ends_on } = parsed(giveSchema, input)
  const rights = await rightsOf(app)
  await realPerson(person)
  const chosen = level ? rights.model.levels.find((l) => l.key === level) : rights.model.levels[0]
  if (!chosen) throw new AppError('ValidationError', `${rights.title} has no level ${level}`)
  await sql`insert into featherbase.app_access (person, app, level, reason, ends_on, given_by)
    values (${person}, ${app}, ${chosen.key}, ${reason || null}, ${ends_on ?? null}, ${actor})
    on conflict (person, app) do update set level = excluded.level, reason = excluded.reason, ends_on = excluded.ends_on,
      given_by = excluded.given_by, given_at = now()`
  await syncAppRights(app)
  await logActivity(actor, `app_given ${app}: ${person} as ${chosen.name}${ends_on ? ` until ${ends_on}` : ''}`.slice(0, 140))
  return { person, app, level: chosen.key }
}

/** Take an app from a person: their level and everything they were also allowed in it. */
export async function takeApp(actor: string, input: unknown) {
  const { person, app } = parsed(z.object({ person: z.string().min(1), app: z.string().min(1) }).strict(), input)
  await sql`delete from featherbase.app_access_extra where person = ${person} and app = ${app}`
  const gone = await sql`delete from featherbase.app_access where person = ${person} and app = ${app} returning level`
  await syncAppRights(app)
  if (gone.length) await logActivity(actor, `app_taken ${app}: ${person}`.slice(0, 140))
  return { person, app }
}

/** Allow one person one more thing in an app they have, with a reason. */
export async function allowExtra(actor: string, input: unknown) {
  const extra = parsed(extraSchema, input)
  const rights = await rightsOf(extra.app)
  if (!(await sql`select 1 from featherbase.app_access where person = ${extra.person} and app = ${extra.app}`).length)
    throw new AppError('ValidationError', `Give this person ${rights.title} first`)
  if (extra.kind === 'action') {
    if (extra.verb !== 'use' || !rights.model.actions.some((a) => a.name === extra.thing)) throw new AppError('ValidationError', `${rights.title} has no action ${extra.thing}`)
  } else if (extra.verb === 'use' || !rights.model.tables.includes(extra.thing)) throw new AppError('ValidationError', `${rights.title} has no records called ${extra.thing}`)
  const reachGiven = extra.kind === 'action' || extra.verb === 'add' ? 'all' : extra.reach
  // As for a level: nobody edits or deletes what they can't see.
  if (extra.kind === 'record' && (extra.verb === 'edit' || extra.verb === 'delete') && reachGiven === 'all') {
    const [held] = await sql`select level from featherbase.app_access where person = ${extra.person} and app = ${extra.app}`
    const byLevel = rights.model.levels.find((l) => l.key === held?.level)?.records[extra.thing]?.view ?? 'no'
    const alsoViews = (await sql`select 1 from featherbase.app_access_extra where person = ${extra.person} and app = ${extra.app}
      and kind = 'record' and thing = ${extra.thing} and verb = 'view' and reach = 'all'`).length > 0
    if (byLevel !== 'all' && !alsoViews) throw new AppError('ValidationError', `Allow this person to view all of these records first: nobody changes a record they can't see`)
  }
  await sql`insert into featherbase.app_access_extra (person, app, kind, thing, verb, reach, reason, ends_on, given_by)
    values (${extra.person}, ${extra.app}, ${extra.kind}, ${extra.thing}, ${extra.verb}, ${reachGiven}, ${extra.reason}, ${extra.ends_on ?? null}, ${actor})
    on conflict (person, app, kind, thing, verb) do update set reach = excluded.reach, reason = excluded.reason, ends_on = excluded.ends_on,
      given_by = excluded.given_by, given_at = now()`
  await syncAppRights(extra.app)
  await logActivity(actor, `app_also_allowed ${extra.app}: ${extra.person} may ${extra.verb} ${extra.thing}`.slice(0, 140))
  return { ok: true }
}

export async function removeExtra(actor: string, input: unknown) {
  const extra = parsed(z.object({ person: z.string().min(1), app: z.string().min(1), kind: z.enum(['record', 'action']), thing: z.string().min(1), verb: z.string().min(1) }).strict(), input)
  const gone = await sql`delete from featherbase.app_access_extra
    where person = ${extra.person} and app = ${extra.app} and kind = ${extra.kind} and thing = ${extra.thing} and verb = ${extra.verb} returning 1`
  await syncAppRights(extra.app)
  if (gone.length) await logActivity(actor, `app_extra_removed ${extra.app}: ${extra.person} may no longer ${extra.verb} ${extra.thing}`.slice(0, 140))
  return { ok: true }
}

/** Change what a level allows on this site. Setting a right back to what the app says removes the change. */
export async function changeLevel(actor: string, input: unknown) {
  const change = parsed(changeSchema, input)
  const [row] = await sql`select manifest from installed_app where name = ${change.app} and runtime_package`
  const rights = await rightsOf(change.app)
  const appsOwn = resolveRights(row.manifest as ManifestForRights).levels.find((l) => l.key === change.level)
  const level = rights.model.levels.find((l) => l.key === change.level)
  if (!level || !appsOwn) throw new AppError('ValidationError', `${rights.title} has no level ${change.level}`)
  let own: Reach
  if (change.kind === 'action') {
    if (change.verb !== 'use' || change.value === 'own' || !rights.model.actions.some((a) => a.name === change.thing))
      throw new AppError('ValidationError', `${rights.title} has no action ${change.thing}`)
    own = appsOwn.actions.includes(change.thing) ? 'all' : 'no'
  } else {
    if (change.verb === 'use' || !rights.model.tables.includes(change.thing)) throw new AppError('ValidationError', `${rights.title} has no records called ${change.thing}`)
    if (change.verb === 'add' && change.value === 'own') throw new AppError('ValidationError', 'Adding is allowed or not: there is no "their own"')
    const after = { ...level.records[change.thing], [change.verb]: change.value }
    for (const verb of ['edit', 'delete'] as const)
      if (WIDTH[after[verb]] > WIDTH[after.view])
        throw new AppError('ValidationError', `A level can't ${verb} records it can't view. Change View first.`)
    own = appsOwn.records[change.thing]?.[change.verb] ?? 'no'
  }
  if (own === change.value)
    await sql`delete from featherbase.app_level_change where app = ${change.app} and level = ${change.level} and kind = ${change.kind} and thing = ${change.thing} and verb = ${change.verb}`
  else
    await sql`insert into featherbase.app_level_change (app, level, kind, thing, verb, value, changed_by)
      values (${change.app}, ${change.level}, ${change.kind}, ${change.thing}, ${change.verb}, ${change.value}, ${actor})
      on conflict (app, level, kind, thing, verb) do update set value = excluded.value, changed_by = excluded.changed_by, changed_at = now()`
  await syncAppRights(change.app)
  await logActivity(actor, `app_level_changed ${change.app}: ${level.name} ${change.verb} ${change.thing} is now ${change.value}`.slice(0, 140))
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

/** When an app is uninstalled: who had it, what they were also allowed and the site's changes all go with it. */
export async function forgetAppRights(app: string): Promise<void> {
  await sql`delete from featherbase.app_access_extra where app = ${app}`
  await sql`delete from featherbase.app_access where app = ${app}`
  await sql`delete from featherbase.app_level_change where app = ${app}`
  await syncAppRights(app)
}

const inForce = (ends: unknown) => ends == null || String(ends instanceof Date ? ends.toISOString() : ends).slice(0, 10) >= new Date().toISOString().slice(0, 10)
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

async function describeApp(rights: InstalledRights) {
  const label = await labels(rights.model.tables)
  return {
    app: rights.app, title: rights.title, summary: rights.summary ?? null, declared: rights.model.declared,
    tables: rights.model.tables.map((name) => ({ name, label: label.get(name) ?? name, only_by_actions: rights.model.onlyByActions[name] ?? [] })),
    actions: rights.model.actions.map((a) => ({ name: a.name, label: a.label, on: a.on ?? null, changes: a.changes })),
    levels: rights.model.levels.map((level) => ({ ...level, changed: rights.changes.filter((c) => c.level === level.key) })),
  }
}

/** Every app on the site: those given by level, with how many people have each, and those still given by roles. */
export async function accessApps() {
  const installed = await sql`select name, manifest from installed_app where runtime_package order by name`
  const counts = new Map((await sql`select app, count(*)::int as people from featherbase.app_access where ends_on is null or ends_on >= current_date group by app`).map((r) => [String(r.app), Number(r.people)]))
  const apps = []
  for (const row of installed) {
    const rights = await installedRights(String(row.name))
    const manifest = row.manifest as { title?: string; summary?: string } | null
    apps.push(rights
      ? { app: rights.app, title: rights.title, summary: rights.summary ?? null, by_level: true, declared: rights.model.declared,
          levels: rights.model.levels.map((l) => ({ key: l.key, name: l.name, summary: l.summary ?? null })), people: counts.get(rights.app) ?? 0 }
      : { app: String(row.name), title: manifest?.title ?? String(row.name), summary: manifest?.summary ?? null, by_level: false, declared: false, levels: [], people: 0 })
  }
  return apps
}

/** One app: its levels as a grid, and the people who have it. */
export async function appAccess(app: string) {
  const rights = await rightsOf(app)
  const held = await sql`select person, level, reason, ends_on, given_by, given_at from featherbase.app_access where app = ${app} order by given_at`
  const extras = await sql`select person, kind, thing, verb, reach, reason, ends_on, given_by, given_at from featherbase.app_access_extra where app = ${app} order by given_at`
  const who = await names([...held.flatMap((r) => [String(r.person), String(r.given_by)]), ...extras.map((r) => String(r.given_by))])
  return {
    ...(await describeApp(rights)),
    people: held.map((r) => ({
      person: String(r.person), name: who.get(String(r.person))?.name ?? String(r.person), email: who.get(String(r.person))?.email ?? null,
      level: String(r.level), level_name: rights.model.levels.find((l) => l.key === r.level)?.name ?? null,
      reason: r.reason == null ? null : String(r.reason), ends_on: dayOf(r.ends_on), in_force: inForce(r.ends_on),
      given_by: who.get(String(r.given_by))?.name ?? String(r.given_by), given_at: new Date(r.given_at as string).toISOString(),
      extras: extras.filter((e) => e.person === r.person).map((e) => ({ kind: String(e.kind), thing: String(e.thing), verb: String(e.verb), reach: String(e.reach), reason: String(e.reason), ends_on: dayOf(e.ends_on), in_force: inForce(e.ends_on) })),
    })),
  }
}

/** One person: every app on the site, and their level in each one they have. */
export async function personAccess(person: string) {
  const who = await realPerson(person)
  const held = new Map((await sql`select app, level, reason, ends_on, given_by, given_at from featherbase.app_access where person = ${person}`).map((r) => [String(r.app), r]))
  const extras = await sql`select app, count(*)::int as n from featherbase.app_access_extra where person = ${person} group by app`
  const givers = await names([...held.values()].map((r) => String(r.given_by)))
  const { isPrivileged } = await import('./permissions')
  return {
    person, name: String(who.full_name ?? who.email ?? person), email: who.email == null ? null : String(who.email),
    system_manager: await isPrivileged(person),
    apps: (await accessApps()).map((app) => {
      const row = held.get(app.app)
      return { ...app, people: undefined,
        held: row ? { level: String(row.level), level_name: app.levels.find((l) => l.key === row.level)?.name ?? null, reason: row.reason == null ? null : String(row.reason),
          ends_on: dayOf(row.ends_on), in_force: inForce(row.ends_on), given_by: givers.get(String(row.given_by))?.name ?? String(row.given_by),
          given_at: new Date(row.given_at as string).toISOString(), extras: Number(extras.find((e) => e.app === app.app)?.n ?? 0) } : null }
    }),
  }
}

export interface WhyLine { kind: 'record' | 'action'; thing: string; label: string; verb: RecordVerb | 'use'; value: Reach; because: string[] }

/** "Why can this person do this?": everything one person may do in one app, each line with where it comes from. */
export async function whyInApp(person: string, app: string) {
  const rights = await rightsOf(app)
  const who = await realPerson(person)
  const { isPrivileged } = await import('./permissions')
  const [held] = await sql`select level, reason, ends_on, given_by, given_at from featherbase.app_access where person = ${person} and app = ${app}`
  const extras = held ? await sql`select kind, thing, verb, reach, reason, ends_on, given_by, given_at from featherbase.app_access_extra where person = ${person} and app = ${app}` : []
  const givers = await names([...(held ? [String(held.given_by)] : []), ...extras.map((e) => String(e.given_by)), ...rights.changes.map((c) => c.changed_by)])
  const by = (id: unknown) => givers.get(String(id))?.name ?? String(id)
  const on = (value: unknown) => sayDay(new Date(value as string).toISOString())
  const label = await labels(rights.model.tables)
  const level = held && inForce(held.ends_on) ? rights.model.levels.find((l) => l.key === held.level) : undefined
  const systemManager = await isPrivileged(person)
  const lines: WhyLine[] = []
  const fromLevel = (kind: 'record' | 'action', thing: string, verb: string) => {
    const change = rights.changes.find((c) => c.level === level?.key && c.kind === kind && c.thing === thing && c.verb === verb)
    return change ? `The level ${level!.name}, as changed on this site by ${by(change.changed_by)} on ${on(change.changed_at)} (the app says: ${words(change.was)})` : `The level ${level!.name}, as the app says`
  }
  for (const table of rights.model.tables)
    for (const verb of RECORD_VERBS) {
      const because: string[] = []
      let value: Reach = level?.records[table]?.[verb] ?? 'no'
      if (value !== 'no') because.push(fromLevel('record', table, verb))
      else if (level && rights.changes.some((c) => c.level === level.key && c.kind === 'record' && c.thing === table && c.verb === verb))
        because.push(`Not allowed: ${fromLevel('record', table, verb)}`)
      for (const extra of extras.filter((e) => e.kind === 'record' && e.thing === table && e.verb === verb && inForce(e.ends_on))) {
        value = wider(value, extra.reach as Reach)
        because.push(`Also allowed by ${by(extra.given_by)} on ${on(extra.given_at)}${extra.ends_on ? `, until ${sayDay(dayOf(extra.ends_on)!)}` : ''}: ${extra.reason}`)
      }
      if (systemManager) { value = 'all'; because.unshift('System Manager: can do everything on this site') }
      lines.push({ kind: 'record', thing: table, label: label.get(table) ?? table, verb, value, because })
    }
  for (const action of rights.model.actions) {
    const because: string[] = []
    let value: Reach = level?.actions.includes(action.name) ? 'all' : 'no'
    if (value !== 'no') because.push(fromLevel('action', action.name, 'use'))
    else if (level && rights.changes.some((c) => c.level === level.key && c.kind === 'action' && c.thing === action.name))
      because.push(`Not allowed: ${fromLevel('action', action.name, 'use')}`)
    for (const extra of extras.filter((e) => e.kind === 'action' && e.thing === action.name && inForce(e.ends_on))) {
      value = 'all'
      because.push(`Also allowed by ${by(extra.given_by)} on ${on(extra.given_at)}${extra.ends_on ? `, until ${sayDay(dayOf(extra.ends_on)!)}` : ''}: ${extra.reason}`)
    }
    if (systemManager) { value = 'all'; because.unshift('System Manager: can do everything on this site') }
    lines.push({ kind: 'action', thing: action.name, label: action.label, verb: 'use', value, because })
  }
  return {
    person, name: String(who.full_name ?? who.email ?? person), app, title: rights.title, system_manager: systemManager,
    has_app: Boolean(held && inForce(held.ends_on)),
    held: held ? { level: String(held.level), level_name: rights.model.levels.find((l) => l.key === held.level)?.name ?? null,
      reason: held.reason == null ? null : String(held.reason), ends_on: dayOf(held.ends_on), in_force: inForce(held.ends_on),
      given_by: by(held.given_by), given_at: new Date(held.given_at as string).toISOString() } : null,
    levels: rights.model.levels.map((l) => ({ key: l.key, name: l.name, summary: l.summary ?? null })),
    extras: extras.map((e) => ({ kind: String(e.kind), thing: String(e.thing), verb: String(e.verb), reach: String(e.reach), reason: String(e.reason),
      label: e.kind === 'action' ? rights.model.actions.find((a) => a.name === e.thing)?.label ?? String(e.thing) : label.get(String(e.thing)) ?? String(e.thing),
      ends_on: dayOf(e.ends_on), in_force: inForce(e.ends_on), given_by: by(e.given_by) })),
    lines,
  }
}
const words = (value: Reach) => (value === 'no' ? 'not allowed' : value === 'own' ? 'their own' : 'all')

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
