// motherduck-accounts (#1922), the scenarios the server answers: what speaks against a pick, and what is kept of a decision.
// Made-up people and domains throughout.
import { afterEach, expect } from 'vitest'
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { describingApp, said } from '../describing-app'
import { grantRole, makePerson } from '../fixtures'
import { sql } from '../../src/db'
import { overrideVariable } from '../../src/env'
import { _setMotherDuckUsersFetch, syncMotherDuckAccounts } from '../../src/motherduck-accounts'
import { discoverPackages } from '../../src/runtime-packages'
import type { Candidate, ReviewedAccount } from '../../src/motherduck-review'

const scenario = scenarioFor(test, 'motherduck-accounts')
const directories: string[] = []
afterEach(async () => {
  said().answer = undefined
  _setMotherDuckUsersFetch(null)
  overrideVariable('MOTHERDUCK_TOKEN', undefined)
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

const login = (row_id: string, username: string, more: Record<string, unknown> = {}) =>
  sql`insert into motherduck_account ${sql({ row_id, username, account_status: 'Active', service_account: false, ...more } as never)}`
const domain = (admin: TestClient, name: string, legal_company = 'Lakeside Fashions Private Limited') =>
  admin.fetch('/api/table/Group%20Email%20Domain', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domain: name, legal_company }) })
const reviewed = async (admin: TestClient, id: string) => (await admin.get<{ accounts: ReviewedAccount[] }>('/api/motherduck_accounts/linking')).accounts.find((a) => a.row_id === id)!
const decide = async (admin: TestClient, id: string, decision: object) => admin.fetch(`/api/motherduck_accounts/${id}/decide`, { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ updated_at: (await reviewed(admin, id)).updated_at, ...decision }) })
const row = async (id: string) => ({ ...(await sql`select person, outside_kind from motherduck_account where row_id = ${id}`)[0] })
const onStaff = async (admin: TestClient, ...people: string[]) => {
  directories.push(await describingApp(admin))
  said().answer = (persons) => persons.map((person) => (people.includes(person) ? { person, status: 'current', code: '1', jobs: [{ job: 'Staff' }] } : { person, status: 'none' }))
}

