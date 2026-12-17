// Report access (#1046) by real reads on the platform: who sees which report is read fresh on
// every request, so removing a row, a role, a job or a bundle's report takes effect on the
// next one. Made-up people, stores and reports.
import type { CreateUserFn, TestClient } from '@featherbase/app-test-kit'
import { afterEach, describe, expect, vi } from 'vitest'
import { test as pgTest } from '@featherbase/app-test-kit'
import { sql } from '@featherbase/app-test-kit'
import { _setAlertSender } from '@featherbase/app-test-kit'
import { APP_DIR, REPORT_ROWS, createCoreTables, installApp, pinned, saveRow, step } from './helpers'

vi.setConfig({ testTimeout: 60_000 })

const test = pgTest.extend<{ admin: TestClient; createUser: CreateUserFn }>({
  admin: async ({ admin }, use) => use(pinned(admin)),
  createUser: async ({ createUser }, use) => use(async options => pinned(await createUser(options))),
})
process.env.MOTHERDUCK_TOKEN = 'made-up-token'
process.env.MOTHERDUCK_EMBED_TOKEN = 'made-up-embed-token'
void APP_DIR

afterEach(() => { vi.unstubAllGlobals(); _setAlertSender(null) })

async function setup(admin: TestClient, createUser: CreateUserFn) {
  await installApp(admin)
  await createCoreTables(admin)
  const save = (table: string, row: Record<string, unknown>) => saveRow(admin, table, row)
  await save('Site', { code: 'LKS', name: 'Lakeside', is_store: true })
  await save('Site', { code: 'HOF', name: 'Head Office', is_store: false })
  await save('Plant', { plant_code: '9901', plant_type: 'Store', site: 'LKS' })
  await save('Section', { row_id: 'LKS-S1', name: 'Sarees', site: 'LKS', status: 'Active' })
  await save('Subcategory', { row_id: '010101001', subcategory: 'Silk', subcategory_type: 'Merchandise' })
  await save('Section Subcategory', { section_subcategory_id: 'P1', store: 'LKS', subcategory: '010101001', section: 'LKS-S1', starts_on: '2026-01-01' })
  for (const row of REPORT_ROWS) await save('dash.report', row)
  await save('dash.report', { report_key: 'open', report_name: 'Company notices', dive_id: 'made-up-open-dive', filter_shape: 'No filter' })
  const person = async (name: string, roles = ['Dash Reader']) => createUser({ email: `${name}@example.test`, roles })
  const people = {
    leader: await person('ra-leader'), manager: await person('ra-manager'), office: await person('ra-office'),
    giver: await person('ra-giver', ['Dash Reader', 'Report Access Manager']), sysman: await person('ra-sysman', ['Dash Reader', 'System Manager']),
  }
  await save('Employee', { employee_code: '1', name: 'Made-up Leader', person: people.leader.user, status: 'Current' })
  await save('Employee', { employee_code: '2', name: 'Made-up Manager', person: people.manager.user, status: 'Current' })
  await save('Employee', { employee_code: '3', name: 'Made-up Office', person: people.office.user, status: 'Current' })
  await save('Job Assignment', { assignment_id: 'JA-1', employee: '1', job: 'Team Leader', site: 'LKS', section: 'LKS-S1', starts_on: '2026-01-01' })
  await save('Job Assignment', { assignment_id: 'JA-2', employee: '2', job: 'Store Manager', site: 'LKS', starts_on: '2026-01-01' })
  await save('Job Assignment', { assignment_id: 'JA-3', employee: '3', job: 'Head office staff', site: 'HOF', starts_on: '2026-01-01' })
  return { ...people, save }
}

