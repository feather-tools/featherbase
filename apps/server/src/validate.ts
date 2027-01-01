// `featherbase validate` (#1537; spec running-an-instance). Apps and
// instances checked from their files alone: no database, no browser, no app
// code run. An app is read by readPackageDeclaration, the reader install uses,
// so "valid here" and "installs" cannot drift apart; a settings file by the
// schema and scope an apply uses. On top: what one folder cannot know about
// another (an instance's apps, a Reference into another app), and, since a
// commit, the changes that wait for an owner: who may see or do what, and
// steps that destroy data.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
// How a site file is read and names its apps: the readers local start and the image build use too.
import { repoNameOf, resolveApp } from '../../../tools/instance-apps.mjs'
import { filesRoot, formerLayout, readSite, SITES_FOLDER, siteSettings } from '../../../tools/site-file.mjs'
import { checkSettingsFile, type InstanceSettingsFile } from './instance-settings'
import { PLATFORM_ROLES } from './permissions'
import { canonical } from './runtime-migrations'
import { checkDeclaration, parseManifest, readPackageDeclaration } from './runtime-packages'
import { copyTarget } from './read-only-copy'
import { errorMessage } from './errors'
import { TEST_FILE, packageImportProblems, sourceFiles } from './package-imports'
import { browserWrites } from './browser-writes'
import { workedOutProblems } from './worked-out-columns'
import { handMadeReport } from './hand-made-controls'

type Declaration = Awaited<ReturnType<typeof readPackageDeclaration>>
type Manifest = Declaration['manifest']

export interface Finding { where: string; message: string }
export type OwnerItem =
  | { kind: 'grant'; app: string; where: string; change: 'added' | 'changed' | 'removed'; role: string; table: string; message: string }
  /** A new app's grants, together: what one role may do, and on which Tables. */
  | { kind: 'new-app'; app: string; where: string; role: string; operations: string; tables: string[]; message: string }
  | { kind: 'destructive'; app: string; where: string; step: string; message: string }
  | { kind: 'access'; app: string; where: string; message: string }
  | { kind: 'sign-in'; instance: string; where: string; message: string }
export interface ValidateReport {
  ok: boolean
  /** The commit the change is measured from, when one was asked for. */
  since: string | null
  apps: { name: string; version: string; path: string; steps: number }[]
  instances: { path: string; apps: string[]; environments: string[] }[]
  errors: Finding[]
  /** What the files alone cannot settle: shown, never refused. */
  listed: Finding[]
  /** Null when no commit was given: nothing was compared. */
  needsOwner: OwnerItem[] | null
}

const platformRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SKIPPED = new Set(['node_modules', 'dist', 'build', 'coverage'])
/** Declarations, beside grants, that say who may see or do what. */
const ACCESS_KEYS = ['roles', 'roleDefaults', 'access', 'viewAs', 'actAsActions', 'orgChartRoles', 'scopeProvider', 'scopedTables'] as const

type Found = { apps: string[]; instances: string[]; former: string[] }

/** Every app folder and site file (sites/<site>.json, #1637) under `path`, which
 *  may be a site file itself. An app's own folder is not searched further:
 *  what it holds (fixtures, builds) is the app's. A folder of the layout
 *  before site files is noted by its repository, to be refused. */
function discover(path: string, found: Found = { apps: [], instances: [], former: [] }) {
  if (statSync(path).isFile()) {
    if (path.endsWith('.json') && basename(dirname(path)) === SITES_FOLDER) found.instances.push(path)
    return found
  }
  if (existsSync(join(path, 'featherbase.json')) && existsSync(join(path, 'package.json'))) { found.apps.push(path); return found }
  if (existsSync(join(path, 'instance.json')) || existsSync(join(path, 'instance-settings.json'))) { found.former.push(dirname(dirname(path))); return found }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED.has(entry.name)) discover(join(path, entry.name), found)
    else if (entry.isFile() && basename(path) === SITES_FOLDER && entry.name.endsWith('.json')) found.instances.push(join(path, entry.name))
  }
  return found
}

const appOf = (table: string) => (table.includes('.') ? table.slice(0, table.indexOf('.')) : null)
const and = (names: Iterable<string>) => [...new Set(names)].sort().join(', ')

