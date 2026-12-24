// #1828: adding a person offers the first sign-in their address allows, already on. Until this, the administrator had
// to know of a switch named "Expects Microsoft sign-in", and the person was refused a week later.
import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { cardClasses } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { useIsSystemManager } from '../lib/session'

interface FirstSignInMethod {
  kind: string
  label: string
  /** The Person column that holds the mark. */
  column: string
  domains: string[]
}

/** The first sign-ins an address may be set up for, by the domains each switched-on method allows. Only for an
 *  administrator who manages the system: nobody else may set one up. */
export function useFirstSignInOffer(adding: boolean): (email: unknown) => FirstSignInMethod[] {
  const isManager = useIsSystemManager()
  const { data } = useQuery({
    queryKey: ['first-sign-in-methods'],
    enabled: adding && isManager,
    queryFn: () => api.get<{ methods: FirstSignInMethod[] }>('/api/first_sign_in_methods'),
  })
  return (email) => {
    const domain = /^[^\s@]+@([^\s@]+)$/.exec(String(email ?? '').trim().toLowerCase())?.[1]
    return domain ? (data?.methods ?? []).filter((m) => m.domains.includes('*') || m.domains.includes(domain)) : []
  }
}

export function FirstSignInOffer({ email, enabled, methods, declined, onChange }: {
  email: string
  /** Whether the person is being added as enabled: until they are, no sign-in opens the account. */
  enabled: boolean
  methods: FirstSignInMethod[]
  /** The columns the administrator turned off. */
  declined: ReadonlySet<string>
  onChange: (column: string, on: boolean) => void
}) {
  const id = useId()
  if (!methods.length) return null
  return (
    <section aria-labelledby={id} data-testid="first-sign-in-offer" className={cardClasses('mb-4 flex flex-col gap-3 p-5')}>
      <h2 id={id} className="text-base font-semibold text-ink">First Sign-In</h2>
      {methods.map((m) => (
        <div key={m.kind} className="flex items-start gap-2.5 text-sm">
          <input type="checkbox" id={`${id}-${m.kind}`} aria-describedby={`${id}-${m.kind}-says`} className="mt-0.5 size-4 shrink-0 accent-action"
            checked={!declined.has(m.column)} onChange={(e) => onChange(m.column, e.target.checked)} />
          <div className="min-w-0">
            <label htmlFor={`${id}-${m.kind}`} className="font-medium text-ink">Let them sign in with {m.label}</label>
            <p id={`${id}-${m.kind}-says`} className="text-ink-muted">
              Their first {m.label} sign-in as {email} opens this account{enabled ? '' : ' once it is enabled'}. After that, no other {m.label} account can.
            </p>
          </div>
        </div>
      ))}
    </section>
  )
}
