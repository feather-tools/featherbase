// instance-health's fenced scenarios that the server alone proves. Each test is
// one fenced scenario of openspec/specs/instance-health/spec.md, step by step.
import { afterEach, expect, vi } from 'vitest'
import { sql } from '../../src/db'
import { runHealthChecks, type HealthCheck } from '../../src/instance-health'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'

afterEach(() => { vi.unstubAllEnvs() })
const scenario = scenarioFor(test, 'instance-health')
const check = (checks: HealthCheck[]) => checks.find((c) => c.key === 'scope-provider-tables:healthscope')

// rama_dw #4588: a scope provider refuses everyone when a Table or column it reads is missing,
// so the instance names what it lacks before anyone finds out by losing access.
scenario('An instance lacks a Table the scope provider reads', async ({}, step) => {
  await step('the user has an instance whose scope provider reads a Table the instance does not have', async () => {
    const manifest = { name: 'healthscope', title: 'Health scope', scopeProvider: { name: 'org', tables: ['Health Site', 'Health Assignment'] },
      baseTables: { read: { 'Health Assignment': ['employee', 'region'], 'Health Other': ['ignored'] } } }
    await sql`insert into installed_app (name, manifest, enabled, runtime_package) values ('healthscope', ${sql.json(manifest)}, true, true)`
    await sql`insert into table_def (name) values ('Health Assignment')`
    await sql`insert into column_def (parent, column_name, column_type) values ('Health Assignment', 'employee', 'Data')`
  })
  let checks: HealthCheck[] = []
  await step('the user checks its health', async () => { checks = await runHealthChecks() })
  await step(/the missing Table is named as an operational fault/, () => {
    expect(check(checks)).toMatchObject({ ok: false, severity: 'error', state: 'fault', title: 'Every Table Health scope reads for people\'s scope exists',
      message: 'Health scope reads for people\'s scope what this instance lacks: Table Health Site, column Health Assignment.region. Until they exist, no one gets a scope from it.' })
  })
  await step(/once the Table and its declared columns exist, the check passes/, async () => {
    await sql`insert into table_def (name) values ('Health Site')`
    await sql`insert into column_def (parent, column_name, column_type) values ('Health Assignment', 'region', 'Data')`
    expect(check(await runHealthChecks())).toMatchObject({ ok: true, fix: null,
      message: 'Every Table and column Health scope reads for people\'s scope exists.' })
  })
})

// #1247: a Table the provider lists as optional (it checks documents.available() first) may be missing.
scenario('An instance lacks a Table the scope provider lists as optional', async ({}, step) => {
  await step('the user has an instance whose scope provider lists Buyer Section as optional, and the instance does not have it', async () => {
    const manifest = { name: 'healthscope', title: 'Health scope', scopeProvider: { name: 'org', tables: ['Role', 'Buyer Section'], optionalTables: ['Buyer Section'] } }
    await sql`insert into installed_app (name, manifest, enabled, runtime_package) values ('healthscope', ${sql.json(manifest)}, true, true)`
  })
  let checks: HealthCheck[] = []
  await step('the user checks its health', async () => { checks = await runHealthChecks({ environment: 'production' }) })
  await step('the check passes and says Buyer Section is not installed yet', () => {
    expect(check(checks)).toMatchObject({ ok: true, fix: null })
    expect(check(checks)!.message).toContain('Buyer Section is not installed yet')
  })
  await step('a missing Table that is not optional still fails the check', async () => {
    const manifest = { name: 'healthscope', title: 'Health scope', scopeProvider: { name: 'org', tables: ['Role', 'Buyer Section', 'Health Site'], optionalTables: ['Buyer Section'] } }
    await sql`update installed_app set manifest = ${sql.json(manifest)} where name = 'healthscope'`
    expect(check(await runHealthChecks({ environment: 'production' }))).toMatchObject({ ok: false, state: 'fault' })
  })
})


// #1829: a site with no mail server only stores its emails, and on a production site somebody waits for them.
const emailCheck = (checks: HealthCheck[]) => checks.find((c) => c.key === 'email-leaves-site')

scenario('A production site sends no email', async ({}, step) => {
  await step('the user runs a production site with no mail server', () => { vi.stubEnv('SMTP_HOST', '') })
  let checks: HealthCheck[] = []
  await step('the user checks its health', async () => { checks = await runHealthChecks({ environment: 'production' }) })
  await step('the user is told the site sends no email and how to connect a mail server', () => {
    expect(emailCheck(checks)).toMatchObject({ ok: false, state: 'setup-needed', title: 'Email leaves this site',
      message: 'This site sends no email. It has no mail server, so every email is only stored in the Email Sink and nobody receives it.',
      fix: expect.stringMatching(/SMTP_HOST.*cli mail:test.*docs\/DEPLOY\.md, "Email"/) })
  })
  await step('once a mail server is connected the check passes', async () => {
    vi.stubEnv('SMTP_HOST', 'mail.example.test')
    expect(emailCheck(await runHealthChecks({ environment: 'production' }))).toMatchObject({ ok: true, fix: null })
  })
})

