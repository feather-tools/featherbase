// motherduck-accounts (#1945), the scenarios the server answers: a login that will never be linked says why, and what
// Resigned does besides. Made-up people throughout.
import { afterEach, expect } from 'vitest'
import { resolve } from 'node:path'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { makePerson } from '../fixtures'
import { sql, withTransaction } from '../../src/db'
import { overrideVariable } from '../../src/env'
import { applyMigrationFile } from '../../src/migrate'
import { _setMotherDuckUsersFetch, motherDuckSyncAccount, syncMotherDuckAccounts, type MotherDuckUser } from '../../src/motherduck-accounts'
import { discoverPackages } from '../../src/runtime-packages'
import type { ReviewedAccount } from '../../src/motherduck-review'

const scenario = scenarioFor(test, 'motherduck-accounts')
afterEach(async () => {
  await discoverPackages([])
  _setMotherDuckUsersFetch(null)
  overrideVariable('MOTHERDUCK_TOKEN', undefined)
})

const login = (row_id: string, username: string, more: Record<string, unknown> = {}) =>
  sql`insert into motherduck_account ${sql({ row_id, username, account_status: 'Active', service_account: false, ...more } as never)}`
/** A change the sync kept, `day` days into December: the later the day, the later it happened. */
const change = (row_id: string, account: string, change_kind: string, day: number, more: Record<string, unknown> = {}) =>
  sql`insert into motherduck_account_change ${sql({ row_id, summary: `${account} · ${change_kind}`, account, change_kind, created_at: `2026-12-${String(day).padStart(2, '0')}T06:00:00Z`, ...more } as never)}`
const answers = async (account: string) => (await sql`select change_kind, reason, asked_by, ticket from motherduck_account_change where account = ${account} order by created_at, row_id`).map((r) => ({ ...r }))
const linking = (admin: TestClient) => admin.get<{ accounts: ReviewedAccount[]; changes: { row_id: string }[] }>('/api/motherduck_accounts/linking')
const decide = async (admin: TestClient, id: string, decision: object) => admin.fetch(`/api/motherduck_accounts/${id}/decide`, { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ updated_at: (await linking(admin)).accounts.find((a) => a.row_id === id)!.updated_at, ...decision }) })
const row = async (id: string) => ({ ...(await sql`select person, outside_kind from motherduck_account where row_id = ${id}`)[0] })
const reasons = async (admin: TestClient, id: string) =>
  (await admin.get<{ versions: { data: { reason?: { about: string; why?: string } } }[] }>(`/api/activity/MotherDuck%20Account/${id}`)).versions.flatMap((v) => v.data.reason ?? [])
/** MotherDuck lists these, and the sync reads it. */
const synced = (...users: (Partial<MotherDuckUser> & { id: string; username: string })[]) => {
  overrideVariable('MOTHERDUCK_TOKEN', 'md-read-token')
  _setMotherDuckUsersFetch(async () => Response.json({ users, next_page_token: null }))
  return syncMotherDuckAccounts()
}
const ravi = { id: 'md-ravi', username: 'ravi_md', email: 'ravi@lakeside.example' }, nila = { id: 'md-nila', username: 'nilar' }
async function reviewer() {
  const id = await makePerson({ full_name: 'Reviewer Person', email: 'reviewer-1945@example.test' })
  await sql`insert into single_value (table_name, field, value) values ('System Settings', 'motherduck_reviewer', ${id}) on conflict (table_name, field) do update set value = excluded.value`
  return id
}
async function withTickets(admin: TestClient) {
  await discoverPackages([resolve('../..', 'example-apps/tickets')])
  await admin.post('/api/install_app', { name: 'tickets' })
  await sql`insert into app_setting (row_id, app, setting, value) values ('tickets.support_users', 'tickets', 'support_users', ${JSON.stringify([await motherDuckSyncAccount()])})
    on conflict (row_id) do update set value = excluded.value`
  return reviewer()
}
const ticketOf = async (id: string) => (await sql`select t.row_id, t.ticket_state from motherduck_account a join tickets.ticket t on t.row_id = a.review_ticket where a.row_id = ${id}`)[0]