const reports = (client: TestClient) => client.post<{ result: { key: string }[] }>('/api/app_reads/dash/reports', { payload: {} }).then(a => a.result.map(r => r.key))
const gate = (client: TestClient) => client.post<{ result: unknown }>('/api/app_reads/dash/can_open', { payload: {} }).then(a => a.result)
const catalog = (client: TestClient) => client.get<{ name: string }[]>('/api/app_catalog').then(list => list.map(app => app.name))
const give = (client: TestClient, payload: Record<string, unknown>) =>
  client.post<{ result: { id: string } }>('/api/app_actions/dash/give_report', { idempotencyKey: crypto.randomUUID(), payload }).then(a => a.result)
const remove = async (admin: TestClient, table: string, id: string) => {
  const row = await admin.get<{ updated_at: string }>(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(id)}`)
  const response = await admin.fetch(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(id)}?updated_at=${encodeURIComponent(row.updated_at)}`, { method: 'DELETE' })
  expect([response.status, response.status === 200 ? null : await response.text()]).toEqual([200, null])
}

// Tests that build the same world run their former steps in turn, each step's expectations labelled so a
// red test still says which rule broke. Steps sharing a test are ordered so no earlier step changes a later
// step's answer; steps that would are kept in separate tests.
const act = (client: TestClient, name: string, payload: Record<string, unknown>) =>
  client.post<{ result: { id: string } }>(`/api/app_actions/dash/${name}`, { idempotencyKey: crypto.randomUUID(), payload }).then(a => a.result)
const page = (client: TestClient) => client.post<{ result: {
  rows: { id: string; updated_at: string; given_by: string }[]
  bundles: { id: string; name: string; reports: { member: string; updated_at: string; key: string }[] }[]
} }>('/api/app_reads/dash/access_page', { payload: {} }).then(a => a.result)

