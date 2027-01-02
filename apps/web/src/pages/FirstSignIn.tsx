import { useState } from 'react'
import { Link, useRouter } from '@tanstack/react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Button, Field, Notice, Select, TextInput, panelClasses } from '@featherbase/ui-kit'
import { ApiError, firstSignIn, type SignedIn } from '../lib/api'
import { CheckMyDetails } from '../components/CheckMyDetails'
import { WhoYouAre } from '../components/WhoYouAre'
import { openAfterSignIn } from './OAuthCallback'

// #1213: someone new signed in with Google. Before a second person is made of a member of staff, they are asked whether they
// have the staff service's ID. With it, their Google account opens the person they already are, and they are shown what is
// known of them; without, they say who they are and go on as new.

export function FirstSignInPage() {
  const router = useRouter()
  const waiting = useQuery({ queryKey: ['first-sign-in'], queryFn: firstSignIn.read, retry: false, gcTime: 0 })
  const [chosen, setChosen] = useState<string>()
  const [blank, setBlank] = useState(false)
  const services = waiting.data?.services ?? []
  const service = services.find((each) => each.key === chosen) ?? services[0]
  const [notStaff, setNotStaff] = useState(false)
  const [connected, setConnected] = useState<SignedIn>()
  const goOn = (user: SignedIn) => openAfterSignIn(user, (path) => router.history.push(path))
  const answer = useMutation({ mutationFn: (staff: { id: string; password: string }) => firstSignIn.staff(staff.id, staff.password, service!.key), onSuccess: setConnected })
  const busy = answer.isPending || answer.isSuccess
  const error = answer.error && (answer.error instanceof ApiError && answer.error.type !== 'ValidationError' ? answer.error.message : 'That did not go through. Please try again.')

  return (
    <div data-nothing-lost="" className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <main className={panelClasses('w-full max-w-sm p-6')} data-testid="first-sign-in">
        {connected ? <CheckMyDetails service={service?.label ?? 'HR'} onDone={() => goOn(connected)} />
          : notStaff && service ? <WhoYouAre email={waiting.data!.email} onDone={goOn} onBack={() => setNotStaff(false)} />
          : waiting.isPending ? <p className="text-sm text-ink-muted">Loading…</p> : !service ? (
          <div className="space-y-4">
            <Notice tone="caution">This sign-in took too long. Please sign in again.</Notice>
            <Link to="/featherbase/login" className="text-sm text-action hover:underline">Back to Sign In</Link>
          </div>
        ) : (
          <>
            <h1 className="text-base font-semibold text-ink">Do you have a {service.label} ID?</h1>
            <p className="mt-1 mb-4 text-sm text-ink-muted">
              This is the first time {waiting.data!.email ? <b className="font-medium text-ink wrap-anywhere">{waiting.data!.email}</b> : 'this account'} signs in here. If you are on the staff, sign in with {service.label} once. After that, either way opens the same account.
            </p>
            <form className="space-y-4" onSubmit={(e) => {
              e.preventDefault()
              const form = new FormData(e.currentTarget), id = String(form.get('staff_id')).trim(), password = String(form.get('staff_password'))
              setBlank(!id || !password)
              if (id && password) answer.mutate({ id, password })
            }}>
              {(blank || error) && <Notice tone="negative">{blank ? `Enter your ${service.label} ID and password.` : error}</Notice>}
              {services.length > 1 && <Field label="Staff list"><Select value={service.key} onChange={(e) => setChosen(e.target.value)}>{services.map((each) => <option key={each.key} value={each.key}>{each.label}</option>)}</Select></Field>}
              <Field label={`${service.label} ID`}><TextInput name="staff_id" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus /></Field>
              <Field label="Password"><TextInput type="password" name="staff_password" autoComplete="current-password" /></Field>
              <Button type="submit" variant="primary" block loading={busy} disabled={busy}>Sign In and Connect</Button>
            </form>
            <div className="my-4 flex items-center gap-3 text-[13px] text-ink-muted" aria-hidden><span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" /></div>
            <Button variant="secondary" block disabled={busy} onClick={() => { setBlank(false); answer.reset(); setNotStaff(true) }}>I Don’t Have a {service.label} ID</Button>
          </>
        )}
      </main>
    </div>
  )
}
