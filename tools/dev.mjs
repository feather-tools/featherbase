#!/usr/bin/env node
// `pnpm dev`: start only Featherbase after pnpm install. A named instance
// explicitly builds/installs its apps. Needs Node, pnpm and local Postgres;
// safe to repeat. ./init.sh remains the separate boot-and-smoke path.
//
//   pnpm dev made_up_client/tickets-only [--made-up-data] [--check] [--environment <section>] [--client-folder <folder>] [--choose] [--watch <app>]
//
// --made-up-data fills the local site with the made-up data its site file
// (sites/<site>.json, tools/site-file.mjs) declares ("madeUpData": a script), and gives each app a made-up value for every
// secret it declares, so a report can be seen with no warehouse. Local only.
// --check stops after proving the server answers and the apps are installed.
// --environment picks the site file's environment (default: local).
// --client-folder <folder> names a repository of apps of its own (#1538): its
// root holds what client-apps/<name>/ holds here, the app folders and
// sites/, and its featherbase-repo.json gives its name. Either way the
// repository is one install (#1625): its packages are the workspaces of its
// root package.json, with one lockfile there, and each is built where it is. Run from such a
// repository's root, the folder is found without the option, and the site
// need not be named: its only one, or the one chosen there before, or one
// asked for then and kept (--choose asks again).
// Every start checks what --check checks, and says so; --check then stops.
// An app is built only when what it is built from changed since its last
// build (#1620). --watch <app> keeps start running and rebuilds that app on
// each save: refresh the page to see it, with no restart.
//
// Database work happens before the servers start: an install or an apply from
// another process would not reach a running server's in-memory caches.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { gunzipSync } from 'node:zlib'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline/promises'
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hintFor, InstanceAppError, REPO_FILE, RepoNameError, repoNameOf, resolveApp, resolveEntry } from './instance-apps.mjs'
import { formerLayout, readSite, SiteFileError, siteFile, sitesIn, SITES_FOLDER } from './site-file.mjs'
import { assertSharedSkillsUnedited, SharedSkillsError } from './shared-skills.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]', '::1'])

export class DevError extends Error {}

/** A repository's sites, refusing the layout before #1637 with what to change. */
function sitesOf(repository) {
  const former = formerLayout(repository)
  if (former) throw new DevError(former)
  return sitesIn(repository)
}

/** Every `<client>/<site>` under client-apps: each client-apps/<client>/sites/<site>.json.
 *  A client still in the former layout is left out here and refused when named. */
export function listInstances(base = root) {
  const clients = join(base, 'client-apps')
  if (!existsSync(clients)) return []
  return readdirSync(clients, { withFileTypes: true }).filter((c) => c.isDirectory())
    .flatMap((c) => sitesIn(join(clients, c.name)).map((site) => `${c.name}/${site}`)).sort()
}

const siteFileName = (name) => `${SITES_FOLDER}/${name.split('/')[1]}.json`

/**
 * The packages a site lists, each from its featherbase.json. An entry is a
 * folder of the repository (`root`) or `platform:<path>`; the rules are
 * tools/instance-apps.mjs's.
 */
function readApps(instanceName, declared, context) {
  return declared.packages.map((path) => {
    let found
    try { found = resolveApp(path, context) } catch (error) {
      if (error instanceof InstanceAppError) throw new DevError(`${instanceName}: ${siteFileName(instanceName)} lists ${path}, which ${error.message}`)
      throw error
    }
    const { name, title, secrets } = JSON.parse(readFileSync(join(found.folder, 'featherbase.json'), 'utf8'))
    return { path, root: found.folder, name, title: title ?? name, secrets: secrets ?? [], own: found.own }
  })
}

/** A package of the client's repository is installed with the repository (`repo`); one of the platform's, with itself. */
function withRepository(apps, repo) {
  return apps.map(({ own, ...app }) => (own ? { ...app, repo } : app))
}

function readDeclared(name, file) {
  let declared
  try { declared = readSite(file) } catch (error) {
    if (error instanceof SiteFileError) throw new DevError(`${name}: ${siteFileName(name)} ${error.message}`)
    throw error
  }
  if (!declared.packages.length) throw new DevError(`${name}: ${siteFileName(name)} lists no apps in its "packages"`)
  return declared
}

/** The made-up data script a site names, named as its packages are: it gets run, so it must be a file of the repository or the platform. */
function madeUpDataScript(name, declared, context) {
  if (declared.madeUpData === undefined) return undefined
  const refused = (why, hint = '') => new DevError(`${name}: ${siteFileName(name)}'s madeUpData names ${declared.madeUpData}, which is not a file in the repository or the platform (${why})${hint}`)
  let found
  try { found = resolveEntry(declared.madeUpData, context) } catch (error) {
    if (error instanceof InstanceAppError) throw refused(error.message)
    throw error
  }
  const isFile = (path) => existsSync(path) && statSync(path).isFile()
  if (!isFile(found.folder)) throw refused(`no file ${found.folder}`, hintFor(declared.madeUpData, context, isFile))
  return found.folder
}

/** The sites of a repository of packages: its sites/<site>.json. */
function instancesIn(clientFolder) {
  return sitesOf(clientFolder)
}

/**
 * A site whose repository is `clientFolder`, a repository of its own,
 * not `<platform>/client-apps/<name>` (#1538). Its featherbase-repo.json
 * names it, and the name is the first half of the site's: `<name>/<site>`.
 * Its site file names its own packages by their folder there (`board`), and
 * the platform's as `platform:example-apps/tickets` (tools/instance-apps.mjs).
 * The image build (build-instance-apps.mjs) and local start share this.
 */
export function instanceInClientFolder(name, clientFolder, platform = root) {
  const [client, instance] = name.split('/')
  const repo = repoName(clientFolder)
  if (client !== repo)
    throw new DevError(`${clientFolder} is the repository "${repo}" (its ${REPO_FILE}), not "${client}". Its sites are named ${repo}/<site>: ${instancesIn(clientFolder).map((i) => `${repo}/${i}`).join(', ') || '(none)'}`)
  const there = instancesIn(clientFolder)
  if (!instance || !there.includes(instance))
    throw new DevError(`No site "${name}" in ${clientFolder} (looked for ${SITES_FOLDER}/${instance ?? '<site>'}.json). It has: ${there.map((i) => `${client}/${i}`).join(', ') || '(none)'}`)
  const file = siteFile(clientFolder, instance)
  const declared = readDeclared(name, file)
  const context = { root: clientFolder, platform }
  const apps = withRepository(readApps(name, declared, context), clientFolder)
  const madeUpData = madeUpDataScript(name, declared, context)
  return { name, client, instance, apps, clientFolder, settingsFile: file, madeUpData }
}

/**
 * The client folder a command means: --client-folder, else the current folder
 * when it holds the named instance or is that client's (run from a client's
 * own repository), else
 * none: the instance is under the platform's client-apps/.
 */
