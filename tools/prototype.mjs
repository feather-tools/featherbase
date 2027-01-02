#!/usr/bin/env node
// `pnpm prototype`: a prototype is a page in a real local Featherbase (#2034). This starts that site and says where
// to look: the real shell, the real sidebar, made-up data. It needs what `pnpm dev` needs (Node, pnpm, local Postgres).
//
//   pnpm prototype [<name>] [--site <client>/<site>] [--client-folder <folder>] [--watch <app>] [--check] [--file]
//
// <name> is a prototype of a platform screen: apps/web/src/prototypes/<name>.tsx, shown in the Admin's frame. Without a
// name the site is started for an app's screen, which is prototyped in the app's own code on the issue's branch:
// --watch <app> rebuilds it on each save. The site is made_up_client/tickets-only unless --site names another; a
// client's repository names its own, as for `pnpm dev`.
//
// The site is always a scratch one of this checkout's own: its own database (featherbase_prototype_<checkout>) and its
// own two ports, so it runs beside `pnpm dev`, other worktrees and other sessions, and never touches their data.
// Started again while it runs, it says where it is and starts nothing.
//
// --check looks at the prototype in a headless browser in every state, saves a picture of each under .prototypes/, and
// fails when the page logs an error or the prototype breaks a rule (apps/server/src/prototype-check.ts).
// --file also makes one HTML file of it, for a tablet or for someone without the code: the same page with the
// server's answers recorded into it. Both stop the site again if they started it.
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const DEFAULT_SITE = 'made_up_client/tickets-only'
const PROTOTYPES = 'apps/web/src/prototypes'

export class PrototypeError extends Error {}

export function parseCommand(argv) {
  const out = { name: undefined, site: DEFAULT_SITE, clientFolder: undefined, watch: undefined, check: false, file: false }
  const args = argv.filter((arg) => arg !== '--')
  const value = (i, what) => {
    if (!args[i] || args[i].startsWith('--')) throw new PrototypeError(what)
    return args[i]
  }
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--check') out.check = true
    else if (args[i] === '--file') out.file = true
    else if (args[i] === '--site') out.site = value(++i, '--site takes a site, such as made_up_client/tickets-only')
    else if (args[i] === '--client-folder') out.clientFolder = value(++i, '--client-folder takes the folder of a client\'s own repository')
    else if (args[i] === '--watch') out.watch = value(++i, '--watch takes one of the site\'s apps, such as tickets')
    else if (args[i].startsWith('--')) throw new PrototypeError(`Unknown option ${args[i]}`)
    else if (out.name) throw new PrototypeError(`Name one prototype, not "${out.name}" and "${args[i]}"`)
    else out.name = args[i]
  }
  if ((out.check || out.file) && !out.name) throw new PrototypeError(`${out.file ? '--file' : '--check'} looks at one prototype of a platform screen: name it, as in pnpm prototype starter ${out.file ? '--file' : '--check'}`)
  return out
}

/** The prototypes of platform screens this checkout has. */
export function prototypeNames(base = root) {
  const folder = join(base, PROTOTYPES)
  return existsSync(folder) ? readdirSync(folder).filter((file) => file.endsWith('.tsx')).map((file) => file.slice(0, -'.tsx'.length)).sort() : []
}

/** Where a prototype is shown. */
export const prototypePath = (name) => (name ? `/featherbase/admin/prototype/${encodeURIComponent(name)}` : '/')

/**
 * The scratch site of one checkout: a database and a first port to try, both from the checkout's folder, so two
 * checkouts never share either and one checkout gets the same ones each time. The Postgres login is the one
 * `pnpm dev` would use (`loginUrl`: DATABASE_URL, from the environment or .env.local); only the database differs.
 */
