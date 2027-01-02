import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  action,
  type Ticket,
  type Session,
  type Detail,
  type RecordData,
} from './api'
import { configuredTypes, display, fields, isPersonId, kindLabel, person, short, stateLabel, time, type TicketAction } from './ticket-words'
import { Label, Structured, TypeSelect } from './ticket-fields'
import { REPORT_FEEDBACK } from './report-feedback'
import { ReportFeedbackFacts } from './report-feedback-facts'
import { RaisedBy, raiserPayload, type Raiser } from './raiser'
import { StatePill, status } from './ticket-state'
import { RulesCard, type Rule } from './rules'
import { CoveredRowsCard, coveredFact, type Covered } from './covered-rows'
import { SubTicketsCard, TicketLink, subTicketsFact, ticketHref } from './sub-tickets'
import { Comments, Notice, OpenInFeatherbase, RecordLink, RecordPagesProvider, RecordStar, fmtDate, type ShareWords, ShareButton, SharedWithYou, Dropdown } from '@featherbase/ui-kit'
import { useOpenablePeople } from './record-link'

// State that belongs to one version of the ticket (an open form, a picked name) is put back when the ticket changes.
// It is done while rendering, not in an effect: an effect also runs on mount, a moment after the ticket is drawn, and
// would undo a choice made in that moment (Edit request chosen as the ticket appears stayed shut).
function useResetWhenChanged(on: readonly unknown[], reset: () => void) {
  const key = JSON.stringify(on)
  const [seen, setSeen] = useState(key)
  if (seen !== key) {
    setSeen(key)
    reset()
  }
}

/** Someone the ticket's history names: a link for a viewer who may open them (#1745), plain words for one who may not or
 *  for an actor who is not a person. */
function Named({ id, openPeople }: { id: unknown; openPeople: Set<string> }) {
  if (typeof id !== 'string' || !isPersonId(id)) return <>{person(id)}</>
  return <RecordLink table="Person" rowId={id} name={person(id)} canOpen={openPeople.has(id)} />
}
/** `openPeople`, in a ticket's history: a value that is a person is drawn as one. */
function Facts({ values, title, openPeople }: { values: RecordData; title?: string; openPeople?: Set<string> }) {
  const shown = Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== '')
  // #1230: a titled set with nothing in it shows nothing, not a heading over whatever comes next.
  if (title && !shown.length) return null
  return (
    <>
      {title && <h3>{title}</h3>}
      <dl className="facts">
        {shown.map(([key, value]) => (
          <div key={key}>
            <dt>{stateLabel(key)}</dt>
            <dd>{openPeople && typeof value === 'string' && isPersonId(value) ? <Named id={value} openPeople={openPeople} /> : display(value)}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}
function EventBody({ value, openPeople }: { value: unknown; openPeople: Set<string> }) {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return <Facts values={parsed as RecordData} openPeople={openPeople} />
      }
    } catch {
      /* Plain public progress is text, not a structured event. */
    }
  }
  return <p>{display(value)}</p>
}
/** #1961: who a ticket was raised for, or whom its raiser changed to, in a sentence; null for any other event. */
function RaiserWords({ event, openPeople }: { event: RecordData; openPeople: Set<string> }) {
  const said = (() => { try { return JSON.parse(String(event.text)) as RecordData } catch { return {} } })()
  const now = said.raiser ?? said.new_raiser
  const who = (id: unknown) => <Named id={id} openPeople={openPeople} />
  return (
    <>
      <h4>{said.raiser ? <>Raised for {who(now)} by {who(event.by)}</> : <>Raiser changed from {who(said.old_raiser)} to {who(now)}</>}</h4>
      {said.added === true && <p>{who(now)} was added to Featherbase.</p>}
      {said.reason != null && <Facts values={{ reason: said.reason }} />}
    </>
  )
}
const NAMES_A_RAISER = ['raise_on_behalf', 'change_raiser']
function History({
  events,
  privacy,
  openPeople,
}: {
  events: RecordData[]
  privacy: string
  openPeople: Set<string>
}) {
  return events.length ? (
    <div className="timeline">
      {events.map((event, i) => (
        <div className="event" key={String(event.row_id ?? i)}>
          <span className="privacy">{privacy}</span>
          {NAMES_A_RAISER.includes(String(event.operation)) ? <RaiserWords event={event} openPeople={openPeople} /> : (
            <>
              <h4>
                {stateLabel(
                  String(event.kind ?? event.operation ?? event.action ?? 'Update'),
                )}
              </h4>
              {event.text != null && <EventBody value={event.text} openPeople={openPeople} />}
            </>
          )}
          <small>
            <Named id={event.actor ?? event.by ?? event.owner} openPeople={openPeople} /> ·{' '}
            {time(event.at ?? event.created_at ?? event.creation)}
          </small>
          <Facts
            openPeople={openPeople}
            values={Object.fromEntries(
              Object.entries(event).filter(
                ([key]) =>
                  ![
                    'row_id',
                    'ticket',
                    'kind',
                    'operation',
                    'action',
                    'text',
                    'actor',
                    'by',
                    'owner',
                    'at',
                    'created_at',
                    'creation',
                  ].includes(key),
              ),
            )}
          />
        </div>
      ))}
    </div>
  ) : (
    // #1252: the heading above already says whose history it is; "No everyone who can see this ticket activity" did not read.
    <p className="muted">No activity yet.</p>
  )
}
type Mutate = (name: string, payload: RecordData) => Promise<boolean>
function ActionForm({
  title,
  name,
  mutate,
  children,
  disabled,
  reason,
  button,
  close,
  danger,
}: {
  title: string
  name: string
  mutate: Mutate
  children: ReactNode
  disabled?: boolean
  reason?: string
  button?: string
  close?: () => void
  /** #1492: an act that closes the ticket without doing its work, drawn red. */
  danger?: boolean
}) {
  return (
    <section className="card" id={`action-${name}`}>
      <h3>{title}</h3>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          const form = e.currentTarget
          const values = Object.fromEntries(new FormData(form))
          if (await mutate(name, values)) { form.reset(); close?.() }
        }}
      >
        <fieldset disabled={disabled}>
          {children}
          {close ? (
            <div className="actions">
              <button type="button" onClick={close}>Close</button>
              <button className={danger ? 'danger' : 'primary'} type="submit">{danger && <span aria-hidden="true">✕ </span>}{button ?? title}</button>
            </div>
          ) : (
            <button className="secondary" type="submit">
              {button ?? title}
            </button>
          )}
        </fieldset>
        {reason && <p className="fine">{reason}</p>}
      </form>
    </section>
  )
}
function Field({
  name,
  title,
  type = 'text',
  required = true,
  value,
}: {
  name: string
  title: string
  type?: string
  required?: boolean
  value?: string
}) {
  return (
    <Label title={title}>
      <input name={name} type={type} required={required} defaultValue={value} />
    </Label>
  )
}
// Tickets' App Setting rows in Admin, where its connections and people are set up.
export const SETTINGS_HREF = `/featherbase/admin/table/app-setting?filters=${encodeURIComponent(
  JSON.stringify([['app', '=', 'tickets']]),
)}`