scenario('A consultant whose name reads like an employee\'s', async ({ admin }, step) => {
  let nila!: string, pick!: Candidate, checks!: string[]
  await step(/^the group's only email domain/, async () => { expect((await domain(admin, 'lakeside.example')).status).toBeLessThan(300) })
  await step(/^Nila R, on the staff/, async () => {
    nila = await makePerson({ full_name: 'Nila R' })
    await onStaff(admin, nila, await makePerson({ full_name: 'Nilavan K' }))
  })
  await step(/^the login "nilar"/, async () => {
    await login('md-nila', 'nilar', { full_name: 'Nila Ramesh', email: 'nila@outside.example', roles: 'explorer, lakeside_staff' })
    await sql`insert into single_value (table_name, field, value) values ('System Settings', 'motherduck_staff_roles', 'Lakeside_Staff, other')`
  })
  await step(/reviews "nilar" and picks Nila R$/, async () => {
    const account = await reviewed(admin, 'md-nila')
    expect(account.candidates.map((who) => [who.name, who.match])).toEqual([['Nila R', 'name'], ['Nilavan K', 'near']])
    pick = account.candidates[0]!
    checks = pick.checks.map((check) => `${check.tone}: ${check.words}`)
  })
  await step(/^they read that the email is at outside.example/, () => expect(checks[0]).toBe("wrong: The email is at outside.example, not one of the group's domains"))
  await step(/^that only the name matches/, () => expect(checks[1]).toBe('unsure: Only the name matches, and 1 other person reads like it'))
  await step(/^that there is no email for Nila R/, () => expect(checks[2]).toBe('unsure: There is no email for Nila R to compare'))
  await step(/^that the login has the staff role/, () => expect(checks.slice(3)).toEqual(['unsure: The login has the staff role lakeside_staff']))
  await step('it is not saved without a reason', async () => {
    const refused = await decide(admin, 'md-nila', { person: nila, why: '  ' })
    expect([refused.status, (await refused.json()).error.fields]).toEqual([417, { why: 'Say why it is right' }])
    expect(await row('md-nila')).toEqual({ person: null, outside_kind: null })
    expect((await decide(admin, 'md-nila', { person: nila, why: 'She uses her own address' })).status).toBe(200)
    expect(await row('md-nila')).toEqual({ person: nila, outside_kind: null })
  })
})

scenario('A login that is plainly someone\'s', async ({ admin }, step) => {
  let kavya!: string
  await step(/^the group's only email domain/, async () => { await domain(admin, 'lakeside.example') })
  await step(/^Kavya Menon, whose name/, async () => { kavya = await makePerson({ full_name: 'Kavya Menon' }) })
  await step(/^a System Manager reviews the login "kavya"/, () => login('md-kavya', 'kavya', { full_name: 'Kavya Menon', email: 'kavya@lakeside.example' }))
  await step(/^nothing speaks against Kavya Menon/, async () => {
    expect((await reviewed(admin, 'md-kavya')).candidates).toMatchObject([{ person: kavya, checks: [] }])
    expect((await decide(admin, 'md-kavya', { person: kavya })).status).toBe(200)
    expect(await row('md-kavya')).toEqual({ person: kavya, outside_kind: null })
    // Not once somebody else reads like her.
    const other = await makePerson({ full_name: 'Kavya Nair' })
    expect((await reviewed(admin, 'md-kavya')).candidates[0]!.checks.map((check) => check.words)).toEqual(['Only the name matches, and 1 other person reads like it', 'There is no email for Kavya Menon to compare'])
    await sql`delete from person where row_id = ${other}`
    // Another email known for her is a doubt, even so.
    await sql`update person set email = 'k.menon@lakeside.example' where row_id = ${kavya}`
    expect((await reviewed(admin, 'md-kavya')).candidates[0]!.checks.map((check) => check.words)).toEqual(['Kavya Menon has another email here: k.menon@lakeside.example'])
  })
})

scenario('An outside consultant', async ({ admin }, step) => {
  const ticket = 'https://tickets.example/12'
  let nila!: string, bala!: string
  await step(/^the login "nilar", linked to the employee Nila R/, async () => {
    nila = await makePerson({ full_name: 'Nila R' })
    bala = await makePerson({ full_name: 'Bala Kumar', email: 'bala-1922@example.test' })
    await login('md-nila', 'nilar', { email: 'nila@outside.example', person: nila })
  })
  await step(/^a System Manager picks Don't Link/, async () =>
    expect((await decide(admin, 'md-nila', { outside_kind: 'Consultant', why: 'Works on the store reports', asked_by: bala, ticket })).status).toBe(200))
  await step(/^"nilar" has no person/, async () => expect(await row('md-nila')).toEqual({ person: null, outside_kind: 'Consultant' }))
  await step(/^the history of "nilar" says what changed/, async () => {
    const { versions, people } = await admin.get<{ versions: { data: { changed: unknown[]; reason?: object } }[]; people: Record<string, { name?: string }> }>('/api/activity/MotherDuck%20Account/md-nila')
    expect(versions.flatMap((v) => v.data.changed)).toEqual(expect.arrayContaining([['person', nila, null], ['outside_kind', null, 'Consultant']]))
    expect(versions.map((v) => v.data.reason).filter(Boolean)).toEqual([{ about: 'Marked Consultant', why: 'Works on the store reports', asked_by: bala, ticket }])
    expect(people[bala]).toMatchObject({ name: 'Bala Kumar' })
  })
  // The sync leaves it nobody's, even once a person has its email; and a person given later takes that back.
  await makePerson({ full_name: 'Somebody Else', email: 'nila@outside.example' })
  overrideVariable('MOTHERDUCK_TOKEN', 'md-read-token')
  _setMotherDuckUsersFetch(async () => Response.json({ users: [{ id: 'md-nila', username: 'nilar', email: 'nila@outside.example' }], next_page_token: null }))
  expect(await syncMotherDuckAccounts()).toMatchObject({ linked: 0, tickets_raised: [], ticket_errors: [] })
  expect(await row('md-nila')).toEqual({ person: null, outside_kind: 'Consultant' })
  const { updated_at } = await reviewed(admin, 'md-nila')
  await admin.post('/api/save_row', { table: 'MotherDuck Account', row: { row_id: 'md-nila', person: nila, updated_at } })
  expect(await row('md-nila')).toEqual({ person: nila, outside_kind: null })
})

scenario('Asking a colleague', async ({ admin, createUser }, step) => {
  let bala!: TestClient
  await step('the login "nilar" is to be reviewed', () => login('md-nila', 'nilar'))
  await step(/^a System Manager asks Bala Kumar/, async () => {
    bala = await createUser({ email: 'bala-1922@example.test', roles: ['System Manager'] })
    await admin.post('/api/save_row', { table: 'Comment', row: { ref_table: 'MotherDuck Account', ref_name: 'md-nila', kind: 'Question', asked_of: bala.user, content: 'Is this a consultant?' } })
  })
  await step(/^Bala Kumar is told/, async () => {
    expect((await sql`select subject, ref_name from notification_log where for_user = ${bala.user!}`).map((n) => ({ ...n }))).toEqual([{ subject: expect.stringContaining('has a question for you'), ref_name: 'md-nila' }])
    expect((await reviewed(admin, 'md-nila')).open_questions).toBe(1)
    const [question] = await sql`select row_id from comment where ref_name = 'md-nila'`
    await bala.post('/api/save_row', { table: 'Comment', row: { ref_table: 'MotherDuck Account', ref_name: 'md-nila', reply_to: question!.row_id, content: 'Yes' } })
    expect((await reviewed(admin, 'md-nila')).open_questions).toBe(0)
  })
})

scenario('Two domains of one company', async ({ admin }, step) => {
  const where = async () => Object.fromEntries((await admin.get<{ accounts: ReviewedAccount[] }>('/api/motherduck_accounts/linking')).accounts.map((a) => [a.domain.name, a.domain.is]))
  await step('no domain is listed', async () => {
    for (const [i, name] of ['lakeside.example', 'lakeside-stores.example', 'outside.example'].entries()) await login(`md-${i}`, `user${i}`, { email: `Someone@${name.toUpperCase()}` })
    expect(await where()).toEqual({ 'lakeside.example': 'unknown', 'lakeside-stores.example': 'unknown', 'outside.example': 'unknown' })
  })
  await step(/^a System Manager lists/, async () => { for (const name of ['@Lakeside.example', 'lakeside-stores.example']) expect((await domain(admin, name)).status).toBeLessThan(300) })
  await step(/^an email at either is the group's/, async () => expect(await where()).toEqual({ 'lakeside.example': 'group', 'lakeside-stores.example': 'group', 'outside.example': 'outside' }))
  await step(/is refused as already listed$/, async () => {
    expect((await domain(admin, 'LAKESIDE.example')).ok).toBe(false)
    expect((await domain(admin, 'not a domain')).status).toBe(417)
    expect(await sql`select 1 from group_email_domain`).toHaveLength(2)
  })
})

const undo = async (admin: TestClient, id: string, of: { updated_at: string; answered: object[] }) => admin.fetch(`/api/motherduck_accounts/${id}/decide`, { method: 'POST',
  headers: { 'content-type': 'application/json' }, body: JSON.stringify({ undo: { answered: of.answered }, updated_at: of.updated_at }) })
const told = async (admin: TestClient, id: string) => (await admin.get<{ versions: { data: { reason?: { about: string; why?: string } } }[] }>(`/api/activity/MotherDuck%20Account/${id}`)).versions.flatMap((v) => v.data.reason ?? [])

scenario('A slip', async ({ admin }, step) => {
  let nila!: string
  await step(/^the login "nilar", linked to Nila R/, async () => {
    nila = await makePerson({ full_name: 'Nila R' })
    await login('md-nila', 'nilar')
    expect((await decide(admin, 'md-nila', { person: nila, why: 'She said so' })).status).toBe(200)
  })
  await step(/marks "nilar" a Consultant's, and undoes it$/, async () => {
    const marked = await decide(admin, 'md-nila', { outside_kind: 'Consultant' })
    expect(await row('md-nila')).toEqual({ person: null, outside_kind: 'Consultant' })
    expect((await undo(admin, 'md-nila', await marked.json())).status).toBe(200)
  })
  await step(/^"nilar" is linked to Nila R again/, async () => {
    expect(await row('md-nila')).toEqual({ person: nila, outside_kind: null })
    expect(await told(admin, 'md-nila')).toEqual(expect.arrayContaining([{ about: 'Linked', why: 'She said so' }, { about: 'Linked', why: 'The decision before this was undone' }]))
    const { versions } = await admin.get<{ versions: { data: { changed: unknown[] } }[] }>('/api/activity/MotherDuck%20Account/md-nila')
    expect(versions.flatMap((v) => v.data.changed).filter((c) => (c as unknown[])[0] === 'outside_kind')).toEqual(expect.arrayContaining([['outside_kind', null, 'Consultant'], ['outside_kind', 'Consultant', null]]))
  })
})

scenario('Somebody else changed it since', async ({ admin }, step) => {
  let nila!: string, marked!: { updated_at: string; answered: object[] }, refused!: Response
  await step(/marked the login "nilar" a Consultant's$/, async () => {
    nila = await makePerson({ full_name: 'Nila R' })
    await login('md-nila', 'nilar')
    marked = await (await decide(admin, 'md-nila', { outside_kind: 'Consultant' })).json()
  })
  await step(/^somebody else links "nilar"/, async () => {
    await decide(admin, 'md-nila', { person: nila, why: 'She said so' })
    refused = await undo(admin, 'md-nila', marked)
  })
  await step(/^it is refused/, async () => {
    expect([refused.status, (await refused.json()).error.message]).toEqual([409, 'nilar has been changed since, so it was not undone'])
    expect(await row('md-nila')).toEqual({ person: nila, outside_kind: null })
  })
})

test('undoing a decision about a login that came back after Resigned leaves it waiting for somebody, not for the sync', async ({ admin }) => {
  const ravi = await makePerson({ full_name: 'Ravi Nair', email: 'ravi@lakeside.example' })
  await login('md-ravi', 'ravi_md', { email: 'ravi@lakeside.example', came_back_on: '2026-12-30' })
  const linked = await decide(admin, 'md-ravi', { person: ravi })
  expect((await reviewed(admin, 'md-ravi')).came_back_on).toBeNull()
  await undo(admin, 'md-ravi', await linked.json())
  expect(await reviewed(admin, 'md-ravi')).toMatchObject({ person: null, came_back_on: '2026-12-30' })
  overrideVariable('MOTHERDUCK_TOKEN', 'md-read-token')
  _setMotherDuckUsersFetch(async () => Response.json({ users: [{ id: 'md-ravi', username: 'ravi_md', email: 'ravi@lakeside.example' }], next_page_token: null }))
  expect(await syncMotherDuckAccounts()).toMatchObject({ linked: 0 })
})

test('undoing Resigned takes back what it said of the changes, but not what somebody has said on one since', async ({ admin }) => {
  await login('md-ravi', 'ravi_md', { account_status: 'Removed' })
  const change = async (id: string) => ({ ...(await sql`select reason, ticket, details from motherduck_account_change where row_id = ${id}`)[0] })
  for (const [id, kind] of [['c-off', 'Switched Off'], ['c-gone', 'Removed']])
    await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, found_on) values (${id!}, ${`ravi_md · ${kind!}`}, 'md-ravi', ${kind!}, '2026-12-20')`
  const marked = await decide(admin, 'md-ravi', { outside_kind: 'Resigned', ticket: 'FT-9' }), of = await marked.json()
  expect(of.answered).toHaveLength(2)
  const [gone] = await sql`select updated_at from motherduck_account_change where row_id = 'c-gone'`
  await admin.post('/api/save_row', { table: 'MotherDuck Account Change', row: { row_id: 'c-gone', details: 'Handed in the laptop', updated_at: gone!.updated_at } })
  // Another account's change is never touched, whatever is asked.
  await login('md-asha', 'asha_md')
  await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, reason, updated_at) values ('c-other', 'asha_md · Removed', 'md-asha', 'Removed', 'Left', '2026-12-20T00:00:00Z')`
  expect((await undo(admin, 'md-ravi', { ...of, answered: [...of.answered, { row_id: 'c-other', updated_at: '2026-12-20T00:00:00Z' }] })).status).toBe(200)
  expect(await row('md-ravi')).toEqual({ person: null, outside_kind: null })
  expect(await change('c-off')).toEqual({ reason: null, ticket: null, details: null })
  expect(await change('c-gone')).toEqual({ reason: 'Left', ticket: 'FT-9', details: 'Handed in the laptop' })
  expect((await change('c-other')).reason).toBe('Left')
})

