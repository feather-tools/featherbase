// Some places copy tools/ files one by one: a test fixture's copy of the checkout, the image's
// stages, the image check's triggers and the deploy's watch paths. A file one of them names that
// imports another tools/ file needs that one named too, or it stops with "Cannot find module" only
// where it runs (#1649: dev.mjs began importing shared-skills.mjs). This follows each named file's
// local imports and checks each list names them all.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = (file) => readFileSync(path.join(root, file), 'utf8')

/** Every tools/ file a tools/ file needs to run: its local imports, theirs in turn. */
function needs(file, seen = new Set()) {
  if (seen.has(file)) return seen
  seen.add(file)
  for (const [, , local] of read(`tools/${file}`).matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*)(['"])\.\/([\w.-]+\.mjs)\1/g)) needs(local, seen)
  return seen
}
const missing = (named) => [...new Set([...named].flatMap((file) => [...needs(file)]))].filter((file) => !named.has(file)).sort()
const toolsIn = (text) => new Set([...text.matchAll(/tools\/([\w.-]+\.mjs)/g)].map(([, file]) => file))

test("the reset fixture copies what the CLI imports, so a new import is copied too", async () => {
  // reset-fixture.mjs connects to Postgres on import only through its functions; reading its list is safe.
  const { toolsNeeded } = await import('./reset-fixture.mjs')
  const copied = toolsNeeded('featherbase.mjs')
  for (const file of ['dev.mjs', 'shared-skills.mjs', 'site-file.mjs', 'instance-apps.mjs']) assert.ok(copied.has(file), file)
  assert.deepEqual(missing(copied), [])
})

test("each of the image's stages copies every tools file the files it copies import", () => {
  for (const line of read('apps/server/Dockerfile').split('\n').filter((line) => /^COPY\s.*\btools\//.test(line)))
    assert.deepEqual(missing(toolsIn(line)), [], line)
})

test("the image check runs when any tools file the image copies changes", () => {
  const triggers = toolsIn(read('.github/workflows/image-check.yml'))
  const copied = toolsIn(read('apps/server/Dockerfile').split('\n').filter((line) => /^COPY\s/.test(line)).join('\n'))
  assert.deepEqual([...copied].filter((file) => !triggers.has(file)).sort(), [], 'a file the image copies is a trigger')
  assert.deepEqual(missing(triggers), [])
})

test("the deploy's watch paths name every tools file the image's tools import", () => {
  const block = read('docs/DEPLOY.md').match(/\*\*Watch paths\*\*[\s\S]*?```text\n([\s\S]*?)```/)
  assert.ok(block, 'DEPLOY.md lists its watch paths in one block')
  assert.deepEqual(missing(toolsIn(block[1])), [])
})
