import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { InstanceAppError, RepoNameError, repoNameOf, resolveApp, resolveEntry } from './instance-apps.mjs'

/** A platform with an example app, and a repository of apps of its own. */
function folders(t) {
  const dir = mkdtempSync(join(tmpdir(), 'instance-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const platform = join(dir, 'platform')
  const root = join(dir, 'acme-apps')
  for (const app of [join(platform, 'example-apps', 'tickets'), join(root, 'board'), join(root, 'apps', 'shelf')]) {
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'featherbase.json'), '{}')
  }
  mkdirSync(join(root, 'notes'))
  return { dir, platform, root, context: { root, platform } }
}

const refusal = (reason) => (error) => error instanceof InstanceAppError && reason.test(error.message)

test('a bare path is a folder of the repository', (t) => {
  const { root, context } = folders(t)
  assert.deepEqual(resolveApp('board', context), { entry: 'board', folder: join(root, 'board'), own: true })
  assert.equal(resolveApp('apps/shelf', context).folder, join(root, 'apps', 'shelf'))
  assert.equal(resolveApp('./board', context).folder, join(root, 'board'))
})

test('platform:<path> is an app in the platform\'s source', (t) => {
  const { platform, context } = folders(t)
  assert.deepEqual(resolveApp('platform:example-apps/tickets', context), { entry: 'platform:example-apps/tickets', folder: join(platform, 'example-apps', 'tickets'), own: false })
})

test('inside the platform, the repository is client-apps/<name>/: the same entries resolve', (t) => {
  const { platform } = folders(t)
  const root = join(platform, 'client-apps', 'acme')
  mkdirSync(join(root, 'board'), { recursive: true })
  writeFileSync(join(root, 'board', 'featherbase.json'), '{}')
  const context = { root, platform }
  assert.equal(resolveApp('board', context).folder, join(root, 'board'))
  assert.equal(resolveApp('platform:example-apps/tickets', context).folder, join(platform, 'example-apps', 'tickets'))
})

test('the older form, an address in a platform checkout, is refused with what to write', (t) => {
  const { platform } = folders(t)
  const root = join(platform, 'client-apps', 'acme')
  mkdirSync(join(root, 'board'), { recursive: true })
  writeFileSync(join(root, 'board', 'featherbase.json'), '{}')
  const context = { root, platform }
  assert.throws(() => resolveApp('client-apps/acme/board', context), refusal(/has no featherbase.json .*A folder of the repository is named from its root: write "board"$/))
  assert.throws(() => resolveApp('example-apps/tickets', context), refusal(/has no featherbase.json .*The platform has it: write "platform:example-apps\/tickets"$/))
  // No hint when the platform has no such app either.
  assert.throws(() => resolveApp('example-apps/missing', context), refusal(/has no featherbase.json \(looked in [^)]*\)$/))
})

test('a repository of its own is named by its featherbase-repo.json', (t) => {
  const { root } = folders(t)
  assert.throws(() => repoNameOf(root), (error) => error instanceof RepoNameError && /has no featherbase-repo.json\. Add one at its root naming the repository, as in \{ "name": "acme_apps" \}/.test(error.message))
  writeFileSync(join(root, 'featherbase-repo.json'), JSON.stringify({ name: 'acme' }))
  assert.equal(repoNameOf(root), 'acme')
  for (const [file, reason] of [['{', /is not valid JSON/], ['{}', /declares no "name"/], ['{"name":"Acme-Apps"}', /names the repository "Acme-Apps"\. A name is lowercase letters, digits and _/], ['{"name":"1st"}', /A name is lowercase/]]) {
    writeFileSync(join(root, 'featherbase-repo.json'), file)
    assert.throws(() => repoNameOf(root), (error) => error instanceof RepoNameError && reason.test(error.message), file)
  }
})

test('inside the platform, a repository is named by its folder, and a file there must agree', (t) => {
  const { platform } = folders(t)
  const root = join(platform, 'client-apps', 'acme')
  mkdirSync(root, { recursive: true })
  assert.equal(repoNameOf(root, platform), 'acme')
  writeFileSync(join(root, 'featherbase-repo.json'), JSON.stringify({ name: 'acme' }))
  assert.equal(repoNameOf(root, platform), 'acme')
  writeFileSync(join(root, 'featherbase-repo.json'), JSON.stringify({ name: 'zeta' }))
  assert.throws(() => repoNameOf(root, platform), /names the repository "zeta", but it is kept here as client-apps\/acme\//)
})

test('an absolute path is refused', (t) => {
  const { root, context } = folders(t)
  assert.throws(() => resolveApp(join(root, 'board'), context), refusal(/is an absolute path\. Name a folder of the repository, as in "todo", or an app of the platform, as in "platform:example-apps\/tickets"/))
  assert.throws(() => resolveApp('platform:/etc', context), refusal(/is an absolute path/))
  assert.throws(() => resolveApp('C:\\apps\\board', context), refusal(/is an absolute path/))
})

test('a path out of the repository is refused, even to an app that is there', (t) => {
  const { context } = folders(t)
  assert.throws(() => resolveApp('../platform/example-apps/tickets', context), refusal(/leaves the repository's folder .*An app of the platform is named "platform:<path>"/))
  assert.throws(() => resolveApp('board/../../platform/example-apps/tickets', context), refusal(/leaves the repository's folder/))
  assert.throws(() => resolveApp('..', context), refusal(/leaves the repository's folder/))
  assert.throws(() => resolveApp('platform:../acme-apps/board', context), refusal(/leaves the platform's source/))
  // Going up and back in is still inside.
  assert.equal(resolveApp('notes/../board', context).entry, 'notes/../board')
})

test('a platform: path that is no app of the platform is refused', (t) => {
  const { platform, context } = folders(t)
  assert.throws(() => resolveApp('platform:example-apps/missing', context), refusal(new RegExp(`is not an app of the platform \\(no featherbase.json in ${join(platform, 'example-apps', 'missing').replace(/[\\]/g, '\\\\')}\\)`)))
})

test('a folder with no featherbase.json is refused, naming where it looked', (t) => {
  const { root, context } = folders(t)
  assert.throws(() => resolveApp('notes', context), refusal(/has no featherbase.json \(looked in .*notes\)/))
  assert.throws(() => resolveApp('ghost', context), refusal(/has no featherbase.json/))
  assert.throws(() => resolveApp('', context), refusal(/names no folder/))
  assert.throws(() => resolveApp('platform:', context), refusal(/names no folder/))
  // The entry it refused travels with the reason.
  assert.throws(() => resolveApp('ghost', context), (error) => error.entry === 'ghost')
  // resolveEntry alone does not ask for an app: a file is named the same way.
  assert.equal(resolveEntry('notes/seed.mts', context).folder, join(root, 'notes', 'seed.mts'))
})
