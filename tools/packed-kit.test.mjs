// What a client repository's tests and server bundles get from the packs (#1675).
//
// A page gets the UI kit's and the SDK's code at run time, from the platform's import map. A component
// test and a server bundle run outside a page: they must get it from the packs. These tests pack once,
// unpack the packs into a made-up client repository the way npm installs them, and take the test tools
// (Vitest, React, jsdom) from the platform's own install, so they need no network.
import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const web = path.join(root, 'apps/web/node_modules')
const kitModules = path.join(root, 'packages/ui-kit/node_modules')
let dir, client

const unpack = (tarball, name) => {
  const into = path.join(client, 'node_modules', name)
  mkdirSync(into, { recursive: true })
  execFileSync('tar', ['-xzf', path.join(dir, '.featherbase', tarball), '-C', into, '--strip-components=1'])
}
const link = (from, name) => {
  const to = path.join(client, 'node_modules', name)
  mkdirSync(path.dirname(to), { recursive: true })
  symlinkSync(realpathSync(path.join(from, name)), to)
}

before(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'packed-kit-'))
  execFileSync(process.execPath, [path.join(root, 'tools/pack-app-packages.mjs'), path.join(dir, '.featherbase')], { cwd: root, stdio: 'pipe' })
  client = path.join(dir, 'board')
  mkdirSync(client, { recursive: true })
  writeFileSync(path.join(client, 'package.json'), JSON.stringify({ name: 'board', private: true, type: 'module' }))
  unpack('featherbase-ui-kit.tgz', '@featherbase/ui-kit')
  unpack('featherbase-sdk.tgz', '@featherbase/sdk')
  unpack('featherbase-app-test-kit.tgz', '@featherbase/app-test-kit')
  for (const name of ['react', 'react-dom', 'vitest', 'jsdom', '@testing-library/react', '@testing-library/dom', 'vite', '@types/react']) link(web, name)
  for (const name of ['lucide-react', '@fontsource-variable/inter', 'xlsx', '@base-ui/react', 'cn']) link(kitModules, name)
  // What npm installs with the test kit for the shared it carries.
  link(path.join(root, 'packages/shared/node_modules'), 'zod')
})
after(() => rmSync(dir, { recursive: true, force: true }))

test("a client's component test renders the real UI kit, with one React, and reaches the SDK", { timeout: 120_000 }, () => {
  writeFileSync(path.join(client, 'vite.config.mjs'), [
    "import { featherbasePackage } from '@featherbase/sdk/vite'",
    "export default { plugins: [featherbasePackage()], test: { environment: 'jsdom', include: ['kit.test.mjs'] } }",
  ].join('\n'))
  writeFileSync(path.join(client, 'kit.test.mjs'), [
    "import { createElement as h } from 'react'",
    "import { render, screen } from '@testing-library/react'",
    "import { expect, test } from 'vitest'",
    "import { ToastProvider, useToast, fmtINR } from '@featherbase/ui-kit'",
    "import { Check } from '@featherbase/ui-kit/icons'",
    "import { ApiError } from '@featherbase/sdk'",
    // useToast reads the provider's context: with two copies of React it throws "Invalid hook call".
    "function Shows() { const toast = useToast(); return h('p', null, typeof toast === 'function' || typeof toast === 'object' ? 'toasts ' + fmtINR(1234567) : 'none') }",
    "test('the kit renders', () => {",
    "  render(h(ToastProvider, null, h(Shows), h(Check, { 'aria-label': 'done' })))",
    "  expect(screen.getByText(/^toasts /)).toBeTruthy()",
    "  expect(document.querySelector('svg')).toBeTruthy()",
    "  expect(new ApiError('Gone', 404, 'NotFoundError')).toBeInstanceOf(Error)",
    "})",
  ].join('\n'))
  const vitest = path.join(realpathSync(path.join(web, 'vitest')), 'vitest.mjs')
  try {
    execFileSync(process.execPath, [vitest, 'run'], { cwd: client, encoding: 'utf8', stdio: 'pipe', env: { ...process.env, CI: '1' } })
  } catch (error) {
    assert.fail(`the client's component test failed:\n${error.stdout}\n${error.stderr}`)
  }
})

test("a client's server bundle formats numbers with the platform's own code", async () => {
  writeFileSync(path.join(client, 'server.mjs'), "import { fmtCount, fmtINR } from '@featherbase/ui-kit'\nconsole.log(JSON.stringify([fmtINR(1234567.8), fmtCount(12345)]))\n")
  const esbuild = createRequire(path.join(realpathSync(path.join(web, 'vite')), 'package.json'))('esbuild')
  const out = path.join(client, 'dist', 'server.mjs')
  await esbuild.build({ absWorkingDir: client, entryPoints: ['server.mjs'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'silent' })
  const printed = JSON.parse(execFileSync(process.execPath, [out], { encoding: 'utf8' }))
  // The platform's own formatters, from its source (tsx resolves shared's imports as the platform does).
  const { tsImport } = await import(pathToFileURL(createRequire(path.join(root, 'apps/server/package.json')).resolve('tsx/esm/api')).href)
  const platform = await tsImport(path.join(root, 'packages/ui-kit/src/format.ts'), import.meta.url)
  assert.deepEqual(printed, [platform.fmtINR(1234567.8), platform.fmtCount(12345)])
})

test("the packed declarations are whole: a client typechecks against every name, with the packs' own files checked too", () => {
  writeFileSync(path.join(client, 'use.ts'), "import * as kit from '@featherbase/ui-kit'\nimport * as sdk from '@featherbase/sdk'\nexport const all = [kit, sdk]\n")
  writeFileSync(path.join(client, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, skipLibCheck: false, module: 'ESNext', moduleResolution: 'bundler', target: 'ES2022', jsx: 'react-jsx', lib: ['ES2022', 'DOM'], types: [] },
    files: ['use.ts'],
  }))
  try {
    execFileSync(process.execPath, [path.join(root, 'apps/web/node_modules/typescript/bin/tsc'), '-p', path.join(client, 'tsconfig.json')], { encoding: 'utf8', stdio: 'pipe' })
  } catch (error) {
    assert.fail(`the packed declarations do not typecheck:\n${error.stdout}${error.stderr}`)
  }
})
