// `pnpm prototype` (#2034): the parts of the command that decide something, without starting a site.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { EventEmitter } from 'node:events'
import { DEFAULT_SITE, PrototypeError, freePorts, oneFile, siteStopper, parseCommand, prototypeNames, prototypePath, scratchSite } from './prototype.mjs'

test('with nothing said, the site is the made-up one and no prototype is named', () => {
  assert.deepEqual(parseCommand([]), { name: undefined, site: DEFAULT_SITE, clientFolder: undefined, watch: undefined, check: false, file: false })
})

test('a name, a site, a client folder, an app to watch and both looks are read', () => {
  assert.deepEqual(parseCommand(['visits', '--site', 'some_client/main', '--client-folder', '../theirs', '--watch', 'tickets', '--check', '--file']), {
    name: 'visits', site: 'some_client/main', clientFolder: '../theirs', watch: 'tickets', check: true, file: true,
  })
})

test('a mistake in the command is refused in words', () => {
  assert.throws(() => parseCommand(['--chek']), { name: 'Error', message: 'Unknown option --chek' })
  assert.throws(() => parseCommand(['a', 'b']), /Name one prototype/)
  assert.throws(() => parseCommand(['--site']), /--site takes a site/)
  assert.throws(() => parseCommand(['--check']), (error) => error instanceof PrototypeError && /name it, as in pnpm prototype starter --check/.test(error.message))
  assert.throws(() => parseCommand(['--file']), /pnpm prototype starter --file/)
})

test('the prototypes of a checkout are the files in its prototypes folder', () => {
  const base = mkdtempSync(join(tmpdir(), 'prototype-names-'))
  assert.deepEqual(prototypeNames(base), [])
  mkdirSync(join(base, 'apps/web/src/prototypes'), { recursive: true })
  for (const file of ['visits.tsx', 'starter.tsx', 'notes.md']) writeFileSync(join(base, 'apps/web/src/prototypes', file), '')
  assert.deepEqual(prototypeNames(base), ['starter', 'visits'])
})

test('this checkout has the starter to copy', () => {
  assert.ok(prototypeNames().includes('starter'))
})

test('a prototype is shown inside the Admin; without one, the site opens at its start', () => {
  assert.equal(prototypePath('store visits'), '/featherbase/admin/prototype/store%20visits')
  assert.equal(prototypePath(undefined), '/')
})

test('a checkout gets its own database and ports, the same each time, with the login it already uses', () => {
  const one = scratchSite('/work/one', 'postgres://me:secret@db.test:5544/featherbase?sslmode=disable')
  const again = scratchSite('/work/one', 'postgres://me:secret@db.test:5544/featherbase?sslmode=disable')
  const two = scratchSite('/work/two')
  assert.deepEqual(one, again)
  assert.match(one.databaseUrl, /^postgres:\/\/me:secret@db\.test:5544\/featherbase_prototype_[0-9a-f]{8}$/)
  assert.match(two.databaseUrl, /^postgres:\/\/postgres:postgres@127\.0\.0\.1:5432\/featherbase_prototype_[0-9a-f]{8}$/)
  assert.notEqual(one.databaseUrl.split('/').pop(), two.databaseUrl.split('/').pop())
  for (const site of [one, two]) assert.ok(site.firstPort >= 5400 && site.firstPort < 6200 && site.firstPort % 2 === 0)
})

test('the ports are the first free pair from the checkout\'s own', async () => {
  const taken = new Set([5400, 5403])
  assert.deepEqual(await freePorts(5400, async (port) => !taken.has(port)), { web: 5404, api: 5405 })
  await assert.rejects(freePorts(5400, async () => false), /No two free ports from 5400 to 5600/)
})

test('the one file holds the styles, the recording and the script, and text inside them cannot end it early', () => {
  const file = oneFile({ title: 'Prototype: visits', css: 'a{}</style>', script: 'x="</script>"', recording: '{"note":"</script></SCRIPT><!--<script>"}' })
  assert.ok(!file.includes('<!--'))
  assert.equal(file.match(/<\/script>/gi).length, 2)
  assert.equal(file.match(/<\/style>/g).length, 1)
  assert.ok(file.indexOf('__PROTOTYPE_RECORDING__') < file.indexOf('type="module"'))
  assert.match(file, /<title>Prototype: visits<\/title>/)
})

test('another site of the same checkout gets another database', () => {
  const made = scratchSite('/work/one')
  assert.deepEqual(scratchSite('/work/one', undefined, DEFAULT_SITE), made)
  assert.notEqual(scratchSite('/work/one', undefined, 'some_client/main').databaseUrl, made.databaseUrl)
})

test('a port browsers refuse is never the site\'s', async () => {
  assert.deepEqual(await freePorts(6000, async () => true), { web: 6002, api: 6003 })
})

const fakeSite = () => Object.assign(new EventEmitter(), { exitCode: null, signals: [], kill(signal) { this.signals.push(signal); queueMicrotask(() => { this.exitCode = 0; this.emit('exit', 0) }) } })

test('stopping the site this run started does not end the run: it goes on to say what it found', async () => {
  const site = fakeSite()
  const exits = []
  let forgotten = 0
  const stopper = siteStopper(site, () => forgotten++, (code) => exits.push(code))
  await stopper.stop()
  assert.deepEqual(site.signals, ['SIGINT'])
  assert.deepEqual(exits, [])
  assert.ok(forgotten >= 1)
})

test('a site that ends by itself ends the run with its exit code', () => {
  const site = fakeSite()
  const exits = []
  siteStopper(site, () => {}, (code) => exits.push(code))
  site.emit('exit', 3)
  assert.deepEqual(exits, [3])
})

test('switching outside sign-in off refuses any database that is not a prototype\'s scratch one', async () => {
  const { spawnSync } = await import('node:child_process')
  const { fileURLToPath } = await import('node:url')
  const server = fileURLToPath(new URL('../apps/server', import.meta.url))
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/prototype-sign-in.ts'], { cwd: server, env: { ...process.env, DATABASE_URL: 'postgres://nobody:nothing@127.0.0.1:1/featherbase' }, encoding: 'utf8' })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /Not a prototype's scratch database: featherbase\. Nothing was changed\./)
})
