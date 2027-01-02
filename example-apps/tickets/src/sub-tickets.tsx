// A ticket may sit under a parent ticket, one level deep. The parent lists its sub-tickets, and each opens here.
import { RecordLink } from '@featherbase/ui-kit'
import { TICKET, type Ticket } from './api'
import { isFinished, statusOf } from './layouts/logic'
import { StatusOf, type Screen } from './layouts/parts'
import { Part } from './layouts/TicketView'

export function SubTickets({ s, tickets }: { s: Screen; tickets: Ticket[] }) {
  if (!tickets.length) return null
  return (
    <Part title="Sub-Tickets" note={`${tickets.filter((t) => !isFinished(t)).length} open of ${tickets.length}`} testid="sub-tickets">
      <ul className="m-0 grid list-none p-0">{tickets.map((t) => <li key={t.row_id} className="flex min-h-9 items-center gap-2 text-sm">
        <span className="min-w-0 flex-1 truncate [&_a]:text-ink [&_a:hover]:text-action"><RecordLink table={TICKET} rowId={t.row_id} name={t.title} onNavigate={() => s.move({ ticket: t.row_id })} /></span><StatusOf status={statusOf(t)} /></li>)}</ul>
    </Part>
  )
}
