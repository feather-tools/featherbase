// sign-in-and-accounts (#1213): someone new says who they are, whoever decides on their access reads it, and staff correct
// what is known of them. Google and the staff service are stand-ins; everybody is made up.
import { rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, expect, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { makePerson, makeTable } from '../fixtures'
import { configureDelegated, configureGoogle } from '../identity-fixtures'
import { googleSignIn } from '../google-mock'
import { describingApp, said } from '../describing-app'
import { read } from '../bell-world'
import { sql } from '../../src/db'
import { noticesOf } from '../../src/notice-list'
import { discoverPackages } from '../../src/runtime-packages'

const scenario = scenarioFor(test, 'sign-in-and-accounts')
let folder: string | undefined
afterEach(async () => { vi.unstubAllEnvs(); said().answer = undefined; await discoverPackages([]); if (folder) await rm(folder, { recursive: true, force: true }); folder = undefined })

/** Google open to example.com, and a staff service whose list is asked first. */
async function instance(admin: TestClient) {
  await configureGoogle({ allowed_email_domains: 'example.com', new_person: 'create_if_email_domain_allowed' })
  await sql`update sign_in_method set self_link = true where kind = 'google'`
  await configureDelegated()
  await makeTable(admin, { name: 'Crew List', columns: ['crew_name', 'crew_no', 'hr_record', 'crew_state', { column_name: 'login', column_type: 'Reference', reference_table: 'Person' }] })
  await sql`update sign_in_method set new_person = 'create_if_on_roster', settings = ${sql.json({ roster: { table: 'Crew List', sign_in_id_column: 'crew_no', record_number_column: 'hr_record', person_column: 'login',
    name_column: 'crew_name', status_column: 'crew_state', current_status: 'Working', provider_record_key: 'employee_id', identifiers: {} } } as never)} where row_id = 'stylehr'`
}
/** The app that says who people are: a store manager at Lakeside, whoever has left, and nothing of anybody else. */
async function describe(admin: TestClient, { manages, left = [] }: { manages: string; left?: string[] }) {
  folder = await describingApp(admin, [resolve('../..', 'example-apps/tickets')])
  await makeTable(admin, { name: 'Shop', title_column: 'shop_name', columns: ['shop_name'] })
  const { row_id: id } = await admin.post<{ row_id: string }>('/api/table/Shop', { shop_name: 'Lakeside' })
  said().answer = (persons) => persons.map((person) => (person === manages ? { person, status: 'current', code: 'TN-10001', jobs: [{ job: 'Store Manager', site: { table: 'Shop', id, name: 'Lakeside' } }] }
    : { person, status: left.includes(person) ? 'left' : 'none' }))
}
const cookie = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('first_sign_in=')) ?? ''
const notStaff = (api: TestClient, carried: string, body: object) =>
  api.fetch('/api/first_sign_in/not_staff', { method: 'POST', headers: { 'content-type': 'application/json', cookie: carried }, body: JSON.stringify(body) })
const external = async (person: string) => (await sql`select external_label, external_position, external_company from person where row_id = ${person}`)[0]

scenario('A consultant asks for an account', async ({ admin, api }, step) => {
  let first!: Response, ravi!: string, divya!: string
  const details = async () => {
    const [request] = await sql`select row_id from access_request where person = ${divya}`
    return { id: String(request!.row_id), said: await admin.get<{ introduction: { told: { id: string }[] } }>(`/api/access_request/${String(request!.row_id)}`) }
  }
  await step(/^Divya, a consultant, signs in/, async () => {
    await instance(admin)
    ravi = await makePerson({ full_name: 'Ravi Nair' })
    first = await googleSignIn(api, 'divya@example.com', { subject: 'g-d', name: 'Divya R' })
  })
  await step(/^she says that she is a consultant/, async () => {
    const res = await notStaff(api, cookie(first), { they_are: 'Consultant', what_they_do: ' Data\u0000\n engineer ', company: 'Outside Example', place: '', told: [ravi, 'psn_nobody', await makePerson({ full_name: 'Not Staff', external_label: 'Vendor' } as never)] })
    expect(res.status).toBe(200)
    divya = (await res.json()).user.row_id
  })
  await step(/^Ravi is told/, async () => {
    // #1669: he reads it in the bell as every other notice, and though he may not open her Person, what she does is there.
    const { notices } = await noticesOf(ravi)
    expect(notices.map(read)).toEqual(['Divya R: Named you when asking for an account | Consultant, Data engineer at Outside Example'])
    // Saying it again, from a page left open, tells nobody twice.
    await notStaff(api, cookie(first), { they_are: 'Vendor', what_they_do: 'Other', told: [ravi] })
    expect(await sql`select 1 from notification_log where created_by = ${divya}`).toHaveLength(1)
  })
  await step(/^whoever decides on her access reads/, async () => {
    await sql`insert into access_request (row_id, person, app, app_name) values ('ask-divya', ${divya}, 'Featherbase', 'featherbase')`
    expect((await details()).said.introduction).toMatchObject({ they_are: 'Consultant', what_they_do: 'Data engineer', company: 'Outside Example', place: null, told: [{ id: ravi, name: 'Ravi Nair' }] })
  })
  await step(/^her Person says nothing of it until/, async () => {
    expect(await external(divya)).toEqual({ external_label: null, external_position: null, external_company: null })
    await admin.post('/api/table/Role', { row_id: 'Reader 1213' })
    await admin.post(`/api/access_request/${(await details()).id}/approve`, { roles: ['Reader 1213'] })
    expect(await external(divya)).toEqual({ external_label: 'Consultant', external_position: 'Data engineer', external_company: 'Outside Example' })
  })
})