test('a login nobody has decided about has nothing to undo', async ({ admin }) => {
  await login('md-nila', 'nilar')
  expect((await undo(admin, 'md-nila', { updated_at: (await reviewed(admin, 'md-nila')).updated_at, answered: [] })).status).toBe(417)
})

test('the explained changes come beside the others, each with what was said and who asked', async ({ admin }) => {
  const bala = await makePerson({ full_name: 'Bala Kumar' })
  await login('md-a', 'asha_md')
  await sql`insert into motherduck_account_change (row_id, summary, account, change_kind, reason, details, asked_by) values
    ('c-1', 'asha_md · Added', 'md-a', 'Added', 'Needs Access', null, null), ('c-2', 'asha_md · Switched Off', 'md-a', 'Switched Off', null, 'Ask Bala', ${bala})`
  const { changes, explained } = await admin.get<{ changes: object[]; explained: object[] }>('/api/motherduck_accounts/linking')
  expect(changes).toMatchObject([{ row_id: 'c-2', reason: null, details: 'Ask Bala', asked_by: { id: bala, name: 'Bala Kumar' }, our_team: false }])
  expect(explained).toMatchObject([{ row_id: 'c-1', reason: 'Needs Access', asked_by: null }])
})

const words = async (admin: TestClient, id: string, name: string) => (await reviewed(admin, id)).candidates.find((who) => who.name === name)!.checks.map((check) => check.words)

