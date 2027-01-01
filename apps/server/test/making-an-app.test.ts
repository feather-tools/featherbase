// Making an app from the command line, and asking whether it is ready (#1983). The scenarios of making-an-app, run on
// a made-up client's folder: what the commands write is typechecked, built, installed and used on the real server.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { main } from '../src/authoring/cli'
import { discoverPackages } from '../src/runtime-packages'
import { validate } from '../src/validate'
import { runMain } from './command-io'
import { tableRef } from './fixtures'
import { test } from './pg-test'
import { scenarioFor } from './scenario'

const scenario = scenarioFor(test, 'making-an-app')
const platform = resolve('../..')
const web = join(platform, 'apps/web/node_modules')
const REPAIR = tableRef('workshop.repair')

const folders: string[] = []
afterEach(async () => {
  await discoverPackages([])
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

/** A folder for a client's apps, in git with a main branch, where the commands run. */
function clientFolder() {
  const root = realpathSync(mkdtempSync(resolve('test/.acme-apps-')))
  folders.push(root)
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe', encoding: 'utf8' })
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'start')
  const run = (...argv: string[]) => runMain(main, [`--cwd=${root}`, ...argv])
  const made = async (...argv: string[]) => {
    const result = await run(...argv)
    expect(result, argv.join(' ')).toMatchObject({ code: 0, stderr: '' })
    return result.stdout
  }
  const app = join(root, 'workshop')
  return {
    root, app, run, made,
    declaration: () => JSON.parse(readFileSync(join(app, 'featherbase.json'), 'utf8')),
    /** What is there now reaches the main branch. */
    released: () => { git('add', '-A'); git('commit', '-q', '-m', 'released') },
    branch: () => git('checkout', '-q', '-b', 'change'),
  }
}
type Client = ReturnType<typeof clientFolder>

const REPAIRS = ['make:app', 'workshop', '--table', 'repair', 'title:Data:required', 'stage:Choice:New,Done']

/** What npm would install, taken from the platform's own install, and the app's own build script run with it. */
function build({ root, app }: Client) {
  const link = (from: string, name: string) => {
    const to = join(root, 'node_modules', name)
    if (existsSync(to)) return
    mkdirSync(dirname(to), { recursive: true })
    symlinkSync(realpathSync(from), to)
  }
  for (const name of ['sdk', 'ui-kit']) link(join(platform, 'packages', name), `@featherbase/${name}`)
  for (const name of ['react', 'react-dom', 'vite', 'vitest', 'typescript', 'tailwindcss', '@tailwindcss/vite', '@vitejs/plugin-react', '@types/react', '@types/react-dom', '@types/node'])
    link(join(web, name), name)
  // Vite takes VITEST for a component test's run, which a build is not.
  const { VITEST: _vitest, NODE_ENV: _env, ...env } = process.env
  try {
    execFileSync('npm', ['run', 'build'], { cwd: app, encoding: 'utf8', stdio: 'pipe', env: { ...env, PATH: `${join(web, '.bin')}:${process.env.PATH}` } })
  } catch (error) {
    const { stdout, stderr } = error as { stdout: string; stderr: string }
    throw new Error(`the app does not build:\n${stdout}\n${stderr}`)
  }
}
async function install(admin: TestClient, { app }: Client) {
  expect(await discoverPackages([app])).toEqual([])
  await admin.post('/api/install_app', { name: 'workshop' })
}
async function expectValid(client: Client) {
  const report = await validate({ paths: [client.root] })
  expect(report.errors).toEqual([])
  expect(report.apps.map((app) => app.name)).toEqual(['workshop'])
}
/** Every file of the app, by path, with its text. */
function filesOf(folder: string, under = ''): Record<string, string> {
  return Object.fromEntries(readdirSync(join(folder, under)).sort().flatMap((name) => {
    const path = join(under, name)
    return statSync(join(folder, path)).isDirectory() ? Object.entries(filesOf(folder, path)) : [[path, readFileSync(join(folder, path), 'utf8')]]
  }))
}

describe('starting an app', () => {
  scenario('A workshop app', async ({ admin, createUser }, step) => {
    let client!: Client
    await step("a folder for a client's apps", () => { client = clientFolder() })
    await step('the developer makes an app called "workshop"', () => client.made('make:app', 'workshop'))
    await step('the app passes the check of apps and sites', () => expectValid(client))
    await step('once it is built and installed on a site, a person can add a row to its first Table', async () => {
      build(client)
      await install(admin, client)
      const person = await createUser({ roles: ['Workshop User'] })
      const first = tableRef(client.declaration().entryTable)
      await person.post(first.url, { title: 'Bench three' })
      const rows = await person.get<{ data: { title: string }[] }>(first.listUrl({ fields: ['title'] }))
      expect(rows.data.map((row) => row.title)).toEqual(['Bench three'])
    })
  }, 90_000)

  scenario('An agent opens a new repository', async ({}, step) => {
    let client!: Client
    await step("a folder for a client's apps", () => { client = clientFolder() })
    await step('the developer makes an app called "workshop"', () => client.made('make:app', 'workshop'))
    const guide = readFileSync(join(platform, 'packages/sdk/agent/SKILL.md'), 'utf8')
    await step('the repository tells an agent where the guide is', () => {
      expect(readFileSync(join(client.root, 'CLAUDE.md'), 'utf8')).toContain('node_modules/@featherbase/sdk/agent/SKILL.md')
    })
    await step('every command the guide names exists', () => {
      const named = [...new Set([...guide.matchAll(/featherbase ((?:make:)?[a-z]+)\b/g)].map((match) => match[1]!))].sort()
      expect(named).toEqual(expect.arrayContaining(['doctor', 'make:app', 'make:column', 'make:table', 'validate']))
      for (const command of named) {
        const help = execFileSync(process.execPath, [join(platform, 'tools/featherbase.mjs'), command, '--help'], { encoding: 'utf8' })
        expect(help, command).toContain(`featherbase ${command}`)
      }
    })
  }, 30_000)
})

describe('adding to an app', () => {
  scenario('An action on a repair', async ({ admin, createUser }, step) => {
    const client = clientFolder()
    await step('the app "workshop"', () => client.made('make:app', 'workshop'))
    await step('the developer adds a Table of repairs, an action that finishes a repair and a page that lists them', async () => {
      await client.made('make:table', 'repair', 'title:Data:required', 'stage:Choice:New,Done', 'taken_by:Reference:Person')
      await client.made('make:action', 'finish', '--table', 'repair')
      await client.made('make:read', 'open_repairs', '--table', 'repair')
      await client.made('make:page', '--table', 'repair')
    })
    await step('the app passes the check of apps and sites', () => expectValid(client))
    await step('once it is built and installed on a site, a person can run the action on a repair', async () => {
      build(client)
      await install(admin, client)
      const person = await createUser({ roles: ['Workshop User'] })
      const { row_id } = await person.post<{ row_id: string | number }>(REPAIR.url, { title: 'Chain off' })
      const send = async (path: string, body: unknown) => (await person.fetch(path, { method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': 'workshop@0.1.0' }, body: JSON.stringify(body) })).json()
      expect(await send('/api/app_actions/workshop/finish', { idempotencyKey: 'once', payload: { row: row_id } })).toMatchObject({ result: { row: row_id } })
      expect(await send('/api/app_reads/workshop/open_repairs', { payload: {} })).toMatchObject({ result: { rows: [{ row_id, title: 'Chain off' }] } })
    })
    await step("the app's page opens", async () => {
      const page = await admin.fetch('/workshop/', { headers: { accept: 'text/html' } })
      expect(page.status).toBe(200)
      expect(await page.text()).toMatch(/<title>Workshop<\/title>[\s\S]*<featherbase-sidebar/)
    })
  }, 90_000)

  scenario('A name already taken', async ({}, step) => {
    const client = clientFolder()
    let before: Record<string, string> = {}
    let again!: Awaited<ReturnType<Client['run']>>
    await step('the app "workshop" with a Table of repairs', async () => {
      await client.made(...REPAIRS)
      before = filesOf(client.root)
    })
    await step('the developer adds a Table of repairs again', async () => { again = await client.run('make:table', 'repair') })
    await step('the command fails and says the Table is already there', () => {
      expect(again).toMatchObject({ code: 1, stderr: expect.stringContaining('workshop.repair is already there') })
    })
    await step('no file of the app has changed', () => { expect(filesOf(client.root)).toEqual(before) })
  })
})

describe('an app in use', () => {
  scenario('A column added to an app in use', async ({ admin }, step) => {
    const client = clientFolder()
    let kept = ''
    await step('the app "workshop" at version 0.1.0 on the main branch', async () => {
      await client.made(...REPAIRS)
      client.released()
      client.branch()
      build(client)
      await install(admin, client)
      kept = String((await admin.post<{ row_id: string }>(REPAIR.url, { title: 'Chain off' })).row_id)
    })
    await step('the developer adds a column "priority" to repairs, and then a column "due"', async () => {
      await client.made('make:column', 'repair', 'priority:Choice:Low,High')
      await client.made('make:column', 'repair', 'due:Date')
    })
    await step('the app is at version 0.1.1, with one upgrade step that adds both', () => {
      const { version, migrations } = client.declaration()
      expect(version).toBe('0.1.1')
      expect(migrations).toMatchObject([{ fromVersion: '0.1.0', toVersion: '0.1.1', operations: [
        { kind: 'addColumn', table: 'workshop.repair', column: { column_name: 'priority', choices: 'Low\nHigh' } },
        { kind: 'addColumn', table: 'workshop.repair', column: { column_name: 'due', column_type: 'Date' } },
      ] }])
    })
    await step('a site that holds version 0.1.0 upgrades to it and keeps its repairs', async () => {
      expect(await discoverPackages([client.app])).toEqual([])
      const target = { name: 'workshop', version: '0.1.1' }
      const { planId } = await admin.post<{ planId: string }>('/api/preview_app_upgrade', target)
      await admin.post('/api/upgrade_app', { ...target, planId })
      await admin.post('/api/activate_app_upgrade', target)
      const after = await admin.fetch(REPAIR.rowUrl(kept), { headers: { 'X-Featherbase-App-Version': 'workshop@0.1.1' } })
      expect(await after.json()).toMatchObject({ title: 'Chain off', priority: null, due: null })
    })
  }, 90_000)

  scenario('A column added to an app that is new', async ({}, step) => {
    const client = clientFolder()
    await step('the app "workshop", not yet on the main branch', () => client.made(...REPAIRS))
    await step('the developer adds a column "priority" to repairs', () => client.made('make:column', 'repair', 'priority:Int'))
    await step('the app is still at version 0.1.0, with no upgrade step', () => {
      const { version, migrations = [], tables } = client.declaration()
      expect([version, migrations]).toEqual(['0.1.0', []])
      expect(tables[0].columns.at(-1)).toMatchObject({ column_name: 'priority', column_type: 'Int' })
    })
  })
})

describe('asking whether an app is ready', () => {
  /** On the main branch and installed, its own scripts standing in for a typecheck and a test run that pass. */
  async function onMain() {
    const client = clientFolder()
    await client.made(...REPAIRS)
    const file = join(client.app, 'package.json')
    const pkg = JSON.parse(readFileSync(file, 'utf8'))
    writeFileSync(file, JSON.stringify({ ...pkg, scripts: { typecheck: 'node -e ""', test: 'node -e ""' } }, null, 2))
    mkdirSync(join(client.root, 'node_modules'))
    client.released()
    client.branch()
    return client
  }

  scenario('Nothing left to do', async ({}, step) => {
    let client!: Client
    let answer!: Awaited<ReturnType<Client['run']>>
    await step('the app "workshop" at version 0.1.0 on the main branch', async () => { client = await onMain() })
    await step('the developer asks whether the unchanged app is ready', async () => { answer = await client.run('doctor') })
    await step('every check passes and the command succeeds', () => {
      expect(answer.stdout).toMatch(/✓ validate[\s\S]*✓ versions[\s\S]*✓ types[\s\S]*✓ tests[\s\S]*Ready/)
      expect(answer.code).toBe(0)
    })
  }, 30_000)

  scenario('A change without its version', async ({}, step) => {
    let client!: Client
    await step('the app "workshop" at version 0.1.0 on the main branch', async () => { client = await onMain() })
    await step('the developer changes the title in its declaration by hand and asks whether the app is ready', () => {
      const file = join(client.app, 'featherbase.json')
      writeFileSync(file, readFileSync(file, 'utf8').replace('"title": "Workshop"', '"title": "Repairs"'))
    })
    await step('the command fails and says the app needs a higher version, and how to give it one', async () => {
      const answer = await client.run('doctor')
      expect(answer.code).toBe(1)
      expect(answer.stdout).toMatch(/✗ versions[\s\S]*still at version 0\.1\.0[\s\S]*featherbase make:step/)
    })
    await step('the same answer, asked for by a program, names the check, the app and what to do next', async () => {
      const answer = await client.run('doctor', '--json', '--quick')
      const report = JSON.parse(answer.stdout)
      expect(report.ok).toBe(false)
      expect(report.checks.filter((check: { status: string }) => check.status === 'failed')).toMatchObject([
        { check: 'versions', app: 'workshop', findings: [{ where: 'workshop', next: expect.stringContaining('featherbase make:step') }] },
      ])
    })
  }, 30_000)
})
