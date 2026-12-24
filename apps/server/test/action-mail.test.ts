// #1001: an app's action emails a person by their Person ID (ctx.mail): once, only after the action commits, and never
// undoing it. Proved with Repairs, which emails whoever is given a repair.
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, vi } from 'vitest'
import { config } from '../src/config'
import { sql } from '../src/db'
import { appLinkOrigin, parseInstanceAddresses } from '../src/instance-addresses'
import { drainJobs, loadJobs } from '../src/jobs'
import { callerMail } from '../src/runtime-mail'
import { makePerson } from './fixtures'
import { REPAIRS } from './made-up-app'
import { test as pgTest } from './pg-test'
import { committedTest } from './pg-test-shared'
import { Repairs } from './repairs-world'

const test = pgTest.extend(REPAIRS.pinning)
const realCommits = committedTest.extend(REPAIRS.pinning)
const BALA = 'bala@people.example.test'
const mailFor = (w: Repairs) => sql`select recipient, subject, body, send_status from email_queue
  where ref_table = 'repairs.repair' and reference_name = ${w.repair.row_id} order by created_at`
const recipients = async (w: Repairs) => (await mailFor(w)).map((row) => row.recipient)
const stored = async (w: Repairs) => (await sql`select assigned_to from repairs.repair where row_id = ${w.repair.row_id}`)[0].assigned_to
const reported = async (w: Repairs) => { await w.report(); return w }

afterEach(() => { vi.restoreAllMocks() })

describe('an action emails a person', () => {
  test('one email is queued, with a link to the page of the app that sent it', async ({ admin, createUser }) => {
    const w = await reported(new Repairs(admin, createUser))
    await w.assign('Bala')
    const mail = await mailFor(w)
    expect(mail).toHaveLength(1)
    expect(mail[0]).toMatchObject({ recipient: BALA, send_status: 'queued', subject: 'Repair assigned to you: Freezer alarm' })
    // A development server has no address list, so it links to the dev web origin.
    expect(mail[0].body).toBe(`Farida gave you a repair: Freezer alarm\n\nOpen it here: http://localhost:5173/repairs/?repair=${w.repair.row_id}`)
  })

  test('the queued email reaches the mailbox once', async ({ admin, createUser }) => {
    const w = await reported(new Repairs(admin, createUser))
    await w.assign('Bala')
    await loadJobs()
    await sql`update background_job set run_at = now() where job_status = 'queued' and run_at > now() and run_at <= clock_timestamp()`
    await drainJobs()
    expect((await mailFor(w))[0].send_status).toBe('sent')
    expect(await sql`select mail_to from email_sink where subject = 'Repair assigned to you: Freezer alarm'`).toEqual([{ mail_to: BALA }])
  })

  test('an emailed link uses the address that serves the app, not one that would redirect it away', () => {
    const list = parseInstanceAddresses(JSON.stringify([
      { address: 'https://dash.example.com', opens: 'dash', emails: true },
      { address: 'https://featherbase.example.com', opens: 'admin' },
    ]), 'production')
    expect(appLinkOrigin(list, 'production', 'dash')).toBe('https://dash.example.com')
    expect(appLinkOrigin(list, 'production', 'repairs')).toBe('https://featherbase.example.com')
    expect(appLinkOrigin(null, 'production', 'repairs')).toBeNull()
    expect(appLinkOrigin(null, 'development', 'repairs')).toBe('http://localhost:5173')
  })
})