export function scratchSite(checkout, loginUrl = 'postgres://postgres:postgres@127.0.0.1:5432/featherbase', site = DEFAULT_SITE) {
  // Another site of the same checkout has other apps: it gets a database of its own too.
  const mark = createHash('sha256').update(`${resolve(checkout)}${site === DEFAULT_SITE ? '' : `\n${site}`}`).digest('hex')
  const database = new URL(loginUrl)
  database.pathname = `/featherbase_prototype_${mark.slice(0, 8)}`
  database.search = ''
  const firstPort = 5400 + (parseInt(mark.slice(8, 12), 16) % 400) * 2
  return { databaseUrl: database.toString(), firstPort }
}

const portFree = (port) => new Promise((done) => {
  const probe = createServer()
  probe.once('error', () => done(false))
  probe.listen(port, () => probe.close(() => done(true)))
})

/** Two free ports next to each other, from `first` upward: the web app's, then the API's. */
export async function freePorts(first, free = portFree) {
  // 6000 is a port browsers refuse.
  for (let port = first; port < first + 200; port += 2) if (port !== 6000 && await free(port) && await free(port + 1)) return { web: port, api: port + 1 }
  throw new PrototypeError(`No two free ports from ${first} to ${first + 200}. Stop what holds them.`)
}

const stateFile = (base = root) => join(base, '.prototypes', 'site.json')
const alive = (pid) => {
  try { process.kill(pid, 0); return true } catch { return false }
}
/** The prototype site this checkout already runs, if it still answers. */
async function running(base = root) {
  const read = () => {
    try { return JSON.parse(readFileSync(stateFile(base), 'utf8')) } catch { return undefined }
  }
  let state = read()
  // Another run is starting it: wait for that one, up to three minutes.
  for (let waited = 0; state?.starting && alive(state.pid) && waited < 180; waited++) {
    if (waited === 0) console.log('==> This checkout\'s prototype site is being started by another run; waiting for it')
    await new Promise((done) => setTimeout(done, 1000))
    state = read()
  }
  if (!state || state.starting || !alive(state.pid)) return undefined
  try { return (await fetch(`http://localhost:${state.web}/`)).ok ? state : undefined } catch { return undefined }
}

/** What the prototype's own file breaks, and the parts it marks as not in the kit yet. */
function readPrototype(name) {
  const file = join(root, PROTOTYPES, `${name}.tsx`)
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/prototype-check.ts', file], { cwd: join(root, 'apps/server'), encoding: 'utf8' })
  if (result.status !== 0) throw new PrototypeError(`Could not read ${relative(root, file)}: ${result.stderr.trim()}`)
  return JSON.parse(result.stdout.trim().split('\n').pop())[0]
}

function loadEnvLocal() {
  const file = join(root, '.env.local')
  if (!existsSync(file)) return
  const before = new Set(Object.keys(process.env))
  process.loadEnvFile(file)
  for (const key of Object.keys(process.env)) if (!before.has(key) && process.env[key] === '') delete process.env[key]
}

/** Starts the site with `pnpm dev`'s own code and resolves once it says it is running. */
function startSite(command, site, ports, onSpawn) {
  const declaresMadeUp = (() => {
    const [client, name] = command.site.split('/')
    const folder = command.clientFolder ? resolve(command.clientFolder) : join(root, 'client-apps', client)
    try { return Boolean(JSON.parse(readFileSync(join(folder, 'sites', `${name}.json`), 'utf8')).madeUpData) } catch { return false }
  })()
  const args = [join(root, 'tools/dev.mjs'), command.site, ...(declaresMadeUp ? ['--made-up-data'] : []), ...(command.clientFolder ? ['--client-folder', resolve(command.clientFolder)] : []), ...(command.watch ? ['--watch', command.watch] : [])]
  const env = { ...process.env, DATABASE_URL: site.databaseUrl, WEB_PORT: String(ports.web), API_PORT: String(ports.api) }
  // Empty, not absent: the site then keeps its uploads beside its own database, whatever .env.local names for `pnpm dev`.
  env.FILE_STORAGE_DIR = ''
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] })
  onSpawn(child)
  return new Promise((done, fail) => {
    let said = ''
    let quiet
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      process.stdout.write(chunk)
      said += chunk
      // Its closing lines follow "is running": wait until it has been quiet for a moment, so ours come last.
      if (/ is running/.test(said)) {
        clearTimeout(quiet)
        quiet = setTimeout(() => done({ child }), 600)
      }
    })
    child.once('exit', (code) => fail(new PrototypeError(`The site stopped before it was ready (exit ${code}); see above`)))
  })
}

