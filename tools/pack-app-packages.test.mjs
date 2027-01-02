import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as packing from './pack-app-packages.mjs'
import { APP_PACKAGES, carried, contractFiles, importedPackages, packedManifest, shipsFile, typesManifest, WORKSPACE } from './pack-app-packages.mjs'

const SCRIPT = fileURLToPath(new URL('./pack-app-packages.mjs', import.meta.url))
const root = path.resolve(path.dirname(SCRIPT), '..')
const shared = { name: 'shared', type: 'module', main: 'src/index.ts', dependencies: { zod: '^4.6.7' }, devDependencies: { vitest: '^5' } }
const server = { name: 'server', type: 'module', dependencies: { hono: '^4', shared: 'workspace:*' }, devDependencies: { vitest: '^5' } }
const workspace = { shared, server }

test('the packages an app may depend on are the UI kit, the SDK, the test kit and the Tickets contract', () => {
  assert.deepEqual(APP_PACKAGES.map((p) => [p.folder, p.tarball]), [
    ['packages/ui-kit', 'featherbase-ui-kit.tgz'],
    ['packages/sdk', 'featherbase-sdk.tgz'],
    ['packages/app-test-kit', 'featherbase-app-test-kit.tgz'],
    ['example-apps/tickets', 'tickets.tgz'],
  ])
})

test('the UI kit and the SDK ship types, the kit its one code file, and only the exports a package may use (ADR 0037 §4, #1675)', () => {
  const [kit, sdk] = APP_PACKAGES
  assert.deepEqual(kit.types.exports, {
    // Outside a page (a server bundle) the kit's name has code for its formatters only.
    '.': { types: './src/index.d.ts', default: './src/format.mjs' },
    './theme.css': './src/theme.css',
  })
  assert.deepEqual(sdk.types.exports, { '.': { types: './src/index.d.ts' }, './vite': { types: './vite.d.mts', default: './vite.mjs' } })
  assert.ok(!APP_PACKAGES.slice(2).some((p) => p.types), 'the test kit and Tickets ship source')
})

test("every subpath the UI kit exports is packed, or named as the platform's own (#1675)", () => {
  const own = Object.keys(JSON.parse(readFileSync(path.join(root, 'packages/ui-kit/package.json'), 'utf8')).exports)
  const packedNames = Object.keys(APP_PACKAGES[0].types.exports)
  const platformOnly = packing.KIT_PLATFORM_ONLY ?? []
  assert.deepEqual(own.filter((name) => !packedNames.includes(name) && !platformOnly.includes(name)), [], 'a new subpath of the kit must be packed or named platform-only')
  // validate refuses both to a package: ./icons has no run-time module, and a page would bundle its own copy of ./format.
  for (const name of ['./icons', './format']) assert.ok(!packedNames.includes(name) && platformOnly.includes(name), name)
  // A name kept here after its subpath went is a stale list, not a decision.
  assert.deepEqual(platformOnly.filter((name) => !own.includes(name)), [], 'every platform-only name is a subpath the kit still exports')
})