describe('who sees which report, read fresh', () => {
  test('nobody sees a report until given; a row, a role or a job removed takes effect on the next request; reach shuts store reports; readers and managers are refused writes', async ({ admin, createUser }) => {
    const { leader, sysman, office, giver } = await setup(admin, createUser)

    // #1172 (owner, 10-Nov-2026, "Open for any Dash role"): Dash opens for its readers; reports still need giving.
    // Nobody sees a report until one is given, a System Manager included, though Dash opens for its readers.
    expect([await reports(leader), await gate(leader), (await catalog(leader)).includes('dash')], 'nobody sees a report until given').toEqual([[], true, true])
    expect([await reports(sysman), await gate(sysman)], 'a System Manager sees none either').toEqual([[], true])

    // A reader cannot list the access Tables, and cannot give a report.
    expect((await leader.fetch('/api/table/dash.report_access')).status, 'a reader cannot list the access Table').toBe(403)
    const readerGives = await leader.fetch('/api/app_actions/dash/give_report', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), payload: { report: 'sales', person: leader.user } }) })
    expect(readerGives.status, 'a reader cannot give a report').toBeGreaterThanOrEqual(400)

    // A Report Access Manager can't give themselves a role, a permission or a data scope.
    for (const [table, row] of [
      ['Permission', { ref_table: 'dash.report', role: 'Dash Reader', operation: 'write' }],
      ['Has Role', { parent: giver.user, parenttype: 'Person', role: 'System Manager' }],
      ['Data Scope', { name: 'ra-widen' }],
    ] as const) {
      const response = await giver.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table, row }) })
      expect([table, response.status], 'a Report Access Manager cannot widen their own access').toEqual([table, 403])
    }

    // A report given directly opens, and is gone on the next request once the row is removed.
    await give(giver, { report: 'sales', person: leader.user })
    expect([await reports(leader), await gate(leader), (await catalog(leader)).includes('dash')], 'a report given directly opens').toEqual([['sales'], true, true])
    // Removed as the Report access page removes it: the row as the page lists it.
    const accessPage = await giver.post<{ result: { rows: { id: string; updated_at: string }[] } }>('/api/app_reads/dash/access_page', { payload: {} })
    const [row] = accessPage.result.rows
    await giver.post('/api/app_actions/dash/remove_report_access', { idempotencyKey: crypto.randomUUID(), payload: { id: row.id, updated_at: row.updated_at } })
    expect([await reports(leader), await gate(leader)], 'a removed row is gone on the next request').toEqual([[], true])

    // A report given to a role is gone once the person loses the role.
    await sql`insert into role (row_id, created_by, updated_by) values ('Store Reviewers', 'Administrator', 'Administrator') on conflict do nothing`
    await sql`insert into has_role (row_id, parent, parenttype, parentfield, role, created_by, updated_by) values ('hr-ra-1', ${leader.user!}, 'Person', 'roles', 'Store Reviewers', 'Administrator', 'Administrator')`
    await give(giver, { report: 'vendor_sales', role: 'Store Reviewers' })
    expect(await reports(leader), 'a report given to a role opens').toEqual(['vendor_sales'])
    await sql`delete from has_role where row_id = 'hr-ra-1'`
    expect(await reports(leader), 'a report given to a role is gone with the role').toEqual([])

    // The lookup says a whole-stores report won't open for someone whose job reaches part of a store.
    await give(giver, { report: 'store_target', person: leader.user })
    const partLookup = await giver.post<{ result: { reports: { key: string; closed: string | null }[] } }>('/api/app_reads/dash/person_lookup', { payload: { person: leader.user } })
    expect(partLookup.result.reports.map(r => [r.key, r.closed]), 'the lookup says why a whole-stores report stays shut').toEqual([['store_target', 'Given, but it covers whole stores and their job reaches part of a store']])
    expect([await reports(leader), await gate(leader)], 'a whole-stores report stays shut for part of a store').toEqual([[], true])

    // A store-filtered report given to someone whose job reaches no store stays shut; one taking no filter opens.
    await give(giver, { report: 'sales', person: office.user })
    // #1172: Dash itself opens for them (its reader role), and the store-filtered report still doesn't.
    expect([await reports(office), await gate(office)], 'a store-filtered report stays shut for a job reaching no store').toEqual([[], true])
    await give(giver, { report: 'open', person: office.user })
    expect([await reports(office), await gate(office)], 'a report taking no filter opens for a job reaching no store').toEqual([['open'], true])
    const lookup = await giver.post<{ result: { reports: { key: string; closed: string | null; because: string[] }[] } }>('/api/app_reads/dash/person_lookup', { payload: { person: office.user } })
    expect(lookup.result.reports, 'the lookup says why a store-filtered report stays shut').toEqual([
      { key: 'open', name: 'Company notices', because: ['Given directly'], closed: null },
      { key: 'sales', name: 'Sales versus target', because: ['Given directly'], closed: 'Given, but their job reaches no store' },
    ])

    // A report given to a job is gone once the job ends. Last: it ends the leader's job.
    await give(giver, { report: 'sales', job: 'Team Leader' })
    expect(await reports(leader), 'a report given to a job opens').toEqual(['sales'])
    const job = await admin.get<{ updated_at: string }>('/api/table/Job%20Assignment/JA-1')
    await saveRow(admin, 'Job Assignment', { row_id: 'JA-1', updated_at: job.updated_at, ends_on: '2026-02-01' })
    expect(await reports(leader), 'a report given to a job is gone once the job ends').toEqual([])
  })

  test("a bundle's reports reach everyone given it, and a report taken out of it is gone; a report not given is refused before MotherDuck is called; the save rule", async ({ admin, createUser }) => {
    const { leader, manager, giver, save } = await setup(admin, createUser)
    const bundle = await save('dash.report_bundle', { bundle_name: 'Store pack' })
    await save('dash.report_bundle_member', { report_bundle: bundle.row_id, report: 'sales' })
    const vendors = await save('dash.report_bundle_member', { report_bundle: bundle.row_id, report: 'vendor_sales' })
    await give(giver, { report_bundle: bundle.row_id, role: 'Dash Reader' })
    expect([await reports(leader), await reports(manager)], "a bundle's reports reach everyone given it").toEqual([['sales', 'vendor_sales'], ['sales', 'vendor_sales']])
    await remove(admin, 'dash.report_bundle_member', String(vendors.row_id))
    expect([await reports(leader), await reports(manager)], 'a report taken out of a bundle is gone').toEqual([['sales'], ['sales']])

    // Opening a report not given is refused before anything goes out: the embed session for a report
    // not given is refused and MotherDuck is never called.
    await give(giver, { report: 'sales', person: leader.user })
    await admin.post('/api/save_row', { table: 'App Setting', row: { row_id: 'dash.embed_service_account', value: 'svc-made-up' } })
    const called: string[] = []
    const real = globalThis.fetch
    vi.stubGlobal('fetch', async (url: string | URL | Request, init?: RequestInit) => {
      if (!String(url).startsWith('https://api.motherduck.com/')) return real(url, init)
      called.push(String(url))
      return new Response(JSON.stringify({ session: 'made-up-session' }), { status: 200 })
    })
    expect(await leader.post('/api/app_reads/dash/embed_session', { payload: { report: 'vendor_sales' } }), 'the embed session for a report not given is refused').toEqual({ result: { refused: 'no_access' } })
    expect(called, 'MotherDuck is never called for a report not given').toEqual([])

    // The save rule refuses a row giving two things or to two receivers, and the same thing given twice.
    const saving = (row: Record<string, unknown>) => admin.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ table: 'dash.report_access', row }) })
    expect((await saving({ report: 'sales', report_bundle: 'x', person: leader.user })).status, 'the save rule refuses two things').toBe(417)
    expect((await saving({ report: 'sales', person: leader.user, job: 'Team Leader' })).status, 'the save rule refuses two receivers').toBe(417)
    await give(giver, { report: 'sales', job: 'Team Leader' })
    expect((await saving({ report: 'sales', job: 'Team Leader' })).status, 'the save rule refuses the same thing given twice').not.toBe(200)
  })
})

