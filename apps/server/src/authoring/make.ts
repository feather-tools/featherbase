// `featherbase make:…` (#1983; spec making-an-app): an app and its parts, written the way the platform reads them.
//
// Each generator is one change: the files it makes and the lines it adds are collected first, written together, and
// taken back together when `featherbase validate` refuses the result. So what a generator leaves behind is always valid,
// and a generator that fails leaves nothing. featherbase.json is changed in place (json-text.ts), never rewritten.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { repoNameOf } from '../../../../tools/instance-apps.mjs'
import { DUTY_WORD } from 'shared'
import { usesLevels } from '../app-rights'
import { COLUMN_TYPE_VALUES } from '../meta'
import { SUPPORTED_PLATFORM_VERSIONS } from '../runtime-packages'
import { RESERVED_COLUMNS, TABLE_NAME } from '../table-engine'
import { validate } from '../validate'
import { append, jsonText, put } from './json-text'
import { mainBranch } from './main-branch'
import * as template from './templates'

/** What a generator did, for the person or the program that ran it. */
export interface Made {
  app: string
  version: string
  created: string[]
  changed: string[]
  /** What to know or do next, in order. */
  next: string[]
}
/** A request that cannot be met. Nothing was changed. */
export class MakeError extends Error {}
const refuse = (message: string): never => { throw new MakeError(message) }

type Json = Record<string, any>
const platformRoot = resolve(import.meta.dirname, '../../../..')

// ------------------------------------------------------------------ words

const words = (name: string) => name.split('_').join(' ')
const titleCase = (name: string) => words(name).replace(/\b[a-z]/g, (letter) => letter.toUpperCase())
const sentenceCase = (name: string) => words(name).replace(/^[a-z]/, (letter) => letter.toUpperCase())
const plural = (label: string) => (/[^aeiou]y$/i.test(label) ? `${label.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/i.test(label) ? `${label}es` : `${label}s`)

const NAME = /^[a-z][a-z0-9_]{0,30}$/
const named = (what: string, name: string | undefined, example: string) => {
  if (!name) return refuse(`Say the ${what}'s name, as in ${example}`)
  return NAME.test(name) ? name : refuse(`"${name}" cannot be a ${what}'s name: lower-case letters, digits and _, starting with a letter, as in ${example}`)
}

// ----------------------------------------------------------------- change

/** The files of one change, written together or not at all. */
class Change {
  private files = new Map<string, { was: string | null; text: string }>()
  constructor(private readonly cwd: string) {}

  /** A file's text as this change leaves it. */
  read(file: string): string {
    return this.files.get(file)?.text ?? readFileSync(file, 'utf8')
  }
  create(file: string, text: string) {
    if (existsSync(file) || this.files.has(file)) refuse(`${this.name(file)} is already there`)
    this.files.set(file, { was: null, text })
  }
  edit(file: string, change: (text: string) => string) {
    const held = this.files.get(file)
    this.files.set(file, { was: held ? held.was : readFileSync(file, 'utf8'), text: change(this.read(file)) })
  }
  name = (file: string) => relative(this.cwd, file).split(sep).join('/')

  /** Writes the change, and takes it back when the app it leaves is not valid. */
  async apply(app: string): Promise<Pick<Made, 'created' | 'changed'>> {
    const folders: string[] = []
    const undo = () => {
      for (const [file, { was }] of this.files) was === null ? rmSync(file, { force: true }) : writeFileSync(file, was)
      for (const folder of folders.reverse()) rmSync(folder, { recursive: true, force: true })
    }
    try {
      for (const [file, { text }] of this.files) {
        const first = mkdirSync(dirname(file), { recursive: true })
        if (first) folders.push(first)
        writeFileSync(file, text)
      }
      const { errors } = await validate({ paths: [app], cwd: this.cwd })
      if (errors.length) refuse(`${errors.map((error) => error.message).join('\n')}\nNothing was changed.`)
    } catch (error) {
      undo()
      throw error
    }
    const names = (made: boolean) => [...this.files].filter(([, { was }]) => (was === null) === made).map(([file]) => this.name(file))
    return { created: names(true), changed: names(false) }
  }
}

// -------------------------------------------------------------------- app

