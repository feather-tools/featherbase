// #1213: someone on the staff who has just connected their account is shown what is known of them, and may correct it. The
// staff service is where it is put right (Featherbase only reads from it), so a correction is a ticket with the old and the
// new, raised in the Tickets app in their name. A site that has a ticket type with the key `staff_details` gets it there,
// where its HR team works; any other gets an ordinary ticket.
import { randomUUID } from 'node:crypto'
import { personMeta } from 'shared'
import { withAppIdentity } from './app-lifecycle'
import { TICKETS_APP } from './conversation'
import { sql } from './db'
import { AppError } from './errors'
import { runPackageAction } from './runtime-packages'
import { personLabels } from './person-labels'
import { nameIn } from './person-name'
import { DESCRIBE_MS } from './person-standing'

export interface Detail { name: 'full_name' | 'code' | 'role' | 'place' | 'email'; label: string; value: string; correctable: boolean }

/** What is known of `person`, as they may read it: only what there is. */
export async function myDetails(person: string): Promise<Detail[]> {
  const [[row], labels] = await Promise.all([sql`select full_name, display_name, email from person where row_id = ${person}`, personLabels([person], person, DESCRIBE_MS)])
  const { code, role, place, place_code, town } = labels.get(person) ?? {}
  const at = personMeta({ place, place_code, town }).map((part, i) => (i ? (part.joined ?? ' · ') : '') + part.text).join('')
  const all: Detail[] = [
    { name: 'full_name', label: 'Name', value: String(row?.full_name ?? '').trim() || nameIn(row), correctable: true },
    { name: 'code', label: 'Code', value: code ?? '', correctable: false },
    { name: 'role', label: 'Job', value: role ?? '', correctable: true },
    { name: 'place', label: 'Place', value: at, correctable: true },
    { name: 'email', label: 'Email', value: String(row?.email ?? ''), correctable: false },
  ]
  return all.filter((detail) => detail.value)
}

const tickets = async () => (await sql`select package_version from installed_app where name = ${TICKETS_APP} and enabled and not activation_pending`)[0]

/** Whether a correction can be sent here: it needs the Tickets app. */
export const correctable = async () => Boolean(await tickets())

const STAFF_DETAILS = 'staff_details'

/** Sends what `person` corrected, and answers the ticket's number. */
export async function correctMyDetails(person: string, given: unknown): Promise<{ ticket: string }> {
  const wanted = given && typeof given === 'object' && !Array.isArray(given) ? given as Record<string, unknown> : {}
  const known = await myDetails(person)
  const changes = Object.entries(wanted).map(([name, value]) => {
    const detail = known.find((d) => d.name === name)
    if (!detail?.correctable) throw new AppError('ValidationError', `${detail?.label ?? name} is not corrected here`, { [name]: 'not corrected here' })
    const said = typeof value === 'string' ? value.trim() : ''
    if (!said || said.length > 140) throw new AppError('ValidationError', `Write the right ${detail.label.toLowerCase()}, in under 140 characters`, { [name]: 'required' })
    return { label: detail.label, was: detail.value, now: said }
  }).filter((change) => change.now !== change.was)
  if (!changes.length) throw new AppError('ValidationError', 'Change what is not right first')
  const app = await tickets()
  if (!app) throw new AppError('NotSetUpError', 'Corrections need the Tickets app, which is not on here')
  const code = known.find((d) => d.name === 'code')?.value, name = known.find((d) => d.name === 'full_name')!.value
  const [type] = await sql`select 1 from tickets.ticket_type t where t.type_key = ${STAFF_DETAILS} and t.enabled
    and not exists (select 1 from tickets.type_field f where f.ticket_type = t.row_id and f.required)`.catch(() => [])
  const answer = await withAppIdentity(TICKETS_APP, String(app.package_version), () => runPackageAction(TICKETS_APP, 'create', { idempotencyKey: randomUUID(), payload: {
    title: `Correct ${name}'s details: ${changes.map((c) => c.label.toLowerCase()).join(', ')}`.slice(0, 140),
    original: [`${name}${code ? ` (${code})` : ''} says these are not right, and what they should be:`, ...changes.map((c) => `${c.label}\nNow: ${c.was}\nNew: ${c.now}`),
      'To approve: put it right in the staff system, then resolve this ticket. To turn it down, say why in a comment and close it.'].join('\n\n'),
    ...(type ? { kind: STAFF_DETAILS } : {}),
  } }, person)) as { result: { ticket: { row_id: string } } }
  return { ticket: String(answer.result.ticket.row_id) }
}
