// sign-in-and-accounts (#1961): somebody added because a ticket was raised for their address is not let in by it. Google and
// the HR system are stand-ins; everybody is made up. The other methods and settings are in tickets-names-the-raiser.test.ts.
import { afterEach, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test as pgTest } from '../pg-test'
import { scenarioFor } from '../scenario'
import { makeTable } from '../fixtures'
import { configureDelegated, configureGoogle } from '../identity-fixtures'
import { googleSignIn, redeemSession } from '../google-mock'
import { pinning, Tickets } from '../tickets-world'
import { sql } from '../../src/db'
import { saveDoc } from '../../src/document'
import { _setDelegatedFetch } from '../../src/delegated-login'

const test = pgTest.extend(pinning)
const scenario = scenarioFor(test, 'sign-in-and-accounts')
afterEach(() => _setDelegatedFetch(null))

const MEENA = 'meena@example.test'
const RAISED = `a ticket was raised for "${MEENA}", who was added to Featherbase`
async function raisedForMeena(admin: TestClient, createUser: CreateUserFn) {
  const t = new Tickets(admin, createUser)
  await t.setup()
  await t.action('create', { title: 'The lift is slow', original: 'From an email', raiser: MEENA, raiser_name: 'Meena' }, 'Anjali')
  return t
}
const people = async () => Number((await sql`select count(*) as n from person`)[0]!.n)
const links = async (person: string) => (await sql`select 1 from sign_in_identity where person_id = ${person}`).length

scenario('Google admits everybody of the company', async ({ admin, createUser, api }, step) => {
  let t!: Tickets, res!: Response
  await step(RAISED, async () => { t = await raisedForMeena(admin, createUser) })
  await step('Google sign-in makes an account for anybody at "example.test"', () => configureGoogle({ new_person: 'create_if_email_domain_allowed', allowed_email_domains: 'example.test' }))
  await step(`Meena signs in with the Google account "${MEENA}"`, async () => { res = await googleSignIn(api, MEENA, { subject: 'g-meena', hd: 'example.test' }) })
  await step('she is refused, and nothing is linked to her account', async () => expect([res.status, await links(t.ticket.owner)]).toEqual([401, 0]))
})

scenario('The staff list knows the address', async ({ admin, createUser, api }, step) => {
  let before = 0, res!: Response
  await step(RAISED, () => raisedForMeena(admin, createUser))
  await step(/^the HR system makes an account for anybody on the staff list/, async () => {
    await configureDelegated()
    await makeTable(admin, { name: 'Crew List', columns: ['crew_name', 'crew_no', 'hr_record', 'crew_state', { column_name: 'login', column_type: 'Reference', reference_table: 'Person' }] })
    await sql`update sign_in_method set new_person = 'create_if_on_roster', settings = ${sql.json({ roster: { table: 'Crew List', sign_in_id_column: 'crew_no', record_number_column: 'hr_record', person_column: 'login',
      name_column: 'crew_name', status_column: 'crew_state', current_status: 'Working', provider_record_key: 'employee_id', identifiers: {} } } as never)} where row_id = 'stylehr'`
    await saveDoc('Crew List', { crew_name: 'Meena', crew_no: MEENA, hr_record: '7001', crew_state: 'Working' }, 'Administrator', 'insert')
    _setDelegatedFetch((async () => Response.json({ access: 'opaque', employee_id: 7001 })) as typeof fetch)
    before = await people()
  })
  await step('Meena signs in with the HR system', async () => {
    res = await api.fetch('/api/login/delegated', { method: 'POST', body: JSON.stringify({ usr: MEENA, pwd: 'Made-Up-Pass!', method: 'stylehr' }) })
  })
  await step('she is refused, and no second person is made', async () => expect([res.status, await people()]).toEqual([401, before]))
})

scenario('Let in by an administrator, their ticket waits for them', async ({ admin, createUser, api }, step) => {
  let t!: Tickets, session!: Awaited<ReturnType<typeof redeemSession>>
  await step(RAISED, async () => { t = await raisedForMeena(admin, createUser) })
  await step('an administrator lets Meena sign in with Google', async () => {
    await configureGoogle({ new_person: 'refuse', allowed_email_domains: 'example.test' })
    const row = await admin.get<{ updated_at: string }>(`/api/table/Person/${t.ticket.owner}`)
    await admin.post('/api/save_row', { table: 'Person', row: { row_id: t.ticket.owner, updated_at: row.updated_at, expects_google_sign_in: true } })
  })
  await step(`Meena signs in with the Google account "${MEENA}"`, async () => { session = await redeemSession(api, await googleSignIn(api, MEENA, { subject: 'g-meena', hd: 'example.test' })) })
  await step('she is signed in as the person who was added, and the ticket is in her own list', async () => {
    expect(session.user.row_id).toBe(t.ticket.owner)
    const res = await admin.fetch('/api/app_reads/tickets/queue', { method: 'POST', headers: { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ payload: {} }) })
    const { tickets } = ((await res.json()) as { result: { answer: { tickets: { row_id: string; owner: string }[] } } }).result.answer
    expect(tickets.filter(row => row.owner === session.user.row_id).map(row => row.row_id)).toEqual([t.ticket.row_id])
  })
})
