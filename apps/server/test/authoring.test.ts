// What `featherbase make:…` and `doctor` say when a request cannot be met, and the cases the scenarios leave out
// (spec making-an-app; its scenarios are in making-an-app.test.ts). No database: each works on a folder of files.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, test } from 'vitest'
import { main } from '../src/authoring/cli'
import { append, jsonText, put } from '../src/authoring/json-text'
import { runMain } from './command-io'

const roots: string[] = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

function folder() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'featherbase-authoring-')))
  roots.push(root)
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe', encoding: 'utf8' })
  const at = (file: string) => join(root, file)
  const write = (file: string, text: string) => { mkdirSync(dirname(at(file)), { recursive: true }); writeFileSync(at(file), text) }
  const read = (file: string) => readFileSync(at(file), 'utf8')
  return {
    at, write, read, git,
    run: (...argv: string[]) => runMain(main, [`--cwd=${root}`, ...argv]),
    json: (file: string) => JSON.parse(read(file)),
    edit: (file: string, change: (value: any) => void) => { const value = JSON.parse(read(file)); change(value); write(file, JSON.stringify(value, null, 2)) },
    release: () => { if (!existsSync(at('.git'))) git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-q', '-m', 'released') },
  }
}
const APP = ['make:app', 'workshop', '--table', 'repair', 'title:Data:required', 'stage:Choice:New,Done']
async function workshop() {
  const made = folder()
  expect(await made.run(...APP)).toMatchObject({ code: 0, stderr: '' })
  return made
}

describe('a request that cannot be met changes nothing and says why', () => {
  test.for([
    [['make:table', 'Repair Parts'], 'cannot be a Table\'s name'],
    [['make:table'], 'Say the Table\'s name'],
    [['make:table', 'part', 'Due Date:Date'], 'a column starts with its name'],
    [['make:table', 'part', 'made:Nothing'], 'Nothing is not a column type'],
    [['make:table', 'part', 'kind:Choice'], 'a Choice says its choices'],
    [['make:table', 'part', 'site:Reference'], 'a Reference says its Table'],
    [['make:column', 'repair', 'site:Reference:no_such_table'], 'The app has workshop.repair'],
    [['make:column', 'repair', 'site:Reference:../../etc/passwd'], 'cannot be a Table\'s name'],
    [['make:column', 'repair', 'lines:Sub-table:a.b.c'], 'cannot be a Table\'s name'],
    [['make:table', 'part', 'size:Int:3'], 'takes nothing after its type'],
    [['make:table', 'part', 'owner_row:Reference:workshop.nowhere'], 'workshop.nowhere'],
    [['make:table', 'part', 'title', 'title'], 'named twice'],
    [['make:table', 'part', 'row_id'], 'a column every Table has'],
    [['make:column', 'repair', 'stage'], 'workshop.repair.stage is already there'],
    [['make:column', 'nowhere', 'due:Date'], 'workshop has no Table nowhere. It has workshop.repair'],
    [['make:column', 'repair'], 'Say the Table and its new columns'],
    [['make:action', 'delete'], 'a word of the language itself'],
    [['make:step', 'nothing'], 'no site needs a step'],
    [['make:table', 'part', '--app', 'elsewhere'], 'elsewhere is not an app\'s folder'],
    [['make:app', 'workshop'], 'workshop is already there'],
    [['make:app', 'bench', '--title', 'The "Bench"'], 'A title is plain text'],
  ] as [string[], string][])('%j', async ([argv, said]) => {
    const { run, json } = await workshop()
    const before = json('workshop/featherbase.json')
    const refused = await run(...argv)
    expect(refused).toMatchObject({ code: 1, stdout: '' })
    expect(refused.stderr).toContain(said)
    expect(json('workshop/featherbase.json')).toEqual(before)
  })

  test('there is no app, or more than one and none named', async () => {
    const none = folder()
    expect((await none.run('make:table', 'part')).stderr).toContain('There is no app here')
    const { run } = await workshop()
    await run('make:app', 'bench')
    expect((await run('make:table', 'part')).stderr).toContain('Say which app with --app: bench, workshop')
    expect(await run('make:table', 'part', '--app', 'bench')).toMatchObject({ code: 0 })
  })

  test("the platform's own repository holds no app at its root", async () => {
    const refused = await runMain(main, [`--cwd=${resolve('../..')}`, 'make:app', 'workshop'])
    expect(refused).toMatchObject({ code: 1, stderr: expect.stringContaining('client-apps/<client>/') })
  })

  test('a command nobody knows, and a refusal read by a program', async () => {
    const { run } = await workshop()
    expect(await run('make:nothing')).toMatchObject({ code: 2, stderr: expect.stringContaining('Unknown command "make:nothing"') })
    const refused = await run('make:table', 'repair', '--json')
    expect(refused).toMatchObject({ code: 1, stderr: '' })
    expect(JSON.parse(refused.stdout)).toEqual({ ok: false, error: 'workshop.repair is already there' })
  })

  test('the app was not valid before: every file is put back', async () => {
    const { run, edit, at, read } = await workshop()
    edit('workshop/featherbase.json', (app) => { app.entryTable = 'workshop.nowhere' })
    const before = read('workshop/featherbase.json')
    const refused = await run('make:action', 'finish', '--table', 'repair')
    expect(refused).toMatchObject({ code: 1, stderr: expect.stringContaining('Nothing was changed.') })
    expect(read('workshop/featherbase.json')).toBe(before)
    expect(existsSync(at('workshop/src/actions/finish.ts'))).toBe(false)
  })
})

