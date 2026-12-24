import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { basename, dirname, join, relative, sep } from 'node:path'
import { test } from 'node:test'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { DevError, apiWatchArguments, assertLocal, buildApp, buildFingerprint, chooseInstance, repoName, repositoryOf, assertMadeUpDataAllowed, instanceEnvironment, listInstances, localStatus, madeUpSecrets, parseCommand, postgresHelp, resolveInstance, verify, watchApp, watchedApp } from './dev.mjs'

function repoWith(site) {
  const base = mkdtempSync(join(tmpdir(), 'dev-test-'))
  const folder = join(base, 'client-apps', 'acme', 'sites')
  mkdirSync(folder, { recursive: true })
  mkdirSync(join(base, 'client-apps', 'acme', 'store'), { recursive: true })
  writeFileSync(join(folder, 'shop.json'), JSON.stringify(site))
  writeFileSync(join(base, 'client-apps', 'acme', 'store', 'featherbase.json'), JSON.stringify({ name: 'store_app' }))
  return base
}

test('an instance declares its apps, by folder of its repository (client-apps/<name>/ here)', () => {
  const instance = resolveInstance('acme/shop', repoWith({ packages: ['store'] }))
  assert.deepEqual(instance.apps.map((a) => a.name), ['store_app'])
})

test('an app named by its place in the platform, the older form, is refused with what to write', () => {
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: ['client-apps/acme/store'] })), /acme\/shop: sites\/shop\.json lists client-apps\/acme\/store, which has no featherbase.json .*write "store"$/)
})

test('a repository inside the platform is named by its folder; a featherbase-repo.json there must agree', () => {
  const base = repoWith({ packages: ['store'] })
  writeFileSync(join(base, 'client-apps', 'acme', 'featherbase-repo.json'), JSON.stringify({ name: 'zeta' }))
  assert.throws(() => resolveInstance('acme/shop', base), /names the repository "zeta", but it is kept here as client-apps\/acme\//)
})

test('a named instance explicitly selects file-managed settings', () => {
  const instance = resolveInstance('acme/shop', repoWith({ packages: ['store'] }))
  assert.equal(instanceEnvironment(instance).FEATHERBASE_INSTANCE, 'acme/shop')
})

test('local upload selection follows the actual Postgres port', () => {
  const before = { ...process.env }
  try {
    process.env.FILE_STORAGE_DIR = ''
    process.env.DATABASE_URL = 'postgres://postgres@localhost/port_selection'
    process.env.PGPORT = '15432'
    const implicit = instanceEnvironment()
    process.env.DATABASE_URL = 'postgres://postgres@127.0.0.1:15432/port_selection'
    const explicit = instanceEnvironment()
    process.env.DATABASE_URL = 'postgres://postgres@127.0.0.1:5432/port_selection'
    const other = instanceEnvironment()
    assert.equal(implicit.FILE_STORAGE_DIR, explicit.FILE_STORAGE_DIR)
    assert.notEqual(explicit.FILE_STORAGE_DIR, other.FILE_STORAGE_DIR)
    process.env.DATABASE_URL = 'postgres://postgres@127.0.0.1:5432/port_selection?sslmode=require'
    const tls = instanceEnvironment()
    assert.equal(tls.FILE_STORAGE_DIR, other.FILE_STORAGE_DIR)
    assert.equal(new URL(tls.DATABASE_URL).searchParams.get('sslmode'), 'require')
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in before)) delete process.env[key]
    Object.assign(process.env, before)
  }
})

test('an unknown site fails naming those that exist', () => {
  const base = repoWith({ packages: ['store'] })
  assert.deepEqual(listInstances(base), ['acme/shop'])
  assert.throws(() => resolveInstance('acme/nope', base), /No site "acme\/nope"\. Name one of: acme\/shop/)
})

test('no instance named selects only Featherbase', () => {
  const base = repoWith({ packages: ['store'] })
  const instance = resolveInstance(undefined, base)
  assert.equal(instance.name, 'Featherbase')
  assert.deepEqual(instance.apps, [])
  assert.equal(instance.settingsFile, undefined)
})

test('an app folder without a manifest is named', () => {
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: ['missing'] })), /acme\/shop: sites\/shop\.json lists missing, which has no featherbase.json \(looked in .*client-apps.acme.missing\)/)
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: ['platform:example-apps/missing'] })), /lists platform:example-apps\/missing, which is not an app of the platform/)
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: ['../other/store'] })), /lists \.\.\/other\/store, which leaves the repository's folder/)
})

