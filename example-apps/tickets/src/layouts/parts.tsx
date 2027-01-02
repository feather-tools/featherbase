// The small pieces every screen is drawn with. The screens decide where they go.
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { IconButton as Sign, Named, RecordLink, StatusPill, chipClasses, chipHue, cx, Button, TextInput } from '@featherbase/ui-kit'
import { TICKET, type Session, type Ticket } from '../api'
import { PersonLink } from '../person-link'
import { nameOf, type Work } from '../work'
import { Icon, StatusIcon } from './concepts'
import { SIGN_TONE, initials, isFinished, type Route, type Status } from './logic'

/** A new ticket being written: what its first words were, and what the list it was started in says of it. */
export interface Raising { title: string; kind: string; urgent: boolean }
/** What App gives every screen. */
export interface Screen {
  me: string
  session: Session
  /** Every ticket, sub-tickets too; the screens pick theirs. */
  tickets: Ticket[]
  /** Goes up each time they were read again. */
  turn: number
  reload: () => Promise<void>
  /** Where the page is. A link to a ticket alone has found its list by now. */
  at: Route
  phone: boolean
  /** Goes to another place. */
  go: (to: Partial<Route>, replace?: boolean) => void
  /** Changes only part of where the page is. */
  move: (to: Partial<Route>, replace?: boolean) => void
  raising: Raising | null
  setRaising: (raising: Raising | null) => void
  work: Work
}

export { Sign }
/** The kit's button, at the size of a list's own lines. */
export const Small = ({ className, ...rest }: ComponentProps<typeof Button>) => <Button className={cx('min-h-8 px-3 !text-sm whitespace-nowrap', className)} {...rest} />
/** The one button for everything that is not needed at a glance. */
export const More = ({ label, onOpen }: { label: string; onOpen: (at: Element) => void }) =>
  <Sign label={label} testid="more" menu onClick={onOpen}><span aria-hidden className="-mt-2 text-lg leading-none">…</span></Sign>

/** `few`: only the flag, where words would leave no room for the title. */
export const UrgentMark = ({ few }: { few?: boolean }) => <Named icon={<Icon of="urgent" size={14} />} className="shrink-0 !gap-1 text-xs font-semibold text-negative"><span data-testid="urgent" title="Urgent">{few ? <span className="sr-only">Urgent</span> : 'Urgent'}</span></Named>
export const StatusOf = ({ status }: { status: Status }) =>
  <StatusPill tone={SIGN_TONE[status.sign]} className="max-w-full !px-2 font-medium"><StatusIcon kind={status.sign} size={12} className="!text-current" /><span className="truncate">{status.name}</span></StatusPill>
export function Avatar({ id }: { id: string }) {
  const name = nameOf(id)
  return <span title={name} aria-label={name} role="img" data-testid="avatar" className={cx(chipClasses({ hue: chipHue(name) }), 'size-6 shrink-0 justify-center !gap-0 !p-0 !text-[10px] !leading-none !font-semibold')}>{initials(name)}</span>
}
/** `link`: where it stands by itself, not in a row or a button that does something else. */
export const Who = ({ id, link }: { id: string; link?: boolean }) =>
  <span data-elsewhere={link ? '' : undefined} className="inline-flex min-w-0 items-center gap-2"><Avatar id={id} /><span className="truncate">{link ? <PersonLink id={id} /> : nameOf(id)}</span></span>

/** Who raised a ticket, and for whom where they raised it for somebody else. */
export const Raiser = ({ ticket: { owner, created_by: by } }: { ticket: Ticket }) => <span>{by && by !== owner && <><PersonLink id={by} /> for </>}<PersonLink id={owner} /></span>

const INK = '[&_a]:text-ink [&_a:hover]:text-action'
/** A ticket's title: a link to it, in the ink of the page until it is pointed at. What a click does is up to the row it is in. */
export function TitleLink({ ticket, whole }: { ticket: Ticket; whole?: boolean }) {
  return (
    <span className={cx('min-w-0', whole ? 'flex-1 wrap-anywhere' : 'truncate !overflow-clip', INK, isFinished(ticket) && 'line-through [&_a]:!text-ink-subtle')} title={ticket.title}>
      <RecordLink table={TICKET} rowId={ticket.row_id} name={ticket.title} onNavigate={() => undefined} />
    </span>
  )
}
/** What can be done to the picked tickets. */
export function Picked({ s, tickets }: { s: Screen; tickets: Ticket[] }) {
  const { work } = s, one = (label: string, testid: string, does: (at: Element) => void, icon?: ReactNode, bad?: boolean) =>
    <Small variant={bad ? 'danger' : 'secondary'} className="!min-h-7 !gap-1.5 !px-2 !text-[13px]" onClick={(e) => does(e.currentTarget)} data-testid={testid}>{icon}{label}</Small>
  // A box opened for these tickets closes when others are picked, or none.
  const ids = tickets.map((t) => t.row_id).sort().join()
  useEffect(() => work.moved, [ids])
  return <>
    {one('Resolve', 'resolve', (at) => work.askMany(tickets, at, 'resolve'))}
    {s.session.capabilities.support && one('Assign To', 'assign', (at) => void work.give(tickets, at), <Icon of="person" />)}
    {one('Urgency', 'urgency', (at) => work.urgency(tickets, at), <Icon of="urgent" />)}
    {one('Cancel', 'cancel', (at) => work.askMany(tickets, at, 'cancel'), undefined, true)}</>
}
/** The words of a new ticket. Enter opens the rest of what it asks beside the list. */
export function RaiseBox({ s, kind, urgent }: { s: Screen; kind?: string; urgent?: boolean }) {
  const [words, setWords] = useState(''), box = useRef<HTMLInputElement>(null)
  return <TextInput ref={box} value={words} onChange={(e) => setWords(e.target.value)} maxLength={160} autoComplete="off" placeholder="Raise a ticket. Say what you need" aria-label="Raise a ticket" data-testid="raise-box" className="min-h-8 min-w-0 flex-1"
    onKeyDown={(e) => { if (e.key !== 'Enter') return; e.preventDefault(); s.setRaising({ title: words.trim(), kind: kind ?? 'generic', urgent: Boolean(urgent) }); setWords('') }} />
}
