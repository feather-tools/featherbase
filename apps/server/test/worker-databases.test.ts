// The databases themselves, so not on the sandbox: each test makes them for a checkout folder of its own and drops them.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import postgres from 'postgres'
import { config } from '../src/config'
import { sql } from '../src/db'
import { test } from './pg-test'
import { databaseUrl, dropLeftovers, dropWorkerDatabases, namesFor, prepareTemplate, workerDatabase, workerStorage, type WorkerDatabases } from './worker-databases'

test('a test file runs on the database and the uploads folder of the worker running it', async ({ admin: _admin }) => {
  const [{ name }] = await sql`select current_database() as name`
  expect(name).toMatch(new RegExp(`_\\d+_w${process.env.VITEST_POOL_ID}$`))
  expect(process.env.FILE_STORAGE_DIR).toBe(join(tmpdir(), name.replace(/\d+$/, ''), process.env.VITEST_POOL_ID!))
})

it('two checkouts share no name; two runs in one checkout share only the template', () => {
  const [one, otherCheckout, otherRun] = [['/one', 10], ['/two', 10], ['/one', 11]]
    .map(([checkout, run]) => namesFor(config.databaseUrl, checkout as string, run as number))
  expect([otherCheckout.template === one.template, otherCheckout.prefix === one.prefix]).toEqual([false, false])
  expect([otherRun.template === one.template, otherRun.prefix === one.prefix]).toEqual([true, false])
})

// Dropping a database writes everything Postgres holds to disk, which is slow on a busy machine.
describe('the databases', { timeout: 60_000 }, () => {
  const admin = postgres(config.databaseUrl, { max: 1, onnotice: () => {} })
  let run: WorkerDatabases
  const databases = async () => (await admin`select datname from pg_database where starts_with(datname, ${run.template.replace('template', '')})`)
    .map(r => String(r.datname)).sort()
  const build = (note: string) => async (url: string) => {
    const db = postgres(url, { max: 1 })
    await db.unsafe(`create table built (note text); insert into built values ('${note}'); create schema featherbase;
      ${['background_job', 'user_event', 'instance_settings_apply', 'request_log'].map(t => `create table featherbase.${t} (left_by text);`).join('')}`)
    await db.end()
  }
  const noteIn = async (url: string) => {
    const db = postgres(url, { max: 1 })
    try { return (await db`select note from built`)[0]!.note } finally { await db.end() }
  }
  const ofRun = (pid: number) => namesFor(config.databaseUrl, run.checkout, pid)

  beforeEach(() => { run = namesFor(config.databaseUrl, mkdtempSync(join(tmpdir(), "a checkout's folder "))) })
  afterEach(async () => {
    for (const left of await databases()) await admin.unsafe(`drop database "${left}" with (force)`)
    rmSync(run.checkout, { recursive: true, force: true })
  }, 60_000)
  afterAll(() => admin.end())

  it('every worker gets a copy of the template, asked for together, and keeps it from file to file', async () => {
    await prepareTemplate(run, build('first'), 'a')
    const urls = await Promise.all([1, 2].map(worker => workerDatabase(run, worker)))
    expect(new Set(urls).size).toBe(2)
    expect(await Promise.all(urls.map(noteIn))).toEqual(['first', 'first'])
    expect(await workerDatabase(run, 2)).toBe(urls[1])
  })

  it('a file finds no job, log line or settings lock the file before it committed', async () => {
    await prepareTemplate(run, build('first'), 'a')
    const db = postgres(await workerDatabase(run, 1), { max: 1 })
    await db.unsafe("insert into featherbase.background_job values ('the file before'); insert into featherbase.request_log values ('the file before')")
    await workerDatabase(run, 1)
    expect(await db`select * from featherbase.background_job union all select * from featherbase.request_log`).toHaveLength(0)
    expect(await db`select note from built`).toHaveLength(1)
    await db.end()
  })

  it('the template is built again only when the migrations change, or when its last build stopped halfway', async () => {
    await expect(prepareTemplate(run, async () => { throw new Error('a bad migration') }, 'a')).rejects.toThrow('a bad migration')
    await prepareTemplate(run, build('first'), 'a')
    await prepareTemplate(run, build('not needed'), 'a')
    expect(await noteIn(databaseUrl(run.url, run.template))).toBe('first')
    await prepareTemplate(run, build('second'), 'b')
    expect(await noteIn(databaseUrl(run.url, run.template))).toBe('second')
  })

  it('a run that ends drops its own databases and uploads, and no other run\'s', async () => {
    const other = ofRun(process.ppid)
    await prepareTemplate(run, build('first'), 'a')
    for (const each of [run, other]) {
      await workerDatabase(each, 1)
      mkdirSync(workerStorage(each, 1), { recursive: true })
    }
    await dropWorkerDatabases(run)
    expect([run, other].map(each => existsSync(workerStorage(each, 1)))).toEqual([false, true])
    rmSync(dirname(workerStorage(other, 1)), { recursive: true })
    expect(await databases()).toEqual([run.template, `${other.prefix}1`].sort())
  })

  it('a run that starts drops what a killed run left, and a template whose checkout is gone', async () => {
    const killed = ofRun(spawnSync(process.execPath, ['-e', '']).pid)
    await prepareTemplate(run, build('first'), 'a')
    for (const each of [run, killed]) await workerDatabase(each, 1)
    await dropLeftovers(run)
    expect(await databases()).toEqual([run.template, `${run.prefix}1`].sort())
    rmSync(run.checkout, { recursive: true })
    await dropLeftovers(run)
    expect(await databases()).toEqual([`${run.prefix}1`])
  })

  it('a template with a comment that is not ours is left alone, and stops no run', async () => {
    await admin.unsafe(`create database "${run.template}"`)
    for (const comment of ['kept by hand', 'null', '{"checkout": 1}']) {
      await admin.unsafe(`comment on database "${run.template}" is '${comment}'`)
      await dropLeftovers(run)
      expect(await databases()).toEqual([run.template])
    }
  })
})