test('a file or a declaration the author wrote is not taken over', async () => {
  const { run, write, read, edit, at } = await workshop()
  write('workshop/src/actions/finish.ts', '// mine\n')
  expect((await run('make:action', 'finish')).stderr).toContain('workshop/src/actions/finish.ts is already there')
  expect(read('workshop/src/actions/finish.ts')).toBe('// mine\n')
  edit('workshop/featherbase.json', (app) => { app.actions = { version: 1 } })
  expect((await run('make:action', 'reopen')).stderr).toContain('move them to version 2 first')
  write('workshop/featherbase.json', '{ half')
  expect((await run('make:table', 'part')).stderr).toContain('workshop/featherbase.json could not be read')
  // An app that could not be made leaves no folder behind.
  expect((await run('make:app', 'featherbase')).code).toBe(1)
  expect(existsSync(at('featherbase'))).toBe(false)
})

describe('a repository that is there already is kept', () => {
  test('its package.json gains the app, its CLAUDE.md and sites stay as they are', async () => {
    const { run, write, read, json, at } = folder()
    write('package.json', JSON.stringify({ private: true, workspaces: ['bench'], scripts: { hello: 'true' } }, null, 2))
    write('CLAUDE.md', 'Our own words.\n')
    write('sites/shop.json', '{}\n')
    write('featherbase-repo.json', '{ "name": "ours" }\n')
    const made = await run(...APP, '--title', 'The Workshop', '--json')
    expect(made.code, made.stdout).toBe(0)
    expect(json('package.json')).toEqual({ private: true, workspaces: ['bench', 'workshop'], scripts: { hello: 'true' } })
    expect(read('CLAUDE.md')).toBe('Our own words.\n')
    expect(existsSync(at('sites/main.json'))).toBe(false)
    const { next } = JSON.parse(made.stdout)
    expect(next.join('\n')).toMatch(/name node_modules\/@featherbase\/sdk\/agent\/SKILL\.md in CLAUDE\.md[^]*sites\/shop\.json[^]*the role "The Workshop User"/)
    expect(json('workshop/featherbase.json').roles).toEqual(['The Workshop User'])
  })
})

test("a link to a Table the app does not hold is made, and said, so that a typo is seen", async () => {
  const { run, json } = await workshop()
  const said = (table: string) => `workshop has no Table ${table}: the link works where the platform or another app on the site has it. Check the name.`
  const outside = await run('make:column', 'repair', 'taken_by:Reference:Person', 'site:Reference:visits.site')
  expect(outside).toMatchObject({ code: 0 })
  for (const table of ['Person', 'visits.site']) expect(outside.stdout).toContain(said(table))
  expect(json('workshop/featherbase.json').tables[0].columns.slice(-2).map((c: any) => c.reference_table)).toEqual(['Person', 'visits.site'])
  const typo = await run('make:table', 'part', 'repair:Reference:repiar', 'inside:Reference:part')
  expect(typo.stdout).toContain(said('repiar'))
  expect(typo.stdout).not.toContain('no Table workshop.part')
  expect((await run('make:app', 'bench', '--table', 'seat', 'of:Reference:Person')).stdout).toContain('bench has no Table Person')
})

