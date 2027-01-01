// sign-in-and-accounts: Repeated reset requests are slowed (#1992). Over the real route, since the limit sits
// on it. Where a request comes from is the socket's address, supplied as the Node adapter supplies it.
import { afterEach, expect, vi } from 'vitest'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'
import { expectStatus, makePerson } from '../fixtures'
import { setUserPassword } from '../../src/auth'
import { sql } from '../../src/db'
import { app } from '../../src/index'

const scenario = scenarioFor(test, 'sign-in-and-accounts')

afterEach(() => vi.unstubAllEnvs())

const ASHA = 'asha@example.com'
const NOBODY = 'nobody@example.com'

const ask = (usr: string, place = '192.0.2.10') =>
  app.request('/api/reset_password_request', { method: 'POST', body: JSON.stringify({ usr }) }, { incoming: { socket: { remoteAddress: place } } })

async function confirmed(res: Response) {
  await expectStatus(res, 200)
  expect(await res.json()).toEqual({ ok: true })
}

/** What a refused request says. */
async function refused(res: Response) {
  await expectStatus(res, 429)
  expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0)
  return res.json()
}

const emails = async () => (await sql`select 1 from email_sink where mail_to = ${ASHA}`).length
const links = async () => (await sql`select 1 from password_reset`).length

const ashaWithPassword = async () => setUserPassword(await makePerson({ email: ASHA, full_name: 'Asha Kumar' }), 'asha-password-1')

scenario('Flooding someone with reset emails', async ({}, step) => {
  await step(/Asha has an account with a password/, async () => {
    await ashaWithPassword()
    expect(await sql`select 1 from person where lower(email) = ${NOBODY}`).toHaveLength(0)
  })
  const answers: Response[] = []
  await step(/someone asks five times/, async () => {
    for (let i = 0; i < 5; i++) answers.push(await ask(ASHA), await ask(NOBODY))
  })
  await step('every request is confirmed, and Asha has five emails', async () => {
    for (const answer of answers) await confirmed(answer)
    expect(await emails()).toBe(5)
  })
  let again: Response[] = []
  await step('they ask once more for each address', async () => {
    // Another spelling of the same address is the same name.
    again = [await ask(` ${ASHA.toUpperCase()} `), await ask(NOBODY)]
  })
  await step('both are refused in the same words, and told to try again later', async () => {
    const [known, unknown] = [await refused(again[0]), await refused(again[1])]
    expect(known).toEqual({ error: { type: 'RateLimitError', message: 'Too many attempts; retry later' } })
    expect(unknown).toEqual(known)
  })
  await step('Asha still has five emails', async () => {
    expect(await emails()).toBe(5)
    expect(await links()).toBe(5)
    // Asking for a reset used up none of her sign-in attempts.
    const signIn = await app.request('/api/login', { method: 'POST', body: JSON.stringify({ usr: ASHA, pwd: 'asha-password-1' }) }, { incoming: { socket: { remoteAddress: '192.0.2.10' } } })
    await expectStatus(signIn, 200)
  })
})

scenario('Asking for many names from one place', async ({}, step) => {
  await step(/as many different names as one place may/, async () => {
    vi.stubEnv('PREAUTH_LOGIN_MAX', '3')
    await ashaWithPassword()
    for (const name of ['one', 'two', 'three']) await confirmed(await ask(name))
  })
  let res: Response
  await step("they ask for one more name, Asha's", async () => {
    res = await ask(ASHA)
  })
  await step('the request is refused, and Asha gets no email', async () => {
    await refused(res)
    expect(await emails()).toBe(0)
    expect(await links()).toBe(0)
  })
  await step('a request for Asha from another place is confirmed, and she gets one email', async () => {
    await confirmed(await ask(ASHA, '192.0.2.11'))
    expect(await emails()).toBe(1)
  })
})