/** A ticket a comment became opens here, not in the Admin. */
const ticketPage = (table: string, row: string) => (table === 'tickets.ticket' ? ticketHref(row) : undefined)

/** A ticket's history says its type and state as the rest of the page does. */
const COMMENT_WORDS = {
  label: (column: string) => (column === 'ticket_state' ? 'Status' : undefined),
  value: (column: string, value: unknown) => (column === 'kind' ? kindLabel(String(value)) : column === 'ticket_state' ? stateLabel(String(value)) : undefined),
}

// What this person can do on this ticket now: the same conditions that enable
// each action's form in the tabs below.
type HeaderAction = { key: string; label: string; tab: string; target: string; transition?: TicketAction }
function availableActions(now: {
  support: boolean
  capabilities: Session['capabilities']
  access: boolean
  resolved: boolean
  state: string
  canDecide: boolean
  editable: boolean
  rewordable: boolean
  // #918: the moves this ticket's type allows the viewer now (null when the
  // type declares none); the server decides which, for requesters too.
  transitions: TicketAction[] | null
  // #1492: the moves the server lets this viewer make on a plain ticket, and whether they may hand it over.
  moves: Moves | undefined
  handOver: boolean
  // #1961: whether the server lets this viewer change who raised it.
  raiser: boolean
}): HeaderAction[] {
  const actions: HeaderAction[] = (now.transitions ?? []).map((transition) => ({
    key: `transition:${transition.action}`,
    label: transition.action,
    tab: 'Workflow',
    target: 'action-transition',
    transition,
  }))
  const wording: HeaderAction[] = now.rewordable
    ? [{ key: 'wording', label: 'Correct the wording', tab: 'Request', target: 'action-wording' }]
    : []
  const workflow = (key: string, label: string): HeaderAction => ({
    key,
    label,
    tab: 'Workflow',
    target: `action-${key}`,
  })
  // #1492: the status moves, in order; the header draws them as one control (StatusMenu).
  if (now.moves?.start) actions.push(workflow('start', 'Start'))
  if (now.moves?.resolve) actions.push(workflow('resolve', 'Resolve ticket'))
  if (now.moves?.reopen) actions.push(workflow('reopen', 'Reopen ticket'))
  if (now.handOver) actions.push(workflow('hand_over', 'Hand over'))
  const raiser = now.raiser ? [workflow('change_raiser', 'Change Raiser')] : []
  const last: HeaderAction[] = now.moves?.cancel ? [workflow('cancel', 'Cancel ticket')] : []
  if (!now.support) return [...actions, ...raiser, ...wording, ...last]
  if (now.access) {
    if (now.capabilities.verify && !now.resolved)
      actions.push(workflow('verify', 'Record verification'))
    if (now.canDecide && !now.resolved)
      actions.push(workflow('decide', 'Decide'))
    if (now.capabilities.fulfill && now.state === 'approved')
      actions.push(workflow('fulfill', 'Record fulfillment'))
  }
  if (now.editable)
    actions.push({ key: 'edit', label: 'Edit request', tab: 'Request', target: 'action-edit' })
  actions.push(
    ...raiser,
    ...wording,
    { key: 'evidence', label: 'Record evidence', tab: 'Evidence', target: 'action-evidence' },
    { key: 'link', label: 'Link work', tab: 'Evidence', target: 'action-link' },
    { key: 'note', label: 'Add note', tab: 'Activity', target: 'action-note' },
    ...last,
  )
  return actions
}
// The header's actions row. Each button opens the form that does the work.
function TicketActions({
  actions: all,
  choose,
  ticket,
}: {
  actions: HeaderAction[]
  choose: (action: HeaderAction) => void
  ticket: Ticket
}) {
  // #1492: Cancel stands apart at the row's right end, red, never under More; the status moves
  // (Start, Resolve, Reopen) are one control at its start, the next one leading, the rest under its ▾.
  const cancel = all.find((item) => item.key === 'cancel')
  const moving = all.filter((item) => STATUS_MOVES.includes(item.key))
  const actions = all.filter((item) => item !== cancel && !moving.includes(item))
  const end = useRef<HTMLButtonElement>(null)
  const start = useRef<HTMLDivElement>(null)
  // #1233 (UX spec 4): the next state first, as the primary button, then Add note, then the rest.
  const lead = moving.length ? undefined : actions.find((item) => !SIDE_ACTIONS.includes(item.key))
  const note = actions.find((item) => item.key === 'note')
  const ordered = [lead, note, ...actions.filter((item) => item !== lead && item !== note)].filter((item) => !!item)
  // #1252: as many show as buttons as fit the row; only the rest go under More, recounted on resize.
  const row = useRef<HTMLDivElement>(null)
  const ruler = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(ordered.length)
  const keys = ordered.map((item) => item.label).join('|')
  useLayoutEffect(() => {
    const recount = () => {
      if (!row.current || !ruler.current) return
      const widths = [...ruler.current.children].map((button) => button.getBoundingClientRect().width)
      const reserved = [end.current, start.current].reduce((sum, box) => sum + (box ? box.getBoundingClientRect().width + ACTION_GAP : 0), 0)
      setFits(fitCount(widths.slice(0, -1), widths.at(-1) ?? 0, Math.max(0, row.current.clientWidth - reserved), ACTION_GAP))
    }
    recount()
    if (typeof ResizeObserver !== 'function' || !row.current) return
    const observer = new ResizeObserver(recount)
    observer.observe(row.current)
    return () => observer.disconnect()
  }, [keys, !!cancel, moving.map((item) => item.key).join()])
  if (!ordered.length && !cancel && !moving.length) return null
  const shown = ordered.slice(0, fits)
  const menu = ordered.slice(fits)
  const style = (item: HeaderAction) => (item === lead ? 'primary' : 'secondary')
  return (
    <div className="header-actions" role="group" aria-label="Actions on this ticket" ref={row}>
      {moving.length > 0 && <StatusMenu moves={moving} choose={choose} box={start} ticket={ticket} />}
      {shown.map((item) => (
        <button key={item.key} type="button" className={style(item)} onClick={() => choose(item)}>{item.label}</button>
      ))}
      {menu.length > 0 && <MoreActions actions={menu} choose={choose} />}
      {cancel && (
        <button type="button" className="secondary danger end-action" ref={end} onClick={() => choose(cancel)}>
          <span aria-hidden="true">✕ </span>{cancel.label}
        </button>
      )}
      {/* Every button at its own width, unseen, so the row knows how many fit. */}
      <div className="header-actions-ruler" ref={ruler} aria-hidden="true" inert>
        {ordered.map((item) => <button key={item.key} type="button" tabIndex={-1} className={style(item)}>{item.label}</button>)}
        <button type="button" tabIndex={-1} className="secondary">More ▾</button>
      </div>
    </div>
  )
}
const ACTION_GAP = 6
const STATUS_MOVES = ['start', 'resolve', 'reopen']
// #1492: the next status move leads in its own colour; the others open under its ▾, each marked with its colour.
function StatusMenu({ moves, choose, box, ticket }: { moves: HeaderAction[]; choose: (action: HeaderAction) => void; box: React.RefObject<HTMLDivElement | null>; ticket: Ticket }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])
  // Where each move takes the ticket, as the server moves it (a configured type's own states, else the built-in ones).
  const type = configuredTypes[ticket.kind]
  const where: Record<string, string> = {
    start: `Moves to ${type?.states[1] ?? 'In progress'}`,
    resolve: `Moves to ${type?.done[0] ?? 'Resolved'} · asks a reason`,
    reopen: `Back to ${type ? 'an open state' : 'In progress'} · asks a reason`,
  }
  return (
    <div className="status-menu" ref={box}>
      <button type="button" className={`status-trigger status-${status(ticket)}`} aria-label={`Change status from ${ticket.ticket_state}`}
        aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="status-label">Status:</span><span className="status-value">{stateLabel(ticket.ticket_state)}</span>
        <svg className="status-arrow" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="more-menu status-options" role="menu" aria-label="Change status">
          {moves.map((item) => (
            <button key={item.key} type="button" role="menuitem" onClick={() => { setOpen(false); choose(item) }}>
              <span className={`move-bar move-${item.key}`} aria-hidden="true" />
              <span className="move-text"><span className="move-name">{item.label}</span><small>{where[item.key]}</small></span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
/** How many buttons of these widths fit in `available`: all of them, or as many as leave room for More (at least one).
 *  A row not laid out yet (width 0) shows them all. */
export function fitCount(widths: number[], more: number, available: number, gap: number): number {
  const total = widths.reduce((sum, width, i) => sum + width + (i ? gap : 0), 0)
  if (!available || total <= available) return widths.length
  let used = more
  let count = 0
  for (const width of widths) {
    if (used + gap + width > available) break
    used += gap + width
    count++
  }
  return Math.max(1, count)
}
// What any ticket offers beside its next state: working on it rather than moving it.
const SIDE_ACTIONS = ['edit', 'wording', 'evidence', 'link', 'note', 'hand_over', 'change_raiser', 'cancel']
// #1492: the moves whose form opens in the Workflow tab only when chosen.
const MOVE_FORMS = ['resolve', 'reopen', 'cancel', 'hand_over', 'change_raiser']
type Moves = { start: boolean; resolve: boolean; reopen: boolean; cancel?: boolean }
type Person = { row_id: string; full_name: string }
// #1492: the assignee hands the ticket to someone Tickets assigns work to; the server emails them.
function HandOver({ people, mutate, busy, close }: { people: Person[]; mutate: Mutate; busy: boolean; close: () => void }) {
  return (
    <ActionForm title="Hand over" name="hand_over" mutate={mutate} disabled={busy} close={close}
      reason="The new assignee is emailed. You will no longer be assigned this ticket.">
      <Label title="New assignee">
        <Dropdown name="to" required defaultValue="">
          <option value="" disabled>Choose a person</option>
          {people.map((p) => <option key={p.row_id} value={p.row_id}>{p.full_name}</option>)}
        </Dropdown>
      </Label>
    </ActionForm>
  )
}
// #1961: somebody who reads the ticket's details says who really asked for it.
function ChangeRaiser({ mutate, busy, close }: { mutate: Mutate; busy: boolean; close: () => void }) {
  const [raiser, setRaiser] = useState<Raiser | null>(null)
  return (
    <ActionForm title="Change Raiser" name="change_raiser" disabled={busy} close={close}
      mutate={(name, values) => mutate(name, { ...values, ...raiserPayload('new_raiser', raiser) })}
      reason="The new raiser holds the ticket from now on. Whoever typed it in can still read it. The change stays in its history.">
      <RaisedBy title="New Raiser" value={raiser} onChange={setRaiser} />
      <Field name="reason" title="Why it changes" />
    </ActionForm>
  )
}
function MoreActions({ actions, choose }: { actions: HeaderAction[]; choose: (action: HeaderAction) => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (event: MouseEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])
  return (
    <div className="more-actions" ref={box}>
      <button type="button" className="secondary" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>More ▾</button>
      {open && (
        <div className="more-menu" role="menu" aria-label="More actions">
          {actions.map((item) => (
            <button key={item.key} type="button" role="menuitem" onClick={() => { setOpen(false); choose(item) }}>{item.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}
// #918: the actions this ticket's type lets the viewer take now. The server
// decides which; each asks for its own fields before it is taken.
function TypeActions({ actions, state, mutate, busy, open, setOpen, openRules }: {
  actions: TicketAction[]; state: string; mutate: Mutate; busy: boolean
  // #1196: rules that still have rows to fix: a warning, never a block.
  openRules: number
  // #941: which move's form is open, held by the ticket so its header can open one.
  open: string; setOpen: (action: string) => void
}) {
  const [values, setValues] = useState<RecordData>({})
  useResetWhenChanged([state, open], () => setValues({}))
  const chosen = actions.find((a) => a.action === open)
  const take = (action: TicketAction, recorded: RecordData) =>
    mutate('transition', { action: action.action, ...(action.fields.length ? { values: recorded } : {}) })
  return (
    <section className="card ticket-actions">
      <h3>Next Step</h3>
      {openRules > 0 && <p className="rules-warning" role="note">{openRules} {openRules === 1 ? 'rule still has' : 'rules still have'} rows to fix</p>}
      {actions.length ? (
        <div className="actions">
          {actions.map((a) => (
            <button key={a.action} type="button" className={open === a.action ? 'primary' : 'secondary'} disabled={busy}
              onClick={() => (a.fields.length ? setOpen(a.action) : void take(a, {}))}>
              {a.action}
            </button>
          ))}
        </div>
      ) : (
        <p className="fine">No action is open to you while this ticket is {state}.</p>
      )}
      {chosen && (
        <form id="action-transition" onSubmit={async (e) => { e.preventDefault(); if (await take(chosen, values)) setOpen('') }}>
          <fieldset disabled={busy}>
            <p className="fine">{chosen.action} moves this ticket to {chosen.next_state}.</p>
            <Structured kind="__action__" values={values} change={(key, value) => setValues((v) => ({ ...v, [key]: value }))}
              fields={chosen.fields.map((f) => ({ ...f, required: true }))} />
            <div className="actions">
              <button type="button" onClick={() => setOpen('')}>Cancel</button>
              <button className="primary">{chosen.action}</button>
            </div>
          </fieldset>
        </form>
      )}
    </section>
  )
}
// #918: the requester or support corrects the request's wording; the
// earlier wording stays in the ticket's history.
function Reword({ original, mutate, busy, close }: { original: string; mutate: Mutate; busy: boolean; close: () => void }) {
  return (
    <form id="action-wording" className="card" onSubmit={async (e) => {
      e.preventDefault()
      const text = String(new FormData(e.currentTarget).get('original') ?? '')
      if (await mutate('edit', { original: text })) close()
    }}>
      <fieldset disabled={busy}>
        <Label title="Original Message">
          <textarea name="original" required rows={4} defaultValue={original} />
        </Label>
        <p className="fine">The earlier wording is kept in the ticket's history.</p>
        <div className="actions">
          <button type="button" onClick={close}>Cancel</button>
          <button className="primary">Save wording</button>
        </div>
      </fieldset>
    </form>
  )
}
/** #1661: a ticket's sharing, as the platform's history has it. */
interface Sharing { action: 'shared' | 'changed' | 'stopped'; person: string; person_name: string; ends_on: string | null; by: string; at: string }
const SHARING_WORDS = { shared: 'Shared with', changed: 'Share changed for', stopped: 'Share taken back from' }
const shareWords = (ticket: Ticket, raisedFor: unknown): ShareWords => ({
  noun: 'Ticket', made: 'raised it', others: 'everyone in Tickets Support',
  named: (id) => (id === ticket.assigned_to ? 'assigned to it' : id === raisedFor ? 'raised for them' : 'typed it in'),
  caution: (name) => `This ticket is private. ${name} will read its details, comments and files. Support’s internal notes stay hidden.`,
})
function SharingHistory({ entries }: { entries: Sharing[] }) {
  return (
    <div className="timeline">
      {entries.map((entry, i) => (
        <div className="event" key={i}>
          <span className="privacy">Everyone who can read the details</span>
          <h4>
            {SHARING_WORDS[entry.action]} <RecordLink table="Person" rowId={entry.person} name={entry.person_name} canOpen="ask" />
            {entry.action !== 'stopped' && entry.ends_on && `, until ${fmtDate(entry.ends_on)}`}
          </h4>
          <small><RecordLink table="Person" rowId={entry.by} name={person(entry.by)} canOpen="ask" /> · {time(entry.at)}</small>
        </div>
      ))}
    </div>
  )
}
export function CaseFile({
  detail,
  session,
  mutate,
  busy,
  open,
  refresh,
}: {
  detail: Detail
  session: Session
  mutate: Mutate
  busy: boolean
  /** Opens another ticket in place (#1397: a parent or a sub-ticket). */
  open: (id: string) => void
  /** Reads the ticket again, after its sharing changed. */
  refresh: () => void
}) {
  const [tab, setTab] = useState('Request'),
    [editing, setEditing] = useState(false)
  const ticket = detail.ticket,
    support = session.capabilities.support
  const structured = (
    detail.details?.details && typeof detail.details.details === 'object'
      ? detail.details.details
      : detail.details
  ) as RecordData | undefined
  const [kind, setKind] = useState(ticket.kind),
    [draft, setDraft] = useState<RecordData>(structured ?? {})
  useResetWhenChanged([ticket.updated_at, ticket.row_id], () => {
    setKind(ticket.kind)
    setDraft(structured ?? {})
    setEditing(false)
  })
  const sharing = (detail.sharing ?? []) as Sharing[]
  const state = ticket.ticket_state.toLowerCase().replace(/ /g, '_')
  const configured = configuredTypes[ticket.kind]
  const access = ticket.kind === 'access',
    resolved = configured ? configured.done.includes(ticket.ticket_state) : state === 'resolved' || state === 'cancelled'
  const verification = detail.verification,
    approval = detail.approval
  const approvalAllowed =
    detail.capabilities?.decide === true ||
    detail.capabilities?.approve === true
  const canDecide =
    support &&
    approvalAllowed &&
    verification?.active === true
  const canReword =
    Boolean(detail.details) &&
    (support || ticket.owner === (typeof session.user === 'string' ? session.user : session.user.row_id))
  const [rewording, setRewording] = useState(false)
  // #1069: support assigns from the header. Picking only asks; Assign saves.
  const current = ticket.assigned_to ?? '',
    people = session.people ?? [],
    me = typeof session.user === 'string' ? session.user : session.user.row_id
  const [picked, setPicked] = useState(current)
  // #1230: the requester, the assignee and everyone else the ticket names link to their Person record for a viewer who may open it.
  const openPeople = useOpenablePeople([ticket.owner, ticket.assigned_to, ...Object.keys(detail.names ?? {})])
  const covered = detail.coveredRows as Covered | undefined
  const link = (detail.details as RecordData | undefined)?.open as { label?: unknown; href?: unknown } | undefined
  const openLink = link && typeof link.label === 'string' && typeof link.href === 'string' && link.href.startsWith('/') && !link.href.startsWith('//')
    ? { label: link.label, href: link.href } : null
  const parent = detail.parent as Ticket | undefined,
    children = (detail.children as Ticket[] | undefined) ?? []
  useResetWhenChanged([current, ticket.updated_at, ticket.row_id], () => setPicked(current))
  // #1233: the assignee reads as a name; support opens the picker with Change.
  const [changing, setChanging] = useState(false)
  useResetWhenChanged([current, ticket.updated_at, ticket.row_id], () => setChanging(false))
  const rules = detail.rules as Rule[]
  const moves = detail.moves as Moves | undefined
  // Support assigns from the header; an assignee who is not support hands the ticket over here.
  const handOverTo = support ? undefined : (detail.handOver as Person[] | undefined)
  const actions = availableActions({
    moves,
    handOver: !!handOverTo,
    raiser: detail.may_change_raiser === true,
    support,
    rewordable: canReword,
    capabilities: session.capabilities,
    access,
    resolved,
    state,
    canDecide,
    editable: Boolean(detail.details),
    transitions: configured?.transitions ? ((detail.actions as TicketAction[] | undefined) ?? []) : null,
  })
  const [typeOpen, setTypeOpen] = useState('')
  // #1492: which move's form is open in the Workflow tab, chosen from the header.
  const [moveForm, setMoveForm] = useState('')
  useResetWhenChanged([ticket.ticket_state, ticket.row_id, ticket.assigned_to], () => setMoveForm(''))
  useResetWhenChanged([ticket.ticket_state, ticket.row_id], () => setTypeOpen(''))
  const [focus, setFocus] = useState<{ target: string; at: number } | null>(null)
  useEffect(() => {
    if (!focus) return
    const target = document.getElementById(focus.target)
    target?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    target
      ?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea, button')
      ?.focus({ preventScroll: true })
  }, [focus])
  return (
    <>
      <header className="ticket-header" aria-label="Ticket">
        <div className="ticket-head">
          <div className="ticket-kicker">
            {short(ticket.row_id)} · {kindLabel(ticket.kind)}
          </div>
          <OpenInFeatherbase table="tickets.ticket" row={ticket.row_id} />
        </div>
        {/* #1233: the title, with its state beside it where the eye lands first. */}
        <div className="ticket-title-row">
          <h2>{ticket.title}</h2>
          <span className="ticket-star"><RecordStar table="tickets.ticket" row={ticket.row_id} name={ticket.title} size="title" /></span>
          <StatePill ticket={ticket} />
          {/* #1661: a private ticket is shared to be read; the platform says who may share it. */}
          {detail.private === true && <div className="share-ticket"><ShareButton table="tickets.request" row={ticket.row_id} words={shareWords(ticket, structured?.raised_for)} onChange={refresh} /></div>}
        </div>
        {/* #1233 (UX spec 3): who raised it, who has it, when it last moved; people link to their record. */}
        <dl className="ticket-facts">
          <div>
            <dt>Raised By</dt>
            <dd><RecordLink table="Person" rowId={ticket.owner} name={person(ticket.owner)} canOpen={openPeople.has(ticket.owner)} /></dd>
          </div>
          <div>
            <dt id="assigned-to-label">Assigned To</dt>
            <dd className="assignee-fact">
              {support && (changing || picked !== current) ? (
                <>
                  <Dropdown
                    aria-labelledby="assigned-to-label"
                    value={picked}
                    disabled={busy}
                    autoFocus
                    onChange={(e) => setPicked(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {current && !people.some((p) => p.row_id === current) && (
                      <option value={current}>{person(current)}</option>
                    )}
                    {people.map((p) => (
                      <option key={p.row_id} value={p.row_id}>{p.full_name}</option>
                    ))}
                  </Dropdown>
                  {picked === current && (
                    <button type="button" className="link-button quiet" onClick={() => setChanging(false)}>Cancel</button>
                  )}
                </>
              ) : (
                <>
                  {ticket.assigned_to
                    ? <RecordLink table="Person" rowId={ticket.assigned_to} name={person(ticket.assigned_to)} canOpen={openPeople.has(ticket.assigned_to)} />
                    : <span>Unassigned</span>}
                  {support && (
                    <button type="button" className="link-button quiet" aria-label="Change the assignee" disabled={busy} onClick={() => setChanging(true)}>Change</button>
                  )}
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>Updated</dt>
            <dd>{time(ticket.updated_at)}</dd>
          </div>
          {parent && (
            <div>
              <dt>Part Of</dt>
              <dd><TicketLink ticket={parent} open={open} /></dd>
            </div>
          )}
          {children.length > 0 && (
            <div>
              <dt>Sub-tickets</dt>
              <dd>
                <button type="button" className="link-button" onClick={() => { setTab('Request'); setFocus({ target: 'sub-tickets', at: Date.now() }) }}>
                  {subTicketsFact(children)}
                </button>
              </dd>
            </div>
          )}
          {covered && covered.total > 0 && (
            <div>
              <dt>Records To Fix</dt>
              <dd>
                <button type="button" className="link-button" onClick={() => { setTab('Request'); setFocus({ target: 'covered-rows', at: Date.now() }) }}>
                  {coveredFact(covered)}
                </button>
              </dd>
            </div>
          )}
        </dl>
        {support && picked !== current && (
          <div className="assign-confirm" role="group" aria-label="Confirm the assignee">
            <span>
              {picked === ''
                ? 'Remove the assignee?'
                : picked === me
                  ? 'Assign to yourself?'
                  : `Assign to ${people.find((p) => p.row_id === picked)?.full_name ?? person(picked)} and email them?`}
            </span>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={async () => {
                // A refused save (someone changed the ticket first) keeps nothing.
                if (!(await mutate('edit', { assigned_to: picked || null }))) setPicked(current)
              }}
            >
              {/* The button names the act the row asks about. */}
              {picked === '' ? 'Remove' : 'Assign'}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => { setPicked(current); setChanging(false) }}>
              Cancel
            </button>
          </div>
        )}
        {/* #1463: where this ticket's work is done, as its details give it (a path on this site; the server checks it). */}
        {openLink && (
          <a className="open-link" href={openLink.href} target="_blank" rel="noreferrer">{openLink.label} →</a>
        )}
        <TicketActions
          ticket={ticket}
          actions={actions}
          choose={(chosen) => {
            const move = chosen.transition
            // A move that asks for nothing is taken at once, as in the Workflow tab.
            if (move && !move.fields.length) return void mutate('transition', { action: move.action })
            if (chosen.key === 'start') return void mutate('start', {})
            if (MOVE_FORMS.includes(chosen.key)) setMoveForm(chosen.key)
            if (move) setTypeOpen(move.action)
            setTab(chosen.tab)
            if (chosen.key === 'edit') setEditing(true)
            if (chosen.key === 'wording') setRewording(true)
            setFocus({ target: chosen.target, at: Date.now() })
          }}
        />
      </header>
      {detail.private === true && <SharedWithYou table="tickets.request" row={ticket.row_id} className="shared-with-you" />}
      <div className="tabs" role="tablist" aria-label="Ticket detail">
        {['Request', 'Workflow', 'Evidence', 'Activity'].map((name) => (
          <button
            key={name}
            role="tab"
            id={`tab-${name}`}
            aria-controls="case-panel"
            aria-selected={tab === name}
            className={tab === name ? 'active' : ''}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <section role="tabpanel" id="case-panel" aria-labelledby={`tab-${tab}`}>
        {tab === 'Request' && (
          <>
            {/* #1230: the ticket's own words first, then the rows it covers, its rules and progress. */}
            {detail.details ? (
              <>
                {/* #1233 (UX spec 5): the message is a reading card; who may read it is a small hint, not an eyebrow. */}
                <section className="card request-message" aria-label="Original Message">
                  <div className="request-message-head">
                    <h3>Original Message</h3>
                    <span className="privacy-hint">
                      {configured?.details_visible_to === 'everyone'
                        ? 'Shown to everyone who can see the ticket'
                        : 'Private · requester, assignee, support and people it is shared with'}
                    </span>
                  </div>
                  <p className="request-body">
                    {display(detail.details.original)}
                  </p>
                </section>
                {rewording && canReword && (
                  <Reword original={String(detail.details.original ?? '')} mutate={mutate} busy={busy} close={() => setRewording(false)} />
                )}
                {Array.isArray(detail.originalHistory) && detail.originalHistory.length > 0 && (
                  <details className="fine">
                    <summary>Earlier wording ({(detail.originalHistory as RecordData[]).length})</summary>
                    {(detail.originalHistory as RecordData[]).map((h, i) => (
                      <p key={i}>
                        “{String(h.text)}” · replaced by {person(h.replaced_by)} · {time(h.replaced_at)}
                      </p>
                    ))}
                  </details>
                )}
                {ticket.kind === REPORT_FEEDBACK && structured ? <ReportFeedbackFacts values={structured} /> : <Facts
                  title="Request Details"
                  values={
                    configured
                      ? Object.fromEntries(
                          configured.fields
                            .filter((field) => structured?.[field.name] != null)
                            .map((field) => [
                              field.label,
                              (detail.labels as RecordData | undefined)?.[field.name] ??
                                (field.type === 'person' ? person(structured?.[field.name]) : structured?.[field.name]),
                            ]),
                        )
                      : Object.fromEntries(
                          Object.entries(structured ?? {}).filter(
                            // #1463: the open link is drawn as its button in the header, not as a detail.
                            ([key]) => key !== 'original' && key !== 'open',
                          ),
                        )
                  }
                />}
                {support && (
                  <>
                    {editing && (
                      <form
                        id="action-edit"
                        className="card"
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const data = new FormData(e.currentTarget)
                          await mutate('edit', {
                            title: data.get('title'),
                            kind,
                            details: Object.fromEntries(
                              Object.entries(draft).filter(
                                ([key]) =>
                                  key !== 'original' &&
                                  (!configuredTypes[kind] ||
                                    configuredTypes[kind].fields.some((field) => field.name === key)),
                              ),
                            ),
                            ...(configuredTypes[kind] && data.get('state') && data.get('state') !== ticket.ticket_state
                              ? { state: data.get('state') }
                              : {}),
                            ...(String(
                              data.get('public_update') ?? '',
                            ).trim() &&
                            data.get('public_update') !== ticket.public_update
                              ? { public_update: data.get('public_update') }
                              : {}),
                          })
                        }}
                      >
                        <fieldset disabled={busy}>
                          <Label title="Request type">
                            <TypeSelect value={kind} onChange={setKind} />
                          </Label>
                          <Field
                            title="Public subject"
                            name="title"
                            value={ticket.title}
                          />
                          <Structured
                            kind={kind}
                            values={draft}
                            change={(key, value) =>
                              setDraft((d) => ({ ...d, [key]: value }))
                            }
                          />
                          {configuredTypes[kind] && kind === ticket.kind && !configuredTypes[kind].transitions && (
                            <Label title="State">
                              <Dropdown name="state" defaultValue={ticket.ticket_state}>
                                {configuredTypes[kind].states.map((option) => (
                                  <option key={option} value={option}>{option}</option>
                                ))}
                              </Dropdown>
                            </Label>
                          )}
                          <Label title="Public progress update">
                            <textarea
                              name="public_update"
                              defaultValue={ticket.public_update}
                              rows={3}
                            />
                          </Label>
                          <p className="fine">
                            Changes are attributed. Changing recipient or scope
                            requires the dependent checks again. The original
                            message cannot be edited.
                          </p>
                          {/* #1233: Cancel sits beside Save, as on every other form here, and drops the draft. */}
                          <div className="actions">
                            <button type="button" onClick={() => { setKind(ticket.kind); setDraft(structured ?? {}); setEditing(false) }}>Cancel</button>
                            <button className="primary">Save request</button>
                          </div>
                        </fieldset>
                      </form>
                    )}
                  </>
                )}
              </>
            ) : (
              <Notice className="private-notice">
                This ticket’s details are private. Only the person who raised it, whoever typed it in, the person it is assigned to, support, and
                people it is shared with can read them.
              </Notice>
            )}
            <SubTicketsCard children={children} open={open} />
            <CoveredRowsCard covered={detail.coveredRows as Covered | undefined} setup={detail.coveredRowsSetup as string | undefined} />
            {/* Rules are added on configured types (such as a data quality issue), not on built-in requests. */}
            <RulesCard rules={rules} tables={configured ? (detail.ruleTables as string[] | undefined) : undefined} owners={people}
              mutate={mutate} busy={busy} />
            <section className="card public-progress">
              <h3>Public Progress</h3>
              <p>{ticket.public_update || 'No public update yet.'}</p>
            </section>
          </>
        )}
        {tab === 'Workflow' && (
          <>
            {access ? (
              <>
                <div className="steps">
                  {[
                    'Verify employee',
                    'Regional decision',
                    'Manual fulfillment',
                  ].map((text, i) => (
                    <div className="step" key={text}>
                      <b>0{i + 1}</b>
                      {text}
                    </div>
                  ))}
                </div>
                {support ? (
                  <>
                    <span className="privacy">
                      Support only · manual records
                    </span>
                    {verification && (
                      <section className="card">
                        <h3>Employee Verification</h3>
                        <Facts values={verification} />
                      </section>
                    )}
                    {approval && (
                      <section className="card">
                        <h3>Current Decision</h3>
                        <Facts values={approval} />
                      </section>
                    )}
                    <ActionForm
                      title="Record employee verification"
                      name="verify"
                      mutate={async (name, values) =>
                        mutate(name, {
                          ...values,
                          active: values.active === 'true',
                        })
                      }
                      disabled={
                        busy || !session.capabilities.verify || resolved
                      }
                      reason={
                        !session.capabilities.verify
                          ? 'Only configured verification admins may record employment evidence.'
                          : 'Manual check only. No employee lookup is connected.'
                      }
                    >
                      <Field
                        name="email"
                        title="Verified email"
                        type="email"
                        value={String(structured?.email ?? '')}
                      />
                      <Label title="Employment status">
                        <Dropdown name="active">
                          <option value="true">Active employee</option>
                          <option value="false">Inactive employee</option>
                        </Dropdown>
                      </Label>
                      <Field name="region" title="Verified region" />
                      <Field
                        name="evidence"
                        title="Verification evidence reference"
                      />
                    </ActionForm>
                    <section className="card" id="action-decide">
                      <h3>Regional Decision</h3>
                      <p>
                        Only the configured approver for the current verified
                        region can decide. The server checks membership and
                        resource policy.
                      </p>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const data = new FormData(e.currentTarget)
                          const submitter = (e.nativeEvent as SubmitEvent)
                            .submitter as HTMLButtonElement
                          const reason = String(data.get('reason') ?? '').trim()
                          await mutate('decide', {
                            decision: submitter.value,
                            ...(reason ? { reason } : {}),
                          })
                        }}
                      >
                        <fieldset disabled={busy || !canDecide || resolved}>
                          <Field
                            name="reason"
                            title="Decision reason"
                            required={false}
                          />
                          <div className="actions">
                            <button className="primary" value="approved">
                              Approve request
                            </button>
                            <button value="rejected">Reject request</button>
                          </div>
                        </fieldset>
                      </form>
                      {(!canDecide || resolved) && (
                        <p className="fine">
                          {resolved
                            ? 'This request is already resolved.'
                            : state === 'policy_review'
                              ? 'Resource policy blocks ordinary approval. An authorized policy review is required.'
                              : verification?.active === true
                                ? 'Only a configured approver for this region can decide.'
                                : 'Current active verification and a configured regional approval route are required.'}
                        </p>
                      )}
                    </section>
                    <ActionForm
                      title="Record manual fulfillment"
                      name="fulfill"
                      mutate={mutate}
                      disabled={
                        busy ||
                        !session.capabilities.fulfill ||
                        state !== 'approved'
                      }
                      reason={
                        !session.capabilities.fulfill
                          ? 'Only configured fulfillment admins can record completion.'
                          : 'Requires a current approval and active employee verification. This records work already completed; it does not grant access automatically.'
                      }
                    >
                      <Field
                        name="reference"
                        title="Manual fulfillment reference"
                      />
                    </ActionForm>
                    {session.canManage && (
                      <p className="fine">
                        Missing memberships or routes?{' '}
                        <a href={SETTINGS_HREF}>
                          Configure Tickets settings
                        </a>
                      </p>
                    )}
                  </>
                ) : (
                  <div className="card">
                    <h3>Access is reviewed by authorized staff</h3>
                    <p>
                      Verification, regional approval and manual fulfillment
                      must be completed in order. Private employee evidence is
                      not shared.
                    </p>
                  </div>
                )}
              </>
            ) : configured?.transitions ? (
              <TypeActions actions={(detail.actions as TicketAction[] | undefined) ?? []} state={ticket.ticket_state} mutate={mutate} busy={busy} open={typeOpen} setOpen={setTypeOpen}
                openRules={rules.filter((rule) => (rule.rows_left ?? 0) > 0).length} />
            ) : (
              <>
                <section className="card">
                  <h3>Investigation Workflow</h3>
                  <p>
                    Support records findings and references. The person who
                    raised the ticket, the person it is assigned to and support
                    may start it, resolve it with a reason and reopen it. No
                    automated investigation runs in stage one.
                  </p>
                </section>
                {((moves?.resolve && moveForm === 'resolve') || (moves?.reopen && moveForm === 'reopen')) && (
                  <ActionForm
                    title={resolved ? 'Reopen ticket' : 'Resolve ticket'}
                    name={resolved ? 'reopen' : 'resolve'}
                    mutate={(name, values) => mutate(name, Object.fromEntries(Object.entries(values).filter(([key, value]) => key !== 'reference' || value !== '')))}
                    disabled={busy}
                    close={() => setMoveForm('')}
                  >
                    <Field
                      name="reason"
                      title={
                        resolved ? 'Reopening reason' : 'Resolution reason'
                      }
                    />
                    {!resolved && (
                      <Field
                        name="reference"
                        title={support ? 'Resolution evidence reference' : 'Resolution evidence reference (optional)'}
                        required={support}
                      />
                    )}
                    {!resolved && configured && (
                      <Label title="Done as">
                        <Dropdown name="state" defaultValue={configured.done[0]}>
                          {configured.done.map((option) => (
                            <option key={option} value={option}>{option}</option>
                          ))}
                        </Dropdown>
                      </Label>
                    )}
                  </ActionForm>
                )}
              </>
            )}
            {handOverTo && moveForm === 'hand_over' && <HandOver people={handOverTo} mutate={mutate} busy={busy} close={() => setMoveForm('')} />}
            {detail.may_change_raiser === true && moveForm === 'change_raiser' && <ChangeRaiser key={ticket.owner} mutate={mutate} busy={busy} close={() => setMoveForm('')} />}
            {/* #1492: a ticket raised by accident or no longer needed closes as Cancelled, not Resolved. */}
            {moves?.cancel && moveForm === 'cancel' && (
              <ActionForm title="Cancel ticket" name="cancel" mutate={mutate} disabled={busy} close={() => setMoveForm('')} danger
                reason="For a ticket raised by accident or no longer needed. It closes as Cancelled and can be reopened.">
                <Field name="reason" title="Why it is cancelled" />
              </ActionForm>
            )}
          </>
        )}
        {tab === 'Evidence' &&
          (support ? (
            <>
              <div className="section-label">
                Support only · manually recorded
              </div>
              <p className="muted">
                Record observations, not assumptions. A finding is not an
                automated diagnosis; leave the root cause unknown unless
                established.
              </p>
              <History
                events={(detail.privateEvents ?? []).filter((e) =>
                  ['evidence', 'link', 'finding'].includes(
                    String(e.kind ?? e.operation ?? e.action),
                  ),
                )}
                privacy="Support only"
                openPeople={openPeople}
              />
              <ActionForm
                title="Record evidence"
                name="evidence"
                mutate={(name, values) => {
                  const { root_cause, ...evidence } = values
                  return mutate(name, {
                    ...evidence,
                    observed_at: new Date(
                      String(values.observed_at),
                    ).toISOString(),
                    ...(root_cause ? { root_cause } : {}),
                  })
                }}
                disabled={busy}
              >
                <Field name="expected" title="Expected outcome" />
                <Field name="observed" title="Observed outcome" />
                <Field
                  name="reference"
                  title="Evidence references (source and report)"
                />
                <Field
                  name="observed_at"
                  title="Observation time"
                  type="datetime-local"
                />
                <Label title="Finding">
                  <Dropdown name="finding">
                    <option value="confirmed_mismatch">
                      Confirmed mismatch
                    </option>
                    <option value="no_mismatch">No mismatch found</option>
                    <option value="inconclusive">Inconclusive</option>
                  </Dropdown>
                </Label>
                <Field
                  name="root_cause"
                  title="Root cause (optional; otherwise unknown)"
                  required={false}
                />
              </ActionForm>
              <ActionForm
                title="Link related work"
                name="link"
                mutate={mutate}
                disabled={busy}
              >
                <Field
                  name="url"
                  title="Existing issue / pull-request URL"
                  type="url"
                />
              </ActionForm>
              <p className="fine">
                References only. Tickets does not create issues, execute fixes
                or open pull requests.
              </p>
            </>
          ) : (
            <div className="empty">
              <h3>Evidence is private to support</h3>
              <p>Public progress is shown in Request and in Activity.</p>
            </div>
          ))}
        {tab === 'Activity' && (
          <>
            <div className="section-label">Public history</div>
            <History events={detail.events ?? []} privacy="Public" openPeople={openPeople} />
            {!support && detail.privateEvents && (
              <>
                <div className="section-label">Ticket history</div>
                <History events={detail.privateEvents} privacy="Everyone who can see this ticket" openPeople={openPeople} />
              </>
            )}
            {sharing.length > 0 && (
              <>
                <div className="section-label">Sharing</div>
                <SharingHistory entries={sharing} />
              </>
            )}
            {/* #1492: a private ticket's starts, resolutions, reopenings and hand-overs, and (#1961) who its raiser is, for its
                raiser, its assignee and whoever typed it in. */}
            {!support && Array.isArray(detail.moveHistory) && (
              <>
                <div className="section-label">Raiser and status changes</div>
                <History events={detail.moveHistory as RecordData[]} privacy="Raiser, whoever typed it in, assignee and support" openPeople={openPeople} />
              </>
            )}
            {support && (
              <>
                <div className="section-label">
                  {configured?.details_visible_to === 'everyone' ? 'Ticket history' : 'Support-only history'}
                </div>
                <History
                  events={detail.privateEvents ?? []}
                  privacy={configured?.details_visible_to === 'everyone' ? 'Everyone who can see this ticket' : 'Support only'}
                  openPeople={openPeople}
                />
                <ActionForm
                  title="Add internal note"
                  name="note"
                  mutate={mutate}
                  disabled={busy}
                >
                  <Label title="Internal note">
                    <textarea name="text" required rows={3} />
                  </Label>
                </ActionForm>
              </>
            )}
          </>
        )}
        {/* #1654: the ticket's comments, the same conversation as in the Admin: read by everyone who can open the
            ticket. Internal notes stay on the Activity tab, for support. Kept on the page while another tab is
            shown, so a comment being written is not lost. */}
        <div className="platform-part mt-4" hidden={tab !== 'Request'}>
          <RecordPagesProvider pageFor={ticketPage}>
            <Comments table="tickets.ticket" row={ticket.row_id} changedAt={String(ticket.updated_at)} words={COMMENT_WORDS} />
          </RecordPagesProvider>
        </div>
      </section>
    </>
  )
}