export function clientFolderFor(name, { clientFolder, cwd = process.cwd(), base = root } = {}) {
  if (clientFolder) {
    const folder = resolve(cwd, clientFolder)
    if (!existsSync(folder)) throw new DevError(`--client-folder ${clientFolder}: no such folder (${folder})`)
    return folder
  }
  if (!name) return undefined
  const [client, instance] = name.split('/')
  const here = resolve(cwd)
  // A client folder kept inside the platform is the platform's own layout.
  if (!client || !instance || here === join(base, 'client-apps', client)) return undefined
  if (existsSync(siteFile(here, instance)) || formerLayout(here)) return here
  // The named repository, without that site: say what it has. A
  // repository whose name cannot be read is taken to be the one meant, so
  // that start says what its featherbase-repo.json lacks.
  if (!instancesIn(here).length) return undefined
  let owner
  try { owner = repoName(here) } catch { owner = undefined }
  return owner === undefined || owner === client ? here : undefined
}

/** The folder `featherbase start` with no name runs from, when it holds sites/: a client's repository. */
export function clientFolderHere({ clientFolder, cwd = process.cwd(), base = root } = {}) {
  if (clientFolder) return clientFolderFor(undefined, { clientFolder, cwd, base })
  const here = resolve(cwd)
  return here !== base && instancesIn(here).length ? here : undefined
}

/** The name of a repository of apps of its own, from its featherbase-repo.json (tools/instance-apps.mjs). */
export function repoName(clientFolder) {
  try { return repoNameOf(clientFolder) } catch (error) {
    if (error instanceof RepoNameError) throw new DevError(error.message)
    throw error
  }
}

/** Where a client folder's chosen instance is kept: the developer's own settings, not either repository. */
export function savedChoicesFile(env = process.env) {
  return join(env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'featherbase', 'chosen-instances.json')
}

const readChoices = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})

/** Ask on the terminal which instance; undefined when there is no one to ask. */
async function askOnTerminal(names) {
  if (!process.stdin.isTTY) return undefined
  const prompt = createInterface({ input: process.stdin, output: process.stderr })
  try {
    console.error('This folder has more than one site:')
    names.forEach((name, i) => console.error(`  ${i + 1}. ${name}`))
    for (;;) {
      const answer = (await prompt.question(`Start which (1-${names.length})? `)).trim()
      const picked = names[Number(answer) - 1] ?? names.find((name) => name === answer || name.endsWith(`/${answer}`))
      if (picked) return picked
    }
  } finally {
    prompt.close()
  }
}

/**
 * The instance `featherbase start` means when none is named, run from a
 * client's repository: its only instance; else the one chosen there before;
 * else the one the developer picks now, which is kept for next time.
 * `choose` asks again. Returns undefined outside a client folder: then start
 * means the platform alone, as before.
 */
export async function chooseInstance({ clientFolder, cwd = process.cwd(), base = root, choose = false, file = savedChoicesFile(), ask = askOnTerminal, say = console.log } = {}) {
  const folder = clientFolderHere({ clientFolder, cwd, base })
  if (!folder) return undefined
  const client = repoName(folder)
  const names = instancesIn(folder).map((instance) => `${client}/${instance}`)
  if (names.length === 1) return names[0]
  const saved = readChoices(file)[folder]
  if (!choose && names.includes(saved)) {
    say(`Starting ${saved}, chosen for this folder before. Another: featherbase start <client>/<site>, or --choose to choose again.`)
    return saved
  }
  const picked = await ask(names)
  if (!picked) throw new DevError(`${folder} has more than one site: ${names.join(', ')}. Name one, as in: featherbase start ${names[0]}`)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ ...readChoices(file), [folder]: picked }, null, 2)}\n`)
  say(`Starting ${picked}. Kept as this folder's site (in ${file}); --choose chooses again.`)
  return picked
}

/**
 * The instance a command names: its folder, settings file and apps.
 * `options.clientFolder` / `options.cwd`: see clientFolderFor. A package of
 * the client's repository is built where it is (`root`), from the
 * repository's one install (`repo`).
 */
export function resolveInstance(name, base = root, options = {}) {
  if (!name) return { name: 'Featherbase', apps: [], settingsFile: undefined }
  const clientFolder = clientFolderFor(name, { ...options, base })
  if (clientFolder) return instanceInClientFolder(name, clientFolder, base)
  const former = formerLayout(join(base, 'client-apps', name.split('/')[0]))
  if (former) throw new DevError(former)
  const known = listInstances(base)
  const example = `pnpm dev ${known[0] ?? '<client>/<site>'}`
  if (!known.includes(name)) throw new DevError(`No site "${name}". Name one of: ${known.join(', ') || '(none)'}, as in: ${example}. For a client whose packages are in a repository of their own, run this from that repository's root, or add --client-folder <its folder>.`)
  const [client, instance] = name.split('/')
  const file = siteFile(join(base, 'client-apps', client), instance)
  // Its name is its folder's; a featherbase-repo.json kept there must agree.
  try { repoNameOf(join(base, 'client-apps', client), base) } catch (error) {
    if (error instanceof RepoNameError) throw new DevError(error.message)
    throw error
  }
  const declared = readDeclared(name, file)
  // Inside the platform, the repository is client-apps/<name>/: entries name the same folders as from a repository of its own.
  const context = { root: join(base, 'client-apps', client), platform: base }
  const apps = withRepository(readApps(name, declared, context), context.root)
  const madeUpData = madeUpDataScript(name, declared, context)
  return { name, client, instance, settingsFile: file, apps, madeUpData }
}

/** --made-up-data: what must hold before anything is touched. */
export function assertMadeUpDataAllowed(command, instance) {
  if (!command.madeUpData) return
  if (command.environment !== 'local')
    throw new DevError(`--made-up-data is for the local settings only, not --environment ${command.environment}.`)
  if (!instance.madeUpData) throw new DevError(`${instance.name} declares no made-up data ("madeUpData" in its site file, ${siteFileName(instance.name)}).`)
}

/** A made-up value for every secret the apps declare. Always made up, even over
 *  a real one in .env.local: made-up data must never dial anything real. */
export function madeUpSecrets(apps) {
  const names = apps.flatMap((app) => app.secrets.map((secret) => (typeof secret === 'string' ? secret : secret.name)))
  return Object.fromEntries(names.map((name) => [name, `made-up-local-${name.toLowerCase()}`]))
}

/** The closing lines: what this local instance has, what it lacks, what next.
 *  `checks` are the health checks of the instance's apps that declare any setup. */