describe('what an action may send, and to whom', () => {
  const mail = callerMail('repairs', ['repairs.repair'])
  const queued = (subject: string) => sql`select recipient, body from email_queue where subject = ${subject}`

  test("nobody who can't be emailed gets mail, and each skip says why", async ({ admin, createUser }) => {
    const w = await new Repairs(admin, createUser).setup()
    const unmailed = await makePerson({ full_name: 'No Address' })
    await sql`update person set enabled = false, replaced_by = ${w.ids.Colleague!} where row_id = ${w.ids.Bala!}`
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    for (const person of ['psn_nobody', 'Administrator', w.ids.Bala!, unmailed]) await mail.toPerson(person, { subject: 'Skipped mail', body: 'Hello' })
    expect(await queued('Skipped mail')).toEqual([])
    expect(warn.mock.calls.map((call) => JSON.parse(String(call[0])).reason)).toEqual(['unknown_person', 'built_in', 'disabled', 'no_email'])
    expect(JSON.stringify(warn.mock.calls)).not.toContain('@')
  })

  test('a message with no path has no link, and an unsafe subject stays one line', async ({ admin, createUser }) => {
    const w = await new Repairs(admin, createUser).setup()
    await mail.toPerson(w.ids.Bala!, { subject: ' Two\nlines ', body: 'Just this' })
    expect(await queued('Two lines')).toEqual([{ recipient: BALA, body: 'Just this' }])
  })

  test('on an instance with addresses, the link uses the Admin address when none opens the app', async ({ admin, createUser }) => {
    const w = await new Repairs(admin, createUser).setup()
    const before = config.instanceAddresses
    config.instanceAddresses = parseInstanceAddresses(JSON.stringify([
      { address: 'https://dash.example.com', opens: 'dash', emails: true },
      { address: 'https://featherbase.example.com', opens: 'admin' },
    ]), 'production')
    try { await mail.toPerson(w.ids.Bala!, { subject: 'Linked mail', body: 'See', path: '?repair=REP-1' }) }
    finally { config.instanceAddresses = before }
    expect((await queued('Linked mail'))[0].body).toBe('See\n\nOpen it here: https://featherbase.example.com/repairs/?repair=REP-1')
  })

  test("mayRead answers for the person, and only about the app's own Tables", async ({ admin, createUser }) => {
    const w = await reported(new Repairs(admin, createUser))
    const bala = w.ids.Bala!
    expect(await mail.mayRead(bala, 'repairs.repair', w.repair.row_id)).toBe(true)
    expect(await mail.mayRead(bala, 'repairs.repair', 'REP-none')).toBe(false)
    await expect(mail.mayRead(bala, 'Person', bala)).rejects.toThrow('has not declared Table Person')
    // Any other failure is not an answer of "no": it is raised.
    await expect(mail.mayRead(bala, 'repairs.repair', undefined as unknown as string)).rejects.toThrow()
  })
})

describe('mail on real commits', () => {
  realCommits('it is queued only after the action has committed, and a retry with the same key sends no second one', async ({ admin, createUser }) => {
    const w = await reported(new Repairs(admin, createUser))
    const asked = { assigned_to: w.ids.Bala, updated_at: w.repair.updated_at }, key = randomUUID()
    const first = await w.action('assign', asked, 'Farida', { key })
    expect(await stored(w)).toBe(w.ids.Bala)
    expect(await recipients(w)).toEqual([BALA])
    expect(await w.action('assign', asked, 'Farida', { key })).toEqual(first)
    expect(await recipients(w)).toEqual([BALA])
  })

  realCommits('an action whose commit fails sends nothing; the retry then sends one', async ({ admin, createUser }) => {
    const w = await reported(new Repairs(admin, createUser))
    // Fails at COMMIT itself: every statement of the save, and the handler, have succeeded.
    await sql.unsafe(`create or replace function refuse_commit_1001() returns trigger language plpgsql as $$ begin raise exception 'refused at commit'; end $$`)
    await sql.unsafe(`create constraint trigger refuse_commit_1001 after insert on featherbase.runtime_action_result deferrable initially deferred for each row execute function refuse_commit_1001()`)
    const key = randomUUID()
    try {
      expect((await w.action('assign', { assigned_to: w.ids.Bala }, 'Farida', { key, attempt: true })).status).not.toBe(200)
    } finally {
      await sql.unsafe(`drop trigger refuse_commit_1001 on featherbase.runtime_action_result`)
      await sql.unsafe(`drop function refuse_commit_1001()`)
    }
    expect(await stored(w)).toBeNull()
    expect(await mailFor(w)).toEqual([])
    await w.action('assign', { assigned_to: w.ids.Bala }, 'Farida', { key })
    expect(await stored(w)).toBe(w.ids.Bala)
    expect(await recipients(w)).toEqual([BALA])
  })

  realCommits('when the mail cannot be queued, the action still stands', async ({ admin, createUser }) => {
    const w = await reported(new Repairs(admin, createUser))
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    await sql.unsafe(`create or replace function refuse_mail_1001() returns trigger language plpgsql as $$ begin raise exception 'mail table unavailable'; end $$`)
    await sql.unsafe(`create trigger refuse_mail_1001 before insert on featherbase.email_queue for each row execute function refuse_mail_1001()`)
    try { await w.assign('Bala') } finally {
      await sql.unsafe(`drop trigger refuse_mail_1001 on featherbase.email_queue`)
      await sql.unsafe(`drop function refuse_mail_1001()`)
    }
    expect(await stored(w)).toBe(w.ids.Bala)
    expect(await mailFor(w)).toEqual([])
    expect(logged).toHaveBeenCalled()
  })
})