test('the same email does not say it all: somebody who left, or whose standing the staff app does not say, is a doubt', async ({ admin }) => {
  await domain(admin, 'lakeside.example')
  const nila = await makePerson({ full_name: 'Nila R', email: 'nila@lakeside.example' })
  await login('md-nila', 'nilar', { email: 'nila@lakeside.example' })
  await onStaff(admin, nila)
  expect(await words(admin, 'md-nila', 'Nila R')).toEqual([])
  said().answer = (persons) => persons.map((person) => ({ person, status: 'left' }))
  expect(await words(admin, 'md-nila', 'Nila R')).toEqual(['Nila R has left'])
  said().answer = () => { throw new Error('the staff app is down') }
  expect(await words(admin, 'md-nila', 'Nila R')).toEqual(['Whether Nila R is on the staff could not be read just now'])
  expect((await decide(admin, 'md-nila', { person: nila })).status).toBe(417)
})

test('a consultant with a record of their own may have an outside email', async ({ admin }) => {
  await domain(admin, 'lakeside.example')
  await makePerson({ full_name: 'Kavya Menon', email: 'kavya@outside.example', external_label: 'Consultant' })
  await login('md-kavya', 'kavya', { email: 'kavya@outside.example' })
  expect(await words(admin, 'md-kavya', 'Kavya Menon')).toEqual([])
})

