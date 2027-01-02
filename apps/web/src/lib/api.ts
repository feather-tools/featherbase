import { CUT_OFF_ANSWER, inAdmin, type SignInMethodKind } from 'shared'
import { hasShownAdmin } from './admin-shown'
import { setViewedPerson, viewedPerson } from './viewing-as'
import { followDevice } from '@featherbase/ui-kit/theme'
import { appVersionsOfThisPage, forgetPlatformReads, forgetUnsentWords, platformCallsForThisPage, platformCallsOf } from '@featherbase/ui-kit'
import { listen } from './realtime'
import { clearVisitJournal } from './recents'
import { forgetPerson } from '@featherbase/ui-kit/tab-memory'
import { pageLoad } from './page-load'
// Thin authenticated client for the Featherbase server API.

const TOKEN_KEY = 'fc_token'
const USER_KEY = 'fc_user'
/** This page's session was refused by the server, so the sign-in page is told it ended; until someone signs in. */
let sessionEnded = false
let runtimeSnapshot: { token: string; versions: Promise<string[]> } | undefined
// These requests establish/end credentials or serve public content. A saved
// expired bearer must not insert a protected request in front of them.
const PUBLIC_API_PATHS = new Set([
  '/api/login', '/api/login/delegated', '/api/signup', '/api/logout', '/api/oauth/session',
  '/api/first_sign_in', '/api/first_sign_in/staff', '/api/first_sign_in/not_staff',
  '/api/first_sign_in/people', '/api/first_sign_in/companies',
  '/api/reset_password_request', '/api/reset_password', '/api/brand', '/api/ping',
  // #1255: the browser's accounts read only the browser's own cookies.
  '/api/accounts', '/api/accounts/switch', '/api/accounts/remove', '/api/accounts/sign_out', '/api/accounts/sign_out_all',
])

/** The apps' versions this page's calls name, once it has read them (#1960). */
export const pinnedAppVersions = async (): Promise<string[]> => await runtimeSnapshot?.versions.catch(() => []) ?? []

export interface SessionUser {
  row_id: string
  /** Optional contact data (person-identities): null when the person has none. */
  email: string | null
  full_name: string | null
  // Where this account lands after sign-in on this address when it is not the
  // Admin (#3755, #488: on Feather Dash's address, its report). Absent = /admin.
  landing?: string
  /** The apps this person can open, as the sign-in answered: a return path to any other goes to the landing. */
  apps?: string[]
}

/** A sign-in's answer as the page acts on it: the session's user, plus — when
 *  this person belongs on another address of the instance — the one-time
 *  hand-off URL to go to there (#488). The hand-off is never stored. */
export type SignedIn = SessionUser & { handoff?: string }

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

/** Who signed in on this browser: for what belongs to them, not to the page (theme, sidebar, history). */
export function getSignedInUser(): SessionUser | null {
  const raw = localStorage.getItem(USER_KEY)
  return raw ? (JSON.parse(raw) as SessionUser) : null
}

/** Whom the page is about: the signed-in person, or while they view as someone (#1222), that person. */
export function getSessionUser(): SessionUser | null {
  const user = getSignedInUser()
  const viewed = user ? viewedPerson() : null
  return user && viewed ? { ...user, row_id: viewed.row_id, full_name: viewed.full_name, email: null } : user
}

export function clearSession() {
  runtimeSnapshot = undefined
  clearVisitJournal()
  forgetPerson()
  forgetUnsentWords()
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(USER_KEY)
  // #1653: after the token is gone, so nothing held is read again as the departing person.
  forgetPlatformReads()
  setViewedPerson(null)
  // #380: whoever uses this browser next sees their device's theme, not the
  // departing person's choice. Every sign-out path ends here.
  followDevice()
}

// The single place a session is written down. Both sign-in paths land here:
// the password login below, and the OAuth callback (#150), which redeems its
// one-time handoff code for exactly this pair.
export function setSession(token: string, user: SessionUser) {
  runtimeSnapshot = undefined
  sessionEnded = false
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(USER_KEY, JSON.stringify(user))
  // #1653: the UI kit's components hold their answers apart; a new person must not see the last one's. After the
  // token is written, so what is read again is read as the new person.
  forgetPlatformReads()
}

// #1255 D9: tabs share localStorage. When another tab changes the signed-in
// account in any way (a switch, a sign-out, a sign-in), this tab loads
// afresh, so no page shows one account while acting as another.
if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key === TOKEN_KEY && e.oldValue !== e.newValue) pageLoad.reload()
  })