interface App { folder: string; file: string; declaration: Json; change: Change }

/** The app a command is about: the folder `--app` names, the one the command ran in, or the only one below it. */
function openApp(cwd: string, asked?: string): App {
  const open = (folder: string): App => {
    const file = join(folder, 'featherbase.json')
    try { return { folder, file, declaration: JSON.parse(readFileSync(file, 'utf8')), change: new Change(cwd) } } catch (error) {
      return refuse(`${relative(cwd, file) || file} could not be read: ${(error as Error).message}`)
    }
  }
  const isApp = (folder: string) => existsSync(join(folder, 'featherbase.json')) && existsSync(join(folder, 'package.json'))
  if (asked) return isApp(resolve(cwd, asked)) ? open(resolve(cwd, asked)) : refuse(`${asked} is not an app's folder: it has no featherbase.json and package.json`)
  for (let folder = cwd; ; folder = dirname(folder)) {
    if (isApp(folder)) return open(folder)
    if (folder === dirname(folder)) break
  }
  const below = readdirSync(cwd, { withFileTypes: true }).filter((entry) => entry.isDirectory() && isApp(join(cwd, entry.name))).map((entry) => entry.name)
  if (below.length === 1) return open(join(cwd, below[0]!))
  return refuse(below.length ? `Say which app with --app: ${below.join(', ')}` : 'There is no app here. Make one with featherbase make:app <name>, or name its folder with --app')
}

const declare = (app: App, edit: (text: string) => string) => {
  app.change.edit(app.file, edit)
  app.declaration = JSON.parse(app.change.read(app.file))
}
const finish = async (app: App, next: string[]): Promise<Made> =>
  ({ app: app.declaration.name, version: app.declaration.version, ...await app.change.apply(app.folder), next })

/** A Table of the app by the name given for it, with or without the app's prefix. */
function tableOf(app: App, asked: string | undefined): Json {
  const { name, tables, entryTable } = app.declaration
  const wanted = asked ?? entryTable
  return tables.find((table: Json) => table.name === wanted || table.name === `${name}.${wanted}`)
    ?? refuse(`${name} has no Table ${wanted}. It has ${tables.map((table: Json) => table.name).join(', ')}`)
}

// ------------------------------------------------------------ upgrade step

const nextVersion = (version: string) => version.replace(/\d+$/, (patch) => String(Number(patch) + 1))

/**
 * The step that brings a site from the version it holds to the app as changed. An app that is not on the main branch is
 * held by no one, and takes the change as it is. A branch has one step: a second change joins the first's.
 */
function addStep(app: App, id: string, operations: Json[]): string[] {
  const main = mainBranch(app.folder)
  const held = main?.then('featherbase.json')
  if (!held) return []
  const { version, migrations = [] } = app.declaration
  if (held.version !== version && migrations.at(-1)?.toVersion === version && !(held.migrations ?? []).some((step: Json) => step.toVersion === version)) {
    for (const operation of operations) declare(app, (text) => append(text, ['migrations', migrations.length - 1, 'operations'], operation))
    return [`The change joined the step to ${version}. A site that already took ${version} from this branch has to be reset.`]
  }
  const taken = new Set(migrations.map((step: Json) => step.id))
  let free = id.slice(0, 76)
  for (let n = 2; taken.has(free); n++) free = `${id.slice(0, 76)}_${n}`
  const toVersion = nextVersion(version)
  declare(app, (text) => append(text, ['migrations'], { id: free, fromVersion: version, toVersion, operations }))
  declare(app, (text) => put(text, ['version'], toVersion))
  return [`${app.declaration.name} is now ${toVersion}: the step ${free} brings a site there from ${version}.`]
}

// ---------------------------------------------------------------- columns

const typeNamed = (asked: string) => COLUMN_TYPE_VALUES.find((type) => type.replace(/[ -]/g, '').toLowerCase() === asked.replace(/[ _-]/g, '').toLowerCase())

