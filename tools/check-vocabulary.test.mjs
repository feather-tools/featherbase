import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inScope, scan, RETIRED_WORDS } from './check-vocabulary.mjs'

// Built at runtime so this file does not itself trip the repository scan.
const D = ['De', 'sk'].join('')

test('the retired list names the word and its replacement', () => {
  assert.deepEqual(RETIRED_WORDS.map((w) => [w.word, w.replacement]), [[D, 'Admin'], ['package (for an app)', 'app']])
})

test('the retired word is flagged as a whole word in any case, with line and replacement', () => {
  const hits = scan(`intro\nlocked in the ${D}\n${D.toUpperCase()} saves\n${D.toLowerCase()}`)
  assert.deepEqual(hits.map((h) => [h.line, h.word, h.replacement]), [
    [2, D, 'Admin'],
    [3, D, 'Admin'],
    [4, D, 'Admin'],
  ])
  assert.equal(hits[0].text, `locked in the ${D}`)
})

test('longer words that contain it are not flagged', () => {
  assert.deepEqual(scan(`${D}top app, ${D}s, Stand${D.toLowerCase()}`), [])
})

test("Frappe's own Desk, the Help Desk product and the glossary's former-name line pass", () => {
  assert.deepEqual(scan(`looks like Frappe's ${D}`), [])
  assert.deepEqual(scan(`Frappes ${D} SPA`), [])
  assert.deepEqual(scan(`the Help ${D} app`), [])
  assert.deepEqual(scan(`the Help${D} app`), [])
  assert.deepEqual(scan(`the printer's service ${D.toLowerCase()}`), [])
  assert.deepEqual(scan(`**Admin** (formerly Frappe's "${D}")`), [])
})

test('a line carrying a vocabulary-allow comment passes', () => {
  assert.deepEqual(scan(`${D} SPA <!-- vocabulary-allow: upstream -->`), [])
  assert.deepEqual(scan(`// ${D} here vocabulary-allow`), [])
})

// ADR 0033 (#1628): what people open is an app. Only phrases that can mean nothing else are refused.
test('"package" for an app is flagged, with "app" to use instead', () => {
  for (const line of [
    "a package's page", 'A package’s list', "the package's own screens", "two packages' rules", 'on a package page',
    'any package can place it', 'another package adds one', 'Rules From Other Packages', 'no package adds a rule',
  ]) {
    assert.deepEqual(scan(line).map((h) => [h.line, h.word, h.replacement]), [[1, 'package (for an app)', 'app']], line)
  }
})

test('a phrase broken over two lines is flagged once, on the line it starts', () => {
  assert.deepEqual(scan("// the same one a package's\n// page shows").map((h) => h.line), [1])
  assert.deepEqual(scan(' * whoever, in any\n * package, asks').map((h) => h.line), [1])
  assert.deepEqual(scan("intro\non any package's page").map((h) => h.line), [2])
})

test('an npm or built package, a file or a name in code passes', () => {
  for (const line of [
    '"packages": ["dash"]', 'packages/ui-kit/src/index.ts', 'the npm package', "a package's visibility on GHCR",
    'runtime-packages.ts', "each package's package.json", 'adr/0030-packages-and-modules.md', 'const packages = new Map()',
    "On GitHub's package page <!-- vocabulary-allow: GitHub's own page -->",
  ]) {
    assert.deepEqual(scan(line), [], line)
  }
})

test('an archived change keeps the words it was written with', () => {
  assert.deepEqual(scan("a package's page", 'openspec/changes/archive/x/proposal.md'), [])
  assert.equal(scan(`the ${D}`, 'openspec/changes/archive/x/proposal.md').length, 1)
  assert.equal(scan("a package's page", 'openspec/specs/x/spec.md').length, 1)
})

test('scope: app sources, the UI kit and SDK, every app folder, openspec, docs and root markdown, minus the allowlisted files', () => {
  for (const f of ['apps/web/src/index.css', 'apps/server/src/a/b.ts', 'openspec/changes/x/design.md', 'docs/VISION.md', 'README.md', 'CLAUDE.md', 'client-apps/x/y/README.md', 'client-apps/x/CLAUDE.md', 'packages/ui-kit/src/Board.tsx', 'packages/sdk/vite.mjs', 'example-apps/tickets/src/server.ts', 'test-apps/visits/client/main.js']) {
    assert.equal(inScope(f), true, f)
  }
  for (const f of ['CONTEXT.md', 'apps/web/e2e/a.spec.ts', 'tools/x.mjs', 'apps/web/README.md', 'sub/README.md', 'packages/shared/src/x.ts']) {
    assert.equal(inScope(f), false, f)
  }
})
