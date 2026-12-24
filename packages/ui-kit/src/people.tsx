// #1810: who a person is, for a page that has only their id: a person chosen in a field, one linked to something. The
// same line as everywhere (person-label.ts), read through the page's PlatformCalls. Everyone a page draws at once is
// asked for in one call, never one call each.
import { useEffect, useState } from 'react'
import { SYSTEM_ACTOR_LABELS, OPAQUE_ID, personLine, type NamedPerson } from 'shared'
import { PersonLabel } from './PersonLabel'
import { LinkChip } from './LinkChip'
import { usePlatform, type PlatformCalls } from './platform'

/** The most ids one call takes (people-directory.ts MAX_NAMES). */
const PER_CALL = 500
type Asked = { people: Map<string, Promise<NamedPerson | null>>; ids: string[]; answer: Promise<Record<string, NamedPerson>[]> }
const gathering = new WeakMap<PlatformCalls, Asked>()

/** Asks for one person, with everyone else asked for in the same moment. Null: no such person, or no answer. */
function ask(calls: PlatformCalls, id: string): Promise<NamedPerson | null> {
  let asked = gathering.get(calls)
  if (!asked) {
    const ids: string[] = []
    const answer = new Promise<void>((resolve) => setTimeout(resolve, 0)).then(() => {
      gathering.delete(calls)
      const parts = Array.from({ length: Math.ceil(ids.length / PER_CALL) }, (_, i) => ids.slice(i * PER_CALL, (i + 1) * PER_CALL))
      return Promise.all(parts.map((some) => calls.post<{ people: Record<string, NamedPerson> }>('/api/people/labels', { ids: some }).then((r) => r.people)))
    })
    asked = { people: new Map(), ids, answer }
    gathering.set(calls, asked)
  }
  const { people, ids, answer } = asked
  const known = people.get(id)
  if (known) return known
  ids.push(id)
  const one = answer.then((parts) => parts.find((part) => part[id])?.[id] ?? null, () => null)
  people.set(id, one)
  return one
}

/** Who a person is, as the viewer may be told: undefined while it is read, null when the id names nobody. */
export function useNamedPerson(id: string | null | undefined): NamedPerson | null | undefined {
  const calls = usePlatform()
  const [answered, setAnswered] = useState<{ id: string; person: NamedPerson | null } | null>(null)
  const opaque = Boolean(id && OPAQUE_ID.test(id))
  useEffect(() => {
    if (!id || !opaque) return
    let live = true
    void ask(calls, id).then((person) => { if (live) setAnswered({ id, person }) })
    return () => { live = false }
  }, [calls, id, opaque])
  if (!id) return null
  // The system's own actors are named by the platform; nothing is read for them.
  if (!opaque) return { id, name: SYSTEM_ACTOR_LABELS[id] ?? id, can_open: false }
  return answered?.id === id ? answered.person : undefined
}

/**
 * One person, from their id alone: their name as a link where the viewer may open them, then who they are. For an app's
 * page that shows a chosen or linked person and holds only the id; a page whose server answered `label` already draws
 * PersonLabel. `given`: the line the page has, as the picker gave it, shown until the platform answers.
 */
export function PersonById({ id, given, layout = 'inline', ...rest }: { id: string; given?: string } & Pick<Parameters<typeof PersonLabel>[0], 'layout' | 'withEmail' | 'inLink' | 'onNavigate' | 'className'>) {
  const person = useNamedPerson(id)
  if (person) return <PersonLabel rowId={id} name={person.name} label={person.label} canOpen={person.can_open} layout={layout} {...rest} />
  return <PersonLabel rowId={id} name={given ?? (person === undefined ? '…' : 'Unnamed person')} canOpen={false} layout={layout} {...rest} />
}

/** Whether a linked record is a person the platform names by their line (`LinkedPerson`); its own actors are not. */
export const namesAPerson = (table: string, rowId: string) => table === 'Person' && OPAQUE_ID.test(rowId)

/** A person a record points to, under its title or in its panel (#1810): the one line everyone reads, a link where the
 *  viewer may open them, cut with an ellipsis where it is narrow. The hover words say all of it. */
export function LinkedPerson({ rowId, onNavigate }: { rowId: string; onNavigate?: () => void }) {
  const person = useNamedPerson(rowId)
  if (person === undefined) return <span className="text-sm text-ink-subtle">…</span>
  if (!person) return <LinkChip label="" unreadable />
  // Their other codes stay on their own record, so the line is the same for every reader.
  const { more_codes: _, ...label } = person.label ?? {}
  return (
    <span data-testid="linked-person" title={personLine(person.name, label)} className="inline-flex min-w-0 max-w-full text-sm">
      <PersonLabel rowId={rowId} name={person.name} label={label} canOpen={person.can_open} layout="inline" onNavigate={onNavigate}
        className="[container-type:normal] [&>[data-record-link]]:truncate" />
    </span>
  )
}
