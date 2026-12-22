#!/usr/bin/env node
/**
 * Packs the packages an app depends on by name into tarballs, so an app in
 * another repository installs them without a platform checkout (#1538):
 *
 *   node tools/pack-app-packages.mjs <output folder>
 *
 *   <output>/featherbase-ui-kit.tgz   @featherbase/ui-kit   the UI kit's types, and its tokens (theme.css)
 *   <output>/featherbase-sdk.tgz      @featherbase/sdk      the SDK's types, and the Vite preset
 *   <output>/featherbase-app-test-kit.tgz @featherbase/app-test-kit the real server for an app's platform tests
 *   <output>/tickets.tgz                  tickets                   Tickets' contract for other apps
 *
 * It needs Node, npm and an installed checkout (the TypeScript that writes the
 * types-only packages), but no git, so it runs on the source of one commit as
 * downloaded and installed. The tarball names carry no version, so an app's
 * package.json names the same file whatever commit the platform is pinned at.
 * A tarball's bytes depend only on the package's files: the same source packs
 * to the same checksum on any machine, so an app's lockfile changes when what
 * it depends on changed, and only then.
 *
 * @featherbase/ui-kit and @featherbase/sdk ship types only (ADR 0030 §4): a
 * package's page gets their code from the platform at run time, so a client
 * repository holds none of it, only the .d.ts files of the pinned commit to
 * typecheck against. Of their code only the Vite preset ships, the one file a
 * package's build runs. The test kit and Tickets ship TypeScript source, built
 * by the app's own compiler and bundler. `shared` and `server` are workspace
 * packages with no name of their own outside, so each tarball that uses one
 * carries it inside (bundleDependencies) and lists what it needs.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { applySharedSkills, planSharedSkills, SharedSkillsError, skillsRepositoryFor } from './shared-skills.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The whole surface: adding a package an app may depend on means adding it here. */
export const APP_PACKAGES = [
  {
    folder: 'packages/ui-kit', tarball: 'featherbase-ui-kit.tgz',
    types: { exports: { '.': { types: './src/index.d.ts' }, './theme.css': './src/theme.css' }, ships: ['src/theme.css'] },
  },
  {
    folder: 'packages/sdk', tarball: 'featherbase-sdk.tgz',
    types: { exports: { '.': { types: './src/index.d.ts' }, './vite': { types: './vite.d.mts', default: './vite.mjs' } }, ships: ['vite.mjs', 'vite.d.mts'] },
  },
  { folder: 'packages/app-test-kit', tarball: 'featherbase-app-test-kit.tgz' },
  { folder: 'example-apps/tickets', tarball: 'tickets.tgz' },
]

const NOT_SHIPPED = [/(^|\/)(node_modules|dist|coverage|test|e2e)\//, /\.(stories|test)\.[cm]?[jt]sx?$/, /(^|\/)(vitest|vite)\.[^/]*config\.[cm]?[jt]s$/, /(^|\/)tsconfig[^/]*\.json$/, /(^|\/)package-lock\.json$/]

/** Whether a file of a package, by its path inside the package, goes in the tarball. */
export function shipsFile(file) {
  return !NOT_SHIPPED.some((re) => re.test(file))
}

/** The files an app's `exports` name: its contract for other apps. */
export function contractFiles(pkg) {
  const targets = Object.values(pkg.exports ?? {}).flatMap((target) => (typeof target === 'string' ? [target] : Object.values(target)))
  return [...new Set(targets.map((target) => path.posix.normalize(target)))].sort()
}

const isApp = (pkg) => 'featherbase' in pkg

/**
 * The workspace packages that have no name outside this repository. A packed
 * package that depends on one carries it inside. The test kit carries the
 * server itself: an app's platform tests run the platform's own code.
 */
export const WORKSPACE = {
  shared: { folder: 'packages/shared', ships: shipsFile },
  server: {
    folder: 'apps/server',
    // What runs the server, and its test harness; not its own tests or their fixtures.
    ships: (file) => (/^(src|migrations|seeds)\//.test(file) && shipsFile(file)) || (/^test\/[^/]+\.ts$/.test(file) && !/\.test\.ts$/.test(file)),
  },
}

const workspaceDeps = (pkg) => Object.entries(pkg.dependencies ?? {}).filter(([, spec]) => String(spec).startsWith('workspace:')).map(([name]) => name)

/** The workspace packages a package carries, itself excluded, deepest included. `workspace`: name -> package.json. */
export function carried(pkg, workspace) {
  const names = new Set()
  const visit = (from) => { for (const name of workspaceDeps(from)) if (!names.has(name)) { names.add(name); visit(workspace[name]) } }
  visit(pkg)
  return [...names].sort()
}

/** The package.json a tarball holds. `workspace`: the workspace packages' own package.json, by name.
 *  `declared`: an app's featherbase.json, which states its version (ADR 0030 §3). */
export function packedManifest(pkg, workspace, declared) {
  const { private: _private, devDependencies: _dev, scripts: _scripts, files: _files, featherbase: _manifest, engines: _engines, ...kept } = pkg
  if (isApp(pkg)) {
    // npm packs nothing without a version; the app's own is the one it states.
    kept.version = declared.version
    // Another app imports only what `exports` names, as source: nothing to install.
    delete kept.dependencies
    delete kept.peerDependencies
  } else {
    const inside = carried(pkg, workspace)
    if (inside.length) {
      // What the carried packages need from the registry is installed with this one.
      const needs = Object.assign({}, ...inside.map((name) => workspace[name].dependencies), kept.dependencies)
      kept.dependencies = sorted({ ...needs, ...Object.fromEntries(inside.map((name) => [name, '*'])) })
      kept.bundleDependencies = inside
    }
  }
  return kept
}

const sorted = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)))

