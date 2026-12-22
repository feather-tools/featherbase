import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appRoots, compare, leaks, ownerOf, references } from './check-app-imports.mjs'

const ROOTS = ['client-apps/acme/board', 'example-apps/notes', 'example-apps/tickets']
const found = (file, text) => leaks(file, text, ownerOf(file, ROOTS)).map((h) => [h.line, h.specifier])

test('an app is a folder under the app folders that holds a package.json', () => {
  assert.deepEqual(appRoots([
    'example-apps/notes/package.json', 'example-apps/notes/src/a.ts', 'client-apps/acme/board/package.json',
    'client-apps/acme/instances/board/instance.json', 'test-apps/other/package.json', 'packages/shared/package.json',
    'example-apps/notes/node_modules/x/package.json',
  ]), ['client-apps/acme/board', 'example-apps/notes', 'test-apps/other'])
  assert.equal(ownerOf('example-apps/notes/src/a.ts', ROOTS), 'example-apps/notes')
  assert.equal(ownerOf('client-apps/acme/instances/board/instance.json', ROOTS), undefined)
})

test('imports inside the app, and packages by name, pass', () => {
  assert.deepEqual(found('example-apps/notes/src/pages/Task.tsx', [
    "import { rowHref } from '@featherbase/sdk'",
    "import { Button } from '@featherbase/ui-kit'",
    "import { x } from '../lib/x'",
    "import manifest from '../../featherbase.json'",
    "vi.mock('@featherbase/ui-kit/icons', () => ({}))",
  ].join('\n')), [])
})

test('a relative import that leaves the app fails, whatever it reaches', () => {
  assert.deepEqual(found('example-apps/notes/src/TaskDetail.tsx', [
    "import { rowHref } from '../../../packages/shared/src/app-routes'",
    "import { sql } from '../../../apps/server/src/db'",
    "import { FIELDS } from '../../tickets/src/report-feedback.ts'",
    "import up from '../..'",
  ].join('\n')), [
    [1, '../../../packages/shared/src/app-routes'], [2, '../../../apps/server/src/db'], [3, '../../tickets/src/report-feedback.ts'], [4, '../..'],
  ])
})

test('the forms an import scan misses are read: test mocks, file URLs, paths from the file\'s own folder, stylesheet directives', () => {
  assert.deepEqual(references('a.test.ts', [
    "vi.mock('../../../packages/ui-kit/node_modules/lucide-react', () => ({}))",
    "vi.doMock('./own')",
    "const SHARED = new URL('../../../packages/shared/src/person-scope.ts', import.meta.url).href",
    "const checkout = resolve(import.meta.dirname, '../../../..')",
    "const here = path.join(__dirname, '..', 'fixtures')",
  ].join('\n')).map((r) => r.specifier), ['../../../packages/ui-kit/node_modules/lucide-react', './own', '../../../packages/shared/src/person-scope.ts', '../../../..', '..'])
  assert.deepEqual(found('example-apps/notes/src/style.css', [
    "@import '@featherbase/ui-kit/styles.css' source(none);",
    "@source './';",
    "@source '../../../packages/ui-kit/src';",
    "@source not '../../../packages/ui-kit/src/**/*.stories.tsx';",
    '@import "../../tickets/src/style.css";',
  ].join('\n')), [[3, '../../../packages/ui-kit/src'], [4, '../../../packages/ui-kit/src/**/*.stories.tsx'], [5, '../../tickets/src/style.css']])
})

test('package.json: a file: dependency may name only a packed package; a script may not run a path outside the app', () => {
  const text = JSON.stringify({
    scripts: { build: 'vite build', 'test:frontend': '../../../apps/server/node_modules/.bin/vitest run --config vitest.frontend.config.ts' },
    dependencies: { '@featherbase/ui-kit': 'file:../../packages/ui-kit', react: '^19' },
    devDependencies: { tickets: 'file:../tickets', server: 'file:../../apps/server' },
  }, null, 2)
  assert.deepEqual(found('example-apps/notes/package.json', text).map(([, s]) => s), ['../../../apps/server/node_modules/.bin/vitest', 'file:../../apps/server'])
})

test('a path that only resolves once the file is copied elsewhere still counts', () => {
  // Dash's platform tests are copied into apps/server/test/ before they run.
  assert.deepEqual(found('client-apps/acme/board/platform-test/a.test.ts', "import { sql } from '../../src/db'"), [[1, '../../src/db']])
})

test('known leaks may only go down: a new one fails, and so does a count left too high', () => {
  const baseline = { 'a/x.ts': 2, 'a/gone.ts': 1 }
  assert.deepEqual(compare({ 'a/x.ts': 2 }, { 'a/x.ts': 2 }), [])
  assert.deepEqual(compare({ 'a/x.ts': 3, 'a/new.ts': 1 }, baseline).map((p) => [p.file, p.kind]), [['a/gone.ts', 'lower'], ['a/new.ts', 'new'], ['a/x.ts', 'new']])
  assert.deepEqual(compare({ 'a/x.ts': 1 }, baseline).map((p) => [p.file, p.kind]), [['a/gone.ts', 'lower'], ['a/x.ts', 'lower']])
})

test('a recorded file of a client whose folder has left the checkout is not expected here (#1570)', async () => {
  const { recordedHere } = await import('./check-app-imports.mjs')
  const { mkdtempSync, mkdirSync, rmSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const root = mkdtempSync(join(tmpdir(), 'app-imports-'))
  mkdirSync(join(root, 'client-apps/here'), { recursive: true })
  assert.deepEqual(recordedHere({ 'client-apps/here/a/x.ts': 1, 'client-apps/gone/b/y.ts': 2, 'example-apps/notes/z.ts': 1 }, root),
    { 'client-apps/here/a/x.ts': 1, 'example-apps/notes/z.ts': 1 })
  rmSync(root, { recursive: true, force: true })
})