/** One column as the command line says it: `title:Data:required`, `stage:Choice:New,Done`, `site:Reference:visits.site`. */
function column(said: string, app: { name: string; tables: string[] }): Json {
  const [name = '', type = 'Data', ...rest] = said.split(':')
  if (!NAME.test(name)) refuse(`"${said}": a column starts with its name, as in title:Data`)
  if (RESERVED_COLUMNS.includes(name)) refuse(`"${name}" is a column every Table has already`)
  const column_type = typeNamed(type) ?? refuse(`"${said}": ${type} is not a column type. Use one of ${COLUMN_TYPE_VALUES.join(', ')}`)
  const reqd = rest.at(-1) === 'required'
  const detail = (reqd ? rest.slice(0, -1) : rest).join(':')
  const made: Json = { column_name: name, label: sentenceCase(name), column_type }
  if (reqd) made.reqd = true
  if (column_type === 'Choice') {
    const choices = detail.split(',').map((choice) => choice.trim()).filter(Boolean)
    if (!choices.length) refuse(`"${said}": a Choice says its choices, as in ${name}:Choice:New,Done`)
    made.choices = choices.join('\n')
  } else if (column_type === 'Reference' || column_type === 'Sub-table') {
    if (!detail) refuse(`"${said}": a ${column_type} says its Table, as in ${name}:${type}:${column_type === 'Reference' ? 'Person' : 'line'}`)
    const own = `${app.name}.${detail}`
    const table = app.tables.includes(own) ? own : detail
    if (!TABLE_NAME.test(table)) refuse(`"${said}": "${detail}" cannot be a Table's name. ${app.tables.length ? `The app has ${app.tables.join(', ')}; a` : 'A'}nother app's is app.table, and the platform's is in words, as in Person`)
    made[column_type === 'Reference' ? 'reference_table' : 'row_table'] = table
  } else if (detail) refuse(`"${said}": a ${column_type} column takes nothing after its type but "required"`)
  return made
}

/** The Tables the columns link to that the app does not hold, said so that a typo is seen. Whether a site has them is
 *  known only where its apps are: another app's Table and the platform's are both allowed. */
const linksOutside = (app: string, columns: Json[], tables: string[]) =>
  [...new Set(columns.map((c) => c.reference_table ?? c.row_table).filter((table) => table && !tables.includes(table)))]
    .map((table) => `${app} has no Table ${table}: the link works where the platform or another app on the site has it. Check the name.`)

const LISTED = new Set(['Data', 'Int', 'Float', 'Currency', 'Check', 'Choice', 'Date', 'Datetime', 'Reference'])

/** A Table of an app, and the grant that lets the app's role work in it. */
function tableAndGrant(app: { name: string; title: string; tables: string[] }, name: string, columns: string[], role: string | undefined) {
  const full = `${app.name}.${name}`
  const made = (columns.length ? columns : ['title:Data:required']).map((said) => column(said, { ...app, tables: [...app.tables, full] }))
  const twice = made.find((one, index) => made.findIndex((other) => other.column_name === one.column_name) !== index)
  if (twice) refuse(`The column ${twice.column_name} is named twice`)
  for (const one of made.filter((c) => LISTED.has(c.column_type)).slice(0, 5)) one.in_list_view = true
  const title = made.find((c) => c.column_type === 'Data')?.column_name
  return {
    table: { name: full, label: titleCase(name), module: app.title, ...(title ? { title_column: title } : {}), columns: made },
    grant: role ? { table: full, role, operations: { read: '*', create: '*', update: '*' } } : undefined,
  }
}

// ------------------------------------------------------------- generators

export interface Request {
  cwd: string
  name?: string
  /** The app's folder, when the command does not run in it. */
  app?: string
  title?: string
  table?: string
  columns: string[]
}