export class ApiError extends Error {
  status: number
  type: string
  fields?: Record<string, string>
  /** Of a change to several rows: the row it was refused for. */
  row?: string
  constructor(status: number, type: string, message: string, fields?: Record<string, string>, row?: string) {
    super(message)
    this.status = status
    this.type = type
    this.fields = fields
    this.row = row
  }
}

/** Whether a read that failed is asked again: twice at most, and never after a refusal (401/403/404/417), which would
 *  only leave the page waiting. An answer that was cut off (#1791) carries a good status and is asked again. */
export const askAgain = (failures: number, error: unknown): boolean =>
  !(error instanceof ApiError && error.status >= 400 && error.status < 500) && failures < 2

/** One request with this session's headers (its token, the app versions it
 *  pinned), and the 401 rule; the answer's body is the caller's to read.
 *  #1265: the search streams its answer, so it reads the body itself. */
export async function send(path: string, init: RequestInit = {}): Promise<Response> {
  const token = getToken()
  // Pin before metadata/data reads. Refetch and 409 must never relabel an old
  // form as new code; only a new login or page reload obtains another snapshot.
  let versions: string[] = []
  const endpoint = path.split('?')[0]
  if (token && endpoint !== '/api/runtime_app_versions' &&
      !PUBLIC_API_PATHS.has(endpoint)) {
    if (runtimeSnapshot?.token !== token) {
      // #2026: asked once for this load of the page, with the UI kit and the SDK on an app's page.
      const asked = { token, versions: appVersionsOfThisPage(() => request<string[]>('/api/runtime_app_versions')) }
      runtimeSnapshot = asked
      // A list that did not come is asked for again by the next call; kept, it would fail every call until a reload.
      asked.versions.catch(() => { if (runtimeSnapshot === asked) runtimeSnapshot = undefined })
    }
    const snapshot = runtimeSnapshot
    versions = await snapshot.versions
    if (getToken() !== token || runtimeSnapshot !== snapshot)
      throw new ApiError(409, 'ConflictError', 'Session changed. Reload before retrying')
  }
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...((init.headers as Record<string, string>) ?? {}),
      ...(versions.length ? { 'X-Featherbase-App-Version': versions.join(', ') } : {}),
    },
  })
  // #1255: a 401 ends only the session it was sent with. When the account
  // changed meanwhile (a switch, or sign-out continuing as another), the
  // answer is about the departed one and must not end the new one.
  if (res.status === 401 && getToken() === token) {
    // With no session left there is none to end; ending it again would have the kit's parts read again, and be refused
    // again, without end.
    if (token) {
      sessionEnded = true
      clearSession()
    }
    // Already on the login screen there is nothing to redirect to — a hard
    // reload here just destroys in-flight state (a stale query 401ing during
    // the logout transition, #101 review). Nor on the page a first sign-in is asked on (#1213): it says what was refused.
    if (!path.endsWith('/api/login') && !path.endsWith('/api/login/delegated') && !path.startsWith('/api/first_sign_in') && window.location.pathname !== '/featherbase/login') {
      const here = `${window.location.pathname}${window.location.search}${window.location.hash}`
      // #1954: someone at work in the Admin comes back to it; an address that never showed is still from outside.
      const next = hasShownAdmin() ? inAdmin(here) : here
      // A session that existed and was refused has ended (a disabled account,
      // an upgrade that re-keyed every account): the sign-in page says so,
      // whichever of the page's requests is refused last.
      window.location.href = `${loginHref(next)}${sessionEnded ? '&ended=1' : ''}`
    }
  }
  return res
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await send(path, init)
  const body = await answerOf(res) // #1301: `null` is an answer too (":copy_info" of a Table that is not a copy)
  if (!res.ok) refuse(res, body)
  return body as T
}

type Answer = { error?: { type: string; message: string; fields?: Record<string, string>; row?: string } } | null

/** What the server said. A good answer that did not arrive whole (the person left the page as it came) is a failure:
 *  taken as empty, it was remembered for the next page, which failed on it (#1791). */
async function answerOf(res: Response): Promise<Answer> {
  return (await res.json().catch(() => {
    if (res.ok) throw new ApiError(res.status, 'CutOff', CUT_OFF_ANSWER)
    return {}
  })) as Answer
}

/** The platform's refusal, in its own words. */
function refuse(res: Response, body: Answer): never {
  // #1222: View as just ended on the server; reload so the page never shows two people at once.
  if (res.status === 409 && body?.error?.message?.startsWith('View as has ended')) window.location.reload()
  throw new ApiError(
    res.status,
    body?.error?.type ?? 'InternalError',
    body?.error?.message ?? `Request failed (${res.status})`,
    body?.error?.fields,
    body?.error?.row,
  )
}