test.for(['Resigned', 'Consultant', 'Vendor', 'Shared Login', 'Service Account'])('%s is reason enough, with no person and no note', async (outside_kind, { admin }) => {
  await login('md-ravi', 'ravi_md')
  expect((await decide(admin, 'md-ravi', { outside_kind })).status).toBe(200)
  expect(await row('md-ravi')).toEqual({ person: null, outside_kind })
})

scenario('No reason is given', async ({ admin }, step) => {
  let refused!: Response
  await step(/^the login "ravi_md" is to be reviewed/, () => login('md-ravi', 'ravi_md'))
  await step(/gives no reason$/, async () => { refused = await decide(admin, 'md-ravi', {}) })
  await step(/^it is refused/, async () => {
    expect([refused.status, (await refused.json()).error.fields]).toEqual([417, { outside_kind: 'Say why it will not be linked' }])
    expect(await row('md-ravi')).toEqual({ person: null, outside_kind: null })
  })
})

test('nor does saying nothing take a decision back: that is asked for, and leaves the login to be reviewed', async ({ admin }) => {
  await login('md-ravi', 'ravi_md', { outside_kind: 'Vendor' })
  expect((await decide(admin, 'md-ravi', {})).status).toBe(417)
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned', put_back: true })).status).toBe(417)
  expect(await row('md-ravi')).toEqual({ person: null, outside_kind: 'Vendor' })
  expect((await decide(admin, 'md-ravi', { put_back: true, why: 'Wrong login' })).status).toBe(200)
  expect(await row('md-ravi')).toEqual({ person: null, outside_kind: null })
  expect(await reasons(admin, 'md-ravi')).toEqual([{ about: 'Put back to review', why: 'Wrong login' }])
})