/** A problem as one line: a refused manifest names each field once. */
function problem(error: unknown): string {
  const issues = (error as { issues?: { path: PropertyKey[]; message: string }[] }).issues
  if (!Array.isArray(issues)) return errorMessage(error)
  const lines = issues.slice(0, 5).map((issue) => `${issue.path.join('.') || 'manifest'}: ${issue.message}`)
  return lines.join('; ') + (issues.length > 5 ? `; and ${issues.length - 5} more` : '')
}

// ------------------------------------------------------------ since a commit

const git = (folder: string, ...args: string[]) => execFileSync('git', ['-C', folder, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
/** The commit a change is measured from: where the branch left `since`, so
 *  what others added there meanwhile is not read as removed here. */
export function baseCommit(folder: string, since: string): string | null {
  try {
    const commit = git(folder, 'rev-parse', '--verify', '--quiet', `${since}^{commit}`)
    try { return git(folder, 'merge-base', commit, 'HEAD') } catch { return commit }
  } catch { return null }
}
/** An app's Tables: the ones it declares, and its read-only copies (#1418). */
const tablesOf = (manifest: Manifest) => [
  ...manifest.tables.map((table) => table.name),
  ...(manifest.datasets ?? []).flatMap((dataset) => (dataset.store === 'table' ? [copyTarget(manifest.name, dataset.name)] : [])),
]
/** A manifest as it was, read as today's reader reads it (an older way of
 *  writing a grant included); as written when today's reader refuses it.
 *  Its version, if it states one, is not part of the manifest (#1625). */
function earlierManifest(json: unknown): Record<string, any> | undefined {
  if (!json || typeof json !== 'object') return undefined
  const { version: _version, ...declared } = json as Record<string, unknown>
  try { return parseManifest(declared) } catch { return declared as Record<string, any> }
}
/** A JSON file of `folder` as it was at `commit`; undefined when it was not there. */
export function before(folder: string, commit: string, file: string): unknown {
  try { return JSON.parse(git(folder, 'show', `${commit}:./${file}`)) } catch { return undefined }
}

const operationWords = (p: { operations?: Record<string, unknown>; scope_mode?: string; person_columns?: string[] }) =>
  `${Object.entries(p.operations ?? {}).map(([op, columns]) => (Array.isArray(columns) ? `${op}: ${columns.join(', ')}` : op)).join(', ')}${p.scope_mode ? `; ${p.scope_mode}` : ''}${p.person_columns?.length ? `, or named in ${p.person_columns.join(', ')}` : ''}`
const grantWords = (p: { role: string; table: string; operations?: Record<string, unknown> }) => `${p.role} on ${p.table} (${operationWords(p)})`

/** A new app opens everything it grants at once. One line per grant is noise
 *  (an app of fifty Tables brings a hundred and fifty), so they are grouped:
 *  what each role may do, and on which Tables. */
function newAppItems(where: string, manifest: Manifest): OwnerItem[] {
  const groups = new Map<string, { role: string; operations: string; tables: string[] }>()
  for (const grant of manifest.permissions) {
    const operations = operationWords(grant)
    const group = groups.get(`${grant.role}\n${operations}`) ?? { role: grant.role, operations, tables: [] }
    group.tables.push(grant.table)
    groups.set(`${grant.role}\n${operations}`, group)
  }
  return [...groups.values()].map(({ role, operations, tables }) => ({
    kind: 'new-app' as const, app: manifest.name, where, role, operations, tables,
    message: `new app: ${role} may ${operations} on ${tables.length === 1 ? tables[0] : `${tables.length} Tables (${tables.slice(0, 3).join(', ')}${tables.length > 3 ? ', …' : ''})`}`,
  }))
}

function ownerItemsOfApp(where: string, manifest: Manifest, was: Record<string, any> | undefined): OwnerItem[] {
  // A new app's roles and steps are all new: its grants say what it opens.
  if (!was) return newAppItems(where, manifest)
  const app = manifest.name
  const items: OwnerItem[] = []
  // A role may hold two grants on one Table (delete on the rows it created, read on those naming it
  // too): the unchanged ones go first, so a change is measured from the grant it changed.
  const earlier: any[] = [...(was.permissions ?? [])]
  const take = (matches: (p: any) => boolean) => {
    const at = earlier.findIndex(matches)
    return at < 0 ? undefined : earlier.splice(at, 1)[0]
  }
  const changed = manifest.permissions.filter((grant) => !take((p) => canonical(p) === canonical(grant)))
  for (const grant of changed) {
    const old = take((p) => p.role === grant.role && p.table === grant.table)
    const change = old ? 'changed' : 'added'
    items.push({ kind: 'grant', app, where, change, role: grant.role, table: grant.table,
      message: `grant ${change}: ${grantWords(grant)}${old ? `; it was (${grantWords(old).split(' (')[1]}` : ''}` })
  }
  for (const old of earlier)
    items.push({ kind: 'grant', app, where, change: 'removed', role: old.role, table: old.table, message: `grant removed: ${grantWords(old)}` })
  for (const name of ACCESS_KEYS)
    if (canonical(manifest[name] ?? null) !== canonical(was[name] ?? null))
      items.push({ kind: 'access', app, where, message: `${name} changed: it says who may see or do what` })
  const known = new Set((was.migrations ?? []).map((m: { id: string }) => m.id))
  for (const step of manifest.migrations) {
    if (known.has(step.id)) continue
    const label = `step ${step.id} (${step.fromVersion} → ${step.toVersion})`
    for (const op of step.operations) {
      if (op.kind === 'dropTable') items.push({ kind: 'destructive', app, where, step: step.id, message: `${label} drops the Table ${op.table.name} and its rows` })
      else if (op.kind === 'dropColumn') items.push({ kind: 'destructive', app, where, step: step.id, message: `${label} drops the column ${op.table}.${op.column.column_name} and its values` })
      else if (op.kind === 'alterColumn' && op.destructive) items.push({ kind: 'destructive', app, where, step: step.id, message: `${label} alters ${op.table}.${op.column} destructively: values that no longer fit are cleared` })
      else if (op.kind === 'addAccessPolicy' || op.kind === 'markDecidesScope')
        items.push({ kind: 'access', app, where, message: `${label} changes who may reach ${op.table} (${op.kind})` })
    }
  }
  return items
}

// ------------------------------------------------------------------ validate

/** The Tables a settings file links: an override's Table, a sign-in roster. */
function linkedTables(file: InstanceSettingsFile): string[] {
  const names: string[] = []
  for (const block of [file.settings, ...Object.values(file.environments ?? {}).map((e) => e.settings ?? {})]) {
    for (const row of [block['Metadata Override']].flat())
      if (row && typeof (row as any).table_name === 'string') names.push((row as any).table_name)
    for (const row of [block['Sign In Method']].flat()) {
      const table = (row as any)?.settings?.roster?.table
      if (typeof table === 'string') names.push(table)
    }
  }
  return names
}

export interface ValidateOptions {
  paths: string[]
  /** A commit: what changed since it and needs an owner is listed. */
  since?: string
  cwd?: string
  /** In place of a commit, where no history is at hand (a deploy): each app as
   *  it was, by name, and what to call that state in the report. */
  earlier?: { label: string; manifest: (app: string) => unknown }
  /** The folders of every site's apps, in place of the paths its site
   *  file lists: an image holds its apps where it built them. */
  instanceApps?: string[]
}

export async function validate(options: ValidateOptions): Promise<ValidateReport> {
  const cwd = options.cwd ?? process.cwd()
  const roots = (options.paths.length ? options.paths : ['.']).map((path) => resolve(cwd, path))
  const errors: Finding[] = []
  const listed: Finding[] = []
  /** A folder as the report names it: from where the command ran, or from the path it was found under. */
  const name = (folder: string) => {
    const base = folder.startsWith(cwd + sep) || folder === cwd ? cwd : roots.find((root) => folder.startsWith(root + sep) || folder === root) ?? cwd
    return relative(base, folder).split(sep).join('/') || '.'
  }

  const found: Found = { apps: [], instances: [], former: [] }
  for (const root of roots) {
    if (!existsSync(root)) errors.push({ where: name(root), message: 'No such folder' })
    else discover(root, found)
  }
  // Both layouts are never read (#1637): the former one says what to change.
  for (const repository of [...new Set(found.former)].sort())
    errors.push({ where: name(repository), message: formerLayout(repository) ?? 'keeps a site the way it did before one file per site' })

  // 1. Each app, by the reader install uses.
  const read = new Map<string, Declaration | null>()
  const declare = async (folder: string) => {
    // As install reads it, then what loading its files checks of the declaration alone.
    if (!read.has(folder)) read.set(folder, await readPackageDeclaration(folder).then((declaration) => {
      checkDeclaration(declaration.manifest)
      return declaration
    }).catch((error) => {
      errors.push({ where: name(folder), message: problem(error) })
      return null
    }))
    return read.get(folder)!
  }
  const apps: { folder: string; manifest: Manifest; version: string }[] = []
  for (const folder of [...new Set(found.apps)].sort()) {
    const declaration = await declare(folder)
    if (declaration) apps.push({ folder, manifest: declaration.manifest, version: declaration.pkg.version })
    for (const message of packageImportProblems(folder)) errors.push({ where: name(folder), message }) // ADR 0037 §4: only the names ui-kit and sdk export
    // #1800: shown, not refused. A sign-in or words not yet sent belong in the browser; only its author can tell.
    const sources = sourceFiles(folder).filter((file) => !TEST_FILE.test(file)).sort()
      .map((file) => ({ file, source: readFileSync(join(folder, file), 'utf8') }))
    const writes = sources.flatMap(({ file, source }) => browserWrites(source).map((line) => `${file}:${line}`))
    if (writes.length) listed.push({ where: name(folder), message: `keeps something in the browser's own storage (${writes.join(', ')}): if it is a person's choice, useSavedChoice of @featherbase/ui-kit keeps it on every device` })
    // #1990: shown, not refused. An app may need a control the kit does not have yet.
    for (const message of handMadeReport(sources.filter(({ file }) => /\.(tsx|jsx)$/.test(file)))) listed.push({ where: name(folder), message })
  }

  // 2. Each site: its apps, its settings, the Tables it links.
  const instances: (ValidateReport['instances'][number] & { folder: string; file?: InstanceSettingsFile })[] = []
  // Each repository of apps holding an instance is named, once, reported at
  // its first instance: its folder inside the platform, else its featherbase-repo.json.
  const named = new Set<string>()
  const nameRepository = (root: string, where: string) => {
    if (named.has(root)) return
    named.add(root)
    try { repoNameOf(root, platformRoot) } catch (error) { errors.push({ where, message: errorMessage(error) }) }
  }
  for (const folder of [...new Set(found.instances)].sort()) {
    const where = name(folder)
    const fail = (message: string) => { errors.push({ where, message }) }
    const instance = { folder, path: where, apps: [] as string[], environments: [] as string[], file: undefined as InstanceSettingsFile | undefined }
    instances.push(instance)
    const tables = new Set<string>()
    let complete = true
    let site: ReturnType<typeof readSite>
    try { site = readSite(folder) } catch (error) {
      fail(errorMessage(error))
      continue
    }
    if (!options.instanceApps && !site.packages.length) fail('lists no apps in its "packages"')
    const context = { root: filesRoot(folder), platform: platformRoot }
    if (!options.instanceApps) nameRepository(context.root, where)
    for (const path of options.instanceApps ?? site.packages) {
      let appFolder: string
      if (options.instanceApps) appFolder = path
      else {
        try {
          appFolder = resolveApp(path, context).folder
        } catch (error) {
          complete = false
          fail(`lists ${path}, which ${errorMessage(error)}`)
          continue
        }
      }
      // An app that is not valid is reported once, under its own folder.
      const declaration = await declare(appFolder)
      if (!declaration) { complete = false; continue }
      instance.apps.push(declaration.manifest.name)
      for (const table of tablesOf(declaration.manifest)) tables.add(table)
    }
    const checked = checkSettingsFile(siteSettings(site))
    for (const message of checked.problems) fail(message)
    instance.environments = checked.environments
    instance.file = checked.file
    if (checked.file && !checked.environments.length)
      listed.push({ where, message: 'names no environments: every environment gets the same settings' })
    const links = checked.file && complete ? linkedTables(checked.file).filter((table) => !tables.has(table)) : []
    for (const table of new Set(links.filter(appOf)))
      fail(`links the Table ${table}, which none of the site's apps declares`)
    const plain = links.filter((table) => !appOf(table))
    if (plain.length) listed.push({ where, message: `links ${and(plain)}: declared by none of its apps (the platform's own, or made on the site)` })
  }

  // 3. What one app says about another: Tables it links or grants, roles it grants to.
  const every = [...read.values()].filter((declaration) => declaration !== null).map((declaration) => declaration.manifest)
  const tablesByApp = new Map<string, Set<string>>()
  for (const manifest of every) tablesByApp.set(manifest.name, new Set([...(tablesByApp.get(manifest.name) ?? []), ...tablesOf(manifest)]))
  const anyTable = new Set([...tablesByApp.values()].flatMap((names) => [...names]))
  const roles = new Set([...PLATFORM_ROLES, ...every.flatMap((manifest) => manifest.roles ?? [])])
  for (const { folder, manifest } of apps) {
    const where = name(folder)
    const uses = [
      ...manifest.tables.flatMap((table) => table.columns.flatMap((column) =>
        column.reference_table ? [{ table: column.reference_table, by: `${table.name}.${column.column_name} links` }] : [])),
      ...manifest.permissions.map((grant) => ({ table: grant.table, by: `a grant to ${grant.role} is on` })),
      ...(manifest.glossary?.terms ?? []).flatMap((term) => (term.describes ?? []).map((d) => ({ table: d.table, by: `the glossary term ${term.term} describes` }))),
    ].filter((use) => !anyTable.has(use.table))
    const elsewhere: string[] = []
    const plain: string[] = []
    for (const use of uses) {
      const owner = appOf(use.table)
      if (!owner) plain.push(use.table)
      else if (tablesByApp.has(owner)) errors.push({ where, message: `${use.by} ${use.table}, which the app ${owner} does not declare` })
      else elsewhere.push(use.table)
    }
    if (elsewhere.length) listed.push({ where, message: `uses ${and(elsewhere)}: Tables of an app that is not here` })
    if (plain.length) listed.push({ where, message: `uses ${and(plain)}: declared by no app here (the platform's own, or made on the instance)` })
    // #2001: a Lookup or a Count that names a column of another app's Table. Its own app's were judged when it was read.
    for (const table of manifest.tables)
      for (const [column, message] of Object.entries(workedOutProblems(table, (other) => {
        const declared = every.flatMap((m) => m.tables).find((t) => t.name === other)
        const owner = appOf(other)
        return declared ?? (owner && tablesByApp.has(owner) ? 'missing' : 'unknown')
      }))) errors.push({ where, message: `${table.name}.${column}: ${message}` })
    const unknown = manifest.permissions.map((grant) => grant.role).filter((role) => !roles.has(role))
    if (unknown.length) listed.push({ where, message: `grants to ${and(unknown)}: ${new Set(unknown).size === 1 ? 'a role' : 'roles'} no app here declares` })
  }

  // 4. Since a commit: what waits for an owner.
  let needsOwner: OwnerItem[] | null = null
  let since: string | null = null
  if (options.earlier) {
    since = options.earlier.label
    needsOwner = apps.flatMap(({ folder, manifest }) => ownerItemsOfApp(name(folder), manifest, earlierManifest(options.earlier!.manifest(manifest.name))))
  } else if (options.since !== undefined) {
    needsOwner = []
    since = options.since
    const bases = new Map<string, string | null>()
    const baseOf = (folder: string) => {
      let top: string
      try { top = git(folder, 'rev-parse', '--show-toplevel') } catch { top = '' }
      if (!bases.has(top)) {
        bases.set(top, top ? baseCommit(folder, options.since!) : null)
        if (!bases.get(top)) errors.push({ where: name(top || folder), message: `--since ${options.since}: not a commit of this repository, so what changed is not known` })
      }
      return bases.get(top)!
    }
    for (const { folder, manifest } of apps) {
      const base = baseOf(folder)
      if (base) needsOwner.push(...ownerItemsOfApp(name(folder), manifest, earlierManifest(before(folder, base, 'featherbase.json'))))
    }
    for (const instance of instances) {
      const base = instance.file && baseOf(dirname(instance.folder))
      if (!base) continue
      const was = before(dirname(instance.folder), base, basename(instance.folder)) as InstanceSettingsFile | undefined
      const signIn = (file: InstanceSettingsFile | undefined) => canonical([file?.settings?.['Sign In Method'] ?? null,
        Object.entries(file?.environments ?? {}).map(([env, e]) => [env, e.settings?.['Sign In Method'] ?? null])])
      if (signIn(was) !== signIn(instance.file))
        needsOwner.push({ kind: 'sign-in', instance: instance.path, where: instance.path, message: 'Sign In Method changed: it says who can sign in, and how' })
    }
  }

  return {
    ok: errors.length === 0,
    since,
    apps: apps.map(({ folder, manifest, version }) => ({ name: manifest.name, version, path: name(folder), steps: manifest.migrations.length })),
    instances: instances.map(({ path, apps, environments }) => ({ path, apps, environments })),
    errors, listed, needsOwner,
  }
}


// -------------------------------------------------------------------- report

/** The changes that need an owner, as the report people read lists them: a
 *  folder's first few, then the count. --json lists all. */
export function ownerLines(report: Pick<ValidateReport, 'needsOwner'>): string[] {
  const lines: string[] = []
  for (const where of new Set((report.needsOwner ?? []).map((item) => item.where))) {
    const items = report.needsOwner!.filter((item) => item.where === where)
    const shown = items.length > OWNER_LINES + 1 ? items.slice(0, OWNER_LINES) : items
    lines.push(...shown.map((item) => `  - ${where}: ${item.message}`))
    if (shown.length < items.length) lines.push(`  - ${where}: and ${items.length - shown.length} more (--json lists them all)`)
  }
  return lines
}

/** How many of one folder's changes the report people read spells out. */
const OWNER_LINES = 12
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function formatReport(report: ValidateReport): string {
  const lines: string[] = []
  const errorsAt = (where: string) => report.errors.filter((e) => e.where === where)
  const failed = (where: string) => {
    lines.push(`  ✗ ${where}`, ...errorsAt(where).map((e) => `      ${e.message}`))
  }
  const appPaths = new Set(report.apps.map((app) => app.path))
  const instancePaths = new Set(report.instances.map((instance) => instance.path))
  const width = Math.max(0, ...report.apps.map((app) => `${app.name} ${app.version}`.length))
  const pathWidth = Math.max(0, ...report.apps.map((app) => app.path.length))

  lines.push('Apps')
  for (const app of report.apps) {
    if (errorsAt(app.path).length) { failed(app.path); continue }
    const steps = app.steps ? `${count(app.steps, 'upgrade step')} ${app.steps === 1 ? 'replays' : 'replay'}` : 'no upgrade steps'
    lines.push(`  ✓ ${`${app.name} ${app.version}`.padEnd(width)}  ${app.path.padEnd(pathWidth)}  ${steps}`)
  }
  for (const where of new Set(report.errors.map((e) => e.where)))
    if (!appPaths.has(where) && !instancePaths.has(where)) failed(where)
  if (report.instances.length) lines.push('Sites')
  for (const instance of report.instances) {
    if (errorsAt(instance.path).length) { failed(instance.path); continue }
    lines.push(`  ✓ ${instance.path}  ${count(instance.apps.length, 'app')}; environments: ${instance.environments.join(', ') || 'none named'}`)
  }
  if (report.listed.length) lines.push('Listed, not errors', ...report.listed.map((entry) => `  - ${entry.where}: ${entry.message}`))
  if (report.needsOwner?.length) {
    lines.push(`Needs an owner (changed since ${report.since})`, ...ownerLines(report))
  }
  const totals = `${count(report.apps.length, 'app')}, ${count(report.instances.length, 'site')}`
  const owner = report.needsOwner === null ? '' : report.needsOwner.length
    ? ` ${count(report.needsOwner.length, 'change needs', 'changes need')} an owner.` : ' Nothing needs an owner.'
  lines.push('', report.ok ? `Valid: ${totals}.${owner}` : `Not valid: ${count(report.errors.length, 'error')}.${owner}`)
  return lines.join('\n')
}
