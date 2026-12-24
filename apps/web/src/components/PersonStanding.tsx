import { useQuery } from '@tanstack/react-query'
import { personMetaText } from 'shared'
import { RecordLink, StatusPill, type StatusTone } from '@featherbase/ui-kit'
import { api } from '../lib/api'

/** #1267 step 3: who a person is to the organisation, as the people app says it. */
export interface Standing {
  status: 'current' | 'left' | 'none' | 'unknown'
  code: string | null
  jobs: { job: string; site?: { table: string; id: string; name: string } }[]
  external_label: string | null
  external_position?: string | null
  external_company?: string | null
}

export const standingQuery = (person: string) => ({
  queryKey: ['person-standing', person],
  queryFn: () => api.get<Standing>(`/api/people/${encodeURIComponent(person)}/standing`),
  staleTime: 60_000,
  retry: false,
})

export function usePersonStanding(person: string) {
  return useQuery(standingQuery(person))
}

const BADGE: Record<Exclude<Standing['status'], 'unknown'>, { words: string; why: string; tone: StatusTone }> = {
  current: { words: 'Employee', why: 'Has a current employee record', tone: 'neutral' },
  left: { words: 'Former Employee', why: 'Has only past employee records', tone: 'missing' },
  none: { words: 'External', why: 'Has no employee record', tone: 'caution' },
}

/** Under a Person's name: the badge, their code, each job with its store (from outside: their position and company), and the email. An
 *  unknown standing (the app could not say) shows no badge rather than a guess. */
export function PersonStanding({ person, email }: { person: string; email?: string | null }) {
  const standing = usePersonStanding(person)
  const s = standing.data
  const outside = personMetaText({ role: s?.external_position ?? undefined, place: s?.external_company ?? undefined })
  const badge = s && s.status !== 'unknown' ? BADGE[s.status] : null
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted" data-testid="person-standing">
      {badge && (
        <span title={badge.why} data-testid="person-standing-badge">
          <StatusPill tone={badge.tone}>{badge.words}{s!.status === 'none' && s!.external_label ? ` · ${s!.external_label}` : ''}</StatusPill>
        </span>
      )}
      {s?.code && <span data-testid="person-standing-code">{s.code}</span>}
      {outside && <span data-testid="person-standing-outside">{outside}</span>}
      {s?.jobs.map((j, i) => (
        <span key={`${j.job}-${j.site?.id ?? i}`} data-testid="person-standing-job">
          {j.job}{j.site && <>{' at '}<RecordLink table={j.site.table} rowId={j.site.id} name={j.site.name} /></>}
        </span>
      ))}
      {email && <span data-testid="person-standing-email">{email}</span>}
    </div>
  )
}