scenario('Somebody who resigned', async ({ admin }, step) => {
  let bala!: string
  await step(/^the account "ravi_md" was switched off and then removed/, async () => {
    bala = await makePerson({ full_name: 'Bala Kumar', email: 'bala-1945@example.test' })
    await login('md-ravi', 'ravi_md', { account_status: 'Removed' })
    await change('c1', 'md-ravi', 'Switched Off', 1)
    await change('c2', 'md-ravi', 'Removed', 2)
  })
  await step(/^a System Manager marks "ravi_md" Resigned/, async () => expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned', asked_by: bala, ticket: 'HR-12' })).status).toBe(200))
  await step(/^both changes have the reason Left/, async () => {
    const left = { reason: 'Left', asked_by: bala, ticket: 'HR-12' }
    expect(await answers('md-ravi')).toEqual([{ change_kind: 'Switched Off', ...left }, { change_kind: 'Removed', ...left }])
    expect((await linking(admin)).changes).toEqual([])
  })
})

test('Resigned changes no answer somebody gave, nor asks about a time before the account came back; the record\'s own page does the same', async ({ admin }) => {
  await login('md-ravi', 'ravi_md', { account_status: 'Removed' })
  await change('c1', 'md-ravi', 'Switched Off', 1)
  await change('c2', 'md-ravi', 'Back', 2)
  await change('c3', 'md-ravi', 'Switched Off', 3, { reason: 'Security', ticket: 'IT-7' })
  await change('c4', 'md-ravi', 'Removed', 4)
  const { updated_at } = (await linking(admin)).accounts[0]!
  await admin.post('/api/save_row', { table: 'MotherDuck Account', row: { row_id: 'md-ravi', outside_kind: 'Resigned', updated_at } })
  const after = [
    { change_kind: 'Switched Off', reason: null, asked_by: null, ticket: null }, { change_kind: 'Back', reason: null, asked_by: null, ticket: null },
    { change_kind: 'Switched Off', reason: 'Security', asked_by: null, ticket: 'IT-7' }, { change_kind: 'Removed', reason: 'Left', asked_by: null, ticket: null }]
  expect(await answers('md-ravi')).toEqual(after)
  // Said again, with a ticket: it is answered already.
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned', ticket: 'HR-12' })).status).toBe(200)
  expect(await answers('md-ravi')).toEqual(after)
})

test('once somebody decides about a login that came back, it is as any other', async ({ admin }) => {
  const person = await makePerson({ full_name: 'Ravi Nair', email: ravi.email })
  const cameBack = async () => (await sql`select came_back_on is not null as so from motherduck_account where row_id = 'md-ravi'`)[0]!.so
  const again = () => sql`update motherduck_account set person = null, outside_kind = null, came_back_on = '2026-12-30', email = ${ravi.email} where row_id = 'md-ravi'`
  await login('md-ravi', 'ravi_md')
  for (const decision of [{ person }, { outside_kind: 'Vendor' }, { put_back: true }]) {
    await again()
    expect((await decide(admin, 'md-ravi', decision)).status).toBe(200)
    expect(await cameBack()).toBe(false)
  }
  expect(await synced(ravi)).toMatchObject({ linked: 1 })
  // On the record's own page too.
  await again()
  const { updated_at } = (await linking(admin)).accounts[0]!
  await admin.post('/api/save_row', { table: 'MotherDuck Account', row: { row_id: 'md-ravi', person, updated_at } })
  expect([await row('md-ravi'), await cameBack()]).toEqual([{ person, outside_kind: null }, false])
})

test('Resigned keeps who asked and the ticket somebody entered on the change, and fills only what is missing', async ({ admin }) => {
  const bala = await makePerson({ full_name: 'Bala Kumar' }), other = await makePerson({ full_name: 'Other Person' })
  for (const id of ['a', 'b', 'c']) await login(`md-${id}`, `user_${id}`, { account_status: 'Removed' })
  await change('c1', 'md-a', 'Removed', 1, { asked_by: bala, ticket: 'IT-7' })
  await change('c2', 'md-b', 'Removed', 1, { asked_by: bala, ticket: 'IT-7' })
  await change('c3', 'md-c', 'Removed', 1, { asked_by: bala })
  await decide(admin, 'md-a', { outside_kind: 'Resigned' })
  for (const id of ['b', 'c']) await decide(admin, `md-${id}`, { outside_kind: 'Resigned', asked_by: other, ticket: 'HR-12' })
  const left = { change_kind: 'Removed', reason: 'Left', asked_by: bala }
  expect([await answers('md-a'), await answers('md-b'), await answers('md-c')]).toEqual([[{ ...left, ticket: 'IT-7' }], [{ ...left, ticket: 'IT-7' }], [{ ...left, ticket: 'HR-12' }]])
})

test('a long link to the ticket is kept with the login and its change; one too long is said on the ticket', async ({ admin }) => {
  await login('md-ravi', 'ravi_md', { account_status: 'Removed' })
  await change('c1', 'md-ravi', 'Removed', 1)
  const refused = await decide(admin, 'md-ravi', { outside_kind: 'Resigned', ticket: 'x'.repeat(2001) })
  expect([refused.status, (await refused.json()).error.fields]).toEqual([417, { ticket: 'Keep it under 2,000 characters' }])
  const ticket = `https://tickets.example/${'a'.repeat(600)}`
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned', ticket })).status).toBe(200)
  expect((await answers('md-ravi'))[0]).toMatchObject({ reason: 'Left', ticket })
  expect(await reasons(admin, 'md-ravi')).toEqual([{ about: 'Removed', why: 'Left', ticket }, { about: 'Marked Resigned', ticket }])
})

test('no other reason answers why an account went; a decision that is not saved answers nothing', async ({ admin }) => {
  await login('md-ravi', 'ravi_md', { account_status: 'Removed' })
  await change('c1', 'md-ravi', 'Removed', 1)
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned', updated_at: '2020-01-01T00:00:00.000Z' })).ok).toBe(false)
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Vendor' })).status).toBe(200)
  expect((await answers('md-ravi'))[0]!.reason).toBeNull()
})

scenario('Marked before the account is switched off', async ({ admin }, step) => {
  let told!: string
  await step(/^"ravi_md" is marked Resigned while its account is Active/, async () => {
    told = await reviewer()
    await synced(ravi)
    expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned' })).status).toBe(200)
  })
  await step(/^MotherDuck switches it off/, async () => { expect((await synced({ ...ravi, is_deprovisioned: true })).changes).toEqual([]) })
  await step(/^that change has the reason Left/, async () => {
    expect(await answers('md-ravi')).toEqual([{ change_kind: 'Switched Off', reason: 'Left', asked_by: null, ticket: null }])
    expect(await sql`select 1 from notification_log where for_user = ${told}`).toEqual([])
    expect(await row('md-ravi')).toEqual({ person: null, outside_kind: 'Resigned' })
  })
})

scenario('A resigned person\'s account comes back', async ({ admin }, step) => {
  let first!: string, person!: string
  const off = { is_deprovisioned: true }
  await step(/^"ravi_md", marked Resigned, with the email of Ravi Nair/, async () => {
    await withTickets(admin)
    expect((await synced(ravi, nila)).tickets_raised).toHaveLength(2)
    first = String((await ticketOf('md-ravi'))!.row_id)
    await decide(admin, 'md-ravi', { outside_kind: 'Resigned' })
    await decide(admin, 'md-nila', { outside_kind: 'Consultant' })
    person = await makePerson({ full_name: 'Ravi Nair', email: ravi.email })
    // Their tickets close, saying why, and none is raised for them again.
    expect(await synced({ ...ravi, ...off }, { ...nila, ...off })).toMatchObject({ tickets_raised: [], ticket_errors: [] })
    expect([(await ticketOf('md-ravi'))!.ticket_state, (await ticketOf('md-nila'))!.ticket_state]).toEqual(['Resolved', 'Resolved'])
    expect(JSON.stringify(await sql`select * from tickets.event`)).toContain('ravi_md will not be linked to a person: Resigned')
  })
  const results: Awaited<ReturnType<typeof synced>>[] = []
  await step(/^MotherDuck switches both on again/, async () => { for (let run = 0; run < 2; run++) results.push(await synced(ravi, nila)) })
  await step(/^"ravi_md" is to be reviewed again/, async () => {
    expect(await row('md-ravi')).toEqual({ person: null, outside_kind: null })
    expect(results).toMatchObject([{ linked: 0, tickets_raised: [expect.any(String)], ticket_errors: [] }, { linked: 0, tickets_raised: [], ticket_errors: [] }])
    const account = (await linking(admin)).accounts.find((a) => a.row_id === 'md-ravi')!
    expect([account.came_back_on, account.candidates[0]!.person]).toEqual([new Date().toISOString().slice(0, 10), person])
    expect(JSON.stringify(await sql`select original from tickets.request`)).toContain('It was marked Resigned, and MotherDuck has it active again')
    const now = (await ticketOf('md-ravi'))!
    expect([now.row_id === first, now.ticket_state === 'Resolved']).toEqual([false, false])
    expect((await reasons(admin, 'md-ravi')).at(-1)).toEqual({ about: 'Put back to review', why: 'MotherDuck has the account active again, though it was marked Resigned' })
  })
  await step(/^"nilar" is still not linked/, async () => expect(await row('md-nila')).toEqual({ person: null, outside_kind: 'Consultant' }))
})

test('0239 on a database that has External Consultants: they are Consultants, a label somebody chose stays, and the old word is refused', async ({ admin }) => {
  await sql`alter table motherduck_account drop constraint motherduck_account_outside_kind_check`
  await login('md-nila', 'nilar', { outside_kind: 'External Consultant' })
  await login('md-shared', 'store_shared', { outside_kind: 'Shared Login' })
  await login('md-ravi', 'ravi_md')
  await sql`alter table motherduck_account add constraint motherduck_account_outside_kind_check check (outside_kind in ('External Consultant', 'Shared Login', 'Service Account'))`
  const column = async () => ({ ...(await sql`select label, choices from column_def where parent = 'MotherDuck Account' and column_name = 'outside_kind'`)[0] })
  const again = async () => {
    await sql`delete from migration where name = '0239_motherduck_not_linked.sql'`
    await withTransaction(() => applyMigrationFile('0239_motherduck_not_linked.sql'))
  }
  await sql`update column_def set label = 'Kind Of Login', choices = E'External Consultant\nShared Login\nService Account' where parent = 'MotherDuck Account' and column_name = 'outside_kind'`
  await again()
  expect([await row('md-nila'), await row('md-shared'), await row('md-ravi')].map((r) => r.outside_kind)).toEqual(['Consultant', 'Shared Login', null])
  expect(await column()).toEqual({ label: 'Why Not Linked', choices: 'Resigned\nConsultant\nVendor\nShared Login\nService Account' })
  await sql`update column_def set label = 'Our word' where parent = 'MotherDuck Account' and column_name = 'outside_kind'`
  await again()
  expect((await column()).label).toBe('Our word')
  expect((await decide(admin, 'md-ravi', { outside_kind: 'External Consultant' })).ok).toBe(false)
  await expect(sql`savepoint old`.then(() => login('md-old', 'old', { outside_kind: 'External Consultant' }))).rejects.toThrow(/outside_kind_check/)
  await sql`rollback to savepoint old`
})

/** What a person's Activity says of their accounts (#1942), oldest first. */
const toldOn = async (admin: TestClient, person: string) => (await admin.get<{ versions: { data: { motherduck_account?: { action: string; account_name: string } } }[] }>(`/api/activity/Person/${person}`))
  .versions.flatMap(({ data }) => (data.motherduck_account ? [`${data.motherduck_account.action} ${data.motherduck_account.account_name}`] : []))

test('a linked login marked Resigned is taken from its person, who is told once, and its change is answered', async ({ admin }) => {
  const person = await makePerson({ full_name: 'Ravi Nair' })
  await login('md-ravi', 'ravi_md', { account_status: 'Removed', person })
  await change('c1', 'md-ravi', 'Removed', 1)
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned', ticket: 'HR-12' })).status).toBe(200)
  expect(await row('md-ravi')).toEqual({ person: null, outside_kind: 'Resigned' })
  expect(await toldOn(admin, person)).toEqual(['unlinked ravi_md'])
  expect(await answers('md-ravi')).toEqual([{ change_kind: 'Removed', reason: 'Left', asked_by: null, ticket: 'HR-12' }])
})

test('the sync clearing Resigned tells nobody, though a person has the email; linking the login by hand then tells them once', async ({ admin }) => {
  await synced({ ...ravi, is_deprovisioned: true })
  const person = await makePerson({ full_name: 'Ravi Nair', email: ravi.email })
  expect((await decide(admin, 'md-ravi', { outside_kind: 'Resigned' })).status).toBe(200)
  await synced(ravi)
  expect(await row('md-ravi')).toEqual({ person: null, outside_kind: null })
  // On anybody at all, not only on him.
  expect(await sql`select 1 from version where ref_table = 'Person' and data ? 'motherduck_account'`).toEqual([])
  expect((await decide(admin, 'md-ravi', { person })).status).toBe(200)
  await synced(ravi)
  expect(await toldOn(admin, person)).toEqual(['linked ravi_md'])
})