describe('adding to an app that was written by hand', () => {
  test('a page leaves its own build script alone and says what to add', async () => {
    const { run, edit, json } = await workshop()
    edit('workshop/package.json', (pkg) => { pkg.scripts.build = 'make everything' })
    const made = await run('make:page')
    expect(made).toMatchObject({ code: 0, stdout: expect.stringContaining('add "vite build" to the "build" script') })
    expect(json('workshop/package.json').scripts.build).toBe('make everything')
    expect((await run('make:page')).stderr).toContain('workshop already has its page')
  })

  test('an action in an app with no list of them says how to export it', async () => {
    const { run, at, read, edit } = await workshop()
    rmSync(at('workshop/src/actions'), { recursive: true })
    expect((await run('make:action', 'finish')).stdout).toContain("import * as actions from './actions'")
    expect(read('workshop/src/actions/index.ts')).toBe("export { finish } from './finish'\n")
    expect((await run('make:action', 'finish')).stderr).toContain('The action finish is already there')
    edit('workshop/featherbase.json', (app) => { delete app.server; delete app.actions })
    expect((await run('make:read', 'open')).stderr).toContain('workshop has no server module')
  })

  test('a second Table of an action, and a Table in an app that declares no role', async () => {
    const { run, edit, json } = await workshop()
    await run('make:table', 'part')
    await run('make:read', 'open_repairs', '--table', 'repair')
    await run('make:read', 'low_parts', '--table', 'workshop.part')
    expect(json('workshop/featherbase.json').reads.tables).toEqual(['workshop.repair', 'workshop.part'])
    edit('workshop/featherbase.json', (app) => { delete app.roles; delete app.permissions })
    // #1772: such an app is given by level, so nothing has to be added for someone to reach it.
    expect((await run('make:table', 'shelf')).stdout).toContain('The app declares no role, so people are given it by level')
  })
})

describe('the version and its step', () => {
  test('a hand-made change gets its step, and a second released version its own', async () => {
    const { run, edit, json, release } = await workshop()
    release()
    edit('workshop/featherbase.json', (app) => { app.title = 'The Workshop' })
    expect((await run('doctor', '--quick')).stdout).toContain('featherbase make:step')
    expect(await run('make:step', 'new_title')).toMatchObject({ code: 0, stdout: expect.stringContaining('the step new_title') })
    release()
    await run('make:column', 'repair', 'due:Date')
    release()
    await run('make:column', 'repair', 'paid:Check')
    expect(json('workshop/featherbase.json').migrations.map((step: any) => [step.id, step.fromVersion, step.toVersion]))
      .toEqual([['new_title', '0.1.0', '0.1.1'], ['repair_due', '0.1.1', '0.1.2'], ['repair_paid', '0.1.2', '0.1.3']])
  })

  test('a branch of an app with earlier steps takes one more, and a step name used before is numbered', async () => {
    const { run, json, release, at } = await workshop()
    release()
    await run('make:step', 'words')
    release()
    // In the app's own folder, as well as above it.
    expect(await run(`--cwd=${at('workshop')}`, 'make:step', 'words')).toMatchObject({ code: 0 })
    await run('make:column', 'repair', 'due:Date')
    expect(json('workshop/featherbase.json').migrations.map((step: any) => [step.id, step.toVersion, step.operations.length]))
      .toEqual([['words', '0.1.1', 0], ['words_2', '0.1.2', 1]])
  })

  test('a required column on a Table in use is refused: rows that are there have no value for it', async () => {
    const { run, release, json } = await workshop()
    release()
    expect(await run('make:column', 'repair', 'due:Date:required')).toMatchObject({ code: 1, stderr: expect.stringContaining('due') })
    expect(json('workshop/featherbase.json').version).toBe('0.1.0')
  })

  test('a Table changed by hand and given an empty step: doctor says which operations a step can declare', async () => {
    const { run, edit, release } = await workshop()
    release()
    edit('workshop/featherbase.json', (app) => { app.tables[0].columns[1].column_name = 'state' })
    await run('make:step', 'state')
    const versions = JSON.parse((await run('doctor', '--quick', '--json')).stdout).checks.find((check: any) => check.check === 'versions')
    expect(versions).toMatchObject({ status: 'failed', findings: [{ message: expect.stringContaining('undeclared schema change') }] })
    for (const kind of ['addColumn', 'renameColumn', 'alterColumn', 'dropTable']) expect(versions.findings[0].next).toContain(kind)
    // With only its kind written, the check says which fields it takes.
    edit('workshop/featherbase.json', (app) => { app.migrations[0].operations = [{ kind: 'renameColumn' }] })
    expect((await run('doctor', '--quick')).stdout).toMatch(/"?table"?[^]*"?from"?[^]*"?to"?/)
    edit('workshop/featherbase.json', (app) => { app.migrations[0].operations = [{ kind: 'renameColumn', table: 'workshop.repair', from: 'stage', to: 'state' }] })
    expect((await run('doctor', '--quick')).stdout).toContain('✓ versions  workshop  0.1.0 → 0.1.1')
  })

  test('doctor refuses a step the main branch has and this one changed, and compares with the commit it is given', async () => {
    const { run, edit, release, git } = await workshop()
    release()
    await run('make:column', 'repair', 'due:Date')
    release()
    const first = git('rev-parse', 'HEAD~1').trim()
    const versions = async (...more: string[]) => JSON.parse((await run('doctor', '--quick', '--json', ...more)).stdout).checks.find((check: any) => check.check === 'versions')
    expect(await versions()).toMatchObject({ status: 'passed', note: '0.1.1, declared as on main' })
    expect(await versions('--since', first)).toMatchObject({ status: 'passed', note: '0.1.0 → 0.1.1' })
    edit('workshop/featherbase.json', (app) => { app.migrations[0].id = 'another_name'; app.migrations.push({ id: 'more', fromVersion: '0.1.1', toVersion: '0.1.2', operations: [] }); app.version = '0.1.2' })
    expect(await versions()).toMatchObject({ status: 'failed', findings: [{ where: 'workshop', next: expect.stringContaining('steps the main branch has stay as they are') }] })
  })
})