// The source files an entry reaches through local imports, read from the source, not from what TypeScript wrote.
function reachedSources(entry) {
  const reached = new Set()
  const resolve = (from, spec) => {
    const base = path.join(path.dirname(from), spec).replace(/\.(js|mjs|ts|tsx)$/, '')
    return [`${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts'), path.join(base, 'index.tsx')].find((file) => { try { return readFileSync(file) && true } catch { return false } })
  }
  const visit = (file) => {
    if (reached.has(file)) return
    reached.add(file)
    const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '') // comments name no imports
    for (const [, spec] of text.matchAll(/(?:\bfrom|\bimport\(?)\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const found = resolve(file, spec)
      assert.ok(found, `${path.relative(root, file)} imports ${spec}, which is no source file`)
      visit(found)
    }
  }
  visit(entry)
  return [...reached]
}

test('every source file a types-only package reaches is a root of the declaration emit, wherever it sits (#1680)', () => {
  const roots = packing.declarationRoots?.() ?? []
  const entries = ['packages/shared/src/index.ts', 'packages/ui-kit/src/index.ts', 'packages/sdk/src/index.ts'].map((file) => path.join(root, file))
  const missing = [...new Set(entries.flatMap(reachedSources))].filter((file) => !roots.includes(file)).map((file) => path.relative(root, file))
  assert.deepEqual(missing, [], 'a file reached only through an import is not always written by TypeScript 7')
  assert.ok(roots.includes(path.join(root, 'packages/ui-kit/hierarchy/index.ts')), 'a folder beside src is covered')
  assert.ok(!roots.some((file) => /[/\\](look-kit|node_modules)[/\\]/.test(file)), 'no look kit, no installed packages')
})

test('a checksum of a platform file reads the same whatever line endings the checkout has', () => {
  assert.equal(packing.textDigest?.('one\r\ntwo\r\n'), packing.textDigest?.('one\ntwo\n'))
  assert.match(packing.textDigest?.('one\n') ?? '', /^[0-9a-f]{64}$/)
})

test("a types-only package lists what its types import, at the platform's versions, and carries `shared`", () => {
  const pkg = { name: '@featherbase/ui-kit', version: '0.1.0', private: true, type: 'module', dependencies: { 'lucide-react': '1.50.0', '@fontsource-variable/inter': '5.3.0', shared: 'workspace:*' }, peerDependencies: { react: '^19.0.0', tailwindcss: '^4.0.0' } }
  const types = { exports: { '.': { types: './src/index.d.ts' } }, ships: [] }
  assert.deepEqual(typesManifest(pkg, types, ['lucide-react', 'react', 'shared', 'zod'], workspace), {
    name: '@featherbase/ui-kit', version: '0.1.0', type: 'module',
    types: './src/index.d.ts', exports: { '.': { types: './src/index.d.ts' } },
    dependencies: { 'lucide-react': '1.50.0', shared: '*', zod: '^4.6.7' },
    bundleDependencies: ['shared'],
    peerDependencies: { react: '^19.0.0' },
  })
  assert.throws(() => typesManifest(pkg, types, ['left-pad'], workspace), /import left-pad/)
  assert.deepEqual(importedPackages([`import { type ReactNode } from 'react';\nimport type { z } from "zod";\nexport { x } from './x';\ntype T = import('@scope/name/sub').T`]), ['@scope/name', 'react', 'zod'])
})

test('a package that does not use `shared` carries nothing extra', () => {
  const packed = packedManifest({ name: 'x', version: '1.0.0', private: true, dependencies: { a: '1' } }, workspace)
  assert.deepEqual(packed, { name: 'x', version: '1.0.0', dependencies: { a: '1' } })
})

test('an app is packed as its contract only: its exports, no dependencies, no scripts, at the version its featherbase.json states', () => {
  const packed = packedManifest({
    name: 'tickets', private: true, type: 'module', featherbase: 'featherbase.json', files: ['dist'],
    exports: { './report-feedback': './src/report-feedback.ts' },
    scripts: { build: 'vite build' }, dependencies: { react: '^19' }, devDependencies: { vite: '^8' },
  }, workspace, { name: 'tickets', version: '0.2.29' })
  assert.deepEqual(packed, {
    name: 'tickets', version: '0.2.29', type: 'module',
    exports: { './report-feedback': './src/report-feedback.ts' },
  })
  assert.deepEqual(contractFiles({ exports: { './report-feedback': './src/report-feedback.ts', './x': { default: './src/x.ts' } } }), ['src/report-feedback.ts', 'src/x.ts'])
})

test('the test kit carries the server and, through it, shared, with what both need to run', () => {
  const kit = { name: '@featherbase/app-test-kit', version: '0.1.0', private: true, dependencies: { 'feather-testing-postgres': '0.4.0', server: 'workspace:*' }, peerDependencies: { vitest: '^5' } }
  assert.deepEqual(carried(kit, workspace), ['server', 'shared'])
  assert.deepEqual(packedManifest(kit, workspace), {
    name: '@featherbase/app-test-kit', version: '0.1.0',
    dependencies: { 'feather-testing-postgres': '0.4.0', hono: '^4', server: '*', shared: '*', zod: '^4.6.7' },
    peerDependencies: { vitest: '^5' },
    bundleDependencies: ['server', 'shared'],
  })
})

test('the server ships what runs it and its test harness, not its own tests', () => {
  const ships = WORKSPACE.server.ships
  for (const f of ['src/index.ts', 'src/sources/registry.ts', 'migrations/0001_x.sql', 'seeds/a.json', 'test/pg-test-shared.ts', 'test/global-setup.ts', 'test/fixtures.ts']) assert.ok(ships(f), f)
  for (const f of ['test/api.test.ts', 'test/scenarios/a.test.ts', 'test/import/a.csv', 'scripts/x.ts', 'Dockerfile', 'vitest.config.ts', 'storage/x', 'node_modules/a/b.js']) assert.ok(!ships(f), f)
})

test('source ships; tests, stories, installed modules and build output do not', () => {
  for (const f of ['src/index.ts', 'src/Button.tsx', 'src/styles.css', 'hierarchy/index.ts', 'look-kit/README.md', 'package.json']) assert.ok(shipsFile(f), f)
  for (const f of ['src/Button.stories.tsx', 'src/a.test.ts', 'test/a.test.ts', 'node_modules/x/index.js', 'dist/a.js', 'coverage/x', 'vitest.config.ts', 'tsconfig.json']) assert.ok(!shipsFile(f), f)
})

test('packing writes one tarball per package, the same bytes each time', { timeout: 120_000 }, () => {
  const out = mkdtempSync(path.join(tmpdir(), 'pack-app-packages-'))
  try {
    const pack = (dir, env = process.env) => { execFileSync('node', [SCRIPT, path.join(out, dir)], { cwd: root, stdio: 'pipe', env }); return path.join(out, dir) }
    const first = pack('a')
    // The second stages in a temp folder on another filesystem (/dev/shm, its own mount on Linux), as on a
    // machine whose /tmp is tmpfs and whose repository is not: a tarball can't be renamed across (#1884).
    const second = pack('b', existsSync('/dev/shm') ? { ...process.env, TMPDIR: '/dev/shm' } : process.env)
    assert.deepEqual(readdirSync(first).sort(), ['featherbase-app-test-kit.tgz', 'featherbase-sdk.tgz', 'featherbase-ui-kit.tgz', 'tickets.tgz'])
    for (const name of readdirSync(first)) assert.ok(readFileSync(path.join(first, name)).equals(readFileSync(path.join(second, name))), `${name} differs between two runs`)
    for (const [tarball, own] of [['featherbase-ui-kit.tgz', ['package/src/theme.css', 'package/src/format.mjs']], ['featherbase-sdk.tgz', ['package/vite.mjs', 'package/vite.d.mts', 'package/agent/SKILL.md']]]) {
      const listed = execFileSync('tar', ['-tzf', path.join(first, tarball)], { encoding: 'utf8' }).split('\n').filter(Boolean)
      assert.ok(listed.includes('package/src/index.d.ts'), `${tarball}: its types`)
      assert.ok(listed.includes('package/node_modules/shared/src/index.d.ts'), `${tarball}: shared's types are carried inside`)
      // ADR 0037 §4: a client repository holds no platform runtime code, only types (and the preset its build runs).
      // ADR 0037 §4: a client repository holds no platform runtime code, only types, the guide for agents, the preset its build
      // runs, and the kit's one pure file of formatters, for server bundles (#1675).
      assert.deepEqual(listed.filter((f) => !f.endsWith('.d.ts')).sort(), ['package/node_modules/shared/package.json', 'package/package.json', ...own].sort(), tarball)
    }
    // One public list (22-Dec-2026): every part of the kit is in its types, the hierarchy included.
    const kitTypes = execFileSync('tar', ['-tzf', path.join(first, 'featherbase-ui-kit.tgz')], { encoding: 'utf8' }).split('\n')
    for (const f of ['package/src/DrillPane.d.ts', 'package/src/Grid.d.ts', 'package/src/icons.d.ts', 'package/hierarchy/index.d.ts']) assert.ok(kitTypes.includes(f), f)
    const kit = execFileSync('tar', ['-tzf', path.join(first, 'featherbase-app-test-kit.tgz')], { encoding: 'utf8' }).split('\n')
    // The test kit carries the kit's and the SDK's source: a client's component tests run the real thing (#1675).
    for (const f of ['package/platform/ui-kit/src/index.ts', 'package/platform/ui-kit/package.json', 'package/platform/sdk/src/index.ts']) assert.ok(kit.includes(f), f)
    assert.ok(!kit.some((f) => /^package\/platform\/.*\.(stories|test)\./.test(f)), 'no stories or tests')
    const kitManifest = JSON.parse(execFileSync('tar', ['-xzOf', path.join(first, 'featherbase-ui-kit.tgz'), 'package/package.json'], { encoding: 'utf8' }))
    assert.deepEqual(Object.keys(kitManifest.featherbasePlatform?.sources ?? {}), ['packages/shared/src/dates.ts', 'packages/ui-kit/src/format.ts'], 'the pack records which files its code was made from')
    for (const f of ['package/vitest.mjs', 'package/node_modules/server/src/index.ts', 'package/node_modules/server/test/pg-test-shared.ts', 'package/node_modules/shared/src/index.ts']) assert.ok(kit.includes(f), f)
    assert.ok(kit.some((f) => f.startsWith('package/node_modules/server/migrations/')), 'migrations')
    assert.deepEqual(execFileSync('tar', ['-tzf', path.join(first, 'tickets.tgz')], { encoding: 'utf8' }).split('\n').filter(Boolean).sort(), ['package/package.json', 'package/src/report-feedback.ts'])
  } finally {
    rmSync(out, { recursive: true, force: true })
  }
})

