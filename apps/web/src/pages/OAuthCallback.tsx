import { useEffect } from 'react'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { openLanding, openReturnPath, returnOrLanding, safeLoginNext, takeLoginNext } from './Login'
import { api, rememberLogin, type SessionUser, type SignedIn } from '../lib/api'

// PLAT-006: the OAuth callback landing. The server redirects here with a
// one-time handoff code — never the session token itself (#150), which used to
// sit in this URL and therefore in browser history, referrers and proxy logs.
// We POST the code back, get the session, and land where the server says —
// the Admin, the report of a report viewer (#3783), or — when the person
// belongs on another address of the instance — that address's own
// /featherbase/oauth-callback, with a hand-off code of its own (#488).
// The same page redeems that one; it mints a new session for this address.

// The redemption is memoised per code, module-side, out of reach of a remount.
// A handoff code is good for exactly one POST, and React StrictMode runs the
// effect below twice in development: the second attempt would 401, and a 401
// clears the very session the first attempt just stored.
type Redeemed = { token: string; user: SessionUser; landing?: string; handoff?: string }
let redemption: { code: string; session: Promise<Redeemed> } | null = null
function redeemOnce(code: string) {
  if (redemption?.code !== code)
    redemption = { code, session: api.post<Redeemed>('/api/oauth/session', { code }) }
  return redemption.session
}

/** Where someone goes once they are signed in, after a sign-in that left the sign-in page. */
export function openAfterSignIn(user: SignedIn, push: (path: string) => void, next?: string): void {
  // A deep link the person was headed to before Google (see Login), or their landing when they can't open it:
  // the Account menu saves the page it was opened on, which may be another account's (#1722).
  const saved = takeLoginNext()
  // #1385: else the Admin page chosen on an app's address, carried through the hand-off (checked as any return path).
  const returnTo = saved ? returnOrLanding(saved, user) : safeLoginNext(next)
  // #488: this person belongs on another address; go and sign in there.
  if (user.handoff) window.location.assign(user.handoff)
  else if (returnTo) openReturnPath(returnTo, push)
  else openLanding(user, push)
}

export function OAuthCallbackPage({ code, next }: { code?: string; next?: string }) {
  const navigate = useNavigate()
  const router = useRouter()
  useEffect(() => {
    if (!code) {
      navigate({ to: '/featherbase/login' })
      return
    }
    // StrictMode runs this effect twice against the one memoised redemption.
    // Only the effect still mounted finishes the sign-in, so the saved deep
    // link is taken once and no stale handler then overrides it.
    let live = true
    redeemOnce(code)
      .then((redeemed) => {
        if (!live) return
        openAfterSignIn(rememberLogin(redeemed), (path) => router.history.push(path), next)
      })
      .catch(() => {
        if (live) navigate({ to: '/featherbase/login' })
      })
    return () => {
      live = false
    }
  }, [code, next, navigate, router])

  return (
    <div className="flex min-h-screen items-center justify-center text-sm text-ink-muted" data-testid="oauth-callback">
      Signing you in…
    </div>
  )
}
