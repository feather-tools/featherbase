// What a record's history says besides changes to its own values: whom it was shared with (#1661), and which
// tags were added and removed, why something was done to it (#1922), and which MotherDuck
// accounts were linked to a person (#1942). It is written whether or not the record's Table tracks changes, and it is no one's work:
// whoever may open a record may tag it, so it neither holds a delete back nor outlives one.
import { randomBytes } from 'node:crypto'
import type { BesideEntry } from 'shared'
import { agentMark } from './agent-context'
import { sql } from './db'

/** Writes one, in the caller's transaction: it is there only if what it tells of is. */
export async function recordBeside(user: string, table: string, rowId: string, what: BesideEntry): Promise<void> {
  // The database's clock as it stands, as for all history (#432): now() is when the transaction began, which may be
  // before what came ahead of this.
  const [{ at }] = await sql<{ at: Date }[]>`select clock_timestamp() as at`
  // #1806: done by an agent through /mcp, it says so, as an agent's other changes do (#1083 D8).
  const agent = agentMark()
  await sql`insert into version ${sql({
    row_id: randomBytes(5).toString('hex'), created_by: user, updated_by: user, created_at: at, updated_at: at, submission_status: 'draft', position: 0,
    ref_table: table, ref_name: rowId, data: { changed: [], ...what, ...(agent ? { agent } : {}) } as unknown as string,
  })}`
}

/** Whether a row of `version` is one of these, for a query over it. */
export const isBeside = () => sql`coalesce(data ?| array['sharing', 'tag', 'reason', 'motherduck_account', 'merge', 'comment'], false)`