// #411: sign-out ends this session on the server. If the server could not
// confirm it (a 5xx or no answer), the session may still work: the caller
// says so and keeps the user signed in so they can try again.
export const SIGN_OUT_INCOMPLETE = 'Sign-out did not complete. Check your connection and try again.'
// #1255 D6: signing out goes through the browser's accounts. When another
// account is held, the server continues as it and answers with its session.
export type SignOutResult = { ok: false } | { ok: true; next: SignedIn | null }
export async function signOut(): Promise<SignOutResult> {
  const leaving = getSignedInUser()?.row_id
  try {
    const res = await api.post<LoginResponse | { signed_out: true }>('/api/accounts/sign_out', {})
    // #1777: here too, for a page that continues as another account and never clears the session.
    forgetUnsentWords()
    const next = 'token' in res ? rememberLogin(res) : null
    // #1800: nothing of the departing person stays in the browser, also when it goes on as another.
    if (next && leaving) forgetPerson(leaving)
    return { ok: true, next }
  } catch {
    return { ok: false }
  }
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) }),
  upload: <T>(body: FormData) => request<T>('/api/upload_file', { method: 'POST', body }),
  /** A file (#1662): the answer itself, its bytes unread, unless refused. */
  download: async (path: string) => {
    const res = await send(path)
    if (!res.ok) refuse(res, await answerOf(res))
    return res
  },
  // API surface design (#61): PATCH, not PUT, for row updates — Tables gain
  // columns at runtime via Custom Field, and a PUT from a client that read a
  // row before a column existed would silently null it on write. `put` stays
  // for the handful of endpoints that aren't row data (e.g. /api/user_settings,
  // a per-user preferences blob whose saves merge top-level keys).
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown, { keepalive }: { keepalive?: boolean } = {}) =>
    request<T>(path, { method: 'PUT', body: JSON.stringify(body), ...(keepalive ? { keepalive } : {}) }),
  delete: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
}

// #1653: every UI kit component in the Admin, and in the bar, reads and writes through this client.
// #1672: with the Admin's socket, so a kit read in the Admin stays current as on an app's page.
export const adminCalls = platformCallsOf(api, (channels, heard) => listen(channels, heard))
platformCallsForThisPage(adminCalls)

type LoginResponse = { token: string; user: SessionUser; landing?: string; handoff?: string; apps?: string[] }

/** Stores the session; returns the user, with the hand-off when there is one. */
export function rememberLogin(res: LoginResponse): SignedIn {
  const user = { ...res.user, ...(res.landing ? { landing: res.landing } : {}), apps: res.apps }
  setSession(res.token, user)
  // #1255 D2: every sign-in tells the switcher, so the account joins this
  // browser's list. keepalive: the page may be leaving for the landing.
  void fetch('/api/accounts', { method: 'POST', keepalive: true }).catch(() => {})
  return res.handoff ? { ...user, handoff: res.handoff } : user
}

export async function login(usr: string, pwd: string): Promise<SignedIn> {
  return rememberLogin(await api.post<LoginResponse>('/api/login', { usr, pwd }))
}

/** Sign in through a connected service (a Sign In Method row of kind
 *  `delegated_password`, e.g. StyleHR) named by its key. Same session shape. */
export async function loginDelegated(usr: string, pwd: string, method: string): Promise<SignedIn> {
  return rememberLogin(await api.post<LoginResponse>('/api/login/delegated', { usr, pwd, method }))
}

/** #1213: answers whether someone new is on the staff list: signed in with the staff service, or not on it. */
export const firstSignIn = {
  read: () => api.get<{ email: string | null; services: { key: string; label: string }[] }>('/api/first_sign_in'),
  staff: async (usr: string, pwd: string, method: string) => rememberLogin(await api.post<LoginResponse>('/api/first_sign_in/staff', { usr, pwd, method })),
  notStaff: async (said: Introduction) => rememberLogin(await api.post<LoginResponse>('/api/first_sign_in/not_staff', said)),
  /** Who here has a name that begins so (three letters at least), and companies already written on somebody (two). */
  people: async (q: string) => (await api.get<{ people: Colleague[] }>(`/api/first_sign_in/people?q=${encodeURIComponent(q)}`)).people,
  companies: async (q: string) => (await api.get<{ companies: string[] }>(`/api/first_sign_in/companies?q=${encodeURIComponent(q)}`)).companies,
}
export interface Colleague { id: string; name: string; does: string }
/** What someone new says of themselves. */
export interface Introduction { they_are: 'Consultant' | 'Vendor' | 'New Joiner'; what_they_do: string; company?: string; place?: string; told?: string[] }