test('the command line', () => {
  assert.deepEqual(parseCommand(['acme/shop', '--check', '--environment', 'dev']), { instance: 'acme/shop', check: true, madeUpData: false, environment: 'dev', clientFolder: undefined, choose: false, watch: undefined })
  assert.equal(parseCommand(['acme/shop', '--client-folder', '../acme-apps']).clientFolder, '../acme-apps')
  assert.throws(() => parseCommand(['acme/shop', '--client-folder']), /--client-folder takes the folder/)
  assert.equal(parseCommand(['acme/shop', '--made-up-data']).madeUpData, true)
  assert.equal(parseCommand(['acme/shop', '--watch', 'store']).watch, 'store')
  assert.throws(() => parseCommand(['acme/shop', '--watch']), /--watch takes one of the instance's apps/)
  assert.throws(() => parseCommand(['acme/shop', '--watch', 'store', '--check']), /--watch keeps start running .*--check stops it/)
  assert.throws(() => parseCommand(['--nope']), DevError)
})

test('it never leaves development or this machine', () => {
  const local = 'postgres://postgres:postgres@127.0.0.1:5432/x'
  assert.doesNotThrow(() => assertLocal({ DATABASE_URL: local }))
  assert.doesNotThrow(() => assertLocal({ DATABASE_URL: local, NODE_ENV: 'development' }))
  assert.throws(() => assertLocal({ DATABASE_URL: local, NODE_ENV: 'production' }), /development only/)
  assert.throws(() => assertLocal({ DATABASE_URL: local, FEATHERBASE_ENV: 'staging' }), /development only/)
  assert.throws(() => assertLocal({ DATABASE_URL: 'postgres://u:hidden@db.example.com/x' }), (e) => /db\.example\.com/.test(e.message) && !e.message.includes('hidden'))
})

test('help for an unreachable Postgres fits the platform and hides the password', () => {
  const url = 'postgres://postgres:hidden@127.0.0.1:5432/x'
  const refused = Object.assign(new Error('refused'), { code: 'ECONNREFUSED' })
  assert.match(postgresHelp(refused, url, 'win32'), /Services/)
  assert.match(postgresHelp(refused, url, 'darwin'), /brew services/)
  for (const e of [refused, Object.assign(new Error('no'), { code: '28P01' })]) assert.ok(!postgresHelp(e, url, 'linux').includes('hidden'))
})

test('an instance declares its made-up data, and only a file in this repository', () => {
  const base = repoWith({ packages: ['store'], madeUpData: 'store/seed.mts' })
  assert.throws(() => resolveInstance('acme/shop', base), /madeUpData names store\/seed\.mts, which is not a file/)
  writeFileSync(join(base, 'client-apps/acme/store/seed.mts'), '')
  assert.equal(resolveInstance('acme/shop', base).madeUpData, join(base, 'client-apps/acme/store/seed.mts'))
  // Named the older way, by its place in the platform: refused, with what to write.
  writeFileSync(join(base, 'client-apps/acme/sites/shop.json'), JSON.stringify({ packages: ['store'], madeUpData: 'client-apps/acme/store/seed.mts' }))
  assert.throws(() => resolveInstance('acme/shop', base), /not a file in the repository or the platform \(no file .*\)\. A folder of the repository is named from its root: write "store\/seed\.mts"$/)
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: ['store'], madeUpData: '../../outside.mts' })), /not a file in the repository or the platform \(leaves the repository's folder/)
})

test('--made-up-data is local only, and needs an instance that declares it', () => {
  const declares = { name: 'a/b', madeUpData: '/repo/seed.mts' }
  const asked = { madeUpData: true, environment: 'local' }
  assert.doesNotThrow(() => assertMadeUpDataAllowed(asked, declares))
  assert.doesNotThrow(() => assertMadeUpDataAllowed({ madeUpData: false, environment: 'dev' }, { name: 'a/b' }))
  assert.throws(() => assertMadeUpDataAllowed({ ...asked, environment: 'dev' }, declares), /local settings only/)
  assert.throws(() => assertMadeUpDataAllowed(asked, { name: 'a/b' }), /declares no made-up data/)
  // Outside development, or against another machine's database, it stops as every run does.
  assert.throws(() => assertLocal({ DATABASE_URL: 'postgres://u:p@127.0.0.1/x', FEATHERBASE_ENV: 'production' }), /development only/)
})

test('made-up secrets come from what the apps declare, and name no client', () => {
  const secrets = madeUpSecrets([{ secrets: ['SOME_TOKEN'] }, { secrets: [{ name: 'OTHER_KEY', optional: true }] }, { secrets: [] }])
  assert.deepEqual(Object.keys(secrets), ['SOME_TOKEN', 'OTHER_KEY'])
  for (const value of Object.values(secrets)) assert.match(value, /^made-up-local-/)
})

test('the closing lines say what is lacking and the exact next command', () => {
  const instance = { name: 'acme/shop', madeUpData: '/x', apps: [{ name: 'store', title: 'Store' }, { name: 'other', title: 'Other' }] }
  const checks = [{ key: 'app-setup:store', missing: ['secret SOME_TOKEN', 'identifier system crew'] }, { key: 'system-manager-email' }]
  const text = localStatus({ instance, checks }).join('\n')
  assert.match(text, /Store: installed, but NOT set up\. It lacks secret SOME_TOKEN, identifier system crew\./)
  assert.match(text, /Other: installed and set up\./)
  assert.match(text, /pnpm dev acme\/shop --made-up-data/)
  const seeded = localStatus({ instance, checks: [{ key: 'app-setup:store', missing: [] }], madeUpOutput: 'Sign in as a@example.test\n' }).join('\n')
  assert.match(seeded, /Made-up data: yes/)
  assert.match(seeded, /Sign in as a@example\.test/)
  assert.doesNotMatch(seeded, /--made-up-data/)
  assert.match(text, /earlier run stays in the database/)
  const noSeed = localStatus({ instance: { ...instance, madeUpData: undefined }, checks }).join('\n')
  assert.doesNotMatch(noSeed, /--made-up-data/)
  assert.match(noSeed, /\.env\.local/)
})

test('a refused login says how to create it, by platform', () => {
  const refused = (platform) => postgresHelp({ code: '28000' }, 'postgres://postgres:postgres@127.0.0.1:5432/x', platform)
  assert.match(refused('darwin'), /createuser -s postgres/)
  assert.match(refused('linux'), /ALTER USER postgres/)
  assert.match(refused('win32'), /PostgreSQL installer/)
  assert.doesNotMatch(refused('linux'), /postgres:postgres/)
})

