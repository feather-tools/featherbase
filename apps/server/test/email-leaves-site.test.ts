// #1829: a site with no mail server only stores its emails (the Email Sink), so nothing may say they were sent: not the
// Email Queue, and not an app's page, which asks the platform (`mail.leavesSite`; `email.leavesSite` in a job).
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { afterEach, describe, expect, vi } from 'vitest'
import { makeClient, type TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { makePerson } from './fixtures'
import { makeQueuedJobsDue } from './jobs-due'
import { queueEmail } from '../src/email'
import { drainJobs, loadJobs } from '../src/jobs'
import { discoverPackages } from '../src/runtime-packages'
import { sql } from '../src/db'

const APP = 'mailproof'
const dirs: string[] = []
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

/** A mail server is named, or none is. Nothing here connects to it. */
const mailServer = (host: string) => vi.stubEnv('SMTP_HOST', host)

describe('the Email Queue', () => {
  test('an email that was only stored says so, once, and stays so when a mail server is connected later', async () => {
    await loadJobs()
    mailServer('')
    const name = await queueEmail({ to: 'asha@example.test', subject: 'Only stored', body: 'Hello' })
    await makeQueuedJobsDue()
    await drainJobs()
    const status = async () => (await sql`select send_status from email_queue where row_id = ${name}`)[0]!.send_status
    expect(await status()).toBe('stored')
    expect(await sql`select mail_to from email_sink where subject = 'Only stored'`).toEqual([{ mail_to: 'asha@example.test' }])
    mailServer('mail.example.test')
    await sql`insert into background_job (row_id, method, payload, job_status, run_at) values (${randomUUID()}, 'send_email', ${sql.json({ queue: name })}, 'queued', now())`
    await drainJobs()
    expect(await status()).toBe('stored')
  })

  test('the status reads "Stored, not sent" to an administrator', async ({ admin }) => {
    const meta = await admin.get<{ columns: { column_name: string; choices: string; choice_labels: Record<string, string> }[] }>('/api/table/Email%20Queue:meta')
    const column = meta.columns.find((c) => c.column_name === 'send_status')!
    expect(column.choices.split('\n')).toEqual(['queued', 'sent', 'stored', 'error'])
    expect(column.choice_labels).toEqual({ queued: 'Queued', sent: 'Sent', stored: 'Stored, not sent', error: 'Error' })
  })
})

describe('an app asks whether email leaves the site', () => {
  const pinned = (client: TestClient) => makeClient({ request: (path, init) => client.fetch(String(path), {
    ...init, headers: { ...init?.headers, 'X-Featherbase-App-Version': `${APP}@1.0.0` } }) }, client.token, client.user)

  async function installed(admin: TestClient) {
    const dir = await mkdtemp(resolve('test/.mail-proof-'))
    dirs.push(dir)
    const operation = { policy: { kind: 'table' }, authorization: { kind: 'generic' } }
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: `featherbase-${APP}`, type: 'module' }))
    await writeFile(join(dir, 'featherbase.json'), JSON.stringify({
      manifestVersion: 1, platformVersion: '2026-10', name: APP, version: '1.0.0', title: 'Mail proof', entryTable: `${APP}.note`, server: 'server.mjs',
      tables: [{ name: `${APP}.note`, label: 'Note', columns: [{ column_name: 'body', column_type: 'Data' }] }],
      reads: { version: 1, tables: [`${APP}.note`], operations: { leaves: operation, reaches: operation } },
      actions: { version: 2, tables: [`${APP}.note`], operations: { leaves: operation, reaches: operation } },
      jobs: [{ name: 'leaves', cadence: 'daily', description: 'Says whether email leaves the site.', grants: [] }],
    }))
    await writeFile(join(dir, 'server.mjs'), `export const platformVersion = '2026-10'
export const reads = { leaves: ({ mail }) => ({ leaves: mail.leavesSite, offers: Object.keys(mail) }), reaches: ({ mail, payload }) => Promise.all(payload.people.map((p) => mail.reaches(p))) }
export const actions = { leaves: ({ mail }) => ({ leaves: mail.leavesSite }), reaches: ({ mail, payload }) => Promise.all(payload.people.map((p) => mail.reaches(p))) }
export const jobs = { leaves: (ctx) => { ctx.setResult('leaves: ' + ctx.email.leavesSite) } }
`)
    expect(await discoverPackages([dir])).toEqual([])
    await admin.post('/api/install_app', { name: APP })
    return pinned(admin)
  }

  test.for([['', false], ['mail.example.test', true]] as const)('with the mail server "%s" the answer is %s', async ([host, leaves], { admin }) => {
    await loadJobs()
    const client = await installed(admin)
    mailServer(host)
    // A read may ask, and still sends nothing.
    expect(await client.post(`/api/app_reads/${APP}/leaves`, { payload: {} })).toMatchObject({ result: { leaves, offers: ['leavesSite', 'reaches'] } })
    expect(await client.post(`/api/app_actions/${APP}/leaves`, { idempotencyKey: randomUUID(), payload: {} })).toMatchObject({ result: { leaves } })
    await makeQueuedJobsDue()
    await drainJobs()
    expect((await sql`select last_result from scheduled_job where method = ${`${APP}.leaves`}`)[0]).toEqual({ last_result: `leaves: ${leaves}` })
  })

  test('whether one person is reached: enabled, with an address, on a site that sends email; never why not', async ({ admin }) => {
    const client = await installed(admin)
    const people = [
      await makePerson({ email: 'asha@example.test' }), await makePerson({ email: null }), await makePerson({ email: ' ' }),
      await makePerson({ email: 'ravi@example.test', enabled: false }), 'psn_nobody',
    ]
    const ask = async () => [
      await client.post(`/api/app_reads/${APP}/reaches`, { payload: { people } }),
      await client.post(`/api/app_actions/${APP}/reaches`, { idempotencyKey: randomUUID(), payload: { people } }),
    ].map((answer) => (answer as { result: unknown }).result)
    mailServer('mail.example.test')
    const some = [true, false, false, false, false]
    expect(await ask()).toEqual([some, some])
    mailServer('')
    const none = people.map(() => false)
    expect(await ask()).toEqual([none, none])
  })
})