describe('removals and bundles keep their history', () => {
  test('a removed row stays, marked removed, with who removed it in its history, and the same thing can be given again; someone holding no role opens Dash once Dash Reader goes to everyone', async ({ admin, createUser }) => {
    const { leader, giver, save } = await setup(admin, createUser)
    await sql`update person set full_name = 'Made-up Giver' where row_id = ${giver.user!}`
    const { id } = await give(giver, { report: 'sales', person: leader.user })
    const [row] = (await page(giver)).rows
    expect(row.given_by, 'the page names who gave it').toBe('Made-up Giver')
    await act(giver, 'remove_report_access', { id: row.id, updated_at: row.updated_at })
    expect([await reports(leader), (await page(giver)).rows], 'a removed row is off the page and shut').toEqual([[], []])
    const [kept] = await sql`select removed, access_key, updated_by from dash.report_access where row_id = ${id}`
    expect([Boolean(kept.removed), kept.access_key, kept.updated_by], 'a removed row stays, marked removed').toEqual([true, null, giver.user])
    const history = await sql`select created_by from version where ref_table = 'dash.report_access' and ref_name = ${id}`
    expect(history.map(v => v.created_by), 'who removed it is in its history').toContain(giver.user)
    await give(giver, { report: 'sales', person: leader.user })
    expect(await reports(leader), 'the same thing can be given again').toEqual(['sales'])

    // Someone holding no role opens Dash once Dash Reader goes to everyone and a report reaches their job.
    // Last: it gives Dash Reader to everyone.
    const plain = await createUser({ email: 'ra-plain@example.test', roles: [] })
    await save('Employee', { employee_code: '4', name: 'Made-up Plain', person: plain.user, status: 'Current' })
    await save('Job Assignment', { assignment_id: 'JA-4', employee: '4', job: 'Team Leader', site: 'LKS', section: 'LKS-S1', starts_on: '2026-01-01' })
    await give(giver, { report: 'sales', job: 'Team Leader' })
    expect((await catalog(plain)).includes('dash'), 'no role, no Dash').toBe(false)
    await admin.post('/api/save_row', { table: 'System Settings', row: { everyone_roles: 'Dash Reader' } })
    expect([(await catalog(plain)).includes('dash'), await reports(plain)], 'Dash Reader to everyone opens Dash').toEqual([true, ['sales']])
  })

  test('a Report Access Manager makes a bundle, puts reports in it and takes one out, on the page', async ({ admin, createUser }) => {
    const { leader, giver } = await setup(admin, createUser)
    const { id: bundle } = await act(giver, 'make_bundle', { name: 'Team leader pack' })
    await act(giver, 'add_to_bundle', { bundle, report: 'sales' })
    await act(giver, 'add_to_bundle', { bundle, report: 'vendor_sales' })
    await give(giver, { report_bundle: bundle, job: 'Team Leader' })
    expect(await reports(leader)).toEqual(['sales', 'vendor_sales'])
    const [pack] = (await page(giver)).bundles
    const vendors = pack.reports.find(r => r.key === 'vendor_sales')!
    await act(giver, 'remove_from_bundle', { id: vendors.member, updated_at: vendors.updated_at })
    expect([await reports(leader), (await page(giver)).bundles[0].reports.map(r => r.key)]).toEqual([['sales'], ['sales']])
    await act(giver, 'add_to_bundle', { bundle, report: 'vendor_sales' })
    expect(await reports(leader)).toEqual(['sales', 'vendor_sales'])
    const refused = await giver.fetch('/api/app_actions/dash/make_bundle', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), payload: { name: 'Team leader pack' } }) })
    expect(await refused.text()).toContain('There is already a bundle with that name')
    const reader = await leader.fetch('/api/app_actions/dash/make_bundle', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ idempotencyKey: crypto.randomUUID(), payload: { name: 'Mine' } }) })
    expect(reader.status).toBeGreaterThanOrEqual(400)

    // #1169: a Report Access Manager creates reports with nobody's approval: they add a Dive and give it at once. A
    // reader can do neither. (Before 0.13.3 an upgrade rehearsal proved this; production is past that version.)
    await step('a Report Access Manager adds a Dive a reader then opens; a reader can neither add one nor list the Dives', async () => {
      const DIVE = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      const action = (client: TestClient, name: string, payload: Record<string, unknown>) =>
        client.post<{ result: Record<string, unknown> }>(`/api/app_actions/dash/${name}`, { idempotencyKey: crypto.randomUUID(), payload })
      expect((await sql`select operation from permission where role = 'Report Access Manager' and ref_table = 'dash.report' order by operation`).map(r => r.operation)).toEqual(['create', 'read'])
      const manager = await createUser({ email: 'add-dive-manager@example.test', roles: ['Dash Reader', 'Report Access Manager'] })
      const newReader = await createUser({ email: 'add-dive-reader@example.test', roles: ['Dash Reader'] })
      expect((await action(manager, 'add_report', { dive_id: DIVE, name: 'Floor stock' })).result).toEqual({ key: 'floor-stock', name: 'Floor stock' })
      expect(await sql`select report_key, report_name, dive_id, filter_shape from dash.report where report_key = 'floor-stock'`)
        .toEqual([{ report_key: 'floor-stock', report_name: 'Floor stock', dive_id: DIVE, filter_shape: 'No filter' }])
      // The review's hole (#1169): a manager's own save of a second report on a Dive already in
      // Dash, taking no filter, would give every store's figures. Refused on the generic path too.
      await expect(manager.post('/api/table/dash.report', { report_key: 'floor-again', report_name: 'Floor again', dive_id: DIVE.toUpperCase(), filter_shape: 'No filter' }))
        .rejects.toMatchObject({ message: expect.stringContaining('That Dive is already in Dash as Floor stock') })
      await action(manager, 'give_report', { report: 'floor-stock', person: newReader.user })
      expect((await newReader.post<{ result: { key: string }[] }>('/api/app_reads/dash/reports', { payload: {} })).result.map(r => r.key)).toEqual(['floor-stock'])

      await expect(action(newReader, 'add_report', { dive_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Mine' }))
        .rejects.toMatchObject({ message: expect.stringContaining('Only a Report Access Manager or a System Manager') })
      await expect(newReader.post('/api/app_reads/dash/dive_choices', { payload: {} }))
        .rejects.toMatchObject({ message: expect.stringContaining('Only a Report Access Manager or a System Manager can add reports') })
    })
  })
})

