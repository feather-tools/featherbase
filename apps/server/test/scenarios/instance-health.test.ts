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
