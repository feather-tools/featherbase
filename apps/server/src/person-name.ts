// A person's name, for wherever the server names one (#1813): shared/person-label.ts `personName` puts the Display Name
// and the Full Name together, and everything that names a person comes here for it. It needs only the database, so any
// module may use it. Nobody is asked whether they may know a name: `principalNames` and `namesFor` do that.
import { personName } from 'shared'
import { sql } from './db'

export const UNNAMED = 'Unnamed person'

/** The name of a Person row that has its full_name and display_name, or "". */
export const nameIn = (r: Record<string, unknown> | undefined): string => personName(r?.full_name, r?.display_name)

/** What a person reads by: their name, else @username (where the row has it) — never an address
 *  (an address is personal data the name surfaces travel to), else "Unnamed person". */
export function displayName(r: Record<string, unknown>): string {
  return nameIn(r) || (r.username ? `@${String(r.username)}` : UNNAMED)
}

/** A new person's starting name: the one given, or the part of the address before the @, never the address itself (#429).
 *  An administrator can correct it. */
export function starterName(given: string | null | undefined, email: string | null): string | null {
  const shown = given?.trim() || ''
  if (shown && !shown.includes('@')) return shown
  return (shown || email || '').split('@')[0] || null
}

/** The names of these people, whoever they are now: someone switched off or merged away keeps their name on old records.
 *  A person without one maps to "". */
export async function shownNames(ids: string[], db: typeof sql = sql): Promise<Map<string, string>> {
  const rows = ids.length ? await db`select row_id, full_name, display_name from person where row_id = any(${ids})` : []
  return new Map(rows.map((r) => [String(r.row_id), nameIn(r)]))
}

/** One person's name for a sentence, or null where the id is no person with a name or username. */
export async function nameOfPerson(id: string, db: typeof sql = sql): Promise<string | null> {
  const [r] = await db`select full_name, display_name, username from person where row_id = ${id}`
  return r && (nameIn(r) || r.username) ? displayName(r) : null
}