describe('the Report access page', () => {
  test('a reader with no report opens Dash and asks for nothing; the page lists who has what for a manager only; same-named people told apart', async ({ admin, createUser }) => {
    const { leader, giver, save } = await setup(admin, createUser)

    // #1172: a Dash reader with no report opens Dash and asks for nothing; only someone holding no Dash
    // role is refused, and their request is mailed to the Report Access Managers. First: the reader holds no report.
    await sql`update person set email = 'ra-giver@example.test' where row_id = ${giver.user!}`
    const mailed: string[] = []
    _setAlertSender(async message => { mailed.push(message.to) })
    const opened = await leader.fetch('/dash/', { headers: { accept: 'text/html' } })
    const asked = { status: opened.status, mailed: [...mailed] }
    const stranger = await createUser({ email: 'no-dash-role@example.test', roles: [] })
    const refused = await stranger.fetch('/dash/', { headers: { accept: 'text/html' } })
    const waiting = await giver.post<{ result: { waiting: { person: string }[] } }>('/api/app_reads/dash/access_page', { payload: {} })
    expect([asked, refused.status, mailed.includes('ra-giver@example.test'), waiting.result.waiting.map(w => w.person)], 'opening Dash with no report, and with no Dash role')
      .toEqual([{ status: 200, mailed: [] }, 403, true, [stranger.user]])

    // Lists who has what, by name and kind, for a Report Access Manager only.
    await give(giver, { report: 'sales', job: 'Team Leader' })
    await give(giver, { report: 'open', person: leader.user })
    const listed = await giver.post<{ result: { rows: { gives: unknown; to: unknown; given_by: string }[] } }>('/api/app_reads/dash/access_page', { payload: {} })
    expect(listed.result.rows.map(({ gives, to }) => [gives, to]), 'the page lists who has what, by name and kind').toEqual([
      [{ kind: 'Report', name: 'Company notices' }, { kind: 'Person', name: 'Made-up Leader', who: { code: '1', jobs: ['Team Leader · Lakeside'], staff: 'current' } }],
      [{ kind: 'Report', name: 'Sales versus target' }, { kind: 'Job', name: 'Team Leader' }],
    ])
    expect((await leader.fetch('/api/app_reads/dash/access_page', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payload: {} }) })).status, 'a reader cannot read the page').toBeGreaterThanOrEqual(400)

    // #1216: people with the same name are told apart by code, job and site, read by a manager who can't read Employee.
    // Tells two people with the same name apart, and finds one by employee code.
    const twin = await createUser({ email: 'ra-twin@example.test', roles: ['Dash Reader'] })
    await save('Employee', { employee_code: 'TN0042', name: 'Made-up Leader', person: twin.user, status: 'Current' })
    await save('Job Assignment', { assignment_id: 'JA-42', employee: 'TN0042', job: 'Head office staff', site: 'HOF', starts_on: '2026-01-01' })
    const search = (q: string) => giver.post<{ result: { name: string; code: string | null; jobs: string[]; staff: string }[] }>('/api/app_reads/dash/person_search', { payload: { q } })
      .then(a => a.result.map(({ name, code, jobs, staff }) => ({ name, code, jobs, staff })))
    expect(await search('made-up leader'), 'two people with the same name told apart').toEqual([
      { name: 'Made-up Leader', code: '1', jobs: ['Team Leader · Lakeside'], staff: 'current' },
      { name: 'Made-up Leader', code: 'TN0042', jobs: ['Head office staff · Head Office'], staff: 'current' },
    ])
    expect((await search('tn004')).map(found => found.code), 'found by employee code').toEqual(['TN0042'])
    // More than twenty with one name, saved in reverse: the first twenty by code, not the database's pick.
    const codes = Array.from({ length: 22 }, (_, i) => `TW${String(i + 1).padStart(2, '0')}`)
    for (const code of [...codes].reverse()) {
      const twin = await createUser({ email: `ra-${code.toLowerCase()}@example.test`, roles: ['Dash Reader'] })
      await save('Employee', { employee_code: code, name: 'Made-up Twin', person: twin.user, status: 'Current' })
    }
    expect((await search('made-up twin')).map(found => found.code), 'the first twenty by code').toEqual(codes.slice(0, 20))
    const reader = await createUser({ email: 'ra-reader@example.test', roles: ['Dash Reader'] })
    expect((await reader.fetch('/api/app_reads/dash/person_search', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payload: { q: 'tn004' } }) })).status, 'a reader cannot search people').toBeGreaterThanOrEqual(400)
  })
})