export function localStatus({ instance, checks, madeUpOutput }) {
  const setup = new Map(checks.filter((c) => c.key.startsWith('app-setup:')).map((c) => [c.key.slice('app-setup:'.length), c]))
  const lacking = instance.apps.filter((app) => setup.get(app.name)?.missing?.length)
  const lines = ['What this local instance has:']
  for (const app of instance.apps) {
    const missing = setup.get(app.name)?.missing ?? []
    lines.push(missing.length ? `  ${app.title}: installed, but NOT set up. It lacks ${missing.join(', ')}.` : `  ${app.title}: installed and set up.`)
  }
  if (madeUpOutput !== undefined) {
    lines.push('  Made-up data: yes. Nothing here is real.', '', ...madeUpOutput.trim().split(/\r?\n/))
    return lines
  }
  lines.push('  Real data: none. There is no warehouse on this machine.', '')
  if (!lacking.length) return lines
  if (instance.madeUpData) lines.push(`Next, to see it working with made-up data: press Ctrl-C, then run`, `  pnpm dev ${instance.name} --made-up-data`, 'Made-up data from an earlier run stays in the database, but needs that flag each time to show.')
  else lines.push('Next: set each missing secret in .env.local, and each setting in the instance settings file, then run this again.')
  return lines
}

/** Flags and the instance name. */
export function parseCommand(argv) {
  const out = { instance: undefined, check: false, madeUpData: false, environment: 'local', clientFolder: undefined, choose: false, watch: undefined }
  const args = argv.filter((a) => a !== '--')
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') out.check = true
    else if (args[i] === '--made-up-data') out.madeUpData = true
    else if (args[i] === '--choose') out.choose = true
    else if (args[i] === '--environment') {
      out.environment = args[++i]
      if (!out.environment) throw new DevError('--environment takes a section of the settings file, such as dev')
    } else if (args[i] === '--client-folder') {
      out.clientFolder = args[++i]
      if (!out.clientFolder || out.clientFolder.startsWith('--')) throw new DevError('--client-folder takes the folder of a client\'s own repository, which holds sites/')
    } else if (args[i] === '--watch') {
      out.watch = args[++i]
      if (!out.watch || out.watch.startsWith('--')) throw new DevError('--watch takes one of the instance\'s apps, such as todo')
    } else if (args[i].startsWith('--')) throw new DevError(`Unknown option ${args[i]}`)
    else if (out.instance) throw new DevError(`Name one instance, not "${out.instance}" and "${args[i]}"`)
    else out.instance = args[i]
  }
  if (out.watch && out.check) throw new DevError('--watch keeps start running to rebuild an app; --check stops it. Use one.')
  return out
}

/** This command only ever targets a developer's own database and server. */
export function assertLocal(env) {
  for (const name of ['FEATHERBASE_ENV', 'NODE_ENV'])
    if (env[name] && env[name] !== 'development')
      throw new DevError(`${name} is "${env[name]}". pnpm dev is for development only: unset it.`)
  const { hostname } = new URL(env.DATABASE_URL)
  if (!loopbackHosts.has(hostname))
    throw new DevError(`DATABASE_URL points at ${hostname}. pnpm dev migrates and rewrites its database, so it only uses one on this machine.`)
}

/** How to create the login this command expects, where a default install lacks it. */
function loginHelp(platform) {
  if (platform === 'darwin') return 'A Homebrew install has no "postgres" user. Create it with: createuser -s postgres'
  if (platform === 'win32') return 'Use the password you gave the PostgreSQL installer.'
  return `Give the "postgres" user that password with: sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'postgres'"`
}

/** What to tell someone whose Postgres won't answer. Never holds the password. */
export function postgresHelp(error, url, platform = process.platform) {
  const u = new URL(url)
  const at = `${u.hostname}:${u.port || 5432}`
  if (error.code === '28P01' || error.code === '28000')
    return `Postgres at ${at} refused user "${decodeURIComponent(u.username)}" and that password. ${loginHelp(platform)} Or set DATABASE_URL in .env.local to a login that works, for example postgres://YOUR_USER:YOUR_PASSWORD@127.0.0.1:5432/${u.pathname.slice(1)}`
  const start = platform === 'win32'
    ? 'On Windows, open Services and start "postgresql-x64-<version>", or install PostgreSQL from https://www.postgresql.org/download/windows/ (use the password postgres, or put your own in DATABASE_URL in .env.local).'
    : platform === 'darwin'
      ? 'On macOS: brew services start postgresql@18 (or your version).'
      : 'On Linux: sudo systemctl start postgresql.'
  return `Can't reach Postgres at ${at} (${error.code ?? error.message}). ${start} Then run this again. To use another server on this machine, set DATABASE_URL in .env.local.`
}

// ------------------------------------------------------------- running things

// Node refuses to spawn a .cmd without a shell, and npm and pnpm are .cmd files
// on Windows. Every argument given to these is a plain word or a relative path.
function runTool(command, args, options) {
  // One string on Windows: Node warns about separate arguments with a shell.
  const result = isWindows
    ? spawnSync([command, ...args].join(' '), { stdio: 'inherit', shell: true, ...options })
    : spawnSync(command, args, { stdio: 'inherit', ...options })
  if (result.error) throw new DevError(`Could not run ${command}: ${result.error.message}`)
  if (result.status !== 0) throw new DevError(`${command} ${args.join(' ')} failed (exit ${result.status})`)
}

// node directly, with no shell, so an absolute path may hold spaces.
export function serverCommand(env, ...args) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], { cwd: join(root, 'apps/server'), env, stdio: 'inherit' })
  if (result.error) throw new DevError(`Could not run the server's CLI: ${result.error.message}`)
  if (result.status !== 0) throw new DevError(`Featherbase ${args[0]} failed (exit ${result.status}); see above`)
}

function step(text) {
  console.log(`\n==> ${text}`)
}

export function loadEnvLocal() {
  const file = join(root, '.env.local')
  if (!existsSync(file)) return
  // process.loadEnvFile leaves a variable already set alone, so a real one wins.
  // A blank line in the file (`SERVICE_ACCOUNT=`) must not count as a value either way.
  const before = new Set(Object.keys(process.env))
  process.loadEnvFile(file)
  for (const key of Object.keys(process.env)) if (!before.has(key) && process.env[key] === '') delete process.env[key]
}

/** npm's own environment, as tools/prepare-apps.mjs explains. */
function npmEnvironment(env) {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !/^npm_config_/i.test(key)))
}

/** What a build never reads, though it sits in the app's folder. */
const NOT_BUILT_FROM = new Set(['node_modules', 'dist', '.git', '.DS_Store'])
const notBuiltFrom = (name) => NOT_BUILT_FROM.has(name) || name.endsWith('.tsbuildinfo')

function hashFolder(hash, folder, under = '') {
  for (const entry of readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (notBuiltFrom(entry.name)) continue
    const path = join(folder, entry.name)
    const name = posix.join(under, entry.name)
    if (entry.isDirectory()) hashFolder(hash, path, name)
    else if (entry.isFile()) hash.update(`${name}\0`).update(readFileSync(path)).update('\0')
  }
}

