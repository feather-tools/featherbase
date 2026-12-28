// #1001: an app action emails a person by Person ID. The platform holds the
// address, so an app never sees it, and queues the email only after the
// action's transaction commits: a rolled-back action sends nothing, a replay
// never runs the handler again, and a failure to queue leaves the action done.
import type { RuntimeActionContext } from 'shared'
import { appHref, isSidebarAddress, sidebarAddressUnder } from 'shared'
import { afterDocumentCommit } from './action-transaction'
import { config } from './config'
import { sql } from './db'
import { getDoc } from './document'
import { emailLeavesSite, queueEmail } from './email'
import { AppError } from './errors'
import { appLinkOrigin } from './instance-addresses'

/** An email's link and a notice's follow the rule of the sidebar's rows. */
export const WRONG_PATH = 'A path is an address on this site, starting with /, or one on the app\'s page, starting with ? or #'

type Message = Parameters<RuntimeActionContext['mail']['toPerson']>[1]

/** One log line per skipped email: why and for whom, never an address. */
function logSkip(app: string, person: string, reason: string, message: Message): void {
  console.warn(JSON.stringify({ level: 'warn', event: 'app_mail_skipped', app, reason, person,
    ...(message.ref_table ? { ref_table: message.ref_table, reference_name: message.reference_name } : {}) }))
}

/** The address an email to this person goes to, or why there is none. */
async function addressOf(person: string): Promise<{ to: string } | { skip: string }> {
  const [row] = await sql`select email, enabled, built_in from person where row_id = ${person}`
  // A merged-away person is always disabled (person_replaced_is_disabled).
  const to = String(row?.email ?? '').trim()
  if (!row) return { skip: 'unknown_person' }
  if (!row.enabled) return { skip: 'disabled' }
  if (row.built_in) return { skip: 'built_in' }
  return to ? { to } : { skip: 'no_email' }
}

/** #1829: what an app may ask of email without sending any. `reaches` answers yes or no: never the address, nor why. */
export const mailAnswers = (): Pick<RuntimeActionContext['mail'], 'leavesSite' | 'reaches'> => Object.freeze({
  leavesSite: emailLeavesSite(),
  reaches: async (person: string) => emailLeavesSite() && 'to' in await addressOf(person),
})

export async function send(app: string, person: string, message: Message): Promise<void> {
  const address = await addressOf(person)
  if ('skip' in address) return logSkip(app, person, address.skip, message)
  const origin = message.path === undefined ? null : appLinkOrigin(config.instanceAddresses, config.environment, app)
  await queueEmail({
    to: address.to,
    subject: message.subject.replace(/\s+/g, ' ').trim(),
    body: origin ? `${message.body}\n\nOpen it here: ${origin}${sidebarAddressUnder(appHref(app), message.path!)}` : message.body,
    ref_table: message.ref_table,
    reference_name: message.reference_name,
  })
}

/** Whether a person may open one row: a refusal answers false, never failing the caller. */
export async function readsRow(person: string, table: string, rowId: string): Promise<boolean> {
  try {
    await getDoc(table, rowId, person)
    return true
  } catch (error) {
    if (error instanceof AppError && (error.type === 'PermissionError' || error.type === 'NotFoundError')) return false
    throw error
  }
}

export function callerMail(app: string, allowed: string[]): RuntimeActionContext['mail'] {
  return Object.freeze({
    ...mailAnswers(),
    async mayRead(person: string, table: string, rowId: string) {
      if (!allowed.includes(table)) throw new AppError('ValidationError', `Action has not declared Table ${table}`)
      return readsRow(person, table, rowId)
    },
    async toPerson(person: string, message: Message) {
      if (message.path !== undefined && !isSidebarAddress(message.path)) throw new AppError('ValidationError', WRONG_PATH)
      await afterDocumentCommit(() => send(app, person, message))
    },
  })
}