// Real HTTP boundary: readiness must distinguish installation from user access.
async function readinessServer(t, { catalog = [], pageStatus = 404, location, active = true } = {}) {
  const requests = []
  const server = createServer((req, res) => {
    requests.push(`${req.method} ${req.url}`)
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/login') res.end(JSON.stringify({ token: 'readiness-token' }))
    else if (req.headers.authorization !== 'Bearer readiness-token') {
      res.writeHead(401).end('{}')
    } else if (req.url === '/api/apps') res.end(JSON.stringify({ installed: [{ name: 'restricted_app', active }] }))
    else if (req.url === '/api/app_catalog') res.end(JSON.stringify(catalog))
    else if (req.url === '/restricted_app/') res.writeHead(pageStatus, location ? { location } : {}).end('{}')
    else res.writeHead(500).end('{}')
  })
  await new Promise((done) => server.listen(0, done))
  t.after(() => new Promise((done) => server.close(done)))
  const port = String(server.address().port)
  return { requests, env: { API_PORT: port, WEB_PORT: port }, instance: { apps: [{ name: 'restricted_app' }] } }
}

test('readiness accepts an active app that requires explicit admission', async (t) => {
  const { instance, env, requests } = await readinessServer(t)
  await verify(instance, env)
  assert.deepEqual(requests, ['POST /api/login', 'GET /api/apps', 'GET /api/app_catalog', 'GET /restricted_app/'])
})

test('readiness still requires a catalog-admitted page to serve', async (t) => {
  const { instance, env } = await readinessServer(t, { catalog: [{ name: 'restricted_app' }], pageStatus: 500 })
  await assert.rejects(verify(instance, env), /HTTP 500; expected a serving page/)
})

test('readiness accepts a catalog-admitted serving page', async (t) => {
  const { instance, env } = await readinessServer(t, { catalog: [{ name: 'restricted_app' }], pageStatus: 200 })
  await verify(instance, env)
})

test('readiness accepts a page that sends a user without access to the not available page', async (t) => {
  const { instance, env } = await readinessServer(t, { pageStatus: 302, location: '/featherbase/unavailable?address=%2Frestricted_app%2F' })
  await verify(instance, env)
})

test('readiness accepts an access request page for a user without access', async (t) => {
  const { instance, env } = await readinessServer(t, { pageStatus: 403 })
  await verify(instance, env)
})

test('readiness refuses a redirect anywhere else for a user without access', async (t) => {
  const { instance, env } = await readinessServer(t, { pageStatus: 302, location: '/featherbase/login' })
  await assert.rejects(verify(instance, env), /HTTP 302; expected the not available page/)
})

test('readiness refuses an inactive installation', async (t) => {
  const { instance, env } = await readinessServer(t, { active: false })
  await assert.rejects(verify(instance, env), /installed but not active/)
})

test('readiness refuses a page exposed outside its access catalog', async (t) => {
  const { instance, env } = await readinessServer(t, { pageStatus: 200 })
  await assert.rejects(verify(instance, env), /expected the not available page for a user without app access/)
})

test('readiness refuses a failing page outside its access catalog', async (t) => {
  const { instance, env } = await readinessServer(t, { pageStatus: 500 })
  await assert.rejects(verify(instance, env), /HTTP 500; expected the not available page for a user without app access/)
})

// ------------------------------------------------- a client's own repository (#1538)

/** A platform with an example app, and beside it a repository of apps of its own, named acme (its root is client-apps/acme/'s). */
function clientRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dev-client-folder-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const platform = join(dir, 'platform')
  const repo = join(dir, 'acme-apps')
  mkdirSync(join(platform, 'example-apps', 'tickets'), { recursive: true })
  writeFileSync(join(platform, 'example-apps', 'tickets', 'featherbase.json'), JSON.stringify({ name: 'tickets' }))
  mkdirSync(join(repo, 'board', 'src'), { recursive: true })
  writeFileSync(join(repo, 'board', 'featherbase.json'), JSON.stringify({ name: 'board', title: 'Board', secrets: ['BOARD_KEY'] }))
  mkdirSync(join(repo, 'sites'), { recursive: true })
  writeFileSync(join(repo, 'sites', 'main.json'), JSON.stringify({ packages: ['board', 'platform:example-apps/tickets'] }))
  writeFileSync(join(repo, 'featherbase-repo.json'), JSON.stringify({ name: 'acme' }))
  // One install for the repository (#1625): its packages are its workspaces.
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ private: true, workspaces: ['board'] }))
  writeFileSync(join(repo, 'package-lock.json'), '{"lockfileVersion":3}')
  writeFileSync(join(repo, 'board', 'package.json'), JSON.stringify({ name: '@acme/board' }))
  return { dir, platform, repo }
}

test('run from a client\'s own repository, its instance and apps are found there', (t) => {
  const { platform, repo } = clientRepo(t)
  const instance = resolveInstance('acme/main', platform, { cwd: repo })
  assert.equal(instance.clientFolder, repo)
  assert.equal(instance.settingsFile, join(repo, 'sites', 'main.json'))
  const [board, tickets] = instance.apps
  assert.deepEqual([board.name, board.title, board.secrets], ['board', 'Board', ['BOARD_KEY']])
  // Built where it is, from the repository's one install; served from there.
  assert.deepEqual([board.root, board.repo], [join(repo, 'board'), repo])
  assert.equal(instanceEnvironment(instance).FEATHERBASE_APP_PATHS, JSON.stringify([join(repo, 'board'), join(platform, 'example-apps', 'tickets')]))
  // The platform's own app is built where it is, from its own install.
  assert.deepEqual([tickets.root, tickets.repo], [join(platform, 'example-apps', 'tickets'), undefined])
})