/** The folders and files a package.json names by `file:`, as they resolve from its folder. */
function fileDependencies(folder) {
  let pkg
  try { pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) } catch { return [] }
  return Object.values({ ...pkg.dependencies, ...pkg.devDependencies })
    .filter((spec) => typeof spec === 'string' && spec.startsWith('file:'))
    .map((spec) => resolve(folder, spec.slice('file:'.length)))
    .filter((path) => existsSync(path))
}

/**
 * What a build of `app` is made from (#1620): its own files (never
 * node_modules, dist or .git), its lockfile among them; each folder or
 * tarball its package.json names by `file:`, and theirs in turn; and, for a
 * package of a client's repository, that repository's lockfile (#1625).
 * Equal fingerprints build the same app, so the second build is skipped.
 */
export function buildFingerprint(app) {
  const hash = createHash('sha256')
  const seen = new Set()
  const add = (path) => {
    if (seen.has(path)) return
    seen.add(path)
    hash.update(`${path === app.root ? '.' : path}\0`)
    if (statSync(path).isDirectory()) {
      hashFolder(hash, path)
      for (const dependency of fileDependencies(path)) add(dependency)
    } else hash.update(readFileSync(path))
  }
  add(app.root)
  if (app.repo) {
    // What the repository's packages share: every file at its root, and each
    // workspace this one depends on by name, and theirs in turn.
    for (const entry of readdirSync(app.repo, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)))
      if (entry.isFile() && !notBuiltFrom(entry.name)) add(join(app.repo, entry.name))
    const workspaces = workspacePackages(app.repo)
    const follow = (folder) => {
      let pkg = {}
      try { pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) } catch {}
      for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).sort()) {
        const found = workspaces.get(name)
        if (found && !seen.has(found)) {
          add(found)
          follow(found)
        }
      }
    }
    seen.add(app.root)
    follow(app.root)
  }
  return hash.digest('hex')
}

/** Where a build records what it was made from: inside dist, so a removed dist is rebuilt. */
const buildMarker = (app) => join(app.root, 'dist', '.featherbase-build')

const ONE_INSTALL = 'docs/GETTING-STARTED.md, "One install per repository"'

const workspacesOf = (pkg) => (Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces?.packages ?? []).filter((p) => typeof p === 'string')

/** The repository's workspace packages by their package name: the folders at its root its workspaces name. */
function workspacePackages(repo) {
  let pkg
  try { pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) } catch { return new Map() }
  const patterns = workspacesOf(pkg)
  const found = new Map()
  for (const entry of readdirSync(repo, { withFileTypes: true })) {
    if (!entry.isDirectory() || !patterns.some((pattern) => workspaceMatches(pattern, entry.name))) continue
    try { found.set(JSON.parse(readFileSync(join(repo, entry.name, 'package.json'), 'utf8')).name, join(repo, entry.name)) } catch {}
  }
  return found
}

/**
 * The client repository a package folder belongs to, for a command given only
 * the folder (tools/deliver-app.mjs): client-apps/<client>/ in the platform,
 * else the folder above it when that lists it as a workspace. None for a
 * package of the platform's own.
 */
export function repositoryOf(folder) {
  const parent = dirname(resolve(folder))
  if (basename(dirname(parent)) === 'client-apps') return parent
  try {
    if (workspacesOf(JSON.parse(readFileSync(join(parent, 'package.json'), 'utf8'))).some((pattern) => workspaceMatches(pattern, basename(folder)))) return parent
  } catch {}
  return undefined
}

/**
 * Each packed package the lockfile names by a tarball must be the file it
 * was written for. npm install keeps the old checksum when a tarball is
 * packed again with the same version, and npm ci then installs the old one or
 * fails; npm update records the new one.
 */
/** One file out of a .tgz, or undefined: the tar format's 512-byte headers, as npm writes them. */
function fileInTarball(tarball, wanted) {
  const tar = gunzipSync(readFileSync(tarball))
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512)
    const name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
    if (!name) return undefined
    const size = parseInt(header.subarray(124, 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8)
    if (name === wanted) return tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
  }
  return undefined
}

/**
 * The UI kit's one code file in a client repository, its formatters (#1675), is the platform's own: a
 * pack made from other source files would show a number differently in a server bundle than on a page.
 * Each file the pack records is compared with this platform's; any difference is refused.
 */
function assertPackedKitCurrent(repo) {
  const tarball = join(repo, '.featherbase', 'featherbase-ui-kit.tgz')
  if (!existsSync(tarball)) return
  let sources
  try { sources = JSON.parse(fileInTarball(tarball, 'package/package.json')?.toString('utf8') ?? '{}').featherbasePlatform?.sources } catch {}
  const differs = !sources || Object.entries(sources).some(([file, digest]) => {
    // Line endings aside, as the pack hashed them (pack-app-packages.mjs, textDigest).
    try { return createHash('sha256').update(readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n')).digest('hex') !== digest } catch { return true }
  })
  if (differs) {
    // The pack is checked against the platform that runs: one packed at another commit records other checksums.
    // No path of this machine's: in an image build it would be the container's.
    const name = basename(repo)
    throw new DevError(`${relative(repo, tarball)} was packed from another platform version: its number and date formats differ from this platform's. In a platform checkout at the commit ${name} pins, run pnpm apps:pack <${name}>/.featherbase, then npm update @featherbase/sdk @featherbase/ui-kit @featherbase/app-test-kit in ${name}, and commit both (docs/GETTING-STARTED.md, "One install per repository")`)
  }
}

function assertPackedMatchLock(repo) {
  let lock
  try { lock = JSON.parse(readFileSync(join(repo, 'package-lock.json'), 'utf8')) } catch { return }
  const stale = []
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    if (typeof entry?.resolved !== 'string' || !entry.resolved.startsWith('file:') || !entry.resolved.endsWith('.tgz') || !entry.integrity) continue
    const file = join(repo, entry.resolved.slice('file:'.length))
    if (!existsSync(file)) continue
    if (`sha512-${createHash('sha512').update(readFileSync(file)).digest('base64')}` !== entry.integrity)
      stale.push({ name: key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length), file: relative(repo, file).split(sep).join('/') })
  }
  if (stale.length)
    throw new DevError(`${stale.map((s) => s.file).join(', ')} ${stale.length > 1 ? 'are not the files' : 'is not the file'} its package-lock.json was written for: run npm update ${[...new Set(stale.map((s) => s.name))].join(' ')} at ${repo}, then commit its package-lock.json (${ONE_INSTALL})`)
}

