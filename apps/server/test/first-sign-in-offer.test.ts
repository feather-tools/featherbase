// #1828: which first Microsoft or Google sign-ins an administrator is offered for a person. Only the offer is here:
// the sign-in itself checks everything again (expected-google-sign-in.test.ts, microsoft-sign-in.test.ts).
import { afterEach, describe, expect, vi } from 'vitest'
import { test } from './pg-test'
import { makePerson } from './fixtures'
import { configureGoogle } from './identity-fixtures'
import { configureMicrosoft, microsoftSignIn } from './microsoft-mock'
import { mockOAuth, redeemSession } from './google-mock'
import { linkIdentity } from '../src/identities'
import { runInSession } from '../src/session-context'
import { offeredFirstSignIns } from '../src/first-sign-in'
import { sql } from '../src/db'
import type { TestClient } from 'feather-testing-postgres'

afterEach(() => vi.unstubAllEnvs())

const CLIENT = 'b1e2c3d4-0000-4000-8000-00000000c1d0'
type Offer = { methods: { kind: string; label: string; column: string; domains: string[] }[] }
const offers = async (client: TestClient) => (await client.get<Offer>('/api/first_sign_in_methods')).methods
const onRecord = async (client: TestClient, person: string) =>
  (await client.get<{ first_sign_in: string[] }>(`/api/people/${encodeURIComponent(person)}/identities`)).first_sign_in

describe('adding a person', () => {
  test('a switched-on method is offered with the domains it allows, and none without a domain', async ({ admin }) => {
    await configureMicrosoft({ client_id: CLIENT, allowed_email_domains: 'Lakeside.example, hill.example' })
    await configureGoogle({ client_id: 'client-1', enabled: true, allowed_email_domains: '' })
    expect(await offers(admin)).toEqual([{ kind: 'microsoft', label: 'Microsoft', column: 'expects_microsoft_sign_in', domains: ['lakeside.example', 'hill.example'] }])
  })

  test('a method that is off, or that has no client yet, is not offered', async ({ admin }) => {
    mockOAuth(false)
    await configureGoogle({ client_id: 'client-1', enabled: false, allowed_email_domains: 'lakeside.example' })
    await configureMicrosoft({ client_id: '', allowed_email_domains: 'lakeside.example' })
    expect(await offers(admin)).toEqual([])
  })

  test('someone who does not manage the system is refused', async ({ createUser }) => {
    const clerk = await createUser({ email: 'clerk.1828@lakeside.example', roles: ['All'] })
    expect((await clerk.fetch('/api/first_sign_in_methods')).status).toBe(403)
  })

  test('a session that may not add a way in is offered none, so its save is not refused', async () => {
    await configureMicrosoft({ client_id: CLIENT, allowed_email_domains: 'lakeside.example' })
    expect(await runInSession({ test_mode: true }, () => offeredFirstSignIns())).toEqual([])
    expect(await runInSession({}, () => offeredFirstSignIns())).toHaveLength(1)
  })
})

describe("a person's record", () => {
  test('says it for someone never signed in on an allowed domain, until it is set up or used', async ({ admin, api }) => {
    await configureMicrosoft({ client_id: CLIENT, allowed_email_domains: 'lakeside.example' })
    const meera = await makePerson({ email: 'Meera@Lakeside.example', full_name: 'Meera Nair' })
    expect(await onRecord(admin, meera)).toEqual(['microsoft'])
    await sql`update person set expects_microsoft_sign_in = true where row_id = ${meera}`
    expect(await onRecord(admin, meera)).toEqual([])
    const res = await microsoftSignIn(api, 'meera@lakeside.example', { oid: '5f1e2d3c-4b5a-4968-8776-655443321828' })
    expect((await redeemSession(api, res)).user.row_id).toBe(meera)
    expect(await onRecord(admin, meera)).toEqual([])
  })

  test('says nothing for another domain, a method that is off, no address, or someone disabled', async ({ admin }) => {
    await configureMicrosoft({ client_id: CLIENT, allowed_email_domains: 'lakeside.example' })
    const [other, none, off, meera] = [
      await makePerson({ email: 'arun@elsewhere.example' }), await makePerson({ email: null }),
      await makePerson({ email: 'ravi@lakeside.example', enabled: false }), await makePerson({ email: 'meera@lakeside.example' }),
    ]
    for (const person of [other, none, off]) expect(await onRecord(admin, person)).toEqual([])
    await configureMicrosoft({ enabled: false })
    expect(await onRecord(admin, meera)).toEqual([])
  })

  test('says nothing for someone who has signed in, or holds that method already', async ({ admin, api }) => {
    await configureMicrosoft({ client_id: CLIENT, allowed_email_domains: 'lakeside.example' })
    const signedIn = await makePerson({ email: 'devi@lakeside.example' })
    await sql`insert into activity_log (row_id, "user", operation) values ('al-1828', ${signedIn}, 'login')`
    expect(await onRecord(admin, signedIn)).toEqual([])
    const linked = await makePerson({ email: 'kavi@lakeside.example' })
    await linkIdentity(linked, { method: 'microsoft', subject: 'tenant/kavi' }, 'Administrator')
    expect(await onRecord(admin, linked)).toEqual([])
    void api
  })

  test('nobody is marked by reading it: an unmarked person is still refused', async ({ admin, api }) => {
    await configureMicrosoft({ client_id: CLIENT, allowed_email_domains: 'lakeside.example', new_person: 'create_if_email_domain_allowed' })
    const meera = await makePerson({ email: 'meera@lakeside.example' })
    await offers(admin)
    await onRecord(admin, meera)
    const res = await microsoftSignIn(api, 'meera@lakeside.example', { oid: '5f1e2d3c-4b5a-4968-8776-655443321829' })
    expect(res.headers.get('location')).toBe('/featherbase/login?error=address_in_use&via=microsoft')
  })
})