// TypeScript 7 does not reliably write a declaration for a file it reaches only through an import: under
// load, a pack quietly left out Skeleton, cx, icons and most of shared (#1680). Every source file is a root,
// and the pack keeps what the public entries reach.
test('every source file of the types-only packages is a root of the declaration emit, never a test or a story', () => {
  const roots = packing.declarationRoots?.() ?? []
  for (const file of ['packages/ui-kit/src/index.ts', 'packages/ui-kit/src/cx.ts', 'packages/ui-kit/src/icons.ts', 'packages/shared/src/dates.ts', 'packages/sdk/src/index.ts'])
    assert.ok(roots.includes(path.join(root, file)), file)
  assert.ok(!roots.some((file) => /\.(test|stories)\.[jt]sx?$|\.d\.ts$/.test(file)), 'no tests, stories or declarations')
})

test('a pack keeps the declarations its entries reach, and refuses one that imports a file TypeScript did not write', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'reached-'))
  try {
    const write = (file, text) => { mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); writeFileSync(path.join(dir, file), text) }
    write('src/index.d.ts', "export { a } from './a';\nexport type { B } from './b/index.js';\nimport type { Z } from 'zod';\nimport './side';\n")
    write('src/side.d.ts', 'export {};\n')
    write('src/a.d.ts', "import { c } from './deep/c';\nexport declare const a: typeof c;\n")
    write('src/deep/c.d.ts', 'export declare const c: number;\n')
    write('src/b/index.d.ts', 'export type B = string;\n')
    write('src/private.d.ts', 'export declare const hidden: number;\n')
    assert.deepEqual(packing.reachedDeclarations(dir, ['src/index.d.ts']), ['src/a.d.ts', 'src/b/index.d.ts', 'src/deep/c.d.ts', 'src/index.d.ts', 'src/side.d.ts'])
    rmSync(path.join(dir, 'src/deep/c.d.ts'))
    assert.throws(() => packing.reachedDeclarations(dir, ['src/index.d.ts']), /src\/a\.d\.ts imports \.\/deep\/c, whose declaration TypeScript did not write: nothing was packed/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
