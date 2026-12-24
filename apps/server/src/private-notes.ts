// #1654: a note its writer keeps to themselves ("Only me") is nobody else's to read: not a System Manager's, not
// Administrator's, and not a tester's who views or acts as the writer. It is the one rule stricter than "whoever can
// open the record", so every way of reading a comment, or what hangs on one, asks here.
import { sql } from './db'
import { viewingAs } from './view-as-context'

type Row = Record<string, unknown>

/** Whether this comment is a private note that `user` may not read. */
export function noteHiddenFrom(comment: Row, user: string): boolean {
  return comment.only_me === true && (viewingAs() !== null || String(comment.created_by) !== user)
}

/** Whether what hangs on this row (an edit, a file, a comment) hangs on such a note. */
export async function hangsOnHiddenNote(held: Row, user: string): Promise<boolean> {
  if (held.ref_table !== 'Comment' || !held.ref_name) return false
  const [note] = await sql`select only_me, created_by from comment where row_id = ${String(held.ref_name)}`
  return note !== undefined && noteHiddenFrom(note, user)
}

/** The same rule for a list of `table`, whose rows are read from `rel`: comments, or what hangs on them. */
export function hiddenNotesLeftOut(table: string, rel: string, user: string): ReturnType<typeof sql> {
  const reader = viewingAs() ? null : user
  if (table === 'Comment') return sql`(not ${sql(rel)}.only_me or ${sql(rel)}.created_by = ${reader})`
  // One anti-join, never a check per row: history is long.
  return sql`not exists (select 1 from comment note where ${sql(rel)}.ref_table = 'Comment' and note.row_id = ${sql(rel)}.ref_name
    and note.only_me and note.created_by is distinct from ${reader})`
}

/** Whether a saved row must stay inside the platform: a webhook or an email rule would hand it to others. */
export const isPrivateNote = (table: string, row: Row): boolean => table === 'Comment' && row.only_me === true