/** A pattern of package.json's workspaces, as npm reads it: `*` within a folder name, `**` across folders. */
function workspaceMatches(pattern, folder) {
  const clean = pattern.replace(/^\.\//, '').replace(/\/+$/, '')
  const re = clean.split(/(\*\*|\*)/).map((part) => (part === '**' ? '.*' : part === '*' ? '[^/]*' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')
  return new RegExp(`^${re}$`).test(folder)
}

/**
 * A client's repository is one install (#1625, ADR 0030 §3): a root
 * package.json whose workspaces are its packages, and one lockfile beside it.
 * Anything else is refused, saying what to change: the layout before, a
 * lockfile in each package, is not read.
 */
export function assertOneInstall(app) {
  const { repo } = app
  const folder = relative(repo, app.root).split(sep).join('/')
  const refuse = (why) => new DevError(`${why} (${ONE_INSTALL})`)
  let pkg
  try { pkg = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')) } catch (error) {
    if (error.code !== 'ENOENT') throw refuse(`${join(repo, 'package.json')} could not be read: ${error.message}`)
    const packages = readdirSync(repo, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(repo, entry.name, 'featherbase.json'))).map((entry) => entry.name).sort()
    throw refuse(`${repo} has no package.json at its root. Its packages are installed together: add one with { "private": true, "workspaces": ${JSON.stringify(packages).replaceAll(',', ', ')} }, then run npm install there`)
  }
  if (!workspacesOf(pkg).some((pattern) => workspaceMatches(pattern, folder)))
    throw refuse(`${join(repo, 'package.json')} does not list ${folder} in its workspaces: add "${folder}", then run npm install there`)
  if (existsSync(join(app.root, 'package-lock.json')))
    throw refuse(`${app.root} has a package-lock.json of its own. A client repository has one, at its root: remove ${folder}/package-lock.json, then run npm install at the root`)
  if (!existsSync(join(repo, 'package-lock.json')))
    throw refuse(`${repo} has no package-lock.json at its root: run npm install there and commit it`)
  assertPackedMatchLock(repo)
  assertPackedKitCurrent(repo)
  // The skills it inherited with the packed packages are the platform's to change (#1648).
  try { assertSharedSkillsUnedited(repo) } catch (error) {
    if (error instanceof SharedSkillsError) throw new DevError(error.message)
    throw error
  }
}

/**
 * Install what changed and build the app, unless it was last built from
 * exactly what it would be built from now. A package of a client's repository
 * is installed with the repository, at its root, once for all its packages;
 * one of the platform's, from its own lockfile. Either is built where it is.
 * The marker is removed before a build and written after it, so a build that
 * failed is never trusted.
 */
export function buildApp(app, env, { run = runTool, say = console.log } = {}) {
  const npmEnv = npmEnvironment(env)
  if (app.repo) assertOneInstall(app)
  const installAt = app.repo ?? app.root
  const lock = join(installAt, 'package-lock.json')
  const installed = join(installAt, 'node_modules', '.package-lock.json')
  // .bin too: an install killed partway leaves the marker and an empty folder.
  if (existsSync(lock) && (!existsSync(installed) || !existsSync(join(installAt, 'node_modules', '.bin')) || statSync(installed).mtimeMs < statSync(lock).mtimeMs))
    run('npm', ['ci', '--ignore-scripts'], { cwd: installAt, env: npmEnv })
  const marker = buildMarker(app)
  const wanted = buildFingerprint(app)
  if (existsSync(marker) && readFileSync(marker, 'utf8') === wanted) {
    say(`${app.name}: unchanged since its last build, not built again`)
    return { built: false }
  }
  rmSync(marker, { force: true })
  run('npm', ['run', 'build'], { cwd: app.root, env: npmEnv })
  mkdirSync(dirname(marker), { recursive: true })
  writeFileSync(marker, wanted)
  return { built: true }
}

/** --watch: the site's package it names, by its name or as its site file lists it. */
export function watchedApp(instance, name) {
  const app = instance.apps.find((each) => each.name === name || each.path === name)
  if (!app) throw new DevError(`--watch ${name}: ${instance.name} has no such app. Name one of: ${instance.apps.map((each) => each.name).join(', ') || '(none)'}`)
  return app
}

const digestOf = (file) => (file && existsSync(file) && statSync(file).isFile() ? createHash('sha256').update(readFileSync(file)).digest('hex') : '')

/**
 * Rebuild `app` each time a file of its folder is saved (#1620): saves that
 * come together make one build, and a save during a build makes one more
 * after it. The server reads an app's page and assets from its dist on every
 * request, with no cache, so a refresh shows the new build; the page's version
 * is the app's, which a build does not change, so no page is refused as
 * stale. Its server module is loaded once, so a change there needs a restart,
 * and is said. A build that fails leaves the last one served.
 */
export function watchApp(app, env, { build = buildApp, say = console.log, warn = console.error, settle = 300 } = {}) {
  const folder = app.root
  // An app with no server module has none to change.
  const server = (() => {
    try {
      const declared = JSON.parse(readFileSync(join(folder, 'featherbase.json'), 'utf8')).server
      return typeof declared === 'string' && declared ? join(app.root, declared) : ''
    } catch { return '' }
  })()
  let timer
  // Nothing here may throw: it runs on a timer, and an error there would stop
  // this process and leave the servers it started running.
  const rebuild = () => {
    timer = undefined
    try {
      const before = digestOf(server)
      if (!build(app, env, { say: () => {} }).built) return
      say(`==> ${app.name} rebuilt: refresh the page to see it.`)
      if (digestOf(server) !== before) say(`    Its server code changed too: stop and start again to load it.`)
    } catch (error) {
      warn(`!! ${app.name} did not build: ${error.message}. The page shows its last build; save again to retry.`)
    }
  }
  const changed = (under) => (_event, file) => {
    if (file && posix.join(under, String(file).split(sep).join('/')).split('/').some(notBuiltFrom)) return
    clearTimeout(timer)
    timer = setTimeout(rebuild, settle)
  }
  // The folder itself, then each folder in it a build reads, so node_modules
  // is never watched (on Linux each watched folder costs an inotify watch).
  // A watch that cannot start, or fails later, is said: start keeps serving.
  const watchers = []
  try {
    watchers.push(watch(folder, changed('')))
    for (const entry of readdirSync(folder, { withFileTypes: true }))
      if (entry.isDirectory() && !notBuiltFrom(entry.name)) watchers.push(watch(join(folder, entry.name), { recursive: true }, changed(entry.name)))
  } catch (error) {
    for (const watcher of watchers) watcher.close()
    warn(`!! Cannot watch ${folder}: ${error.message}. ${app.name} is served as built; start again to rebuild it.`)
    return () => {}
  }
  for (const watcher of watchers) watcher.on('error', (error) => warn(`!! Watching ${folder} failed: ${error.message}. Start again to rebuild ${app.name}.`))
  say(`Watching ${folder}: each save rebuilds ${app.name}.`)
  return () => {
    clearTimeout(timer)
    for (const watcher of watchers) watcher.close()
  }
}

/** A named instance's local database: featherbase_<repository>_<instance>. */
export const localDatabaseName = (instance) => `featherbase_${instance.client}_${instance.instance}`

/** The name a named instance's local database had before (#1616): fb_<repository>_<instance>. */
export const formerLocalDatabaseName = (instance) => `fb_${instance.client}_${instance.instance}`

/**
 * Make sure the database exists. A named instance on its default name whose
 * database still has the former name gets that one, renamed, with the
 * uploads folder that goes with it: a rename keeps the data and can be undone
 * (rename it back), where a new empty database would leave the old one
 * unused. A database in use cannot be renamed: then start stops, saying how.
 */
export async function ensureDatabase(env, instance, { say = console.log } = {}) {
  const { default: postgres } = createRequire(join(root, 'apps/server/package.json'))('postgres')
  const target = new URL(env.DATABASE_URL)
  const name = decodeURIComponent(target.pathname.slice(1))
  const former = instance?.client && name === localDatabaseName(instance) ? formerLocalDatabaseName(instance) : undefined
  const admin = new URL(target)
  admin.pathname = '/postgres'
  const sql = postgres(admin.toString(), { max: 1, connect_timeout: 5, onnotice: () => {} })
  try {
    const exists = async (database) => (await sql`select 1 from pg_database where datname = ${database}`).length > 0
    if (await exists(name)) say(`database ${name} exists`)
    else if (former && await exists(former)) {
      try { await sql`alter database ${sql(former)} rename to ${sql(name)}` } catch (error) {
        if (error?.code !== '55006') throw error
        throw new DevError(`Database ${former} is this instance's, under the name it had before; it is now ${name}. It is in use, so it was not renamed. Stop what uses it (another featherbase start?) and run this again, or rename it yourself: psql "${admin.toString().replace(/:[^:@/]*@/, '@')}" -c 'ALTER DATABASE "${former}" RENAME TO "${name}"'`)
      }
      say(`renamed database ${former} to ${name}, the name a named instance's database now has (rename it back to undo)`)
    } else {
      await sql`create database ${sql(name)}`
      say(`created database ${name}`)
    }
    if (former && !process.env.FILE_STORAGE_DIR && !await exists(former)) moveFormerUploads(env, former, say)
  } catch (error) {
    if (error instanceof DevError) throw error
    throw new DevError(postgresHelp(error, env.DATABASE_URL))
  } finally {
    await sql.end({ timeout: 1 }).catch(() => {})
  }
}

/** Uploads are kept by database name: those of the former name go with its database. */
function moveFormerUploads(env, former, say) {
  const formerUrl = new URL(env.DATABASE_URL)
  formerUrl.pathname = `/${former}`
  const from = localStorageDirectory({ DATABASE_URL: formerUrl.toString() })
  const to = env.FILE_STORAGE_DIR
  if (!existsSync(from) || existsSync(to)) return
  mkdirSync(dirname(to), { recursive: true })
  renameSync(from, to)
  say(`moved uploads of ${former} to ${to}`)
}

function assertPortFree(port, variable) {
  return new Promise((done, fail) => {
    const probe = createServer()
    probe.once('error', () => fail(new DevError(`Port ${port} is in use. Stop whatever holds it, or set ${variable} to another port.`)))
    probe.listen(port, () => probe.close(() => done()))
  })
}

function startChild(label, script, args, cwd, env) {
  // Its own process group on macOS and Linux, so stopping it stops what it
  // started (tsx watch runs the server as a child).
  const child = spawn(process.execPath, [script, ...args], { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], detached: !isWindows })
  child.label = label
  return child
}

const hasExited = (child) => child.exitCode !== null || child.signalCode !== null

/** Stop one child and all it started; resolves once it has gone. On macOS and
 *  Linux the child is asked first and given time: signalling its whole group at
 *  once kills helpers it is still talking to (vite's esbuild, mid-transform),
 *  and it prints "The service is no longer running". */
async function stopChild(child) {
  if (hasExited(child) || !child.pid) return
  const gone = new Promise((done) => child.once('exit', done))
  const signal = (pid) => {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      /* already gone */
    }
  }
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
    await gone
    return
  }
  signal(child.pid)
  await Promise.race([gone, new Promise((done) => setTimeout(done, 3000).unref())])
  // Whatever it left behind, and the child itself if it didn't listen.
  signal(-child.pid)
  await Promise.race([gone, new Promise((done) => setTimeout(done, 2000).unref())])
}