test('--client-folder names the repository from anywhere, relative to the current folder', (t) => {
  const { dir, platform, repo } = clientRepo(t)
  assert.equal(resolveInstance('acme/main', platform, { cwd: dir, clientFolder: 'acme-apps' }).clientFolder, repo)
  assert.throws(() => resolveInstance('acme/main', platform, { cwd: dir, clientFolder: 'nowhere' }), /--client-folder nowhere: no such folder/)
})

test('an unknown instance is named, with those the folder has', (t) => {
  const { dir, platform, repo } = clientRepo(t)
  assert.throws(() => resolveInstance('acme/other', platform, { cwd: dir, clientFolder: repo }), /No site "acme\/other" in .*acme-apps \(looked for sites\/other\.json\)\. It has: acme\/main/)
  // Run from that client's folder: what it has.
  assert.throws(() => resolveInstance('acme/other', platform, { cwd: repo }), /No site "acme\/other" in .*It has: acme\/main/)
  // Another repository's name elsewhere: the platform's own instances, and how to name a repository.
  assert.throws(() => resolveInstance('zeta/main', platform, { cwd: dir }), /No site "zeta\/main"\. Name one of: \(none\).*--client-folder/)
  // Run from a repository that names itself otherwise: the platform's.
  assert.throws(() => resolveInstance('zeta/other', platform, { cwd: repo }), /No site "zeta\/other"\. Name one of/)
  // Named by --client-folder: the repository says what it is called.
  assert.throws(() => resolveInstance('zeta/main', platform, { cwd: dir, clientFolder: repo }), /acme-apps is the repository "acme" \(its featherbase-repo.json\), not "zeta"\. Its sites are named acme\/<site>: acme\/main/)
})

test('a repository of its own must declare its name', (t) => {
  const { dir, platform, repo } = clientRepo(t)
  rmSync(join(repo, 'featherbase-repo.json'))
  assert.throws(() => resolveInstance('acme/main', platform, { cwd: repo }), /acme-apps has no featherbase-repo.json\. Add one at its root naming the repository, as in \{ "name": "acme_apps" \}/)
  assert.throws(() => resolveInstance('acme/main', platform, { cwd: dir, clientFolder: repo }), /has no featherbase-repo.json/)
  writeFileSync(join(repo, 'featherbase-repo.json'), JSON.stringify({ name: 'Acme Apps' }))
  assert.throws(() => repoName(repo), /names the repository "Acme Apps"\. A name is lowercase letters, digits and _/)
})

test('a client folder kept inside the platform is the platform\'s own layout, one install there too', (t) => {
  const { platform } = clientRepo(t)
  const inside = join(platform, 'client-apps', 'acme')
  mkdirSync(join(inside, 'sites'), { recursive: true })
  mkdirSync(join(inside, 'board'))
  writeFileSync(join(inside, 'board', 'featherbase.json'), JSON.stringify({ name: 'board' }))
  writeFileSync(join(inside, 'sites', 'main.json'), JSON.stringify({ packages: ['board'] }))
  const instance = resolveInstance('acme/main', platform, { cwd: inside })
  assert.equal(instance.clientFolder, undefined)
  assert.deepEqual([instance.apps[0].root, instance.apps[0].repo], [join(inside, 'board'), inside])
})

test('a repository still in the layout before one file per site is told what to change, wherever it is', async (t) => {
  const { dir, platform, repo } = clientRepo(t)
  rmSync(join(repo, 'sites'), { recursive: true })
  mkdirSync(join(repo, 'instances', 'main'), { recursive: true })
  writeFileSync(join(repo, 'instances', 'main', 'instance.json'), JSON.stringify({ apps: ['board'] }))
  const told = /keeps its sites the way it did before: a folder each under instances\/ \(main\)\. A site is now one file, sites\/<site>\.json/
  assert.throws(() => resolveInstance('acme/main', platform, { cwd: repo }), told)
  assert.throws(() => resolveInstance('acme/main', platform, { cwd: dir, clientFolder: repo }), told)
  await assert.rejects(chooseInstance({ cwd: repo, base: platform, file: join(dir, 'chosen.json'), ask: never, say: quiet }), told)
  // Inside the platform too, when that client's site is named.
  const inside = join(platform, 'client-apps', 'zeta', 'instances', 'main')
  mkdirSync(inside, { recursive: true })
  writeFileSync(join(inside, 'instance-settings.json'), '{}')
  assert.throws(() => resolveInstance('zeta/main', platform, { cwd: platform }), told)
})

test('another client still in the former layout does not stop this one, and is refused when named', () => {
  const base = repoWith({ packages: ['store'] })
  mkdirSync(join(base, 'client-apps', 'zeta', 'instances', 'main'), { recursive: true })
  writeFileSync(join(base, 'client-apps', 'zeta', 'instances', 'main', 'instance.json'), JSON.stringify({ apps: ['x'] }))
  assert.deepEqual(listInstances(base), ['acme/shop'])
  assert.equal(resolveInstance('acme/shop', base).apps[0].name, 'store_app')
  assert.throws(() => resolveInstance('zeta/main', base), /keeps its sites the way it did before: a folder each under instances\/ \(main\)/)
})

