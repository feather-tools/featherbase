// #1469: what a notice says when the change behind it was made by a tester acting as someone:
// both names, so nobody reads it as the person's own doing. Small, like view-as-context.ts, so
// the mail queue and any trigger can ask without a cycle.
import { sql } from './db'
import { UNNAMED, nameOfPerson } from './person-name'
import { actingAs } from './view-as-context'

/** The tester's and the person's names while the request in hand is acting; null otherwise. */
export async function actingNames(db: typeof sql = sql): Promise<{ tester: string; person: string } | null> {
  const as = actingAs()
  if (!as) return null
  return { tester: (await nameOfPerson(as.tester, db)) ?? UNNAMED, person: (await nameOfPerson(as.person, db)) ?? UNNAMED }
}
