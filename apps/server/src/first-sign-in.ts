// #1213: a member of staff who first signs in with Google was made a second person, with none of their own reports. Now
// someone nobody here has the account of is asked first whether they are on the staff list. If they are, they sign in with
// the staff service (its own check of their ID and password), and the account is linked to the person that opens. If not,
// they are made as before. Nothing is ever guessed from a name or an address.
import type { Context } from 'hono'
import { signInActor } from 'shared'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { delegatedMethods, delegatedTestMode } from './delegated-login'
import { saveDoc } from './document'
import { AppError } from './errors'
import { foldName, normaliseEmail, type SignInMethod } from './identities'
import { requestHost } from './instance-addresses'
import { packSigned, unpackSigned } from './oauth'
import { usableRoster } from './roster-first-sign-in'
import { oauthCookieOptions } from './session-cookies'
import { linkVerifiedToSelf, type VerifiedIdentity } from './sign-in'
import { runAsSystemActor } from './system-actor'
import { sql } from './db'

/** The page that asks. */
export const FIRST_SIGN_IN_PATH = '/featherbase/first-sign-in'
const COOKIE = 'first_sign_in'

/** What the provider proved, waiting for the answer. */
export interface WaitingSignIn { provider: 'google' | 'microsoft'; verified: VerifiedIdentity }

/** Kept in this browser alone, for the ten minutes a sign-in has: signed, out of a script's reach, and for this address.
 *  Under a name of its own, so no other signed token passes for it nor it for another. */
export function keepWaitingSignIn(c: Context, waiting: WaitingSignIn): void {
  setCookie(c, COOKIE, packSigned({ first_sign_in: { ...waiting, host: requestHost(c.req.url) } }), oauthCookieOptions(c))
}
export const clearWaitingSignIn = (c: Context) => { deleteCookie(c, COOKIE, { path: '/' }) }

export function waitingSignIn(c: Context): WaitingSignIn {
  const over = () => new AppError('AuthenticationError', 'This sign-in took too long. Please sign in again.')
  let waiting: (WaitingSignIn & { host?: string }) | undefined
  try {
    waiting = unpackSigned(getCookie(c, COOKIE) ?? '').first_sign_in as typeof waiting
  } catch { throw over() }
  if (!waiting || waiting.host !== requestHost(c.req.url)) throw over()
  return { provider: waiting.provider, verified: waiting.verified }
}

/** The connected services that know who is on the staff list. None in test mode: it takes any password, which proves
 *  nothing, so an account must not be linked on it. */
export async function staffServices(): Promise<{ key: string; label: string }[]> {
  if (delegatedTestMode()) return []
  const services = await Promise.all((await delegatedMethods()).map(async (each) => ((await usableRoster(each.method)) ? [{ key: each.key, label: each.label }] : [])))
  return services.flat()
}

/** Links the waiting account to the member of staff who has just signed in, and gives them its address where they have
 *  none and nobody else has it: the staff list has no addresses, and what is matched by address then finds them. */
export async function linkToStaff(method: SignInMethod, person: string, verified: VerifiedIdentity): Promise<void> {
  if (!method.self_link) throw new AppError('PermissionError', 'This sign-in method cannot be linked by its owner')
  await linkVerifiedToSelf(method, person, verified)
  const email = verified.email_verified ? normaliseEmail(verified.email) : null
  const [row] = await sql`select updated_at, email is null and not exists (select 1 from person where lower(email) = ${email ? foldName(email) : ''}) as free from person where row_id = ${person}`
  // Somebody else's already, such as the second person this used to make: an administrator settles that.
  if (!email || !row?.free) return
  const actor = signInActor(method.kind)
  await runAsSystemActor(actor, () => saveDoc('Person', { row_id: person, updated_at: row.updated_at, email }, actor))
}