test('a username like somebody, in the name of somebody else, is no match', async ({ admin }) => {
  await domain(admin, 'lakeside.example')
  const kumar = await makePerson({ full_name: 'Kumar S' })
  await login('md-k', 'kumars', { full_name: 'Deepa Nair', email: 'kumars@lakeside.example' })
  expect(await words(admin, 'md-k', 'Kumar S')).toEqual(['MotherDuck has the login in the name of Deepa Nair', 'Only the name matches', 'There is no email for Kumar S to compare'])
  expect((await decide(admin, 'md-k', { person: kumar })).status).toBe(417)
})

test('a ticket in the history opens only for who may open it', async ({ admin, createUser }) => {
  expect(await discoverPackages([resolve('../..', 'example-apps/tickets')])).toEqual([])
  await admin.post('/api/install_app', { name: 'tickets' })
  await login('md-nila', 'nilar')
  await sql`insert into tickets.ticket (row_id, title, kind, ticket_state, owner) values ('FT-9', 'Who is it?', 'generic', 'New', ${admin.user ?? 'Administrator'})`
  await decide(admin, 'md-nila', { outside_kind: 'Shared Login', ticket: 'FT-9' })
  const told = async (who: TestClient) => (await who.get<{ versions: { data: { reason?: { ticket_opens?: boolean } } }[] }>('/api/activity/MotherDuck%20Account/md-nila')).versions.flatMap((v) => v.data.reason ?? [])[0]
  expect((await told(admin))!.ticket_opens).toBe(true)
  await grantRole(admin, { role: 'Account Reader', table: 'MotherDuck Account', can_read: true })
  const reader = await createUser({ email: 'reader-1922@example.test', roles: ['Account Reader'] })
  await sql`delete from permission where role = 'All' and ref_table = 'tickets.ticket'`
  expect(await told(reader)).toEqual({ about: 'Marked Shared Login', ticket: 'FT-9' })
  await discoverPackages([])
})

test('a run that stops on a change leaves its account as it was, and the next one finds both', async () => {
  overrideVariable('MOTHERDUCK_TOKEN', 'md-read-token')
  const lists = (...names: string[]) => _setMotherDuckUsersFetch(async () => Response.json({ users: names.map((name) => ({ id: `md-${name}`, username: name })), next_page_token: null }))
  lists('one'); await syncMotherDuckAccounts()
  lists('one', 'two')
  await sql`alter table motherduck_account_change add constraint stops check (account <> 'md-two') not valid`
  await expect(syncMotherDuckAccounts()).rejects.toThrow()
  expect(await sql`select 1 from motherduck_account where row_id = 'md-two'`).toEqual([])
  await sql`alter table motherduck_account_change drop constraint stops`
  expect((await syncMotherDuckAccounts()).changes).toHaveLength(1)
})