const SKIPPED_FOLDERS = /^(node_modules|dist|coverage|storage)$/

function walk(folder, ships = shipsFile, prefix = '') {
  return readdirSync(path.join(folder, prefix), { withFileTypes: true }).flatMap((entry) => {
    const file = path.posix.join(prefix, entry.name)
    if (entry.isDirectory()) return SKIPPED_FOLDERS.test(entry.name) ? [] : walk(folder, ships, file)
    return ships(file) ? [file] : []
  })
}

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))
const writeJson = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

function copyFiles(from, to, files) {
  for (const file of files) {
    mkdirSync(path.dirname(path.join(to, file)), { recursive: true })
    cpSync(path.join(from, file), path.join(to, file))
  }
}

/** The types-only packages' declarations, written by the platform's own TypeScript into `out`: one folder per
 *  package (ui-kit/, sdk/, shared/), each mirroring its package. Only what the public entries reach. */
export function emitDeclarations(out) {
  const config = path.join(out, 'tsconfig.json')
  const files = ['packages/shared/src/index.ts', ...APP_PACKAGES.filter((p) => p.types).map((p) => `${p.folder}/src/index.ts`)]
  writeJson(config, {
    compilerOptions: {
      declaration: true, emitDeclarationOnly: true, jsx: 'react-jsx', module: 'ESNext', moduleResolution: 'bundler',
      target: 'ES2022', strict: true, skipLibCheck: true, lib: ['ES2022', 'DOM', 'DOM.Iterable'], types: [],
      rootDir: path.join(root, 'packages'), outDir: path.join(out, 'declarations'),
    },
    files: files.map((file) => path.join(root, file)),
  })
  const tsc = path.join(root, 'apps/web/node_modules/typescript/bin/tsc')
  if (!existsSync(tsc)) throw new Error('the types-only packages need an installed checkout: run pnpm install first')
  execFileSync(process.execPath, [tsc, '-p', config], { cwd: root, stdio: 'inherit' })
  return path.join(out, 'declarations')
}

