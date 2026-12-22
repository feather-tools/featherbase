import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { filesRoot, formerLayout, readSite, referencedFile, referencedFileNames, SiteFileError, siteFile, siteSettings, sitesIn } from './site-file.mjs'

function repository(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'site-file-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true })
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return root
}
const refused = (pattern) => (error) => error instanceof SiteFileError && pattern.test(error.message)

test('a site is one file under sites/, named by its file', (t) => {
  const root = repository(t, { 'sites/dash.json': { packages: ['dash'] }, 'sites/trial.json': { packages: ['dash'] }, 'sites/notes.md': 'not a site' })
  assert.deepEqual(sitesIn(root), ['dash', 'trial'])
  assert.equal(siteFile(root, 'dash'), join(root, 'sites', 'dash.json'))
  assert.deepEqual(sitesIn(repository(t)), [])
})

test('a site file holds its packages, its settings, its environments and its made-up data', (t) => {
  const site = { packages: ['dash', 'platform:example-apps/tickets'], settings: { 'System Settings': { company_name: 'Acme' } }, environments: { dev: { settings: {} }, production: {} }, madeUpData: 'dash/seed.mts' }
  const root = repository(t, { 'sites/dash.json': site })
  assert.deepEqual(readSite(siteFile(root, 'dash')), site)
  assert.deepEqual(siteSettings(readSite(siteFile(root, 'dash'))), { settings: site.settings, environments: site.environments })
})

test('what a site file leaves out is empty, and an apply gets no environments it did not name', (t) => {
  const root = repository(t, { 'sites/bare.json': {} })
  const site = readSite(siteFile(root, 'bare'))
  assert.deepEqual(site, { packages: [], settings: {}, environments: undefined, madeUpData: undefined })
  assert.deepEqual(siteSettings(site), { settings: {} })
})

test('each wrong site file says what to write instead', (t) => {
  const root = repository(t, {
    'sites/apps.json': { apps: ['dash'] },
    'sites/extra.json': { packages: [], notes: 'x' },
    'sites/prod.json': { packages: [], environments: { prod: { settings: {} } } },
    'sites/list.json': { packages: 'dash' },
    'sites/broken.json': '{ "packages": [',
    'sites/array.json': [],
    'sites/seed.json': { madeUpData: true },
  })
  assert.throws(() => readSite(siteFile(root, 'apps')), refused(/names its packages "apps": call the list "packages"/))
  assert.throws(() => readSite(siteFile(root, 'extra')), refused(/has "notes", which a site file does not hold\. It holds "packages", "settings", "environments", "madeUpData"/))
  assert.throws(() => readSite(siteFile(root, 'prod')), refused(/names an environment "prod": it is called "production" now/))
  assert.throws(() => readSite(siteFile(root, 'list')), refused(/"packages" that is not a list of package folders/))
  assert.throws(() => readSite(siteFile(root, 'broken')), refused(/is not valid JSON/))
  assert.throws(() => readSite(siteFile(root, 'array')), refused(/is not a JSON object/))
  assert.throws(() => readSite(siteFile(root, 'seed')), refused(/"madeUpData" that is not the path of a script/))
  assert.throws(() => readSite(siteFile(root, 'gone')), refused(/does not exist/))
})

test('a repository still in the former layout is told what to change', (t) => {
  const root = repository(t, { 'instances/dash/instance.json': { apps: ['dash'] }, 'instances/trial/instance-settings.json': { settings: {} }, 'instances/README.md': 'x' })
  assert.match(formerLayout(root), /keeps its sites the way it did before: a folder each under instances\/ \(dash, trial\)\. A site is now one file, sites\/<site>\.json: "packages" \(instance\.json's "apps"\).*"prod" named "production".*remove instances\//)
  assert.equal(formerLayout(repository(t, { 'sites/dash.json': {} })), undefined)
  assert.equal(formerLayout(repository(t, { 'instances/README.md': 'only notes' })), undefined)
})

test('a site file may name files anywhere in its repository, and nowhere outside it', (t) => {
  const root = repository(t, { 'sites/dash.json': {}, 'docs/privacy-notice.md': 'notice' })
  const file = siteFile(root, 'dash')
  assert.equal(filesRoot(file), root)
  assert.equal(referencedFile(file, '../docs/privacy-notice.md'), join(root, 'docs', 'privacy-notice.md'))
  assert.throws(() => referencedFile(file, '../../elsewhere.md'), refused(/names \.\.\/\.\.\/elsewhere\.md, which is outside its repository/))
  assert.throws(() => referencedFile(file, '/etc/passwd'), refused(/outside its repository/))
  // A settings file kept anywhere else reads beside itself, as before.
  assert.equal(filesRoot(join(root, 'docs', 'export.json')), join(root, 'docs'))
})

test('the files a site file names are found wherever its settings name them', () => {
  const site = { settings: { 'System Settings': { privacy_notice: { file: '../docs/notice.md' }, company_name: 'Acme' } }, environments: { dev: { settings: { 'Sign In Method': [{ row_id: 'g', help: { file: '../docs/help.md' } }] } } } }
  assert.deepEqual(referencedFileNames(site), ['../docs/notice.md', '../docs/help.md'])
  assert.deepEqual(referencedFileNames({ settings: { x: { file: 'a', other: 1 } } }), [])
})

test('a file named through a link out of the repository, or a folder, is refused', (t) => {
  const outside = repository(t, { 'secret.md': 'not yours' })
  const root = repository(t, { 'sites/dash.json': {}, 'docs/real.md': 'notice' })
  symlinkSync(join(outside, 'secret.md'), join(root, 'docs', 'link.md'))
  const file = siteFile(root, 'dash')
  assert.throws(() => referencedFile(file, '../docs/link.md'), refused(/names \.\.\/docs\/link\.md, which is outside its repository/))
  assert.throws(() => referencedFile(file, '..'), refused(/names \.\., which is not a file/))
  assert.throws(() => referencedFile(file, '../docs'), refused(/names \.\.\/docs, which is not a file/))
  assert.equal(referencedFile(file, '../docs/real.md'), join(root, 'docs', 'real.md'))
})