scenario('An answer that leaves out what they do', async ({ admin, api }, step) => {
  let first!: Response, answer!: Response, before!: number
  const people = async () => Number((await sql`select count(*)::int as n from person`)[0]!.n)
  await step(/^a visitor signs in with Google/, async () => { await instance(admin); first = await googleSignIn(api, 'visitor@example.com', { subject: 'g-v' }); before = await people() })
  await step(/^they say only that they are a vendor/, async () => { answer = await notStaff(api, cookie(first), { they_are: 'Vendor', what_they_do: '  ' }) })
  await step(/^they are asked what they do/, async () => {
    expect([answer.status, (await answer.json()).error]).toMatchObject([417, { message: 'Say what you do', fields: { what_they_do: 'Say what you do' } }])
    expect(await people()).toBe(before)
  })
})

scenario('Looking for a colleague', async ({ admin, api }, step) => {
  let first!: Response, ravi!: string, found!: unknown[]
  const look = async (path: string, carried: string) => { const res = await api.fetch(`/api/first_sign_in/${path}`, { headers: { cookie: carried } }); return res.status === 200 ? Object.values(await res.json())[0] : res.status }
  await step(/^Ravi Nair is the store manager/, async () => {
    await instance(admin)
    ravi = await makePerson({ full_name: 'Ravi Nair', email: 'ravi@example.com' })
    const left = await makePerson({ full_name: 'Ravindra K' })
    await makePerson({ full_name: 'Ravina S', external_label: 'Consultant', external_company: 'Outside Example' } as never)
    await makePerson({ full_name: 'Someone Else', external_label: 'Vendor', external_company: 'outside example ' } as never)
    await describe(admin, { manages: ravi, left: [left] })
  })
  await step(/^a visitor whose sign-in waits looks/, async () => {
    first = await googleSignIn(api, 'visitor@example.com', { subject: 'g-v' })
    found = []
    for (const path of ['people?q=rav', 'people?q=ra', 'people?q=ravi%40example.com', 'companies?q=out', 'companies?q=o', 'people?q=%25%25%25']) found.push(await look(path, cookie(first)))
  })
  await step(/^only "rav" finds anybody/, () => { expect([found[0], found[1], found[2], found[5]]).toEqual([[{ id: ravi, name: 'Ravi Nair', does: 'Store Manager at Lakeside' }], [], [], []]) })
  await step(/^the company found/, () => { expect((found[3] as string[]).map((c) => c.toLowerCase())).toEqual(['outside example']); expect(found[4]).toEqual([]) })
  // An app that says who people are and does not answer: nobody is shown rather than somebody who left.
  said().answer = () => { throw new Error('down') }
  expect(await look('people?q=rav', cookie(first))).toEqual([])
  await step('another browser finds nothing', async () => { expect([await look('people?q=rav', ''), await look('companies?q=out', '')]).toEqual([401, 401]) })
})

