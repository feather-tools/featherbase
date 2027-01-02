// Somebody a ticket names: a link to them, or plain words where the viewer may not open them. The platform says which.
import type { ReactNode } from 'react'
import { RecordLink, useNamedPerson } from '@featherbase/ui-kit'
import { display, isPerson, person } from './ticket-words.ts'

export function PersonLink({ id, given }: { id: string; /** Their name, where the page was told it beside the id. */ given?: string }) {
  const who = useNamedPerson(id)
  // Administrator is somebody too, but the kit takes that id for the system's own and asks nothing about it.
  const own = id === 'Administrator'
  return <RecordLink table="Person" rowId={id} name={given ?? (own ? person(id) : who?.name ?? person(id))} canOpen={own ? 'ask' : who?.can_open ?? false} />
}
/** A value as the page writes it, with a link for one that is a person. */
export const said = (value: unknown): ReactNode => (isPerson(value) ? <PersonLink id={value} /> : display(value))
