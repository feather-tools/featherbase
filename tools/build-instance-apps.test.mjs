import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { copyShipped, copySite, instanceInClientFolder } from './build-instance-apps.mjs'

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), 'instance-apps-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('an image holds only what an app ships, in a folder per version', (t) => {
  const dir = scratch(t)
  const app = join(dir, 'app')
  mkdirSync(join(app, 'dist'), { recursive: true })
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: '@x/board' }))
  writeFileSync(join(app, 'featherbase.json'), JSON.stringify({ name: 'board', version: '1.2.3' }))
  writeFileSync(join(app, 'dist/server.mjs'), '')
  writeFileSync(join(app, 'README.md'), 'not shipped')
  mkdirSync(join(app, 'src'))
  const { name, version, target } = copyShipped(app, join(dir, 'out'))
  assert.deepEqual([name, version], ['board', '1.2.3'])
  assert.equal(target, join(dir, 'out/instance-apps/board-1.2.3'))
  assert.ok(existsSync(join(target, 'dist/server.mjs')))
  assert.ok(!existsSync(join(target, 'README.md')))
  assert.ok(!existsSync(join(target, 'src')))
})


test('in a client\'s own repository, its apps are found there and the platform\'s example apps in the platform', (t) => {
  const dir = scratch(t)
  const repo = join(dir, 'acme-apps')
  const platform = join(dir, 'platform')
  for (const app of [join(repo, 'board'), join(platform, 'example-apps/tickets')]) {
    mkdirSync(app, { recursive: true })
    writeFileSync(join(app, 'featherbase.json'), JSON.stringify({ name: app.split('/').at(-1) }))
  }
  mkdirSync(join(repo, 'sites'), { recursive: true })
  writeFileSync(join(repo, 'sites/main.json'), JSON.stringify({ packages: ['board', 'platform:example-apps/tickets'] }))
  writeFileSync(join(repo, 'featherbase-repo.json'), JSON.stringify({ name: 'acme' }))
  const instance = instanceInClientFolder('acme/main', repo, platform)
  assert.deepEqual(instance.apps.map((app) => [app.name, app.root]), [['board', join(repo, 'board')], ['tickets', join(platform, 'example-apps/tickets')]])
  assert.equal(instance.settingsFile, join(repo, 'sites/main.json'))
  // The image is built for the name the repository declares, not another.
  assert.throws(() => instanceInClientFolder('zeta/main', repo, platform), /is the repository "acme" \(its featherbase-repo.json\), not "zeta"/)
})

test('a site or a package that is not there is named', (t) => {
  const dir = scratch(t)
  mkdirSync(join(dir, 'sites'), { recursive: true })
  writeFileSync(join(dir, 'sites/main.json'), JSON.stringify({ packages: ['board'] }))
  writeFileSync(join(dir, 'featherbase-repo.json'), JSON.stringify({ name: 'acme' }))
  assert.throws(() => instanceInClientFolder('acme/other', dir, dir), /No site "acme\/other" in .*\(looked for sites\/other\.json\)\. It has: acme\/main/)
  assert.throws(() => instanceInClientFolder('acme/main', dir, dir), /acme\/main: sites\/main\.json lists board, which has no featherbase.json/)
})

test('an image holds the site file where the deploy reads it, and each file it names beside it', (t) => {
  const dir = scratch(t)
  const repo = join(dir, 'acme-apps')
  mkdirSync(join(repo, 'sites'), { recursive: true })
  mkdirSync(join(repo, 'docs'), { recursive: true })
  const site = { packages: ['board'], settings: { 'System Settings': { privacy_notice: { file: '../docs/privacy-notice.md' } } } }
  writeFileSync(join(repo, 'sites/main.json'), JSON.stringify(site))
  writeFileSync(join(repo, 'sites/other.json'), JSON.stringify({ packages: ['board'] }))
  writeFileSync(join(repo, 'docs/privacy-notice.md'), 'We keep your name.')
  writeFileSync(join(repo, 'docs/setup.md'), 'not shipped')
  const out = join(dir, 'out')
  copySite({ client: 'acme', instance: 'main', settingsFile: join(repo, 'sites/main.json') }, out)
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'client-apps/acme/sites/main.json'), 'utf8')), site)
  assert.equal(readFileSync(join(out, 'client-apps/acme/docs/privacy-notice.md'), 'utf8'), 'We keep your name.')
  assert.ok(!existsSync(join(out, 'client-apps/acme/sites/other.json')))
  assert.ok(!existsSync(join(out, 'client-apps/acme/docs/setup.md')))
  // A file it names that is not there stops the build, not the deploy.
  writeFileSync(join(repo, 'sites/main.json'), JSON.stringify({ packages: ['board'], settings: { 'System Settings': { privacy_notice: { file: '../docs/gone.md' } } } }))
  assert.throws(() => copySite({ client: 'acme', instance: 'main', settingsFile: join(repo, 'sites/main.json') }, join(dir, 'out2')), /sites\/main\.json names \.\.\/docs\/gone\.md, which does not exist/)
})