/** What is known of the person signed in, and sending what is not right as a ticket. */
export interface MyDetail { name: string; label: string; value: string; correctable: boolean }
export const myDetails = {
  read: () => api.get<{ details: MyDetail[]; correctable: boolean }>('/api/my_details'),
  correct: (changes: Record<string, string>) => api.post<{ ticket: string }>('/api/my_details/corrections', { changes }),
}

/** Direct sign-up (person-identities): a username and a password, when the
 *  instance has opened it. Signs the new person in like `login`. */
export async function signUp(username: string, password: string): Promise<SignedIn> {
  return rememberLogin(await api.post<LoginResponse>('/api/signup', { username, password }))
}

/** One way in, as `/api/brand` lists it for the sign-in page. */
export interface BrandSignInMethod {
  key: string
  kind: SignInMethodKind
  label: string
  test_mode: boolean
}

/** The sign-in page, carrying where the person was headed. The Login page
 *  re-checks `next` (safeLoginNext) before using it. */
export function loginHref(next: string): string {
  return `/featherbase/login?next=${encodeURIComponent(next)}`
}

/** The signed-in account's landing path: the Admin unless the server said otherwise (#3755). */
export function landingPath(user: SessionUser | null = getSessionUser()): string {
  return user?.landing ?? '/featherbase/admin'
}

export interface ListResult<T = Record<string, unknown>> {
  data: T[]
  total: number
  limit_start: number
  limit_page_length: number
  /** For each column asked about with `writable`: the listed rows where the caller may change it. */
  writable?: Record<string, string[]>
  /** The listed rows' tags, by row, when asked for with `with_tags`; a row with none is left out. */
  tags?: Record<string, string[]>
  /** With `with_tags`: a tag the filters name by a word it had, by the word it has now. */
  tag_words?: Record<string, string>
}

export function listResource<T = Record<string, unknown>>(
  table: string,
  params: {
    filters?: unknown[]
    fields?: string[]
    order_by?: string
    limit_start?: number
    limit_page_length?: number
    /** #859: list retired rows too; the server leaves them out by default. */
    with_retired?: boolean
    /** Columns to answer `writable` for. */
    writable?: string[]
    with_tags?: boolean
  } = {},
) {
  const qs = new URLSearchParams()
  if (params.with_retired) qs.set('with_retired', 'true')
  if (params.with_tags) qs.set('with_tags', 'true')
  if (params.filters?.length) qs.set('filters', JSON.stringify(params.filters))
  if (params.fields?.length) qs.set('fields', JSON.stringify(params.fields))
  if (params.writable?.length) qs.set('writable', JSON.stringify(params.writable))
  if (params.order_by) qs.set('order_by', params.order_by)
  if (params.limit_start != null) qs.set('limit_start', String(params.limit_start))
  if (params.limit_page_length != null)
    qs.set('limit_page_length', String(params.limit_page_length))
  const suffix = qs.size ? `?${qs}` : ''
  return api.get<ListResult<T>>(`/api/table/${encodeURIComponent(table)}${suffix}`)
}

/** #1255: an account signed in on this browser, as the switcher lists it. Never a token. */
export interface BrowserAccount {
  session: string
  person: string
  name: string | null
  method: string | null
  method_kind: SignInMethodKind | null
  method_label: string | null
  /** What they would type to sign in again: a connected service's ID, else the email or username. */
  sign_in_id: string | null
  /** The address Google or Microsoft gave for this account, to ask that provider for it; null when it gave none. */
  provider_email: string | null
  /** Seconds since the epoch. */
  last_used: number
  active: boolean
  state: 'live' | 'ended'
  reason_text?: string
}
export interface BrowserAccounts { accounts: BrowserAccount[]; full: boolean }

export const browserAccounts = {
  list: () => api.post<BrowserAccounts>('/api/accounts'),
  /** Continue as a held account; its session is stored as a sign-in's is. */
  switchTo: async (session: string) => rememberLogin(await api.post<LoginResponse>('/api/accounts/switch', { session })),
  remove: (session: string) => api.post<BrowserAccounts>('/api/accounts/remove', { session }),
  signOutAll: () => api.post<{ signed_out: true }>('/api/accounts/sign_out_all'),
}