// #1173: the platform's Waiting for access drawer gives Dash reports through give_report.
describe('the Waiting for access drawer', () => {
  type Details = { id: string; role_hints: Record<string, number>; apps: { app: string; title: string; about: { label: string; value: string }[]; choices: { id: string; label: string; group?: string; given?: boolean }[] }[] }
  const requestOf = async (person: string) => String((await sql`select row_id from access_request where person = ${person} and app_name = 'dash'`)[0].row_id)
  // Since #1172 any Dash role opens Dash, so nobody holding one waits for it: the person asking holds none.
  const withoutDashRole = async (person: string) => { await sql`delete from has_role where parent = ${person} and role = 'Dash Reader'` }

  test('shows their job, site and section, a hint from people in the same job, and the bundles and reports Dash can give; a report given on its own brings Dash Reader', async ({ admin, createUser }) => {
    const { office, sysman, save, giver } = await setup(admin, createUser)
    // A colleague in the same job who holds a role.
    await sql`insert into role (row_id, created_by, updated_by) values ('Master Data Editor', 'Administrator', 'Administrator') on conflict do nothing`
    const colleague = await createUser({ email: 'ra-colleague@example.test', roles: ['Dash Reader', 'Master Data Editor'] })
    await save('Employee', { employee_code: '4', name: 'Made-up Colleague', person: colleague.user, status: 'Current' })
    await save('Job Assignment', { assignment_id: 'JA-4', employee: '4', job: 'Head office staff', site: 'HOF', starts_on: '2026-01-01' })
    const bundle = (await giver.post<{ result: { id: string } }>('/api/app_actions/dash/make_bundle', { idempotencyKey: crypto.randomUUID(), payload: { name: 'All reports' } })).result.id
    await give(giver, { report: 'open', person: colleague.user })
    await withoutDashRole(office.user!)
    await office.fetch('/api/access_request', { method: 'POST', body: JSON.stringify({ app: 'dash' }) })
    const details = await sysman.get<Details>(`/api/access_request/${await requestOf(office.user!)}`)
    const dash = details.apps.find(app => app.app === 'dash')!
    expect(dash.title, 'the drawer names Dash').toBe('Dash reports')
    expect(dash.about, 'the drawer shows their job and site').toEqual([{ label: 'Job', value: 'Head office staff' }, { label: 'Site', value: 'Head Office' }])
    expect(details.role_hints['Master Data Editor'], 'a hint from people in the same job').toBe(1)
    // Someone with no current Employee row is told why store reports won't open.
    const stranger = await createUser({ email: 'ra-stranger@example.test', roles: [] })
    await stranger.fetch('/api/access_request', { method: 'POST', body: JSON.stringify({ app: 'dash' }) })
    const strangerDetails = await sysman.get<Details>(`/api/access_request/${await requestOf(stranger.user!)}`)
    expect(strangerDetails.apps[0].about, 'someone not on the staff list is told why').toEqual([{ label: 'Staff list', value: 'Not a current employee, so store reports won’t open' }])
    expect(dash.choices, 'the bundles and reports Dash can give').toEqual(expect.arrayContaining([
      { id: `bundle:${bundle}`, label: 'All reports', group: 'Bundle', given: false, payload: { report_bundle: bundle } },
      expect.objectContaining({ id: 'report:sales', group: 'Report', given: false }),
    ]))

    // A report given on its own brings Dash Reader, the role that opens Dash (#1172: a Dash role opens it), so the request goes.
    const id = await requestOf(office.user!)
    const opener = await sysman.get<{ apps: { opener?: string | null }[] }>(`/api/access_request/${id}`)
    expect(opener.apps[0].opener, 'Dash Reader opens Dash').toBe('Dash Reader')
    const answer = await sysman.post<{ given: string[]; open: boolean }>(`/api/access_request/${id}/approve`, { grants: [{ app: 'dash', choice: 'report:sales' }] })
    expect(answer, 'a report given on its own brings Dash Reader').toMatchObject({ given: ['Dash Reader', 'Dash reports: Report Sales versus target'], failed: [], open: true })
    expect(await gate(office), 'Dash opens').toBe(true)
    expect(await sql`select 1 from access_request where row_id = ${id}`, 'the request goes').toHaveLength(0)
  })

  test('a choice Dash does not offer is refused, and a Report Access Manager cannot use the drawer; approving Dash Reader and a report gives the report through Dash, records who gave it, and the request goes once Dash opens', async ({ admin, createUser }) => {
    const { office, sysman, giver } = await setup(admin, createUser)
    await withoutDashRole(office.user!)
    await office.fetch('/api/access_request', { method: 'POST', body: JSON.stringify({ app: 'dash' }) })
    const id = await requestOf(office.user!)
    const refused = await sysman.fetch(`/api/access_request/${id}/approve`, { method: 'POST', body: JSON.stringify({ grants: [{ app: 'dash', choice: 'report:nope' }] }) })
    expect(refused.status, 'a choice Dash does not offer is refused').toBe(417)
    expect((await giver.fetch(`/api/access_request/${id}`)).status, 'a Report Access Manager cannot use the drawer').toBe(403)
    expect(await sql`select 1 from dash.report_access where person = ${office.user!}`, 'a refused choice gives nothing').toEqual([])

    // Approving Dash Reader and a report gives the report through Dash, records who gave it, and the request goes once Dash opens.
    const answer = await sysman.post<{ given: string[]; open: boolean }>(`/api/access_request/${id}/approve`, { roles: ['Dash Reader'], grants: [{ app: 'dash', choice: 'report:open' }] })
    expect(answer, 'approving Dash Reader and a report').toMatchObject({ given: ['Dash Reader', 'Dash reports: Report Company notices'], failed: [], open: true })
    expect(await reports(office), 'the report is given through Dash').toEqual(['open'])
    expect(await sql`select 1 from access_request where row_id = ${id}`, 'the request goes once Dash opens').toHaveLength(0)
    const [row] = await sql`select person from dash.report_access where report = 'open'`
    expect(row.person, 'the grant is to the person asking').toBe(office.user)
    // One line per thing given, by whoever approved.
    const log = await sql`select "user", operation from activity_log where operation like 'access\\_granted%' and operation like ${`%${office.user}%`} order by operation`
    expect(log, 'one log line per thing given, by whoever approved').toEqual([
      { user: sysman.user, operation: `access_granted for ${office.user} in dash: Dash reports: Report Company notices` },
      { user: sysman.user, operation: `access_granted for ${office.user} in dash: roles Dash Reader` },
    ])
  })
})
