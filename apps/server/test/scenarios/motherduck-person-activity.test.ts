// motherduck-accounts (#1942): what a person's Activity says of the MotherDuck accounts linked to them, whoever and
// whatever linked them, and who is told. Made-up people throughout.
import { afterEach, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { grantRole, makePerson, tableRef } from '../fixtures'
import { connectAgent, issueToken } from '../agent-driver'
import { sql } from '../../src/db'
import { overrideVariable } from '../../src/env'
import { deleteDoc, renameDoc, saveDoc } from '../../src/document'
import { _setMotherDuckUsersFetch, syncMotherDuckAccounts } from '../../src/motherduck-accounts'

const scenario = scenarioFor(test, 'motherduck-accounts')
afterEach(() => { _setMotherDuckUsersFetch(null); overrideVariable('MOTHERDUCK_TOKEN', undefined) })

const ACCOUNT = 'MotherDuck Account'
type Link = { action: string; account: string; account_name: string }
type Told = { versions: { author_name: string; created_by: string; data: { changed: unknown[]; motherduck_account?: Link } }[] }

const login = (row_id = 'md-kavya', username = 'kavya_reports') =>
  sql`insert into motherduck_account ${sql({ row_id, username, account_status: 'Active', service_account: false } as never)}`
const updatedAt = async (id: string) => new Date((await sql`select updated_at from motherduck_account where row_id = ${id}`)[0]!.updated_at as string).toISOString()
const activity = (who: TestClient, person: string) => who.get<Told>(`/api/activity/Person/${person}`)
/** What the person's Activity says of accounts, oldest first: "linked kavya_reports". */
const lines = async (who: TestClient, person: string) =>
  (await activity(who, person)).versions.flatMap(({ data }) => (data.motherduck_account ? [`${data.motherduck_account.action} ${data.motherduck_account.account_name}`] : []))
const onTheForm = async (admin: TestClient, values: object, id = 'md-kavya') =>
  admin.post('/api/save_row', { table: ACCOUNT, row: { row_id: id, updated_at: await updatedAt(id), ...values } })
const accountHistory = async (id = 'md-kavya') =>
  (await sql`select data from version where ref_table = ${ACCOUNT} and ref_name = ${id} order by created_at`).map((v) => v.data as { changed: unknown[] })

scenario('Linked, moved and unlinked', async ({ admin }, step) => {
  let kavya!: string, ravi!: string
  await step(/^Kavya Menon and Ravi Nair/, async () => {
    kavya = await makePerson({ full_name: 'Kavya Menon', email: 'kavya@lakeside.example' })
    ravi = await makePerson({ full_name: 'Ravi Nair' })
    await login()
  })
  await step(/on the linking screen$/, async () =>
    admin.post('/api/motherduck_accounts/md-kavya/decide', { person: kavya, why: 'It is hers', updated_at: await updatedAt('md-kavya') }))
  await step(/^Kavya Menon's Activity says that they linked/, async () => {
    const { versions } = await activity(admin, kavya)
    expect(versions).toMatchObject([{ author_name: 'Administrator', data: { changed: [], motherduck_account: { action: 'linked', account: 'md-kavya', account_name: 'kavya_reports' } } }])
  })
  await step(/^they give it to Ravi Nair/, () => onTheForm(admin, { person: ravi }))
  await step(/^Kavya Menon's Activity says that they unlinked it/, async () => {
    expect(await lines(admin, kavya)).toEqual(['linked kavya_reports', 'unlinked kavya_reports'])
    expect(await lines(admin, ravi)).toEqual(['linked kavya_reports'])
  })
  await step(/^they take Ravi Nair off it/, () => onTheForm(admin, { person: null }))
  await step(/^Ravi Nair's Activity says that they unlinked it/, async () => {
    expect(await lines(admin, ravi)).toEqual(['linked kavya_reports', 'unlinked kavya_reports'])
    expect(await lines(admin, kavya)).toHaveLength(2)
  })
  // The account's own history is as it was before this: its three changes and the reason given on the screen.
  expect((await accountHistory()).map((data) => data.changed)).toEqual([[['person', null, kavya]], [], [['person', kavya, ravi]], [['person', ravi, null]]])
})