const BARE_IMPORT = /\bfrom\s+['"]([^'"./][^'"]*)['"]|\bimport\(\s*['"]([^'"./][^'"]*)['"]\s*\)/g
/** The packages a set of declaration files imports by name, without a subpath: `zod`, `react`, `@scope/name`. */
export function importedPackages(texts) {
  const names = new Set()
  for (const text of texts) for (const [, from, dynamic] of text.matchAll(BARE_IMPORT)) {
    const spec = from ?? dynamic
    names.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
  }
  return [...names].sort()
}

/** The package.json of a types-only package: its own exports, `shared` carried inside, what its declarations
 *  import from the registry as dependencies (at the platform's versions), React as a peer. */
export function typesManifest(pkg, types, imported, workspace) {
  const versions = Object.assign({}, workspace.shared.dependencies, pkg.dependencies)
  const dependencies = Object.fromEntries(imported.filter((name) => name !== 'react' && name !== 'shared').map((name) => {
    if (!versions[name]) throw new Error(`${pkg.name}'s types import ${name}, which neither it nor shared depends on`)
    return [name, versions[name]]
  }))
  const carries = imported.includes('shared')
  return {
    name: pkg.name, version: pkg.version, type: pkg.type,
    types: types.exports['.'].types, exports: types.exports,
    ...(Object.keys(dependencies).length || carries ? { dependencies: sorted({ ...dependencies, ...(carries ? { shared: '*' } : {}) }) } : {}),
    ...(carries ? { bundleDependencies: ['shared'] } : {}),
    peerDependencies: { react: pkg.peerDependencies.react },
  }
}

const declarationFiles = (folder) => (existsSync(folder) ? walk(folder, (file) => file.endsWith('.d.ts')) : [])

export function pack(output) {
  mkdirSync(output, { recursive: true })
  const workspace = Object.fromEntries(Object.entries(WORKSPACE).map(([name, { folder }]) => [name, readJson(path.join(root, folder, 'package.json'))]))
  const staging = mkdtempSync(path.join(tmpdir(), 'featherbase-pack-'))
  const packed = []
  try {
    const declarations = APP_PACKAGES.some((p) => p.types) ? emitDeclarations(staging) : null
    for (const { folder, tarball, types } of APP_PACKAGES) {
      const source = path.join(root, folder)
      const pkg = readJson(path.join(source, 'package.json'))
      const stage = path.join(staging, 'stage', tarball.replace(/\.tgz$/, ''))
      if (types) {
        // ADR 0030 §4: the declarations and the files the types name, never the package's code.
        const own = path.join(declarations, path.basename(folder))
        const files = declarationFiles(own)
        const shared = path.join(declarations, 'shared')
        copyFiles(own, stage, files)
        copyFiles(source, stage, types.ships)
        const texts = (folder, list) => list.map((file) => readFileSync(path.join(folder, file), 'utf8'))
        const ownImports = importedPackages(texts(own, files))
        // What the carried shared's types import is installed with this package too.
        const imported = ownImports.includes('shared') ? importedPackages([...texts(own, files), ...texts(shared, declarationFiles(shared))]) : ownImports
        const manifest = typesManifest(pkg, types, imported, workspace)
        writeJson(path.join(stage, 'package.json'), manifest)
        if (manifest.bundleDependencies) {
          const inside = path.join(stage, 'node_modules', 'shared')
          copyFiles(shared, inside, declarationFiles(shared))
          writeJson(path.join(inside, 'package.json'), { name: 'shared', version: '0.0.0', type: 'module', types: './src/index.d.ts' })
        }
      } else {
        const manifest = packedManifest(pkg, workspace, isApp(pkg) ? readJson(path.join(source, pkg.featherbase ?? 'featherbase.json')) : undefined)
        copyFiles(source, stage, isApp(pkg) ? contractFiles(pkg) : walk(source).filter((file) => file !== 'package.json'))
        writeJson(path.join(stage, 'package.json'), manifest)
        carry(stage, manifest, workspace)
      }
      // npm writes the tarball the same way every time (fixed file times).
      const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', staging], {
        cwd: stage, encoding: 'utf8', env: npmEnvironment(), shell: process.platform === 'win32',
      }))
      renameSync(path.join(staging, filename), path.join(output, tarball))
      packed.push({ name: pkg.name, tarball })
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
  return packed
}

/** The workspace packages a source package carries, copied inside it. */
function carry(stage, manifest, workspace) {
  for (const name of manifest.bundleDependencies ?? []) {
    const from = path.join(root, WORKSPACE[name].folder)
    const inside = path.join(stage, 'node_modules', name)
    const own = workspace[name]
    copyFiles(from, inside, walk(from, WORKSPACE[name].ships).filter((file) => file !== 'package.json'))
    // Its registry dependencies are the carrying package's; a carried sibling is found beside it.
    writeJson(path.join(inside, 'package.json'), { name: own.name, version: '0.0.0', type: own.type, main: own.main })
  }
}

// pnpm hands its settings to scripts as npm_config_* variables; npm warns about each (#692).
const npmEnvironment = () => Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_config_/i.test(key)))

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [output] = process.argv.slice(2)
  if (!output) {
    console.error('usage: pack-app-packages.mjs <output folder>')
    process.exit(1)
  }
  if (!existsSync(path.join(root, 'packages/shared/package.json'))) throw new Error(`not a platform source tree: ${root}`)
  // A client repository's .featherbase/: its shared skills come with the same platform version (#1648).
  // Checked first, so a refusal leaves the tarballs as they were.
  const repo = skillsRepositoryFor(output)
  let plan
  if (repo) {
    try { plan = planSharedSkills({ platform: root, repo }) } catch (error) {
      if (!(error instanceof SharedSkillsError)) throw error
      console.error(`!! ${error.message}`)
      process.exit(1)
    }
  }
  for (const { name, tarball } of pack(path.resolve(output))) console.log(`packed ${name} -> ${path.join(output, tarball)}`)
  if (plan) {
    const { copied, removed } = applySharedSkills(plan, platformCommit())
    console.log(`shared skills -> ${path.join(repo, '.claude', 'skills')}: ${copied.join(', ') || '(none listed)'}${removed.length ? `; removed ${removed.join(', ')}` : ''}`)
  }
}

/** The platform commit packed: FEATHERBASE_SHA when set, else this checkout's, never an enclosing repository's. */
function platformCommit() {
  if (process.env.FEATHERBASE_SHA) return process.env.FEATHERBASE_SHA
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  try { return path.resolve(git('rev-parse', '--show-toplevel')) === path.resolve(root) ? git('rev-parse', 'HEAD') : null } catch { return null }
}
