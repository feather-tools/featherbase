// The one list of what this person may do to a ticket's status now, whatever its type: the Status menu, the button for
// the next step and the Board all read it. The server decides which (its `detail` answer), and checks each again.
import type { Detail, Session } from './api'
import { configuredTypes, stateLabel, type ConfiguredField, type TicketAction } from './ticket-words.ts'
import { isFinished, signOf, type Sign } from './layouts/logic.ts'

export interface Move {
  /** What it does, as the person reads it. */
  label: string
  /** The state it leads to, where that is known. */
  to?: string
  sign: Sign
  /** What it asks first; nothing: it is done at once. */
  fields: ConfiguredField[]
  /** Said above what it asks. */
  note?: string
  bad?: boolean
  /** Possible, but not what comes next: only in the menu. */
  aside?: boolean
  act: string
  payload: (values: Record<string, string>) => Record<string, unknown>
}
const field = (name: string, label: string, required = true, more: Partial<ConfiguredField> = {}): ConfiguredField => ({ name, label, type: 'text', required, ...more })
/** What was left empty is not sent. */
export const given = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value.trim() !== ''))

/** What a step that finishes it says first, where a ticket's rules still have rows. */
export function rulesLeft(details: Detail[]): string | undefined {
  const left = details.flatMap((d) => (d.rules ?? []) as { rows_left: number | null }[]).reduce((sum, r) => sum + (r.rows_left ?? 0), 0)
  return left ? `${details.length > 1 ? 'Their' : 'Its'} rules still have ${left} ${left === 1 ? 'row' : 'rows'} to fix.` : undefined
}

export function movesOf(detail: Detail, session: Session): Move[] {
  const { ticket, moves } = detail, { support, verify, fulfill } = session.capabilities, type = configuredTypes[ticket.kind], finished = isFinished(ticket)
  const sign = (state: string) => signOf({ kind: ticket.kind, ticket_state: state }), all: Move[] = []
  const warn = rulesLeft([detail])
  const ends = (to: string) => ['Done', 'Closed'].includes(signOf({ kind: ticket.kind, ticket_state: to }))
  const add = (label: string, to: string, act: string, fields: ConfiguredField[] = [], more: Partial<Move> = {}) => all.push({ label, to, sign: sign(to), fields, act, payload: given, ...(warn && ends(to) ? { note: warn } : {}), ...more })

  // A type with its own actions moves only through them.
  if (type?.transitions) {
    for (const a of (detail.actions as TicketAction[] | undefined) ?? [])
      add(a.action, a.next_state, 'transition', a.fields.map((f) => ({ ...f, required: true })), { payload: (values) => ({ action: a.action, ...(a.fields.length ? { values } : {}) }) })
    return all
  }
  if (ticket.kind === 'access') {
    if (!support) return all
    const details = (detail.details ?? {}) as Record<string, unknown>, state = ticket.ticket_state
    const verified = detail.verification?.active === true
    const checked = () => add(verified ? 'Verify Again' : 'Record Verification', 'Awaiting approval', 'verify', [
      field('email', 'Verified email', true, { type: 'email', value: String(details.email ?? '') }),
      field('active', 'Employment', true, { type: 'choice', options: [{ value: 'true', label: 'Active employee' }, { value: 'false', label: 'Not an active employee' }], value: 'true' }),
      field('region', 'Verified region'), field('evidence', 'Where you checked it'),
    ], { note: 'A check done by hand: no employee lookup is connected.', payload: (values) => ({ ...values, active: values.active === 'true' }), aside: verified })
    if (verify && state !== 'Resolved' && !verified) checked()
    if (detail.capabilities?.decide && detail.verification?.active === true && state !== 'Resolved') {
      if (state !== 'Approved') add('Approve', 'Approved', 'decide', [field('reason', 'Reason (optional)', false)], { payload: (values) => ({ ...given(values), decision: 'approved' }) })
      if (state !== 'Rejected') add('Reject', 'Rejected', 'decide', [field('reason', 'Why it is rejected')], { bad: true, payload: (values) => ({ ...given(values), decision: 'rejected' }) })
    }
    if (fulfill && state === 'Approved') add('Record Access Given', 'Resolved', 'fulfill', [field('reference', 'Where it was done')], { note: 'This records work already done. It does not give the access.' })
    if (verify && state !== 'Resolved' && verified) checked()
    if (state === 'Resolved') add('Reopen', 'Needs verification', 'reopen', [field('reason', 'Why it is opened again')])
    return all
  }
  if (moves?.start) add(ticket.ticket_state === 'On hold' ? 'Resume' : 'Start', type ? type.states[1]! : 'In progress', 'start')
  if (moves?.hold) add('Put On Hold', 'On hold', 'hold', [field('reason', 'What it waits for')], { aside: true })
  if (moves?.resolve) for (const state of type ? type.done : ['Resolved'])
    add(type ? stateLabel(state) : 'Resolve', state, 'resolve', [field('reason', 'What was done'), field('reference', support ? 'Where to see it is done' : 'Where to see it is done (optional)', support)],
      { payload: (values) => ({ ...given(values), ...(type ? { state } : {}) }) })
  if (moves?.reopen) add('Reopen', type ? type.reopen ?? type.states[0]! : 'In progress', 'reopen', [field('reason', 'Why it is opened again')])
  if (moves?.cancel) add('Cancel Ticket', 'Cancelled', 'cancel', [field('reason', 'Why it is cancelled')], { bad: true, note: 'For a ticket raised by accident or no longer needed. It can be reopened.' })
  // Support may put a type's ticket in any of its states.
  if (type && support && !finished) for (const state of type.states)
    if (state !== ticket.ticket_state && !type.done.includes(state) && !all.some((m) => m.to === state)) add(stateLabel(state), state, 'edit', [], { payload: () => ({ state }), aside: true })
  return all
}
/** Why the Status menu has nothing in it for this person. */
export function whyNoMoves(detail: Detail, session: Session): string {
  const { ticket } = detail
  if (ticket.kind === 'access') return ticket.ticket_state === 'Policy review' ? 'This request needs a policy review first'
    : session.capabilities.support ? 'Only the people named to verify, approve or give access may move this request' : 'Support moves an access request: they verify, approve and give the access'
  if (configuredTypes[ticket.kind]?.transitions) return `No step is open to you while this ticket is ${stateLabel(ticket.ticket_state)}`
  return 'Only the person who raised it, the person it is assigned to and support may change its status'
}