scenario('The daily sync links an account by its email', async ({ admin }, step) => {
  let kavya!: string, roles = ['readers']
  await step(/^Kavya Menon, whose email/, async () => { kavya = await makePerson({ full_name: 'Kavya Menon', email: 'kavya@lakeside.example' }) })
  await step(/^the daily sync finds the account/, async () => {
    overrideVariable('MOTHERDUCK_TOKEN', 'md-read-token')
    _setMotherDuckUsersFetch(async () => Response.json({ users: [{ id: 'md-kavya', username: 'kavya_reports', email: 'kavya@lakeside.example', roles }], next_page_token: null }))
    expect(await syncMotherDuckAccounts()).toMatchObject({ added: 1, linked: 1 })
  })
  await step(/^Kavya Menon's Activity says that the sync linked/, async () => {
    const [line] = (await activity(admin, kavya)).versions
    expect(line).toMatchObject({ data: { motherduck_account: { action: 'linked', account_name: 'kavya_reports' } } })
    const [sync] = await sql`select row_id from service_account where label = 'svc-motherduck-sync'`
    expect([line!.created_by, line!.author_name]).toEqual([sync!.row_id, 'Automation (motherduck sync)'])
  })
  await step(/changes only the account's roles/, async () => {
    roles = ['readers', 'writers']
    expect(await syncMotherDuckAccounts()).toMatchObject({ updated: 1, linked: 0 })
    expect(await lines(admin, kavya)).toEqual(['linked kavya_reports'])
  })
})

scenario('Someone who may open the person but not the account', async ({ admin, createUser }, step) => {
  let kavya!: string, bala!: TestClient, sent!: string
  await step(/^Bala Kumar, who may open people/, async () => {
    await grantRole(admin, { role: 'People Reader 1942', table: 'Person', can_read: true })
    bala = await createUser({ email: 'bala-1942@example.test', roles: ['People Reader 1942'] })
  })
  await step(/^the account "kavya_reports", linked/, async () => {
    kavya = await makePerson({ full_name: 'Kavya Menon' })
    await login()
    await onTheForm(admin, { person: kavya })
  })
  await step(/^Bala Kumar opens/, async () => { sent = JSON.stringify(await activity(bala, kavya)) })
  await step(/^nothing he is sent holds/, async () => {
    for (const word of ['kavya_reports', 'md-kavya', 'motherduck_account', 'linked']) expect(sent).not.toContain(word)
    expect((await activity(bala, kavya)).versions).toEqual([])
    // The same line, once he may open the account.
    await grantRole(admin, { role: 'People Reader 1942', table: ACCOUNT, can_read: true })
    expect(await lines(bala, kavya)).toEqual(['linked kavya_reports'])
  })
})