test('a site file\'s mistakes are named with the site and its file', () => {
  assert.throws(() => resolveInstance('acme/shop', repoWith({ apps: ['store'] })), /acme\/shop: sites\/shop\.json names its packages "apps": call the list "packages"/)
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: [] })), /acme\/shop: sites\/shop\.json lists no apps in its "packages"/)
  assert.throws(() => resolveInstance('acme/shop', repoWith({ packages: ['store'], environments: { prod: {} } })), /acme\/shop: sites\/shop\.json names an environment "prod": it is called "production" now/)
})

/** A client repository's packages built with a recording npm: each run is [cwd, command]. */
function repoBuild(t, { workspaces = ['board', 'todo'], lock = true } = {}) {
  const { platform, repo } = clientRepo(t)
  mkdirSync(join(repo, 'todo', 'src'), { recursive: true })
  writeFileSync(join(repo, 'todo', 'featherbase.json'), JSON.stringify({ name: 'todo' }))
  writeFileSync(join(repo, 'todo', 'package.json'), JSON.stringify({ name: '@acme/todo' }))
  writeFileSync(join(repo, 'sites', 'main.json'), JSON.stringify({ packages: ['board', 'todo'] }))
  writeFileSync(join(repo, 'package.json'), JSON.stringify({ private: true, workspaces }))
  if (!lock) rmSync(join(repo, 'package-lock.json'))
  const runs = []
  const run = (command, args, { cwd }) => {
    runs.push([relative(repo, cwd) || '.', args.join(' ')])
    if (args[0] === 'ci') {
      mkdirSync(join(cwd, 'node_modules', '.bin'), { recursive: true })
      writeFileSync(join(cwd, 'node_modules', '.package-lock.json'), '{}')
    } else {
      mkdirSync(join(cwd, 'dist'), { recursive: true })
      writeFileSync(join(cwd, 'dist', 'index.html'), 'built')
    }
  }
  const apps = resolveInstance('acme/main', platform, { cwd: repo }).apps
  const build = () => apps.map((app) => buildApp(app, {}, { run, say: () => {} }).built)
  return { repo, apps, runs, build }
}

test('a client repository is installed once, at its root, and each package is built where it is (#1625)', (t) => {
  const { repo, runs, build } = repoBuild(t)
  assert.deepEqual(build(), [true, true])
  assert.deepEqual(runs, [['.', 'ci --ignore-scripts'], ['board', 'run build'], ['todo', 'run build']])
  // Nothing changed: no install, no build.
  assert.deepEqual(build(), [false, false])
  assert.equal(runs.length, 3)
  // The repository's lockfile changed: installed again, and each package built again.
  writeFileSync(join(repo, 'package-lock.json'), '{"lockfileVersion":3,"changed":true}')
  assert.deepEqual(build(), [true, true])
  assert.deepEqual(runs.slice(3), [['.', 'ci --ignore-scripts'], ['board', 'run build'], ['todo', 'run build']])
})

// #1675: the kit's one code file, its formatters, is packed into the client repository. A pack made from
// another platform version would format numbers differently, so it is refused, not used.
const PLATFORM_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const kitSources = () => Object.fromEntries(['packages/shared/src/dates.ts', 'packages/ui-kit/src/format.ts']
  .map((file) => [file, createHash('sha256').update(readFileSync(join(PLATFORM_ROOT, file))).digest('hex')]))
function packedKit(repo, sources, version = '0.1.0') {
  const stage = mkdtempSync(join(tmpdir(), 'kit-'))
  mkdirSync(join(stage, 'package'))
  writeFileSync(join(stage, 'package', 'package.json'), JSON.stringify({ name: '@featherbase/ui-kit', version, ...(sources ? { featherbasePlatform: { sources } } : {}) }))
  mkdirSync(join(repo, '.featherbase'), { recursive: true })
  execFileSync('tar', ['-czf', join(repo, '.featherbase', 'featherbase-ui-kit.tgz'), '-C', stage, 'package'])
  rmSync(stage, { recursive: true, force: true })
}

test("start refuses a packed UI kit made from another platform version's formatters (#1675)", (t) => {
  const { repo, build } = repoBuild(t)
  const current = kitSources()
  packedKit(repo, current)
  assert.deepEqual(build(), [true, true])
  packedKit(repo, { ...current, 'packages/ui-kit/src/format.ts': '0'.repeat(64) })
  assert.throws(build, (error) => error instanceof DevError && /featherbase-ui-kit\.tgz was packed from another platform version: its number and date formats differ from this platform's\. In a platform checkout at the commit acme-apps pins, run pnpm apps:pack <acme-apps>\/\.featherbase, then npm update @featherbase\/sdk @featherbase\/ui-kit @featherbase\/app-test-kit in acme-apps/s.test(error.message)
    // Not a path on this machine: in an image build it would be the container's.
    && !error.message.includes(repo))
  packedKit(repo, null)
  assert.throws(build, /was packed from another platform version/)
})

const sha512 = (text) => `sha512-${createHash('sha512').update(text).digest('base64')}`