scenario('A development site sends no email', async ({}, step) => {
  await step('the user has a development site with no mail server', () => { vi.stubEnv('SMTP_HOST', '') })
  let checks: HealthCheck[] = []
  await step('the user checks its health', async () => { checks = await runHealthChecks({ environment: 'development' }) })
  await step('nothing is said about email leaving the site', () => {
    expect(checks.length).toBeGreaterThan(0)
    expect(emailCheck(checks)).toBeUndefined()
  })
})

// #1814: every job waited half an hour for a long one, and each was reported as a stopped worker.
const NOW = new Date()
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000)
/** A job every minute, late by `last` minutes with its next run waiting, and another job that is its reason. */
async function heldUp(last: number) {
  await sql`delete from background_job`
  await sql`update scheduled_job set last_run_at = ${NOW}, last_duration_ms = 5, last_outcome = 'success'`
  await sql`insert into scheduled_job ${sql([
    { row_id: 'held_up', method: 'held_up', title: 'Held up', cadence: 'every minute', enabled: true, last_run_at: ago(last), last_outcome: 'success', last_duration_ms: 5 },
    { row_id: 'long_one', method: 'long_one', title: 'Sync the org chart', cadence: 'daily', enabled: true, last_run_at: ago(24 * 60), last_outcome: 'success', last_duration_ms: 5 },
  ])}`
  await sql`insert into background_job ${sql({ row_id: 'held_up', method: 'held_up', job_status: 'queued', run_at: ago(last - 1), trigger: 'schedule' })}`
}
const longOneRuns = (since: number) =>
  sql`insert into background_job ${sql({ row_id: 'long_one', method: 'long_one', job_status: 'running', run_at: ago(since), updated_at: ago(since), trigger: 'schedule' })}`
const heldUpCheck = async () => (await runHealthChecks({ now: NOW })).find((c) => c.key === 'scheduled-job:held_up')!

scenario('A long job holds up a short one', async ({}, step) => {
  await step('a job that runs every minute last ran 35 minutes ago and its next run is waiting', () => heldUp(35))
  await step('another job, "Sync the org chart", has been running for 34 minutes', () => longOneRuns(34))
  let seen!: HealthCheck
  await step('a System Manager looks at Instance Health', async () => { seen = await heldUpCheck() })
  await step("the late job's check passes and says it is waiting for \"Sync the org chart\"", () => {
    expect(seen).toMatchObject({ ok: true, fix: null })
    expect(seen.message).toMatch(/^Waiting for "Sync the org chart", running since .*\. Jobs run one at a time\.$/)
  })
})

scenario('The long job has just ended', async ({}, step) => {
  await step('a job that runs every minute last ran 35 minutes ago and its next run is waiting', () => heldUp(35))
  await step('another job, "Sync the org chart", ran for 34 minutes and ended a minute ago', () =>
    sql`insert into job_execution ${sql({ row_id: 'long_one_ran', job: 'long_one', method: 'long_one', attempt: 1, outcome: 'success', started_at: ago(35), duration_ms: 34 * 60_000 })}`)
  let seen!: HealthCheck
  await step('a System Manager looks at Instance Health', async () => { seen = await heldUpCheck() })
  await step("the late job's check passes and says it waited for \"Sync the org chart\"", () => {
    expect(seen).toMatchObject({ ok: true, fix: null })
    expect(seen.message).toMatch(/^Runs next: it waited for "Sync the org chart", which ended .*\. Jobs run one at a time\.$/)
  })
})

scenario('The long job never ends', async ({}, step) => {
  await step('a job that runs every minute last ran three hours ago and its next run is waiting', () => heldUp(180))
  await step('another job, "Sync the org chart", has been running for almost three hours', () => longOneRuns(179))
  let seen!: HealthCheck
  await step('a System Manager looks at Instance Health', async () => { seen = await heldUpCheck() })
  await step("the late job's check fails, saying that \"Sync the org chart\" may be stuck", () => {
    expect(seen).toMatchObject({ ok: false, severity: 'error' })
    expect(seen.message).toContain('has not run since')
    expect(seen.fix).toContain('"Sync the org chart" may be stuck')
  })
})
