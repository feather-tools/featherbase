// #1654: a comment that turned out to be real work becomes a ticket, through Tickets' own action, as the person who asks.
import { createHash } from 'node:crypto'
import { rowHref } from 'shared'
import { TICKETS_APP, mayMakeTickets, withTickets } from './conversation'
import { sql } from './db'
import { getDoc } from './document'
import { AppError } from './errors'
import { ownRecordPage, runPackageAction } from './runtime-packages'

/** Raises a ticket with the comment's words as the request and a link back to it. The same title asked for twice is
 *  one ticket. */
export async function makeTicketFrom(comment: string, title: unknown, user: string): Promise<{ row_id: string }> {
  const doc = await getDoc('Comment', comment, user)
  const refused = () => new AppError('PermissionError', 'You can\'t make a ticket here')
  if (!(await mayMakeTickets(user))) throw refused()
  // A package's record opens on the package's page: not everyone who comments there can open the Admin.
  const [table, row] = [String(doc.ref_table), String(doc.ref_name)]
  const payload = { title, original: doc.content, details: { open: {
    label: 'The comment it came from', href: `${ownRecordPage(table, row) ?? rowHref(table, row)}#comment-${encodeURIComponent(comment)}` } } }
  const key = `comment-${comment}-${createHash('sha256').update(`${user} ${String(title)}`).digest('hex').slice(0, 16)}`
  const made = await withTickets(() => runPackageAction(TICKETS_APP, 'create', { idempotencyKey: key, payload }, user), null)
  if (!made) throw refused()
  const { ticket } = made.result as { ticket: { row_id: string } }
  await sql`insert into comment_ticket (comment, ticket) values (${comment}, ${ticket.row_id}) on conflict do nothing`
  return { row_id: ticket.row_id }
}