test('a packed platform package is checked against the lockfile: a new one is refused until npm update records it', (t) => {
  const { repo, apps, runs, build } = repoBuild(t)
  packedKit(repo, kitSources(), 'one')
  writeFileSync(join(repo, 'board', 'package.json'), JSON.stringify({ name: '@acme/board', dependencies: { '@featherbase/ui-kit': 'file:../.featherbase/featherbase-ui-kit.tgz' } }))
  const lock = () => writeFileSync(join(repo, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/@featherbase/ui-kit': { resolved: 'file:.featherbase/featherbase-ui-kit.tgz', integrity: sha512(readFileSync(join(repo, '.featherbase', 'featherbase-ui-kit.tgz'))) } } }))
  lock()
  assert.deepEqual(build(), [true, true])
  const before = buildFingerprint(apps[0])
  // Packed again at a new pin: npm install would keep the old one, so start says what records it.
  packedKit(repo, kitSources(), 'two')
  assert.throws(build, /\.featherbase\/featherbase-ui-kit\.tgz is not the file its package-lock\.json was written for: run npm update @featherbase\/ui-kit at .*acme-apps, then commit its package-lock\.json/)
  lock()
  assert.deepEqual(build(), [true, true])
  assert.notEqual(buildFingerprint(apps[0]), before)
  assert.deepEqual(runs.filter(([, command]) => command.startsWith('ci')).length, 2)
})

test('a package is built again for a change two workspaces away, or in any file at the repository\'s root', (t) => {
  const { repo, build } = repoBuild(t, { workspaces: ['board', 'todo', 'core'] })
  mkdirSync(join(repo, 'core', 'src'), { recursive: true })
  writeFileSync(join(repo, 'core', 'package.json'), JSON.stringify({ name: '@acme/core' }))
  writeFileSync(join(repo, 'core', 'src', 'core.ts'), 'one')
  writeFileSync(join(repo, 'board', 'package.json'), JSON.stringify({ name: '@acme/board', dependencies: { '@acme/todo': '*' } }))
  writeFileSync(join(repo, 'todo', 'package.json'), JSON.stringify({ name: '@acme/todo', dependencies: { '@acme/core': '*' } }))
  build()
  writeFileSync(join(repo, 'core', 'src', 'core.ts'), 'two')
  assert.deepEqual(build(), [true, true])
  writeFileSync(join(repo, 'vite.shared.ts'), 'export {}')
  assert.deepEqual(build(), [true, true])
  assert.deepEqual(build(), [false, false])
})

test('a package is built again when a workspace it depends on, or the root it shares, changes', (t) => {
  const { repo, build } = repoBuild(t)
  writeFileSync(join(repo, 'board', 'package.json'), JSON.stringify({ name: '@acme/board', dependencies: { '@acme/todo': '*' } }))
  writeFileSync(join(repo, 'todo', 'src', 'shared.ts'), 'one')
  build()
  writeFileSync(join(repo, 'todo', 'src', 'shared.ts'), 'two')
  assert.deepEqual(build(), [true, true])
  writeFileSync(join(repo, 'tsconfig.base.json'), '{}')
  assert.deepEqual(build(), [true, true])
  assert.deepEqual(build(), [false, false])
})

test('a package delivered on its own is installed with its repository', (t) => {
  const { platform } = clientRepo(t)
  const inside = join(platform, 'client-apps', 'acme')
  mkdirSync(join(inside, 'board'), { recursive: true })
  assert.equal(repositoryOf(join(inside, 'board')), inside)
  const { repo } = clientRepo(t)
  assert.equal(repositoryOf(join(repo, 'board')), repo)
  assert.equal(repositoryOf(join(platform, 'example-apps', 'tickets')), undefined)
})

test('start and the image build refuse an inherited skill edited by hand (#1648)', (t) => {
  const { repo, build } = repoBuild(t)
  mkdirSync(join(repo, '.featherbase'), { recursive: true })
  mkdirSync(join(repo, '.claude', 'skills', 'made-up-skill'), { recursive: true })
  writeFileSync(join(repo, '.claude', 'skills', 'made-up-skill', 'SKILL.md'), 'changed here')
  writeFileSync(join(repo, '.featherbase', 'shared-skills.json'), JSON.stringify({ platformCommit: 'abc1234', skills: { 'made-up-skill': { files: { 'SKILL.md': '0'.repeat(64) } } } }))
  assert.throws(build, /\.claude\/skills\/made-up-skill\/SKILL\.md was changed\. made-up-skill comes from Featherbase \(abc1234\): change it there/)
})

test('workspaces may name the packages by a pattern', (t) => {
  const { runs, build } = repoBuild(t, { workspaces: ['*'] })
  assert.deepEqual(build(), [true, true])
  assert.equal(runs[0][1], 'ci --ignore-scripts')
})

test('a client repository that is not one install is refused, saying what to change', (t) => {
  const told = (what) => new RegExp(`${what}.*docs/GETTING-STARTED\\.md, "One install per repository"`)
  {
    const { build } = repoBuild(t, { workspaces: ['board'] })
    assert.throws(build, told('acme-apps/package.json does not list todo in its workspaces'))
  }
  {
    const { build } = repoBuild(t, { lock: false })
    assert.throws(build, told('acme-apps has no package-lock.json at its root: run npm install there and commit it'))
  }
  {
    const { repo, build } = repoBuild(t)
    writeFileSync(join(repo, 'todo', 'package-lock.json'), '{}')
    assert.throws(build, told('acme-apps/todo has a package-lock.json of its own. A client repository has one, at its root: remove todo/package-lock.json, then run npm install at the root'))
  }
  {
    const { repo, build } = repoBuild(t)
    rmSync(join(repo, 'package.json'))
    assert.throws(build, told('acme-apps has no package.json at its root. Its packages are installed together: add one with \\{ "private": true, "workspaces": \\["board", "todo"\\] \\}'))
  }
})

// ------------------------------------------- which instance, when none is named

/** A repository with these instances besides main: its featherbase-repo.json names it, so start needs no name. */
function withInstances(t, ...instances) {
  const { platform, repo, dir } = clientRepo(t)
  for (const name of instances) {
    writeFileSync(join(repo, 'sites', `${name}.json`), JSON.stringify({ packages: ['board'] }))
  }
  return { platform, repo, file: join(dir, 'config', 'chosen-instances.json') }
}

const never = () => assert.fail('asked, but there was only one answer')
const quiet = () => {}

// #1620: a start builds only what changed, and --watch rebuilds one app on save.

/** A platform app in a checkout, depending on a platform folder by file:, and a recording npm. */
function platformApp(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dev-build-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const app = { name: 'shop', root: join(dir, 'example-apps', 'shop') }
  const kit = join(dir, 'packages', 'kit')
  mkdirSync(join(app.root, 'src'), { recursive: true })
  mkdirSync(join(kit, 'src'), { recursive: true })
  writeFileSync(join(app.root, 'package.json'), JSON.stringify({ name: 'shop', dependencies: { kit: 'file:../../packages/kit' } }))
  writeFileSync(join(app.root, 'featherbase.json'), JSON.stringify({ name: 'shop', server: 'dist/server.mjs', client: 'dist/client' }))
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'one')
  writeFileSync(join(kit, 'src', 'button.tsx'), 'kit one')
  const builds = []
  let fail = false
  const run = (command, args) => {
    if (args.join(' ') !== 'run build') return
    if (fail) throw new DevError('npm run build failed (exit 2)')
    builds.push('build')
    mkdirSync(join(app.root, 'dist', 'client'), { recursive: true })
    writeFileSync(join(app.root, 'dist', 'client', 'index.html'), 'built')
  }
  const said = []
  const build = (extra = {}) => buildApp(app, {}, { run, say: (line) => said.push(line), ...extra }).built
  return { app, kit, builds, build, said, failing: (value) => { fail = value } }
}

test('a second start with nothing changed builds no app', (t) => {
  const { builds, build, said } = platformApp(t)
  assert.equal(build(), true)
  assert.equal(build(), false)
  assert.deepEqual(builds, ['build'])
  assert.deepEqual(said, ['shop: unchanged since its last build, not built again'])
})

test('an app is built again when its files, its lockfile or a platform folder it names change', (t) => {
  const { app, kit, builds, build } = platformApp(t)
  build()
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'two')
  assert.equal(build(), true)
  writeFileSync(join(app.root, 'package-lock.json'), '{"lockfileVersion":3}')
  assert.equal(build(), true)
  writeFileSync(join(kit, 'src', 'button.tsx'), 'kit two')
  assert.equal(build(), true)
  rmSync(join(app.root, 'src', 'main.tsx'))
  writeFileSync(join(app.root, 'src', 'other.tsx'), 'two')
  assert.equal(build(), true)
  assert.equal(builds.length, 5)
})

