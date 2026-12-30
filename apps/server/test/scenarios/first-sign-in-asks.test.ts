// sign-in-and-accounts (#1213): someone new who signs in with Google is asked whether they are on the staff before a second
// person is made. Google and the staff service are stand-ins; everybody is made up.
import { afterEach, expect } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { makePerson, makeTable } from '../fixtures'
import { configureDelegated, configureGoogle } from '../identity-fixtures'
import { googleSignIn, redeemSession } from '../google-mock'
import { sql } from '../../src/db'
import { saveDoc } from '../../src/document'
import { overrideVariable } from '../../src/env'
import { TEST_MODE_PHRASE, _setDelegatedFetch } from '../../src/delegated-login'
import { addressRedirect } from '../../src/instance-addresses'
import { packSigned } from '../../src/oauth'

const scenario = scenarioFor(test, 'sign-in-and-accounts')
const [ID, PASSWORD, RECORD] = ['TT-1001', 'Made-Up-Pass-1213!', '7001']
afterEach(() => { _setDelegatedFetch(null); overrideVariable('DELEGATED_LOGIN_TEST_MODE', undefined) })

/** Meena on the staff list, StyleHR that knows her password, and Google open to example.com. */
async function instance(admin: TestClient, rule = 'create_if_email_domain_allowed') {
  await configureGoogle({ allowed_email_domains: 'example.com', new_person: rule })
  await sql`update sign_in_method set self_link = true where kind = 'google'`
  await configureDelegated()
  await makeTable(admin, { name: 'Crew List', columns: ['crew_name', 'crew_no', 'hr_record', 'crew_state', { column_name: 'login', column_type: 'Reference', reference_table: 'Person' }] })
  await sql`update sign_in_method set new_person = 'create_if_on_roster', settings = ${sql.json({ roster: { table: 'Crew List', sign_in_id_column: 'crew_no', record_number_column: 'hr_record', person_column: 'login',
    name_column: 'crew_name', status_column: 'crew_state', current_status: 'Working', provider_record_key: 'employee_id', identifiers: {} } } as never)} where row_id = 'stylehr'`
  await saveDoc('Crew List', { crew_name: 'Meena Das', crew_no: ID, hr_record: RECORD, crew_state: 'Working' }, 'Administrator', 'insert')
  _setDelegatedFetch((async (_url: unknown, init?: RequestInit) => (JSON.parse(String(init?.body)) as { password: string }).password === PASSWORD
    ? Response.json({ access: 'opaque', employee_id: Number(RECORD) }) : new Response('{"error":"no"}', { status: 401 })) as typeof fetch)
}
const cookie = (res: Response) => res.headers.getSetCookie().map((c) => c.split(';')[0]).find((c) => c.startsWith('first_sign_in=')) ?? ''
const asked = (res: Response) => ({ to: res.headers.get('location'), waits: cookie(res).length > 20 })
const YES = { to: '/featherbase/first-sign-in', waits: true }
const answer = (api: TestClient, carried: string, path: string, body: object = {}) =>
  api.fetch(`/api/first_sign_in/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', cookie: carried }, body: JSON.stringify(body) })
/** What someone new says of themselves, which the page asks for. */
const NEW = { they_are: 'New Joiner', what_they_do: 'Cashier' }
const staff = (api: TestClient, carried: string, pwd = PASSWORD) => answer(api, carried, 'staff', { usr: ID, pwd, method: 'stylehr' })
const people = async () => (await sql`select full_name, email from person where not built_in order by full_name`).map((p) => ({ ...p }))
const links = async () => (await sql`select method, person_id from sign_in_identity where ended_at is null and subject is not null order by method`).map((l) => ({ ...l }))

scenario('A member of staff first uses Google', async ({ admin, api }, step) => {
  let before!: unknown[], first!: Response, signedIn!: { user: { row_id: string } }
  await step('Meena Das is on the staff list, with no email', async () => { await instance(admin); before = await people() })
  await step(/^she signs in with Google as/, async () => { first = await googleSignIn(api, 'meena@example.com', { subject: 'g-meena' }) })
  await step(/^she is asked whether she has a StyleHR ID/, async () => {
    expect(asked(first)).toEqual(YES)
    expect(await (await api.fetch('/api/first_sign_in', { headers: { cookie: cookie(first) } })).json()).toEqual({ email: 'meena@example.com', services: [{ key: 'stylehr', label: 'StyleHR' }] })
    expect([await people(), await links()]).toEqual([before, []])
  })
  await step(/^she signs in with her StyleHR ID/, async () => {
    const res = await staff(api, cookie(first))
    expect(res.status).toBe(200)
    signedIn = await res.json()
  })
  await step(/^she is signed in as the Meena Das of the staff list/, async () => {
    const [row] = await sql`select login from featherbase.crew_list`
    expect(signedIn.user.row_id).toBe(row!.login)
    expect(await sql`select full_name, email from person where row_id = ${signedIn.user.row_id}`).toEqual([{ full_name: 'Meena Das', email: 'meena@example.com' }])
    expect(await people()).toHaveLength(before.length + 1)
    expect(await links()).toEqual(['google', 'stylehr'].map((method) => ({ method, person_id: signedIn.user.row_id })))
  })
  await step(/^the next time, Google alone/, async () =>
    expect((await redeemSession(api, await googleSignIn(api, 'meena@example.com', { subject: 'g-meena' }))).user.row_id).toBe(signedIn.user.row_id))
})

scenario('Someone who is not on the staff', async ({ admin, api }, step) => {
  let first!: Response, id!: string
  await step(/^a visitor signs in with Google/, async () => { await instance(admin); first = await googleSignIn(api, 'visitor@example.com', { subject: 'g-v', name: 'Vis Itor' }) })
  await step(/^they say that they don't have/, async () => {
    const res = await answer(api, cookie(first), 'not_staff', NEW)
    expect(res.status).toBe(200)
    id = (await res.json()).user.row_id
  })
  await step(/^they are signed in as a new person/, async () => {
    expect(await sql`select full_name, email from person where row_id = ${id}`).toEqual([{ full_name: 'Vis Itor', email: 'visitor@example.com' }])
    expect(await sql`select 1 from activity_log where "user" = ${id} and operation like 'said they are not on the staff list%'`).toHaveLength(1)
  })
  await step('they are not asked again', async () => expect((await redeemSession(api, await googleSignIn(api, 'visitor@example.com', { subject: 'g-v' }))).user.row_id).toBe(id))
})

scenario("Somebody else's ID", async ({ admin, api }, step) => {
  let first!: Response, refused!: Response
  await step(/^a visitor signs in with Google/, async () => { await instance(admin); first = await googleSignIn(api, 'visitor@example.com', { subject: 'g-v' }) })
  await step(/with a wrong password$/, async () => { refused = await staff(api, cookie(first), 'a guess') })
  await step(/^they are refused in the words of any failed sign-in/, async () => {
    expect([refused.status, (await refused.json()).error.message, refused.headers.getSetCookie().filter((c) => c.startsWith('sid='))]).toEqual([401, 'Invalid login credentials', []])
    expect(await links()).toEqual([])
  })
  await step(/^they can still say/, async () => expect((await answer(api, cookie(first), 'not_staff', NEW)).status).toBe(200))
})

scenario('Another browser', async ({ admin, api }, step) => {
  let first!: Response, answers!: Response[], before!: unknown[]
  await step(/^a visitor signs in with Google/, async () => { await instance(admin); first = await googleSignIn(api, 'visitor@example.com', { subject: 'g-v' }); before = await people() })
  await step(/^another browser answers/, async () => {
    const [body, sig] = cookie(first).slice('first_sign_in='.length).split('.')
    const changed = Buffer.from(Buffer.from(body!, 'base64url').toString().replace('g-v', 'g-w')).toString('base64url')
    const elsewhere = packSigned({ first_sign_in: { provider: 'google', verified: { status: 'verified', subject: 'g-v' }, host: 'other.example' } })
    const otherToken = packSigned({ provider: 'google', verified: { status: 'verified', subject: 'g-v' }, host: 'localhost' })
    answers = await Promise.all(['', `first_sign_in=${changed}.${sig}`, `first_sign_in=${elsewhere}`, `first_sign_in=${otherToken}`].flatMap((carried) => [staff(api, carried), answer(api, carried, 'not_staff', NEW)]))
  })
  await step(/^it is told to sign in again/, async () => {
    for (const res of answers) expect([res.status, (await res.json()).error.message]).toEqual([401, 'This sign-in took too long. Please sign in again.'])
    expect([await people(), await links()]).toEqual([before, []])
  })
})

test('an address somebody has already stays theirs; the account is linked all the same', async ({ admin, api }) => {
  await instance(admin)
  const second = await makePerson({ full_name: 'Meena', email: 'meena@example.com' })
  const res = await staff(api, cookie(await googleSignIn(api, 'meena@example.com', { subject: 'g-meena' })))
  const { user } = await res.json()
  expect(user.row_id).not.toBe(second)
  expect(await sql`select row_id, email from person where row_id in (${second}, ${user.row_id}) order by email nulls last`).toEqual([{ row_id: second, email: 'meena@example.com' }, { row_id: user.row_id, email: null }])
  expect((await links()).find((l) => l.method === 'google')!.person_id).toBe(user.row_id)
})

test('where nobody new is let in, staff can still connect, and "no" is refused as before', async ({ admin, api }) => {
  await instance(admin, 'refuse')
  const first = await googleSignIn(api, 'meena@example.com', { subject: 'g-meena' })
  expect(asked(first)).toEqual(YES)
  expect((await answer(api, cookie(first), 'not_staff', NEW)).status).toBe(401)
  expect((await staff(api, cookie(first))).status).toBe(200)
})

test('the page is served on an app\'s own address, where staff sign in', () => {
  expect(addressRedirect({ address: 'https://reports.example', host: 'reports.example', opens: 'reports' } as never, '/featherbase/first-sign-in')).toBeNull()
})

test('it is not asked of an account from outside the domains, one its owner may not link, or while the service takes any password', async ({ admin, api }) => {
  await instance(admin)
  expect((await googleSignIn(api, 'someone@elsewhere.test')).status).toBe(401)
  overrideVariable('DELEGATED_LOGIN_TEST_MODE', TEST_MODE_PHRASE)
  const first = await googleSignIn(api, 'one@example.com', { subject: 'g-1' })
  expect(asked(first)).toEqual({ to: expect.stringContaining('/featherbase/oauth-callback'), waits: false })
  overrideVariable('DELEGATED_LOGIN_TEST_MODE', undefined)
  // Asked just before the service was put in test mode: its answer still proves nothing.
  const waiting = cookie(await googleSignIn(api, 'two@example.com', { subject: 'g-2' }))
  overrideVariable('DELEGATED_LOGIN_TEST_MODE', TEST_MODE_PHRASE)
  expect((await staff(api, waiting, 'anything')).status).toBe(404)
  overrideVariable('DELEGATED_LOGIN_TEST_MODE', undefined)
  await sql`update sign_in_method set self_link = false where kind = 'google'`
  expect((await staff(api, waiting)).status).toBe(403)
  expect(asked(await googleSignIn(api, 'three@example.com', { subject: 'g-3' })).waits).toBe(false)
})

test('left unanswered on a shared computer, it goes with the next sign-in or sign-out there', async ({ admin, api }) => {
  await instance(admin)
  const gone = (res: Response) => res.headers.getSetCookie().some((c) => c.startsWith('first_sign_in=;'))
  const carried = cookie(await googleSignIn(api, 'meena@example.com', { subject: 'g-meena' }))
  const signIn = await api.fetch('/api/login/delegated', { method: 'POST', headers: { 'content-type': 'application/json', cookie: carried }, body: JSON.stringify({ usr: ID, pwd: PASSWORD, method: 'stylehr' }) })
  expect([signIn.status, gone(signIn)]).toEqual([200, true])
  expect(gone(await api.fetch('/api/logout', { method: 'POST', headers: { cookie: carried } }))).toBe(true)
})

test('an answer given twice says nothing false of somebody on the staff', async ({ admin, api }) => {
  await instance(admin)
  const carried = cookie(await googleSignIn(api, 'meena@example.com', { subject: 'g-meena' }))
  const { user } = await (await staff(api, carried)).json()
  const again = await answer(api, carried, 'not_staff', NEW)
  expect([again.status, (await again.json()).user.row_id]).toEqual([200, user.row_id])
  expect(await sql`select 1 from activity_log where operation like 'said they are not on the staff list%'`).toEqual([])
})