/** Switches every sign-in method but the local password off on the scratch site (apps/server/src/prototype-sign-in.ts). */
function localSignInOnly(databaseUrl) {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'src/prototype-sign-in.ts'], { cwd: join(root, 'apps/server'), env: { ...process.env, DATABASE_URL: databaseUrl }, encoding: 'utf8' })
  if (result.status !== 0) throw new PrototypeError(`Could not switch the outside sign-in methods off: ${(result.stderr || result.stdout).trim()}`)
  const { off } = JSON.parse(result.stdout.trim().split('\n').pop())
  if (off.length) console.log(`\n==> Sign-in is local only here: ${off.join(', ')} switched off, so nothing typed on this site reaches a real service`)
}

/**
 * Stops a site this run started, and ends this run when the site ends by itself. While this run is the one stopping
 * it, the site's end is not the run's: the run goes on to say what it found and to exit with that.
 */
export function siteStopper(child, forget, exit = (code) => process.exit(code)) {
  let stopping = false
  child.once('exit', (code) => {
    forget()
    if (!stopping) exit(code ?? 0)
  })
  return {
    stop: () => new Promise((done) => {
      stopping = true
      forget()
      if (child.exitCode !== null) return done()
      child.once('exit', () => done())
      child.kill('SIGINT')
    }),
  }
}

/** Looks at the prototype in a headless browser; returns the pictures, and throws with the page's errors. */
function look(state, name, folder, ...flags) {
  const result = spawnSync(process.execPath, ['scripts/prototype-look.mjs', `http://localhost:${state.web}`, `http://127.0.0.1:${state.api}`, prototypePath(name), folder, ...flags], { cwd: join(root, 'apps/web'), encoding: 'utf8' })
  let found
  try { found = JSON.parse(result.stdout.trim().split('\n').pop()) } catch { throw new PrototypeError(`Could not look at the prototype: ${result.stderr.trim() || result.stdout.trim()}`) }
  if (found.errors.length) throw new PrototypeError(`The prototype's page logged ${found.errors.length === 1 ? 'an error' : 'errors'}:\n  ${found.errors.join('\n  ')}`)
  return found.shots
}