test('what a build writes or installs does not count as a change, and a removed dist is rebuilt', (t) => {
  const { app, kit, builds, build } = platformApp(t)
  build()
  for (const folder of [join(app.root, 'node_modules', 'react'), join(kit, 'node_modules', 'x'), join(app.root, 'dist', 'server'), join(kit, 'dist')]) {
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'file.js'), 'written')
  }
  writeFileSync(join(app.root, 'tsconfig.tsbuildinfo'), '{}')
  assert.equal(build(), false)
  rmSync(join(app.root, 'dist'), { recursive: true })
  assert.equal(build(), true)
  assert.equal(builds.length, 2)
})

test('a build that failed is not trusted: the next start builds again', (t) => {
  const { app, builds, build, failing } = platformApp(t)
  build()
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'two')
  failing(true)
  assert.throws(() => build(), /npm run build failed/)
  failing(false)
  assert.equal(build(), true)
  assert.deepEqual(builds, ['build', 'build'])
})

test('--watch names one of the site\'s packages, by name or as its site file lists it', () => {
  const instance = resolveInstance('acme/shop', repoWith({ packages: ['store'] }))
  assert.equal(watchedApp(instance, 'store_app').name, 'store_app')
  assert.equal(watchedApp(instance, 'store').name, 'store_app')
  assert.throws(() => watchedApp(instance, 'todo'), /--watch todo: acme\/shop has no such app\. Name one of: store_app/)
})

test('the API is not restarted by an app\'s build: the apps\' folders are not watched', () => {
  const instance = resolveInstance('acme/shop', repoWith({ packages: ['store'] }))
  const [store] = instance.apps
  assert.deepEqual(apiWatchArguments(instance), ['watch', '--exclude', `${store.root.split(sep).join('/')}/**`, 'src/index.ts'])
  assert.deepEqual(apiWatchArguments(resolveInstance(undefined)), ['watch', 'src/index.ts'])
})

const settled = () => new Promise((done) => setTimeout(done, 600))

