// A list of tickets: all of them, mine, the urgent ones, or one type. The same page for all of them:
// Featherbase's shared list, with what a ticket's row and card say, its
// groups, what a drop does, and the open ticket or a new one beside it.
import { ChangeButton, EmptyState, Named, RecordList, useListKeys, type Anchor, type ListRoom, type RecordColumn, type RecordGrouping } from '@featherbase/ui-kit'
import { SETTINGS_HREF, TICKET, type Ticket } from '../api'
import { NewTicket } from '../NewTicket'
import { typesFor } from '../ticket-fields'
import { kindLabel } from '../ticket-words'
import { nameOf } from '../work'
import { Icon, StatusIcon } from './concepts'
import { GROUPS, GROUP_NAMES, LISTS, SIGN_ORDER, bandsOf, isUrgent, leftIn, ofType, signOf, statusOf, when, type Band, type GroupBy, type List, type Route } from './logic'
import { halfWritten } from './half-written'
import { Avatar, More, Picked, RaiseBox, StatusOf, TitleLink, UrgentMark, Who, type Screen } from './parts'
import { Full, Half } from './TicketView'

const thin = (room: ListRoom) => room.width < 440
const exact = (iso: string) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })

export function TicketsPage({ s, list, type }: { s: Screen; list?: List; /** One type's tickets. */ type?: string }) {
  const says = list && LISTS[list], { at, work } = s, pick = (tickets: Ticket[]) => (type ? ofType(tickets, type) : says!.pick(tickets, s.me))
  // A search goes through what the list leaves out too: the older finished ones, and the sub-tickets (as if they stood alone).
  const alone = s.tickets.map((t) => (t.parent_ticket ? { ...t, parent_ticket: null } : t)), isNow = new Set(pick(alone).map((t) => t.row_id)), open = leftIn(pick(s.tickets))
  const rows = (searching: boolean) => (searching ? [...pick(alone), ...says?.left?.(alone, s.me) ?? []] : [...pick(s.tickets), ...(says?.left?.(s.tickets, s.me) ?? []).slice(0, 10)])
  const empty = { title: says?.empty ?? 'No tickets of this type yet', body: says?.body ?? 'Raise the first one above.' }

  const headingOf = (b: Band<Ticket>, by: GroupBy) => (by === 'none' ? undefined : (by === 'person' || by === 'raiser') && b.value ? <Who id={String(b.value)} link />
    : <Named icon={b.status ? <StatusIcon kind={b.status.sign} /> : <Icon of={b.value === false ? 'notUrgent' : by} />}>{b.title}</Named>)
  const groupings = GROUPS[list ?? 'type'].map((by): RecordGrouping<Ticket> => ({
    name: by, label: GROUP_NAMES[by], icon: <Icon of={by} />, drop: (ticket, group, from) => drop(by, ticket, group as unknown as Band<Ticket>, from),
    groups: (tickets, { board }) => bandsOf(tickets.filter((t) => isNow.has(t.row_id)), { after: tickets.filter((t) => !isNow.has(t.row_id)), shape: { layout: board ? 'board' : 'table', group: by }, nameOf, people: s.session.people?.map((p) => p.row_id), kind: type, afterTitle: says?.after })
      .map((b) => ({ ...b, rows: b.tickets, heading: headingOf(b, by), testid: b.key === 'now' ? 'to-do' : b.key === 'after' ? 'finished' : 'group',
        empty: b.key === 'now' && <EmptyState {...(says?.after ? empty : { title: 'Everything is done', body: 'Raise a ticket above.' })} /> })),
  }))
  /** Dropping a ticket on a column gives it what that column stands for, if this person may. */
  function drop(by: GroupBy, ticket: Ticket, { title, value }: Band<Ticket>, from: Anchor) {
    if (by === 'status') void work.place(ticket, String(value), title, from)
    else if (by === 'person') {
      if (!work.mayGive(ticket) || (!value && !s.session.capabilities.support)) work.tell('Only support assigns tickets, and whoever has one may hand it over')
      else void work.giveTo([ticket], value ? String(value) : null, title, from)
    } else if (by === 'urgent') void work.urgent([ticket], Boolean(value))
    else if (by === 'type') work.tell('A new type starts the status again, so change it on the ticket: … then Edit Request')
    else work.tell(s.session.capabilities.change_raiser ? 'Who raised a ticket is changed on the ticket, with a reason: … then Change Who Raised It' : 'Who raised a ticket does not change')
  }

  const showsUrgent = (t: Ticket, room: ListRoom) => isUrgent(t) && list !== 'urgent' && (room.phone || room.group !== 'urgent')
  const columns: RecordColumn<Ticket>[] = [
    { name: 'number', label: 'No.', width: '5.75rem', shows: (room) => room.width >= 520, cell: (t) => <span className="text-[13px] whitespace-nowrap text-ink-subtle" data-testid="number">{t.row_id}</span> },
    { name: 'title', label: 'Ticket', sort: (t) => t.title, cell: (t, room) => <span className="flex min-w-0 items-center gap-2"><TitleLink ticket={t} />{t.sub_tickets && <span className="shrink-0 text-[13px] text-ink-subtle" title="Sub-tickets">{t.sub_tickets.open} of {t.sub_tickets.count} open</span>}{showsUrgent(t, room) && <UrgentMark few={room.width < 560} />}</span> },
    { name: 'type', label: 'Type', icon: <Icon of="type" size={14} />, width: '11rem', shows: (room) => !type && !room.beside && room.width >= 1150, sort: (t) => kindLabel(t.kind), cell: (t) => <span className="block truncate text-ink-muted">{kindLabel(t.kind)}</span> },
    { name: 'raiser', label: 'Raised By', icon: <Icon of="raiser" size={14} />, width: '10rem', shows: (room) => !room.beside && list !== 'raised' && room.width >= 760, sort: (t) => nameOf(t.owner), cell: (t) => <Who id={t.owner} link /> },
    { name: 'person', label: 'Assigned To', icon: <Icon of="person" size={14} />, width: (room) => (room.beside ? '2.75rem' : '10rem'), small: (room) => room.beside, shows: () => list !== 'mine' && list !== 'nobody', sort: (t) => t.assigned_to && nameOf(t.assigned_to), cell(t, { beside }) {
      const gives = work.mayGive(t), person = !t.assigned_to ? <span className="text-ink-subtle">{gives ? beside ? '+' : 'Assign' : beside ? '' : 'Nobody Yet'}</span> : beside ? <Avatar id={t.assigned_to} /> : <Who id={t.assigned_to} link={!gives} />
      return gives ? <ChangeButton label={t.assigned_to ? `Assigned To: ${nameOf(t.assigned_to)}` : `Assign ${t.title}`} testid="cell-person" onOpen={(from) => void work.give([t], from)}>{person}</ChangeButton> : <span className="flex min-w-0" data-testid="cell-person">{person}</span>
    } },
    { name: 'status', label: 'Status', icon: <Icon of="status" size={14} />, width: (room) => (thin(room) ? '2.75rem' : '11rem'), small: thin, sort: (t) => SIGN_ORDER.indexOf(signOf(t)), cell(t, room) {
      const status = statusOf(t)
      return <ChangeButton label={`Status: ${status.name}`} testid="cell-status" menu="menu" onOpen={(from) => void work.chooseStatus(t, from)}>{thin(room) ? <span title={status.name} className="flex"><StatusIcon kind={status.sign} /></span> : <StatusOf status={status} />}</ChangeButton>
    } },
    { name: 'updated_at', label: 'Last Updated', icon: <Icon of="updated_at" size={14} />, width: '8rem', shows: (room) => room.width >= 700, sort: (t) => t.updated_at, newestFirst: true, cell: (t) => <time dateTime={t.updated_at} title={exact(t.updated_at)} className="whitespace-nowrap text-ink-subtle" data-testid="updated">{when(t.updated_at)}</time> },
  ]
  const card = (t: Ticket, room: ListRoom) => (room.phone || room.layout === 'cards' ? <span className="grid min-w-0 flex-1 gap-1">
    <span className="flex min-w-0 items-start gap-2"><TitleLink ticket={t} whole />{showsUrgent(t, room) && <span className="pt-0.5"><UrgentMark /></span>}</span>
    <span className="flex min-w-0 items-center gap-2 text-[13px] text-ink-muted">{(room.phone || room.group !== 'status') && <StatusOf status={statusOf(t)} />}<span className="whitespace-nowrap">{t.row_id}</span><span className="ml-auto" /><span className="text-ink-subtle">{when(t.updated_at)}</span>{t.assigned_to && list !== 'mine' && (room.phone || room.group !== 'person') && <Avatar id={t.assigned_to} />}</span></span>
    : <><span className="flex items-start gap-2"><TitleLink ticket={t} whole /></span>
      <span className="flex min-w-0 flex-wrap items-center gap-x-1 gap-y-1.5 text-xs text-ink-subtle"><span className="whitespace-nowrap">{t.row_id}</span>{room.group !== 'status' && <StatusOf status={statusOf(t)} />}{showsUrgent(t, room) && <UrgentMark />}{t.assigned_to && room.group !== 'person' && list !== 'mine' && <span className="ml-auto"><Avatar id={t.assigned_to} /></span>}</span></>)

  useListKeys((key) => { const box = key === 'n' && document.querySelector<HTMLElement>('[data-testid=raise-box]'); if (box) box.focus(); return Boolean(box) })
  const manages = s.session.canManage
  return <RecordList name={type ? `type:${type}` : list!} table={TICKET} label={type ? kindLabel(type) : says!.title} icon={<Icon of={list ?? 'type'} size={17} />} testid="tickets-page" recordLabel="Ticket"
    rows={rows} find={(id) => s.tickets.find((t) => t.row_id === id)} nameOf={(t) => t.title} columns={columns} groupings={groupings} layouts={['table', 'board', 'cards']} besideFor="tickets"
    search={(t) => [t.row_id, t.title, nameOf(t.owner), t.assigned_to && nameOf(t.assigned_to), kindLabel(t.kind), t.public_update]}
    card={card} record={(t, at) => (at.full ? <Full s={s} ticket={t} at={at} /> : <Half s={s} ticket={t} at={at} />)} writing={halfWritten}
    instead={s.raising && ((show) => <NewTicket key={JSON.stringify(s.raising)} s={s} start={s.raising!} onRaised={show} />)}
    header={{
      note: <span className="shrink-0 text-sm text-ink-subtle" data-testid="note" title={open ? `${open} still open` : 'Nothing is open'}>{open}</span>,
      entry: <RaiseBox s={s} kind={type && typesFor().includes(type) ? type : undefined} urgent={list === 'urgent'} />,
      more: manages && <More label="More for Tickets" onOpen={(from) => work.choose('More', from, [['Set Up Tickets', () => location.assign(SETTINGS_HREF)]])} />,
      under: manages && s.session.staffed === false && <p className="mx-3.5 mt-0 mb-2 rounded-lg bg-caution-tint px-3 py-2 text-sm text-ink" data-testid="not-staffed">Nobody is set up to handle tickets yet, so none can be assigned. <a className="text-action" href={SETTINGS_HREF}>Set Up Tickets</a></p>,
    }}
    empty={empty} missing={{ title: 'This ticket is not here', body: 'The link is wrong, or the ticket was removed.' }} picked={({ rows }) => <Picked s={s} tickets={rows} />} settled={work.said}
    place={{ open: at.ticket, full: at.full, layout: at.layout, group: at.group }} onMove={({ open, ...rest }, replace) => s.move({ ...rest, ...(open === undefined ? {} : { ticket: open }) } as Partial<Route>, replace)} />
}
