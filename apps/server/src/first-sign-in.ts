// #1828: which first Microsoft or Google sign-ins an administrator is offered for a person: when adding one, and on
// the record of someone who never signed in. Only an offer. Nothing is marked by reading it, and the sign-in itself
// checks the address, its domain and the mark again (claimExpectedSignIn).
import { sql } from './db'
import { EXPECTS_COLUMN, domainAllowed, isRedirectKind, listSignInMethods, methodUsable, parseDomainList, type SignInMethod } from './identities'
import { sessionMayAddWayIn } from './session-context'

/** The switched-on methods that name domains they allow. None for a session that may not add a way in (test mode, a
 *  preview): the save would be refused. */
async function offeredMethods(): Promise<SignInMethod[]> {
  if (!sessionMayAddWayIn()) return []
  return (await listSignInMethods()).filter((m) => isRedirectKind(m.kind) && methodUsable(m) && parseDomainList(m.allowed_email_domains).length > 0)
}

/** What the new Person form offers: each method, the Person column its mark is in, and the domains it allows (`*`: all). */
export async function offeredFirstSignIns() {
  return (await offeredMethods()).map((m) => ({
    kind: m.kind,
    label: m.label || m.key,
    column: EXPECTS_COLUMN[m.kind as keyof typeof EXPECTS_COLUMN],
    domains: parseDomainList(m.allowed_email_domains),
  }))
}

/** The kinds whose first sign-in is not set up for this person, who could use it and has never signed in at all. */
export async function missingFirstSignIns(person: string): Promise<string[]> {
  const [p] = await sql`
    select email, expects_google_sign_in, expects_microsoft_sign_in from person
    where row_id = ${person} and enabled and replaced_by is null and email is not null
      and not exists (select 1 from activity_log a where a."user" = person.row_id and a.operation = 'login')`
  if (!p) return []
  const held = new Set((await sql`select method from sign_in_identity where person_id = ${person} and ended_at is null`).map((r) => String(r.method)))
  return (await offeredMethods())
    .filter((m) => domainAllowed(m, String(p.email)) && !held.has(m.key) && p[EXPECTS_COLUMN[m.kind as keyof typeof EXPECTS_COLUMN]] !== true)
    .map((m) => m.kind)
}