/** The instance's own script, against the running server. Its output is shown
 *  last, where the developer is looking: it says who to sign in as. */
function runMadeUpData(instance, env) {
  // Not spawnSync: blocking here leaves this process's idle connections unread,
  // and the next fetch can then reuse one the server has already closed.
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, ['--import', 'tsx', instance.madeUpData], {
      cwd: join(root, 'apps/server'),
      env: { ...env, FEATHERBASE_API_URL: `http://127.0.0.1:${env.API_PORT}` },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', (chunk) => (output += chunk))
    child.once('error', (error) => fail(new DevError(`Could not run the made-up data script: ${error.message}`)))
    child.once('close', (code) => (code === 0 ? done(output) : fail(new DevError(`The made-up data script failed (exit ${code}); see above`))))
  })
}

/** Administrator's view of the checks, or nothing if it can't be had: this only
 *  adds to the closing lines, so it never fails a run that otherwise worked. */
async function healthChecks(env) {
  try {
    const api = `http://127.0.0.1:${env.API_PORT}`
    const login = await fetch(`${api}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usr: 'Administrator', pwd: 'admin' }) })
    if (!login.ok) return []
    const { token } = await login.json()
    const health = await fetch(`${api}/api/instance-health`, { headers: { authorization: `Bearer ${token}` } })
    return health.ok ? (await health.json()).checks : []
  } catch {
    return []
  }
}

async function waitForAnswer(url, what, seconds = 90) {
  const deadline = Date.now() + seconds * 1000
  while (Date.now() < deadline) {
    try {
      if ((await fetch(url)).ok) return
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new DevError(`${what} did not answer at ${url} within ${seconds}s; see its output above`)
}

/** Where the server sends an address the user cannot open (packages/shared/src/unavailable-address.ts). */
const UNAVAILABLE_PATH = '/featherbase/unavailable'

/** --check: apps are active; pages obey the signed-in user's catalog access. */
export async function verify(instance, env) {
  const api = `http://127.0.0.1:${env.API_PORT}`
  const web = `http://localhost:${env.WEB_PORT}`
  const login = await fetch(`${api}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ usr: 'Administrator', pwd: 'admin' }) })
  if (!login.ok) throw new DevError(`Signing in as Administrator failed (HTTP ${login.status})`)
  const { token } = await login.json()
  const listing = await fetch(`${api}/api/apps`, { headers: { authorization: `Bearer ${token}` } })
  if (!listing.ok) throw new DevError(`Listing apps failed (HTTP ${listing.status})`)
  const { installed } = await listing.json()
  const catalogResponse = await fetch(`${api}/api/app_catalog`, { headers: { authorization: `Bearer ${token}` } })
  if (!catalogResponse.ok) throw new DevError(`Reading app access failed (HTTP ${catalogResponse.status})`)
  const catalog = await catalogResponse.json()
  for (const app of instance.apps) {
    const installation = installed.find((row) => row.name === app.name)
    if (!installation) throw new DevError(`${app.name} is not installed`)
    if (!installation.active) throw new DevError(`${app.name} is installed but not active`)
    // Installation does not admit Administrator to an app's member-only pages.
    const admitted = catalog.some((entry) => entry.name === app.name)
    // Not followed: a user without access is sent to the shared "not available" page (#1328), which serves;
    // an app that takes access requests answers 403 with its own page (#955).
    const page = await fetch(`${web}/${app.name}/`, { headers: { authorization: `Bearer ${token}` }, redirect: 'manual' })
    const toUnavailable = page.status >= 300 && page.status < 400 && (page.headers.get('location') ?? '').startsWith(UNAVAILABLE_PATH)
    if (admitted ? !page.ok : !(page.status === 404 || page.status === 403 || toUnavailable))
      throw new DevError(`${web}/${app.name}/ answered HTTP ${page.status}; expected ${admitted ? 'a serving page' : 'the not available page for a user without app access'}`)
    console.log(admitted
      ? `check: ${app.name} is installed and its page serves`
      : `check: ${app.name} is installed and active; Administrator needs app access to open its page`)
  }
}

export function instanceEnvironment(instance = resolveInstance()) {
  loadEnvLocal()
  // Postgres cuts a longer name short without a word: two instances could share one database.
  if (instance.client && !process.env.DATABASE_URL && Buffer.byteLength(localDatabaseName(instance)) > 63)
    throw new DevError(`${instance.name}: its database name ${localDatabaseName(instance)} is longer than Postgres's 63. Shorten the instance's folder name, or set DATABASE_URL.`)
  const env = {
    ...process.env,
    DATABASE_URL: process.env.DATABASE_URL || `postgres://postgres:postgres@127.0.0.1:5432/${instance.client ? localDatabaseName(instance) : 'featherbase'}`,
    API_PORT: process.env.API_PORT || '8000',
    WEB_PORT: process.env.WEB_PORT || '5173',
    ...(instance.client ? {
      FEATHERBASE_INSTANCE: instance.name,
      FEATHERBASE_APP_PATHS: JSON.stringify(instance.apps.map((app) => app.root)),
    } : {}),
  }
  // postgres falls back to PGPORT when a supplied URL omits the port. Make
  // that selection explicit so upload identity and printed targets agree.
  const target = new URL(env.DATABASE_URL)
  // The driver lets these query keys override the authority/path (database
  // is also a startup parameter). Refuse before ANY command assigns uploads,
  // not just reset: another target must never write into a resettable folder.
  if (['host', 'port', 'database'].some((key) => target.searchParams.has(key)))
    throw new DevError('Refusing local command: DATABASE_URL routing query options are ambiguous. Put the host, port and database in the URL authority/path instead.')
  if (!target.port) target.port = env.PGPORT || '5432'
  env.DATABASE_URL = target.toString()
  env.PORT = env.API_PORT
  env.FILE_STORAGE_DIR = process.env.FILE_STORAGE_DIR || localStorageDirectory(env)
  return env
}

/** Database overrides select uploads too; passwords never become path names.
 * Loopback aliases name the same local server. The legacy shared root stays. */
export function localStorageDirectory(env) {
  const target = new URL(env.DATABASE_URL)
  const host = loopbackHosts.has(target.hostname) ? 'local' : target.hostname
  const identity = JSON.stringify([host, target.port || '5432', decodeURIComponent(target.pathname.slice(1))])
  return join(root, 'apps/server/storage/instances', createHash('sha256').update(identity).digest('hex'))
}

/** Count without following links; neither a directory alias nor a nested
 * symlink establishes exclusive ownership of files outside this target. */
function resetFileCount(folder) {
  let parent = folder
  while (true) {
    if (existsSync(parent) && lstatSync(parent).isSymbolicLink()) throw new DevError(`Refusing reset: storage path is a symbolic link: ${parent}`)
    const next = dirname(parent)
    if (next === parent) break
    parent = next
  }
  if (!existsSync(folder)) return 0
  if (!lstatSync(folder).isDirectory()) throw new DevError(`Refusing reset: storage is not a directory: ${folder}`)
  return readdirSync(folder, { withFileTypes: true }).reduce((count, entry) => {
    if (entry.isSymbolicLink()) throw new DevError(`Refusing reset: storage contains a symbolic link: ${join(folder, entry.name)}`)
    return count + (entry.isDirectory() ? resetFileCount(join(folder, entry.name)) : 1)
  }, 0)
}

export async function resetInstance(instance, env, yes) {
  assertLocal(env)
  const target = new URL(env.DATABASE_URL)
  // postgres accepts routing options in URL query parameters; checking only
  // URL.hostname would not prove which server or database receives the DROP.
  if (target.search) throw new DevError('Refusing reset: DATABASE_URL query options can override the selected target. Use a plain local URL.')
  if (!['postgres:', 'postgresql:'].includes(target.protocol)) throw new DevError('Refusing reset: use a PostgreSQL DATABASE_URL.')
  const name = decodeURIComponent(target.pathname.slice(1))
  if (!name || ['postgres', 'template0', 'template1'].includes(name)) throw new DevError('Refusing reset: select a Featherbase development database, not a maintenance database.')
  const storage = localStorageDirectory(env)
  if (resolve(env.FILE_STORAGE_DIR) !== storage) throw new DevError(`Refusing reset: custom storage ownership is unknown. Expected isolated storage: ${storage}. Legacy/shared uploads are never deleted.`)
  const files = resetFileCount(storage)
  console.log(`Reset ${instance.name}: database ${name} on ${target.hostname}:${target.port || 5432}`)
  console.log(`Storage: ${storage} (${files} file${files === 1 ? '' : 's'})`)
  if (!yes) throw new DevError('Dry-run only; nothing changed. Repeat with --yes to delete this database and its isolated uploads.')

  const { default: postgres } = createRequire(join(root, 'apps/server/package.json'))('postgres')
  const adminUrl = new URL(target)
  adminUrl.pathname = '/postgres'
  const options = { max: 1, connect_timeout: 5, onnotice: () => {}, connection: { statement_timeout: 5000 } }
  const admin = postgres(adminUrl.toString(), options)
  const inspect = postgres(target.toString(), options)
  try {
    const [present] = await inspect`select to_regclass('featherbase.internal_metadata') is not null as present`
    const [stamp] = present.present ? await inspect`select value from featherbase.internal_metadata where key = 'environment'` : []
    if (stamp?.value !== 'development') throw new DevError(`Refusing reset: database ${name} must be recorded as development (found ${stamp?.value ?? 'no environment stamp'}).`)
    await inspect.end({ timeout: 1 })
    const connections = await admin`select pid, application_name from pg_stat_activity where datname = ${name}`
    if (connections.length) throw new DevError(`Refusing reset: stop the connected Featherbase server or other database process first: ${connections.map((c) => `PostgreSQL PID ${c.pid} (${c.application_name || 'unnamed client'})`).join(', ')}. Nothing was killed.`)
    // No FORCE: a new connection after inspection must prevent the drop too.
    await admin`drop database ${admin(name)}`
    rmSync(storage, { recursive: true, force: true })
  } catch (error) {
    if (error instanceof DevError) throw error
    throw new DevError(`Reset stopped for database ${name}: ${error.code ?? 'storage error'}. ${error.code === '55006' ? 'Stop connected processes and retry; uploads were not removed.' : 'Check the selected database and storage permissions; no setup was run.'}`)
  } finally {
    await inspect.end({ timeout: 1 }).catch(() => {})
    await admin.end({ timeout: 1 }).catch(() => {})
  }
  console.log('Selected database and isolated uploads removed. Legacy/shared uploads were left untouched.')
  console.log('Next: featherbase setup')
}

export async function prepareInstance(instance, env, environment = 'local') {
  assertLocal(env)
  const target = new URL(env.DATABASE_URL)
  step(`Preparing ${instance.name}: database ${decodeURIComponent(target.pathname.slice(1))} on ${target.hostname}:${target.port || 5432}`)
  console.log(`Uploads: ${env.FILE_STORAGE_DIR}. Legacy shared uploads are not moved or deleted; see README before reusing an existing database.`)
  if (instance.clientFolder) console.log(`Packages from ${instance.clientFolder}, installed at its root and built where they are`)
  for (const app of instance.apps) buildApp(app, env)
  await ensureDatabase(env, instance)
  serverCommand(env, 'migrate')
  for (const app of instance.apps) serverCommand(env, 'install-app', app.name)
  if (instance.settingsFile) serverCommand(env, 'settings:apply', '--file', instance.settingsFile, '--environment', environment)
  console.log('Platform schema is up to date. Existing data and installed apps are preserved.')
  console.log('Next: featherbase start (or pnpm featherbase start from the checkout)')
}

/**
 * tsx watch restarts the API on a change to any file it loaded, an app's
 * built server module among them. An app's build is not a reason to restart:
 * the API loads that module once, and a restart while a page is open would
 * drop what it was doing. So the apps' folders are not watched (#1620).
 */
export function apiWatchArguments(instance) {
  return ['watch', ...instance.apps.flatMap((app) => ['--exclude', `${app.root.split(sep).join('/')}/**`]), 'src/index.ts']
}

export async function main(argv) {
  const command = parseCommand(argv)
  if (command.choose && command.instance) throw new DevError(`--choose picks among a folder's instances; you named ${command.instance}`)
  command.instance ??= await chooseInstance({ clientFolder: command.clientFolder, choose: command.choose })
  const instance = resolveInstance(command.instance, root, { clientFolder: command.clientFolder })
  assertMadeUpDataAllowed(command, instance)
  const watched = command.watch && watchedApp(instance, command.watch)
  // Never add the development sign-in provider to health or hosted operations.
  const env = { ...instanceEnvironment(instance), ALLOW_MOCK_OAUTH: '1' }
  if (command.madeUpData) Object.assign(env, madeUpSecrets(instance.apps))
  assertLocal(env)
  await assertPortFree(env.API_PORT, 'API_PORT')
  await assertPortFree(env.WEB_PORT, 'WEB_PORT')

  if (instance.client) {
    step('Installing checkout dependencies for the named instance')
    runTool('pnpm', ['install'], { cwd: root, env })
  }
  await prepareInstance(instance, env, command.environment)

  step('Starting the API and the web app')
  runTool('pnpm', ['--filter', 'web', 'build:modules'], { cwd: root, env }) // ADR 0030 §4: the modules packages' pages import (the dev-tooling stream wires --watch)
  const server = join(root, 'apps/server')
  const web = join(root, 'apps/web')
  const children = [
    startChild('API', join(server, 'node_modules/tsx/dist/cli.mjs'), apiWatchArguments(instance), server, env),
    startChild('web', join(web, 'node_modules/vite/bin/vite.js'), [], web, env),
  ]
  let stopping = false
  let stopWatching = () => {}
  const stop = (code) => {
    if (stopping) return
    stopping = true
    stopWatching()
    // The web app first: it is what asks the API, and the page --check just
    // fetched can leave it transforming. Nothing is left running when this exits.
    const [api, webApp] = children
    stopChild(webApp).then(() => stopChild(api)).then(() => process.exit(code))
  }
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', ...(isWindows ? ['SIGBREAK'] : [])]) process.on(signal, () => stop(0))
  for (const child of children)
    child.once('exit', (code) => {
      if (stopping) return
      console.error(`!! the ${child.label} stopped (exit ${code}); stopping everything`)
      stop(1)
    })

  let madeUpOutput
  try {
    await waitForAnswer(`http://127.0.0.1:${env.API_PORT}/api/ping`, 'The API')
    await waitForAnswer(`http://localhost:${env.WEB_PORT}/`, 'The web app')
    if (command.madeUpData) {
      step('Filling it with made-up data')
      madeUpOutput = await runMadeUpData(instance, env)
    }
    if (command.check) {
      await verify(instance, env)
      console.log(`\n==> ${instance.name} check passed`)
      stop(0)
      return
    }
  } catch (error) {
    console.error(`!! ${error.message}${error.cause ? ` (${error.cause.code ?? error.cause.message})` : ''}`)
    stop(1)
    return
  }
  // Every start checks what --check checks; a failure is said, and the servers
  // stay up to look into it. --check alone stops after.
  let checkFailure
  if (instance.apps.length) {
    step(`Checking ${instance.name}`)
    checkFailure = await verify(instance, env).then(() => undefined, (error) => error.message)
  }
  const checks = await healthChecks(env)
  const first = instance.apps[0]?.name
  console.log(checkFailure ? `\n!! ${instance.name} is running, but its check FAILED: ${checkFailure}` : `\n==> ${instance.name} is running${instance.apps.length ? ' and its check passed' : ''}. Ctrl-C stops it.`)
  if (checkFailure) console.log('    Ctrl-C stops it.')
  console.log(`    Sign in:  http://localhost:${env.WEB_PORT}/featherbase/login  as Administrator / admin (development only)`)
  for (const app of instance.apps) console.log(`    ${app.name === first ? 'Open:    ' : 'Also:    '} http://localhost:${env.WEB_PORT}/${app.name}/`)
  if (checks.length) console.log(`\n${localStatus({ instance, checks, madeUpOutput }).map((line) => (line ? `    ${line}` : '')).join('\n')}`)
  else if (madeUpOutput) console.log(`\n${madeUpOutput.trim()}`)
  if (watched && !stopping) {
    console.log('')
    stopWatching = watchApp(watched, env)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`\n!! ${error instanceof DevError ? error.message : error.stack ?? error}`)
    process.exit(1)
  })
}