scenario('Arun has moved to another store', async ({ admin, createUser }, step) => {
  let arun!: TestClient, sent!: { ticket: string }
  const known = async () => (await arun.get<{ details: { name: string; value: string; correctable: boolean }[]; correctable: boolean }>('/api/my_details'))
  const correct = (changes: object) => arun.fetch('/api/my_details/corrections', { method: 'POST', body: JSON.stringify({ changes }) })
  await step(/^Arun Prakash, whom the staff service has/, async () => {
    arun = await createUser({ email: 'arun@example.com', roles: [] })
    await sql`update person set full_name = 'Arun Prakash' where row_id = ${arun.user!}`
    await describe(admin, { manages: arun.user! })
    expect((await known()).correctable).toBe(false)
    expect((await (await correct({ place: 'Hill Road' })).json()).error.message).toMatch(/need the Tickets app/)
    await admin.post('/api/install_app', { name: 'tickets' })
    expect(await known()).toEqual({ correctable: true, details: [
      { name: 'full_name', label: 'Name', value: 'Arun Prakash', correctable: true }, { name: 'code', label: 'Code', value: 'TN-10001', correctable: false },
      { name: 'role', label: 'Job', value: 'Store Manager', correctable: true }, { name: 'place', label: 'Place', value: 'Lakeside', correctable: true },
      { name: 'email', label: 'Email', value: 'arun@example.com', correctable: false }] })
  })
  await step(/^he corrects his place/, async () => {
    const res = await correct({ place: 'Hill Road', role: 'Store Manager' })
    expect(res.status).toBe(200)
    sent = await res.json()
  })
  await step(/^a ticket in his name says/, async () => {
    const [ticket] = await sql`select t.title, t.owner, t.kind, r.original from tickets.ticket t join tickets.request r on r.row_id = t.row_id where t.row_id = ${sent.ticket}`
    expect(ticket).toMatchObject({ title: "Correct Arun Prakash's details: place", owner: arun.user, kind: 'generic' })
    expect(ticket!.original).toContain('Arun Prakash (TN-10001) says')
    expect(ticket!.original).toContain('Place\nNow: Lakeside\nNew: Hill Road')
    expect(ticket!.original).not.toContain('Job')
    // Where the instance has the type its HR team works from, the next one is of that type.
    await sql`insert into tickets.ticket_type (row_id, type_key, label, enabled, states, done_states) values ('type-sd', 'staff_details', 'Staff Details', true, E'New\nDone', 'Done')`
    const next = await (await correct({ role: 'Buyer' })).json() as { ticket: string }
    expect((await sql`select kind from tickets.ticket where row_id = ${next.ticket}`)[0]!.kind).toBe('staff_details')
  })
  await step(/^what is known of him is as it was/, async () => { expect((await known()).details.find((d) => d.name === 'place')!.value).toBe('Lakeside') })
  await step(/^a correction of his code is refused/, async () => {
    for (const changes of [{ code: 'TN-1' }, { place: 'Lakeside' }, { place: ' ' }, {}, { roles: 'System Manager' }]) expect((await correct(changes)).status, JSON.stringify(changes)).toBe(417)
  })
})

/** Somebody made by an answer of theirs, waiting for Featherbase. */
async function newcomer(api: TestClient, subject: string, body: object): Promise<string> {
  const res = await notStaff(api, cookie(await googleSignIn(api, `${subject}@example.com`, { subject, name: subject })), body)
  expect(res.status).toBe(200)
  const id = (await res.json()).user.row_id as string
  await sql`insert into access_request (row_id, person, app, app_name) values (${`ask-${subject}`}, ${id}, 'Featherbase', 'featherbase')`
  return id
}
const NOTHING = { external_label: null, external_position: null, external_company: null }

test('#1213 access given on the Person itself takes the words over too; a new joiner\'s never go there, nor over what stands there', async ({ admin, api }) => {
  await instance(admin)
  const [vendor, joiner, known] = [await newcomer(api, 'vera', { they_are: 'Vendor', what_they_do: 'Tills' }), await newcomer(api, 'nita', { they_are: 'New Joiner', what_they_do: 'Cashier', company: 'Never kept' }),
    await newcomer(api, 'omar', { they_are: 'Consultant', what_they_do: 'Data' })] as const
  expect(await sql`select company from introduction where person = ${joiner}`).toEqual([{ company: null }])
  await sql`update person set external_label = 'Vendor', external_company = 'Written by hand' where row_id = ${known}`
  await admin.get('/api/people/waiting_for_access/count')
  expect(await external(vendor)).toEqual(NOTHING)
  for (const person of [vendor, joiner, known]) {
    const row = await admin.get<{ updated_at: string }>(`/api/table/Person/${person}`)
    await admin.fetch(`/api/table/Person/${person}`, { method: 'PATCH', body: JSON.stringify({ updated_at: row.updated_at, roles: [{ role: 'System Manager' }] }) })
  }
  await admin.get('/api/people/waiting_for_access/count')
  expect(await sql`select 1 from access_request`).toEqual([])
  expect([await external(vendor), await external(joiner), await external(known)]).toEqual([{ external_label: 'Vendor', external_position: 'Tills', external_company: null }, NOTHING,
    { external_label: 'Vendor', external_position: null, external_company: 'Written by hand' }])
})

test('#1213 five people at most are told, and searching for them spends none of the sign-ins', async ({ admin, api }) => {
  await instance(admin)
  const carried = cookie(await googleSignIn(api, 'visitor@example.com', { subject: 'g-v' }))
  vi.stubEnv('PREAUTH_LOOKUP_MAX', '2')
  const search = () => api.fetch('/api/first_sign_in/people?q=rav', { headers: { cookie: carried } })
  expect([(await search()).status, (await search()).status, (await search()).status]).toEqual([200, 200, 429])
  const six = await notStaff(api, carried, { they_are: 'Vendor', what_they_do: 'Tills', told: ['1', '2', '3', '4', '5', '6'] })
  expect([six.status, (await six.json()).error.message]).toEqual([417, 'Pick 5 people at most'])
  expect((await notStaff(api, carried, { they_are: 'Vendor', what_they_do: 'Tills' })).status).toBe(200)
})