test('--watch rebuilds the app once for saves that come together, and not for what a build writes', async (t) => {
  const { app } = platformApp(t)
  let builds = 0
  const said = []
  const stop = watchApp(app, {}, { build: () => ({ built: ++builds > 0 }), say: (line) => said.push(line), settle: 200 })
  t.after(stop)
  // macOS reports the files made just before the watch began, a little late; the real build finds them unchanged.
  await settled()
  builds = 0
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'two')
  writeFileSync(join(app.root, 'src', 'more.tsx'), 'three')
  await settled()
  assert.equal(builds, 1)
  mkdirSync(join(app.root, 'dist', 'client'), { recursive: true })
  writeFileSync(join(app.root, 'dist', 'client', 'index.html'), 'built')
  mkdirSync(join(app.root, 'node_modules'), { recursive: true })
  writeFileSync(join(app.root, 'node_modules', 'x.js'), 'installed')
  await settled()
  assert.equal(builds, 1)
  assert.ok(said.includes('==> shop rebuilt: refresh the page to see it.'))
})

test('--watch rebuilds an app that has no server module', async (t) => {
  const { app } = platformApp(t)
  writeFileSync(join(app.root, 'featherbase.json'), JSON.stringify({ name: 'shop', client: 'dist/client' }))
  const said = []
  const warned = []
  const stop = watchApp(app, {}, { build: () => ({ built: true }), say: (line) => said.push(line), warn: (line) => warned.push(line), settle: 200 })
  t.after(stop)
  await settled()
  said.length = 0
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'two')
  await settled()
  assert.ok(said.includes('==> shop rebuilt: refresh the page to see it.'))
  assert.deepEqual(warned, [])
})

test('--watch that cannot watch the folder says so, and start keeps serving', (t) => {
  const { app } = platformApp(t)
  const warned = []
  const stop = watchApp({ ...app, root: join(app.root, 'gone') }, {}, { build: () => ({ built: true }), say: () => {}, warn: (line) => warned.push(line) })
  stop()
  assert.match(warned[0], /^!! Cannot watch .*gone: .*shop is served as built; start again to rebuild it\.$/)
})

test('--watch says when the server code changed too, and keeps the last build when one fails', async (t) => {
  const { app } = platformApp(t)
  const said = []
  const warned = []
  let next = 'server'
  const build = () => {
    if (next === 'fail') throw new DevError('npm run build failed (exit 2)')
    mkdirSync(join(app.root, 'dist'), { recursive: true })
    if (next === 'server') writeFileSync(join(app.root, 'dist', 'server.mjs'), String(Math.random()))
    return { built: true }
  }
  const stop = watchApp(app, {}, { build, say: (line) => said.push(line), warn: (line) => warned.push(line), settle: 200 })
  t.after(stop)
  await settled()
  next = 'server'
  said.length = 0
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'two')
  await settled()
  assert.ok(said.includes('    Its server code changed too: stop and start again to load it.'))
  said.length = 0
  next = 'client'
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'three')
  await settled()
  assert.ok(said.includes('==> shop rebuilt: refresh the page to see it.'))
  assert.ok(!said.some((line) => line.includes('server code')))
  next = 'fail'
  writeFileSync(join(app.root, 'src', 'main.tsx'), 'four')
  await settled()
  assert.ok(warned.includes('!! shop did not build: npm run build failed (exit 2). The page shows its last build; save again to retry.'))
})

test('from a client\'s repository with one instance, start needs no name', async (t) => {
  const { platform, repo, file } = withInstances(t)
  assert.equal(repoName(repo), 'acme')
  assert.equal(await chooseInstance({ cwd: repo, base: platform, file, ask: never, say: quiet }), 'acme/main')
  assert.ok(!existsSync(file))
})

test('outside a client\'s repository, no name still means the platform alone', async (t) => {
  const { platform, file } = withInstances(t)
  assert.equal(await chooseInstance({ cwd: platform, base: platform, file, ask: never, say: quiet }), undefined)
})

test('with several instances, the one picked is kept for that folder, and --choose asks again', async (t) => {
  const { platform, repo, file } = withInstances(t, 'staging')
  const asked = []
  const pick = (answer) => (names) => { asked.push(names); return answer }
  assert.equal(await chooseInstance({ cwd: repo, base: platform, file, ask: pick('acme/staging'), say: quiet }), 'acme/staging')
  assert.deepEqual(asked, [['acme/main', 'acme/staging']])
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { [repo]: 'acme/staging' })
  // Next time: no question.
  assert.equal(await chooseInstance({ cwd: repo, base: platform, file, ask: never, say: quiet }), 'acme/staging')
  assert.equal(await chooseInstance({ cwd: repo, base: platform, file, choose: true, ask: pick('acme/main'), say: quiet }), 'acme/main')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { [repo]: 'acme/main' })
})

test('with several instances and no one to ask, they are named', async (t) => {
  const { platform, repo, file } = withInstances(t, 'staging')
  await assert.rejects(chooseInstance({ cwd: repo, base: platform, file, ask: () => undefined, say: quiet }), /more than one site: acme\/main, acme\/staging\. Name one, as in: featherbase start acme\/main/)
})

test('a repository with no featherbase-repo.json says to add one, named or not', async (t) => {
  const { platform, repo, dir } = clientRepo(t)
  rmSync(join(repo, 'featherbase-repo.json'))
  const file = join(dir, 'config', 'chosen-instances.json')
  await assert.rejects(chooseInstance({ cwd: repo, base: platform, file, ask: never, say: quiet }), /has no featherbase-repo.json\. Add one at its root naming the repository/)
})

test('--choose is for picking, not with a name', () => {
  assert.equal(parseCommand(['--choose']).choose, true)
})