async function makeApp({ cwd, name: asked, title: said, table, columns }: Request): Promise<Made> {
  const name = named('app', asked, 'featherbase make:app workshop')
  const title = said ?? titleCase(name)
  if (!/^[^<>&"'`\\\p{C}]+$/u.test(title)) refuse('A title is plain text, with no quotes or markup')
  if (resolve(cwd) === platformRoot) refuse('This is the platform\'s own repository. Make the app in a repository for your apps: a folder of its own, or client-apps/<client>/ here')
  const folder = join(cwd, name)
  if (existsSync(folder)) refuse(`${name} is already there`)
  const role = `${title} User`
  const first = tableAndGrant({ name, title, tables: [] }, named('Table', table ?? 'item', '--table repair'), columns, role)
  const change = new Change(cwd)
  const at = (file: string) => join(folder, file)
  change.create(at('featherbase.json'), `${jsonText({
    manifestVersion: 1, platformVersion: SUPPORTED_PLATFORM_VERSIONS.at(-1), name, version: '0.1.0', title,
    server: 'dist/server.mjs', entryTable: first.table.name, roles: [role], tables: [first.table], permissions: [first.grant],
  }, '', 141)}\n`)
  change.create(at('package.json'), template.packageJson(name))
  change.create(at('tsconfig.json'), template.tsconfig)
  change.create(at('vite.server.config.ts'), template.serverConfig)
  change.create(at('vitest.platform.config.ts'), template.testConfig)
  change.create(at('src/server.ts'), template.serverTs)
  change.create(at('src/actions/index.ts'), template.operationIndex('action'))
  change.create(at('src/reads/index.ts'), template.operationIndex('read'))
  change.create(at('platform-test/site.ts'), template.siteTs(name))
  change.create(at('platform-test/app.test.ts'), template.appTest(role, first.table.name))
  const next = [...linksOutside(name, first.table.columns, [first.table.name]), ...repository(change, cwd, name, role)]
  return { app: name, version: '0.1.0', ...await change.apply(folder), next }
}

/** What the folder of a client's apps needs once (docs/GETTING-STARTED.md, "One install per repository"): what is there is kept. */
function repository(change: Change, cwd: string, app: string, role: string): string[] {
  const at = (file: string) => join(cwd, file)
  const next: string[] = []
  if (!existsSync(at('package.json'))) change.create(at('package.json'), `${JSON.stringify({ private: true, workspaces: [app] }, null, 2)}\n`)
  else {
    const { workspaces } = JSON.parse(change.read(at('package.json'))) as { workspaces?: string[] }
    if (!workspaces?.some((pattern) => ['*', './*', app, `./${app}`].includes(pattern))) change.edit(at('package.json'), (text) => append(text, ['workspaces'], app))
  }
  if (!existsSync(at('.gitignore'))) change.create(at('.gitignore'), template.gitignore)
  if (!existsSync(at('CLAUDE.md'))) change.create(at('CLAUDE.md'), template.claudeMd)
  else if (!change.read(at('CLAUDE.md')).includes(template.GUIDE)) next.push(`Tell your agent about the guide: name ${template.GUIDE} in CLAUDE.md.`)
  if (!existsSync(at('.featherbase/featherbase-sdk.tgz'))) next.push(`Pack what the app is built against: in the Featherbase checkout, run pnpm apps:pack ${at('.featherbase')}`)
  next.push('Install it: npm install')
  const sites = existsSync(at('sites')) ? readdirSync(at('sites')).filter((file) => file.endsWith('.json')) : []
  if (sites.length) next.push(`Put "${app}" in the "packages" of the site that should have it: ${sites.map((file) => `sites/${file}`).join(', ')}`)
  else {
    change.create(at('sites/main.json'), `${jsonText({ packages: [app], settings: {}, environments: { local: { settings: {} }, dev: { settings: {} }, staging: { settings: {} }, production: { settings: {} } } }, '', 141)}\n`)
    let hasName = true
    try { repoNameOf(cwd, platformRoot) } catch { hasName = existsSync(at('featherbase-repo.json')) }
    if (!hasName) {
      const repo = basename(cwd).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 40) || 'apps'
      change.create(at('featherbase-repo.json'), `${JSON.stringify({ name: repo }, null, 2)}\n`)
    }
  }
  next.push('See it: featherbase start', `Give the people who use it the role "${role}"`)
  return next
}

async function makeTable({ cwd, app: folder, name: asked, columns }: Request): Promise<Made> {
  const app = openApp(cwd, folder)
  const { name: owner, title, tables, roles = [] } = app.declaration
  const name = named('Table', asked?.startsWith(`${owner}.`) ? asked.slice(owner.length + 1) : asked, 'featherbase make:table repair title:Data')
  const names = tables.map((table: Json) => table.name)
  if (names.includes(`${owner}.${name}`)) refuse(`${owner}.${name} is already there`)
  const { table, grant } = tableAndGrant({ name: owner, title, tables: names }, name, columns, roles[0])
  declare(app, (text) => append(text, ['tables'], table))
  if (grant) declare(app, (text) => append(text, ['permissions'], grant))
  const next = [...linksOutside(owner, table.columns, [...names, table.name]), ...addStep(app, `add_${name}`, [{ kind: 'addTable', table }])]
  next.push(grant ? `${roles[0]} may read, create and change its rows: see "permissions" in featherbase.json.` : usesLevels(app.declaration)
    ? `The app declares no role, so people are given it by level: see its ${DUTY_WORD.lowerMany} in Apps And Access. Under "rights", featherbase.json can say which ${DUTY_WORD.lowerMany} there are.`
    : 'The app declares no role, so only System Managers reach it: add a role and a grant to featherbase.json.')
  return finish(app, next)
}

async function makeColumn({ cwd, app: folder, name: asked, columns }: Request): Promise<Made> {
  const app = openApp(cwd, folder)
  if (!asked || !columns.length) refuse('Say the Table and its new columns, as in featherbase make:column repair due:Date')
  const table = tableOf(app, asked)
  const at = ['tables', app.declaration.tables.indexOf(table), 'columns']
  const names = app.declaration.tables.map((t: Json) => t.name)
  const made = columns.map((said) => column(said, { name: app.declaration.name, tables: names }))
  for (const one of made) {
    if (table.columns.some((c: Json) => c.column_name === one.column_name)) refuse(`${table.name}.${one.column_name} is already there`)
    table.columns.push(one)
  }
  for (const one of made) declare(app, (text) => append(text, at, one))
  const step = addStep(app, `${table.name.split('.').pop()}_${made[0]!.column_name}`, made.map((one) => ({ kind: 'addColumn', table: table.name, column: one })))
  return finish(app, [...linksOutside(app.declaration.name, made, names), ...step])
}

async function makeStep({ cwd, app: folder, name }: Request): Promise<Made> {
  const app = openApp(cwd, folder)
  const id = named('step', name, 'featherbase make:step new_title')
  const next = addStep(app, id, [])
  if (!next.length) refuse(`${app.declaration.name} is new: it is not on the main branch, so no site needs a step`)
  return finish(app, next)
}

async function makePage({ cwd, app: folder, table: asked }: Request): Promise<Made> {
  const app = openApp(cwd, folder)
  const { name, title, client, sidebar } = app.declaration
  if (client) refuse(`${name} already has its page, in ${client}: an app has one, and its views are addresses on it`)
  const table = tableOf(app, asked)
  const at = (file: string) => join(app.folder, file)
  const files: [string, string][] = [
    ['vite.config.ts', template.pageConfig], ['index.html', template.indexHtml(title)], ['src/main.tsx', template.mainTsx(table.name)],
    ['src/client.ts', template.clientTs(name)], ['src/style.css', template.styleCss], ['src/vite-env.d.ts', template.viteEnv],
    ['platform-test/page.test.ts', template.pageTest(name, title)],
  ]
  for (const [file, text] of files) app.change.create(at(file), text)
  declare(app, (text) => put(text, ['client'], 'dist/client'))
  if (!sidebar) declare(app, (text) => put(text, ['sidebar'], { version: 1, sections: [{ id: 'main', items: [
    { id: 'all', label: plural(table.label), address: `/${name}/`, icon: 'list' }] }] }))
  const next = addStep(app, 'own_page', [])
  const pkg = at('package.json')
  const { scripts } = JSON.parse(app.change.read(pkg))
  if (scripts?.build === template.BUILD.server) app.change.edit(pkg, (text) => put(text, ['scripts', 'build'], template.BUILD.page))
  else next.push(`Build the page too: add "vite build" to the "build" script, before what fills dist (it empties dist/client only).`)
  for (const [kind, add] of Object.entries(template.PAGE_DEPENDENCIES))
    for (const [dependency, version] of Object.entries(add()))
      if (!JSON.parse(app.change.read(pkg))[kind]?.[dependency]) app.change.edit(pkg, (text) => put(text, [kind, dependency], version))
  return finish(app, [...next, 'Install what the page is built with: npm install', `See it: featherbase start, then /${name}/`])
}

const SAMPLE: Record<string, unknown> = { Data: 'Example', Text: 'Example', 'Long Text': 'Example', Int: 1, Float: 1, Currency: 1, Check: true, Date: '2026-01-31', Datetime: '2026-01-31T09:00:00Z' }
/** A row of the Table that can be saved, or null where a required column has no plain value to give. */
function sampleRow(table: Json): Json | null {
  const needed = table.columns.filter((c: Json) => c.reqd || c.column_name === table.title_column)
  const row = Object.fromEntries(needed.map((c: Json) => [c.column_name, c.column_type === 'Choice' ? String(c.choices).split('\n')[0] : SAMPLE[c.column_type]]))
  return table.id_pattern === 'prompt' || Object.values(row).includes(undefined) ? null : row
}
// A name the file's `export const` cannot take.
const KEYWORDS = new Set('await break case catch class const continue debugger default delete do else enum export extends false finally for function if implements import in instanceof interface let new null package private protected public return static super switch this throw true try typeof var void while with yield'.split(' '))

async function makeOperation(kind: 'action' | 'read', { cwd, app: folder, name: asked, table: wanted }: Request): Promise<Made> {
  const app = openApp(cwd, folder)
  const name = named(kind, asked, `featherbase make:${kind} ${kind === 'action' ? 'finish' : 'open_repairs'} --table repair`)
  if (KEYWORDS.has(name)) refuse(`"${name}" is a word of the language itself: name the ${kind} another way, as in ${name}_it`)
  const { server, name: owner } = app.declaration
  if (!server) refuse(`${owner} has no server module: give it one, and name it under "server" in featherbase.json`)
  const list = `${kind}s` as const
  const declared = app.declaration[list]
  const version = kind === 'action' ? 2 : 1
  if (declared && declared.version !== version) refuse(`${owner} declares its ${list} the way before this one (version ${declared.version}): move them to version ${version} first`)
  if (declared?.operations?.[name]) refuse(`The ${kind} ${name} is already there`)
  const table = tableOf(app, wanted)
  const label = String(table.label).toLowerCase()
  const at = (file: string) => join(app.folder, file)
  const index = at(`src/${list}/index.ts`)
  const fields = ['row_id', ...(table.title_column ? [table.title_column] : [])]
  app.change.create(at(`src/${list}/${name}.ts`), kind === 'action' ? template.actionTs(name, table.name, label) : template.readTs(name, table.name, fields))
  app.change.create(at(`platform-test/${name}.test.ts`), template.operationTest(kind, name, table.name, sampleRow(table)))
  const line = `export { ${name} } from './${name}'\n`
  const own = existsSync(index)
  if (own) app.change.edit(index, (text) => `${text.replace(/^export \{\}\n/m, '')}${line}`)
  else app.change.create(index, line)

  const operation = {
    description: `${sentenceCase(name)}: say here what it ${kind === 'action' ? 'does' : 'answers'}, for whoever runs it, an agent included.`,
    ...(kind === 'action' ? { input: { row: `The ${label}'s row ID` } } : {}),
    policy: { kind: 'table' }, authorization: { kind: 'generic' },
  }
  if (!declared) declare(app, (text) => put(text, [list], { version, tables: [table.name], operations: { [name]: operation } }))
  else {
    declare(app, (text) => put(text, [list, 'operations', name], operation))
    if (!declared.tables.includes(table.name)) declare(app, (text) => append(text, [list, 'tables'], table.name))
  }
  const next = addStep(app, `${kind}_${name}`, [])
  if (!own) next.push(`Export it from the server module: import * as ${list} from './${list}', and export { ${list} } with what it already exports`)
  return finish(app, [...next, `Write what it ${kind === 'action' ? 'does' : 'answers'} in src/${list}/${name}.ts, and say it in its "description" in featherbase.json.`])
}

export const GENERATORS: Record<string, (request: Request) => Promise<Made>> = {
  'make:app': makeApp,
  'make:table': makeTable,
  'make:column': makeColumn,
  'make:page': makePage,
  'make:action': (request) => makeOperation('action', request),
  'make:read': (request) => makeOperation('read', request),
  'make:step': makeStep,
}
