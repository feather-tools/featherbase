import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { clientNamedBy, InstanceAppError, resolveApp, resolveEntry, rewriteNote } from './instance-apps.mjs'

/** A platform with an example app, and a client's own folder with one app. */
function folders(t) {
  const dir = mkdtempSync(join(tmpdir(), 'instance-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const platform = join(dir, 'platform')
  const root = join(dir, 'acme-apps')
  for (const app of [join(platform, 'example-apps', 'tasker'), join(root, 'board'), join(root, 'apps', 'shelf')]) {
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'featherbase.json'), '{}')
  }
  mkdirSync(join(root, 'notes'))
  return { dir, platform, root, context: { root, platform, client: 'acme' } }
}

const refusal = (reason) => (error) => error instanceof InstanceAppError && reason.test(error.message)

test('a bare path is a folder of the client\'s own folder', (t) => {
  const { root, context } = folders(t)
  assert.deepEqual(resolveApp('board', context), { entry: 'board', folder: join(root, 'board'), own: true, rewrite: undefined })
  assert.equal(resolveApp('apps/shelf', context).folder, join(root, 'apps', 'shelf'))
  assert.equal(resolveApp('./board', context).folder, join(root, 'board'))
})

test('platform:<path> is an app in the platform\'s source', (t) => {
  const { platform, context } = folders(t)
  assert.deepEqual(resolveApp('platform:example-apps/tasker', context), { entry: 'platform:example-apps/tasker', folder: join(platform, 'example-apps', 'tasker'), own: false, rewrite: undefined })
})

test('inside the platform, the client\'s folder is client-apps/<client>/: the same entries resolve', (t) => {
  const { platform } = folders(t)
  const root = join(platform, 'client-apps', 'acme')
  mkdirSync(join(root, 'board'), { recursive: true })
  writeFileSync(join(root, 'board', 'featherbase.json'), '{}')
  const context = { root, platform, client: 'acme' }
  assert.equal(resolveApp('board', context).folder, join(root, 'board'))
  assert.equal(resolveApp('platform:example-apps/tasker', context).folder, join(platform, 'example-apps', 'tasker'))
  assert.deepEqual(resolveApp('client-apps/acme/board', context), { entry: 'client-apps/acme/board', folder: join(root, 'board'), own: true, rewrite: 'board' })
})

test('the older form still resolves, and says how to write it now', (t) => {
  const { root, platform, context } = folders(t)
  const own = resolveApp('client-apps/acme/board', context)
  assert.deepEqual(own, { entry: 'client-apps/acme/board', folder: join(root, 'board'), own: true, rewrite: 'board' })
  assert.equal(rewriteNote(own), 'instance.json names "client-apps/acme/board" in the older form; write "board"')
  // A platform app named by its place in the platform, which the client's folder does not have.
  assert.deepEqual(resolveApp('example-apps/tasker', context), { entry: 'example-apps/tasker', folder: join(platform, 'example-apps', 'tasker'), own: false, rewrite: 'platform:example-apps/tasker' })
  // Another client's prefix is not this client's folder.
  assert.throws(() => resolveApp('client-apps/zeta/board', context), refusal(/has no featherbase.json/))
  // With no client known, the prefix is a plain folder name.
  assert.throws(() => resolveApp('client-apps/acme/board', { root, platform }), refusal(/has no featherbase.json/))
})

test('the client is named only by an entry in the older form', () => {
  assert.equal(clientNamedBy(['platform:example-apps/tasker', 'client-apps/acme/board']), 'acme')
  assert.equal(clientNamedBy(['board', 'platform:example-apps/tasker']), undefined)
  assert.equal(clientNamedBy(undefined), undefined)
})

test('an absolute path is refused', (t) => {
  const { root, context } = folders(t)
  assert.throws(() => resolveApp(join(root, 'board'), context), refusal(/is an absolute path\. Name a folder of the client's folder, as in "todo", or an app of the platform, as in "platform:example-apps\/tasker"/))
  assert.throws(() => resolveApp('platform:/etc', context), refusal(/is an absolute path/))
  assert.throws(() => resolveApp('C:\\apps\\board', context), refusal(/is an absolute path/))
})

test('a path out of the client\'s folder is refused, even to an app that is there', (t) => {
  const { context } = folders(t)
  assert.throws(() => resolveApp('../platform/example-apps/tasker', context), refusal(/leaves the client's folder .*An app of the platform is named "platform:<path>"/))
  assert.throws(() => resolveApp('board/../../platform/example-apps/tasker', context), refusal(/leaves the client's folder/))
  assert.throws(() => resolveApp('..', context), refusal(/leaves the client's folder/))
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
