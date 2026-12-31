// sign-in-and-accounts' fenced scenarios (#1070), rendered in jsdom against
// the real in-process server. Each test is one scenario of
// openspec/specs/sign-in-and-accounts/spec.md, step by step.
//
// The Google sign-in runs through the dev mock provider on the server
// (server/test/google-mock): the browser's hops between hosts and the consent
// page's form are what a real browser alone proves.
import { screen, waitFor, within } from '@testing-library/react'
import { describe, vi } from 'vitest'
import { rowHref } from 'shared'
import { scenarioFor } from 'server/test/scenario'
import { googleSignIn, redeemSession } from 'server/test/google-mock'
import { requestAccess } from 'server/src/waiting-for-access'
import { test, expect, renderSession, byTestId, type Session } from '../pg-test'
import { holdResponses } from '../held-requests'

const scenario = scenarioFor(test, 'sign-in-and-accounts')
const ACCOUNT_NUMBER = '104116711844961612173'

describe('sign-in-and-accounts', () => {
  scenario('A claimed Google invite reads as who and when', async ({ admin, api, seed }, step) => {
    const address = 'linked.google.837@gmail.com'
    let person = ''
    let row = ''
    let session!: Session
    await step('a person was invited by a Google address and has signed in with it', async () => {
      vi.stubEnv('ALLOW_MOCK_OAUTH', '1')
      const google = await admin.get<{ row_id: string; kind: string; enabled: boolean | number }>('/api/table/Sign In Method/google')
      expect(google.kind).toBe('google')
      if (!google.enabled) await seed('Sign In Method', { ...google, enabled: true })
      person = (await seed('Person', { full_name: 'Linked Google', enabled: true })).row_id
      const identity = await admin.post<{ id: string }>(`/api/people/${encodeURIComponent(person)}/identities`, { method: google.row_id, email: address, send_invitation_email: false })
      row = `user-method-${identity.id}`
      const signedIn = await googleSignIn(api, address, { subject: ACCOUNT_NUMBER })
      expect(signedIn.status).toBe(302)
      expect((await redeemSession(api, signedIn)).user.row_id).toBe(person)
    })
    await step("a System Manager opens the person's sign-in methods", async () => {
      ;({ session } = await renderSession(rowHref('Person', person), admin))
      await session.within(byTestId(row), (google) => google.assertText('Google'))
    })
    await step("the Google sign-in leads with the person's address", () =>
      session.within(`${byTestId(row)} ${byTestId('identity-head')}`, (head) => head.assertExactText(`On · signs in as ${address}`)))
    await step('it says it was linked at first sign-in, and when it was last used', () => {
      // A pattern over the dates: the DSL's text verbs match literal text only.
      expect(within(screen.getByTestId(row)).getByTestId('identity-linked').textContent).toMatch(
        /^linked \d{2}-[A-Z][a-z]{2}-\d{4} .* at first sign-in · last signed in \d{2}-[A-Z][a-z]{2}-\d{4} /,
      )
    })
    await step("Google's account number shows only under the sign-in's details", async () => {
      // Visibility: the DSL's text verbs read text content, folded or open alike.
      const google = () => within(screen.getByTestId(row))
      expect(google().getByText(ACCOUNT_NUMBER, { exact: false })).not.toBeVisible()
      await session.within(byTestId(row), (method) => method.click('Details'))
      expect(google().getByText(`Google account number: ${ACCOUNT_NUMBER}`)).toBeVisible()
    })
  })

  scenario('A new person opens while the waiting list is still being worked out', async ({ admin, createUser }, step) => {
    let count!: ReturnType<typeof holdResponses>
    let session!: Session
    const badge = () => within(screen.getByTestId('settings-link')).queryByTestId('settings-waiting-count')
    await step('one person is waiting for access, and working out who is waiting takes a long time', async () => {
      const waiting = await createUser({ email: 'waits.1938@example.com', roles: [] })
      ;({ session } = await renderSession('/featherbase/admin/table/person/new', admin))
      await session.assertText('Full Name')
      await waitFor(() => expect(badge()).not.toBeInTheDocument())
      await requestAccess(waiting.user!, 'featherbase')
      count = holdResponses('/api/people/waiting_for_access/count')
    })
    await step('a System Manager adds the person "Asha Rao"', () =>
      session.fillIn('Email', 'asha.rao.1938@example.com').fillIn('Full Name', 'Asha Rao').clickButton('Save'))
    await step("Asha Rao's page opens while that is still going on", async () => {
      await screen.findByTestId('person-standing', {}, { timeout: 8000 })
      await session.assertText('Asha Rao')
      await count.asked
      expect(badge()).not.toBeInTheDocument()
    })
    await step('how many are waiting is brought up to date once it is worked out', async () => {
      count.release()
      await waitFor(() => expect(badge()).toHaveTextContent('1'))
    })
  })
})
