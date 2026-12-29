import { sql } from './db'
import { rowCapabilities } from './document'
import { orWhenRefused } from './errors'
import { filesSeenOn } from './file-columns'
import { shownInPlace } from './file-serving'
import { storedTable } from './views'

/** The files on a record its caller has already opened, oldest first: those this person may see, and which of them they
 *  may remove. `in_column`: it was chosen for a column of the record, and shows there too. */
export async function recordFiles(table: string, row: string, user: string) {
  const base = await storedTable(table)
  // #1751: never one put in a column this person may not read, whether or not it is there still.
  const seen = await filesSeenOn(base, row, user)
  const files = await sql`
    select row_id, file_name, file_url, is_private, thumbnail_url, ref_column, mime_type, created_by, created_at from file
    where ref_table = ${base} and ref_name = ${row}
    order by created_at, row_id`
  // Whether this person may remove each one, by the checks the removal itself runs.
  const mayRemove = (id: string) => orWhenRefused(async () => (await rowCapabilities('File', id, user)).delete, () => false)
  const answer = []
  for (const { ref_column, mime_type, ...file } of files) if (seen({ ...file, ref_column })) answer.push({
    ...file, row_id: String(file.row_id), created_by: String(file.created_by), in_column: ref_column != null, shown_in_place: shownInPlace(mime_type), may_remove: await mayRemove(String(file.row_id)),
  })
  return answer
}