const VERSION = tableRef('Version')
type Entries = { data: { row_id: string; data: { motherduck_account?: { account: string } } }[]; total: number }
/** The accounts the recorded changes name to someone, read every way they can be. */
async function recorded(as: TestClient) {
  const list = (filters: unknown[]) => as.get<Entries>(VERSION.listUrl({ filters, fields: ['row_id', 'data'], limit_page_length: 100 }))
  const accountsIn = ({ data }: Entries) => data.flatMap((v) => v.data.motherduck_account?.account ?? []).sort()
  const onPeople = [['ref_table', '=', 'Person']]
  const [named, any] = [await list(onPeople), await list([])]
  // Whether or not the list names its Table, and with every total beside it.
  expect(accountsIn(any)).toEqual(accountsIn(named))
  expect(named.total).toBe(named.data.length)
  const filters = encodeURIComponent(JSON.stringify(onPeople))
  const counted = [(await as.get<{ count: number }>(`${VERSION.url}:count?filters=${filters}`)).count,
    (await as.get<{ count: number }>(`${VERSION.url}:aggregate?filters=${filters}`)).count,
    (await as.get<{ count: number }>(`${VERSION.url}:summary?filters=${filters}`)).count]
  expect(counted).toEqual([named.total, named.total, named.total])
  const agent = await connectAgent(await issueToken(as))
  const page = await agent.ok<{ rows: Entries['data']; total: number }>('query_rows', { table: 'Version', filters: onPeople, fields: ['row_id', 'data'] })
  expect([accountsIn({ data: page.rows, total: 0 }), page.total]).toEqual([accountsIn(named), named.total])
  return accountsIn(named)
}
const opening = async (as: TestClient, account: string) => {
  const [entry] = await sql`select row_id from version where ref_table = 'Person' and data->'motherduck_account'->>'account' = ${account}`
  const answer = await as.fetch(VERSION.rowUrl(String(entry!.row_id)))
  return [answer.status, (await answer.text()).includes(account)]
}
async function twoAccounts(admin: TestClient) {
  const kavya = await makePerson({ full_name: 'Kavya Menon' })
  await login()
  await login('md-ravi', 'ravi_reports')
  for (const id of ['md-kavya', 'md-ravi']) await onTheForm(admin, { person: kavya }, id)
  return kavya
}
const historyReader = async (admin: TestClient, createUser: CreateUserFn) => {
  await grantRole(admin, { role: 'History Reader 1942', table: ['Person', 'Version'], can_read: true })
  return createUser({ email: 'bala-1942@example.test', roles: ['History Reader 1942'] })
}
const limitTo = async (admin: TestClient, person: string, account: string) => {
  await grantRole(admin, { role: 'History Reader 1942', table: ACCOUNT, can_read: true })
  await admin.post('/api/save_row', { table: 'Data Scope', row: { person, allow_table: ACCOUNT, for_value: account } })
}
const share = (person: string, table: string, name: string) =>
  sql`insert into share ${sql({ row_id: `shr-${name}`, share_table: table, share_name: name, person, read: true, write: false } as never)}`

scenario('The recorded changes tell no more than the person\'s Activity', async ({ admin, createUser }, step) => {
  let bala!: TestClient, found!: string[]
  await step(/^Bala Kumar, who may read people and recorded changes/, async () => {
    bala = await historyReader(admin, createUser)
  })
  await step(/^"kavya_reports" and "ravi_reports", both linked/, async () => {
    await twoAccounts(admin)
    await limitTo(admin, bala.user!, 'md-ravi')
  })
  await step(/^Bala Kumar lists/, async () => { found = await recorded(bala) })
  await step(/^he finds the one about "ravi_reports" alone/, async () => {
    expect(found).toEqual(['md-ravi'])
    expect(await opening(bala, 'md-ravi')).toEqual([200, true])
  })
  await step(/^opening the one about "kavya_reports" is refused/, async () => expect(await opening(bala, 'md-kavya')).toEqual([403, false]))
  await step(/^a System Manager finds and opens both/, async () => {
    expect(await recorded(admin)).toEqual(['md-kavya', 'md-ravi'])
    expect([await opening(admin, 'md-kavya'), await opening(admin, 'md-ravi')]).toEqual([[200, true], [200, true]])
  })
})

test('someone with no right to the accounts finds none of them recorded, however the person is open to them', async ({ admin, createUser }) => {
  const kavya = await twoAccounts(admin)
  const bala = await historyReader(admin, createUser)
  expect(await recorded(bala)).toEqual([])
  expect(await opening(bala, 'md-kavya')).toEqual([403, false])
  // Kavya's record shared with them, as well as open by their role.
  await share(bala.user!, 'Person', kavya)
  expect(await recorded(bala)).toEqual([])
  expect(await opening(bala, 'md-kavya')).toEqual([403, false])
})

test('an account shared with someone is told to them, in the recorded changes and on the person', async ({ admin, createUser }) => {
  const kavya = await twoAccounts(admin)
  const bala = await historyReader(admin, createUser)
  await share(bala.user!, ACCOUNT, 'md-ravi')
  expect(await recorded(bala)).toEqual(['md-ravi'])
  expect([await opening(bala, 'md-ravi'), await opening(bala, 'md-kavya')]).toEqual([[200, true], [403, false]])
  expect(await lines(bala, kavya)).toEqual(['linked ravi_reports'])
})