/** One HTML file: the Admin built as one script and one stylesheet, with the recording in front of it. */
export function oneFile({ title, css, script, recording }) {
  const safe = (text) => text.replace(/<(?=\/script|!--)/gi, '\\x3c')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><style>${css.replaceAll('</style', '<\\/style')}</style></head><body><div id="root"></div><script>window.__PROTOTYPE_RECORDING__ = ${safe(recording)}</script><script type="module">${safe(script)}</script></body></html>\n`
}

function makeFile(state, name, folder) {
  const recording = join(folder, 'recording.json')
  look(state, name, folder, '--record', recording)
  const web = join(root, 'apps/web')
  const built = spawnSync(process.execPath, [join(web, 'node_modules/vite/bin/vite.js'), 'build', '--config', 'prototype-file/vite.config.ts', '--mode', 'prototype', '--logLevel', 'warn'], { cwd: web, stdio: 'inherit' })
  if (built.status !== 0) throw new PrototypeError('The one-file copy did not build; see above')
  const assets = join(web, 'prototype-file/dist/assets')
  const only = (extension) => readFileSync(join(assets, readdirSync(assets).find((file) => file.endsWith(extension))), 'utf8')
  const file = join(folder, `${name}.html`)
  writeFileSync(file, oneFile({ title: `Prototype: ${name}`, css: only('.css'), script: only('.js'), recording: readFileSync(recording, 'utf8') }))
  rmSync(recording)
  return file
}

export async function main(argv) {
  const command = parseCommand(argv)
  const names = prototypeNames()
  if (command.name && !names.includes(command.name))
    throw new PrototypeError(`No prototype "${command.name}" (looked for ${PROTOTYPES}/${command.name}.tsx). ${names.length ? `This checkout has: ${names.join(', ')}.` : ''} To start one, copy ${PROTOTYPES}/starter.tsx.`)
  const read = command.name ? readPrototype(command.name) : undefined

  let state = await running()
  let started
  let stopper
  if (state && (state.site !== command.site || (command.watch && state.watch !== command.watch)))
    throw new PrototypeError(`This checkout's prototype site is already running as ${state.site}${state.watch ? ` --watch ${state.watch}` : ''} (process ${state.pid}). Stop it first (kill ${state.pid}), then run this again.`)
  if (!state) {
    loadEnvLocal()
    const site = scratchSite(root, process.env.DATABASE_URL, command.site)
    const ports = await freePorts(site.firstPort)
    // From the moment the site's process exists, it is on record and this run stops it when it is stopped itself:
    // a second run in the half minute of starting waits for this one instead of starting another on the same database.
    started = await startSite(command, site, ports, (child) => {
      state = { pid: child.pid, web: ports.web, api: ports.api, site: command.site, watch: command.watch, starting: true }
      mkdirSync(dirname(stateFile()), { recursive: true })
      writeFileSync(stateFile(), `${JSON.stringify(state)}\n`)
      stopper = siteStopper(child, () => rmSync(stateFile(), { force: true }))
      for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void stopper.stop().then(() => process.exit(0)))
    })
    localSignInOnly(site.databaseUrl)
    delete state.starting
    writeFileSync(stateFile(), `${JSON.stringify(state)}\n`)
  }
  // Only a site this run started is this run's to stop.
  const stop = () => stopper?.stop() ?? Promise.resolve()

  const address = `http://localhost:${state.web}`
  const lines = ['', `==> ${command.name ? `Prototype ${command.name}` : 'The prototype site'} is ${started ? 'ready' : 'already running'}.${started ? ' Ctrl-C stops it.' : ''}`]
  if (command.name) lines.push(`    Open:     ${address}${prototypePath(command.name)}`, '    States:   the switch at the top of the page, or add ?state=empty, loading, failed or no-access')
  else lines.push(`    Open:     ${address}/   (an app's screen is prototyped in the app's own code${command.watch ? `; each save rebuilds ${command.watch}, then refresh` : '; add --watch <app> to rebuild it on each save'})`)
  lines.push('    Sign in:  Administrator / admin, once (development only). Everything here is made up.')
  if (read?.gaps.length) lines.push(`    Not in the kit yet: ${read.gaps.join(', ')}. Say so when the screen is agreed: each is decided once, as a shared part.`)
  if (read?.faults.length) lines.push(`    !! ${relative(root, read.file)} breaks a prototype's rules:`, ...read.faults.map((fault) => `       - ${fault}`))
  console.log(lines.join('\n'))

  if (!command.check && !command.file) {
    if (!started) return
    return new Promise(() => {}) // keeps running until it is stopped
  }
  const folder = join(root, '.prototypes', command.name)
  let failure
  try {
    if (command.check) {
      const shots = look(state, command.name, folder, '--states')
      console.log(`\n==> Looked at in every state, with no error on the page. Pictures:\n${shots.map((shot) => `    ${shot}`).join('\n')}`)
    }
    if (command.file) console.log(`\n==> One file, with no server behind it:\n    ${makeFile(state, command.name, folder)}`)
    if (read.faults.length) failure = `${relative(root, read.file)} breaks a prototype's rules (above)`
  } catch (error) {
    failure = error.message
  }
  await stop()
  if (failure) throw new PrototypeError(failure)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(() => process.exit(0), (error) => {
    console.error(`\n!! ${error instanceof PrototypeError ? error.message : error.stack ?? error}`)
    process.exit(1)
  })
}
