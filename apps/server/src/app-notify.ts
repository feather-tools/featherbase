// #1418, #1669: an app tells one person something, in the bell and by email if it asks: the same call for what someone
// does in the app (an action) and for its scheduled work (a job).
import { isSidebarAddress, type AppNotice, type AppTold } from 'shared'
import { actionTransaction, afterDocumentCommit } from './action-transaction'
import { assertNoSecret } from './app-settings'
import { logActivity } from './audit'
import { sql } from './db'
import { AppError } from './errors'
import { APP_SAYS, writeNotices } from './notices'
import { WRONG_PATH, mailAnswers, send } from './runtime-mail'

const FIELDS = ['subject', 'body', 'email', 'path', 'ref_table', 'reference_name'] as const satisfies readonly (keyof AppNotice)[]

/** A notice's fields, each read exactly once at the call: what is checked is what is sent. */
export function snapshotNote(message: unknown): Readonly<Record<string, unknown>> {
  if (!message || typeof message !== 'object') return Object.freeze({})
  return Object.freeze(Object.fromEntries(FIELDS.map((field) => [field, (message as Record<string, unknown>)[field]])))
}

/** The snapshot as the platform's own strings, or a refusal. ADR 0037: a link names a row of any Table;
 *  whether the person may open it is their permissions' answer. */
function validNote({ subject, body, email, path, ref_table, reference_name }: Readonly<Record<string, unknown>>): Readonly<AppNotice> {
  if (typeof subject !== 'string' || !subject.trim() || typeof body !== 'string')
    throw new AppError('ValidationError', 'A notice needs a subject and a body')
  if (email !== undefined && typeof email !== 'boolean') throw new AppError('ValidationError', 'A notice\'s email is true or false')
  if (path !== undefined && (typeof path !== 'string' || !isSidebarAddress(path))) throw new AppError('ValidationError', WRONG_PATH)
  if ((ref_table === undefined) !== (reference_name === undefined) || (ref_table !== undefined &&
      (typeof ref_table !== 'string' || !ref_table || typeof reference_name !== 'string' || !reference_name)))
    throw new AppError('ValidationError', 'A notice links to a row of a Table, by ref_table and reference_name together')
  return Object.freeze({ subject: subject.replace(/\s+/g, ' ').trim(), body, email: email as boolean | undefined, path: path as string | undefined,
    ref_table: ref_table as string | undefined, reference_name: reference_name as string | undefined })
}

interface Teller {
  app: string
  /** The person whose action it is, or the job; `from: null` where no person says it. */
  by: string
  from?: null
  /** The app's secrets, which never go out in a notice. */
  kept: Parameters<typeof assertNoSecret>[0]
  live?: (people: string[]) => void
}

/** Tells one person, by Person ID or email: never someone turned off or built in. Saved with whatever transaction it is
 *  called in, and the email leaves only after that. */
export async function tellPerson({ app, by, from, kept, live }: Teller, person: unknown, asked: Readonly<Record<string, unknown>>): Promise<AppTold> {
  const note = validNote(asked)
  assertNoSecret(kept, note)
  if (typeof person !== 'string' || !person.trim()) throw new AppError('ValidationError', 'notify needs a person')
  const [row] = await sql`select row_id, enabled, built_in from person
    where row_id = ${person} or (${person.includes('@')} and lower(email) = lower(${person.trim()})) order by row_id = ${person} desc limit 1`
  if (!row || !row.enabled || row.built_in) return false
  const to = String(row.row_id)
  await actionTransaction(async () => {
    await writeNotices([{ to, by, from, kind: APP_SAYS, subject: note.subject, more: note.body, app, page: note.path,
      ...(note.ref_table ? { record: { table: note.ref_table, row_id: note.reference_name! } } : {}) }], { live })
    // #1669: whom, never what: only they read the notice.
    await logActivity(by, `notified ${to}`)
    if (note.email) await afterDocumentCommit(() => send(app, to, note))
  })
  return Object.freeze({ emailed: note.email === true && await mailAnswers().reaches(to) })
}