test('a System Manager still finds what was recorded of an account that is gone', async ({ admin }) => {
  const kavya = await makePerson({ full_name: 'Kavya Menon' })
  await saveDoc(ACCOUNT, { row_id: 'md-kavya', person: kavya }, 'Administrator', 'insert', { managedValues: { username: 'kavya_reports', account_status: 'Active' } })
  await deleteDoc(ACCOUNT, 'md-kavya', 'Administrator')
  expect(await recorded(admin)).toEqual(['md-kavya'])
  expect(await opening(admin, 'md-kavya')).toEqual([200, true])
})

scenario('Deleting a person whose only history is an account linked and unlinked', async ({ admin }, step) => {
  let kavya!: string
  await step(/^Kavya Menon, to whom/, async () => {
    kavya = await makePerson({ full_name: 'Kavya Menon' })
    await login()
    await onTheForm(admin, { person: kavya })
    await onTheForm(admin, { person: null })
    expect(await lines(admin, kavya)).toHaveLength(2)
  })
  await step(/^a System Manager deletes/, () => deleteDoc('Person', kavya, 'Administrator'))
  await step(/^she is deleted/, async () => {
    expect(await sql`select 1 from person where row_id = ${kavya}`).toEqual([])
    expect(await sql`select 1 from version where ref_table = 'Person' and ref_name = ${kavya}`).toEqual([])
    expect(await sql`select 1 from motherduck_account where row_id = 'md-kavya'`).toHaveLength(1)
    expect(await accountHistory()).toHaveLength(2)
  })
})

test('an account made with its person says so, and any other change to it says nothing', async ({ admin }) => {
  const kavya = await makePerson({ full_name: 'Kavya Menon' })
  await saveDoc(ACCOUNT, { row_id: 'md-kavya', person: kavya }, 'Administrator', 'insert', { managedValues: { username: 'kavya_reports', account_status: 'Active' } })
  expect(await lines(admin, kavya)).toEqual(['linked kavya_reports'])
  await saveDoc(ACCOUNT, { row_id: 'md-kavya', updated_at: await updatedAt('md-kavya') }, 'Administrator', 'upsert', { managedValues: { username: 'kavya_md', account_status: 'Deprovisioned' } })
  // Named as it is named now.
  expect(await lines(admin, kavya)).toEqual(['linked kavya_md'])
})

test('a save that is refused leaves no line', async ({ admin }) => {
  const kavya = await makePerson({ full_name: 'Kavya Menon' })
  await login()
  await sql`alter table motherduck_account add constraint stops_1942 check (person is null) not valid`
  await expect(onTheForm(admin, { person: kavya })).rejects.toThrow()
  await sql`alter table motherduck_account drop constraint stops_1942`
  await expect(admin.post('/api/save_row', { table: ACCOUNT, row: { row_id: 'md-kavya', updated_at: '2020-01-01T00:00:00.000Z', person: kavya } })).rejects.toThrow()
  expect(await sql`select 1 from version where ref_table = 'Person' and ref_name = ${kavya}`).toEqual([])
})

test('an account given another id, or deleted, leaves the person\'s Activity whole', async ({ admin }) => {
  const kavya = await makePerson({ full_name: 'Kavya Menon' })
  // Made with its person, so that it has no history of its own to hold its deletion back.
  await saveDoc(ACCOUNT, { row_id: 'md-kavya', person: kavya }, 'Administrator', 'insert', { managedValues: { username: 'kavya_reports', account_status: 'Active' } })
  await renameDoc(ACCOUNT, 'md-kavya', 'md-kavya-2', 'Administrator')
  expect((await activity(admin, kavya)).versions).toMatchObject([{ data: { motherduck_account: { action: 'linked', account: 'md-kavya-2', account_name: 'kavya_reports' } } }])
  await deleteDoc(ACCOUNT, 'md-kavya-2', 'Administrator')
  expect((await activity(admin, kavya)).versions).toEqual([])
})