describe('doctor', () => {
  test('a new app, what an owner agrees to, and what validate finds', async () => {
    const { run, write, edit, release } = folder()
    write('README.md', 'ours')
    release()
    await run(...APP)
    expect((await run('doctor', '--quick')).stdout).toContain('✓ versions  workshop  0.1.0, new since main')
    release()
    await run('make:table', 'part')
    expect((await run('doctor', '--quick')).stdout).toMatch(/Needs an owner[^]*Workshop User on workshop\.part/)
    edit('workshop/featherbase.json', (app) => { app.entryTable = 'workshop.nowhere' })
    expect((await run('doctor', '--quick')).stdout).toMatch(/✗ validate[^]*unknown entryTable[^]*Next: Fix it, then run featherbase validate/)
  })

  test('a main branch this platform cannot read is not compared', async () => {
    const { run, edit, release } = await workshop()
    edit('workshop/featherbase.json', (app) => { app.fromBefore = true })
    release()
    edit('workshop/featherbase.json', (app) => { delete app.fromBefore })
    expect((await run('doctor', '--quick')).stdout).toContain('✗ versions')
    edit('workshop/featherbase.json', (app) => { app.version = '0.2.0'; app.migrations = [{ id: 'up', fromVersion: '0.1.0', toVersion: '0.2.0', operations: [] }] })
    expect((await run('doctor', '--quick')).stdout).toContain('- versions  workshop  main holds a declaration this platform does not read')
  })

  test('no history, nothing installed, and no app at all', async () => {
    const { run } = await workshop()
    const report = await run('doctor')
    expect(report.code).toBe(1)
    expect(report.stdout).toMatch(/- versions  workshop  no history[^]*✗ types[^]*no node_modules[^]*npm install[^]*Not ready: 2 checks failed\./)
    expect(await folder().run('doctor')).toMatchObject({ code: 1, stdout: expect.stringContaining('featherbase make:app <name>') })
  })

  test("a script that fails shows what it said; an app without one is not held to it", async () => {
    const { run, edit, at } = await workshop()
    mkdirSync(at('node_modules'))
    edit('workshop/package.json', (pkg) => { pkg.scripts = { typecheck: "echo 'repair.ts: no such column' && exit 2" } })
    const report = await run('doctor')
    expect(report.stdout).toMatch(/✗ types +workshop\n +repair\.ts: no such column\n +Next: Fix what it names[^]*- tests +workshop +no "test" script/)
  })
})

describe('a JSON file changed in place', () => {
  const text = '{\n  "name": "x",\n  "list": [\n    { "a": 1,   "b": 2 }\n  ],\n  "none": []\n}\n'
  test('what was there keeps its own form', () => {
    expect(append(text, ['list'], { c: 3 })).toContain('{ "a": 1,   "b": 2 },\n    {"c": 3}')
    expect(JSON.parse(append(text, ['none'], 'y')).none).toEqual(['y'])
    expect(put(text, ['name'], 'z')).toBe(text.replace('"x"', '"z"'))
    expect(JSON.parse(put(text, ['deep', 'er'], 1)).deep).toEqual({ er: 1 })
    expect(JSON.parse(append(text, ['fresh'], 1)).fresh).toEqual([1])
  })
  test('a long value is written over lines', () => {
    expect(jsonText({ words: 'x'.repeat(150), n: 1 })).toBe(`{\n  "words": "${'x'.repeat(150)}",\n  "n": 1\n}`)
  })
})
