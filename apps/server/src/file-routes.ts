import { Hono } from 'hono'
import { sql } from './db'
import { getDoc, rowCapabilities } from './document'
import { orWhenRefused } from './errors'
import { filesSeenOn } from './file-columns'
import { shownInPlace } from './file-serving'
import { storedTable } from './views'
import { who, type Env } from './route-context'

// #1657: the files on one record. Everyone who can open the record sees them, whatever their right to files in
// general, so the record is opened as the caller first and refused as opening it is. Opening a file asks the same
// (file-serving.ts). Adding is /api/upload_file and removing is deleting the File row, each with its own rule.
export const fileRoutes = new Hono<Env>()

fileRoutes.get('/api/files/:table/:row', async (c) => {
  const { table, row } = c.req.param()
  await getDoc(table, row, who(c))
  const base = await storedTable(table)
  // #1751: never one put in a column this person may not read, whether or not it is there still.
  const seen = await filesSeenOn(base, row, who(c))
  const files = await sql`
    select row_id, file_name, file_url, is_private, thumbnail_url, ref_column, mime_type from file
    where ref_table = ${base} and ref_name = ${row}
    order by created_at, row_id`
  // Whether this person may remove each one, by the checks the removal itself runs.
  const mayRemove = (id: string) => orWhenRefused(async () => (await rowCapabilities('File', id, who(c))).delete, () => false)
  const answer = []
  for (const { ref_column, mime_type, ...file } of files) if (seen({ ...file, ref_column })) answer.push({ ...file, shown_in_place: shownInPlace(mime_type), may_remove: await mayRemove(String(file.row_id)) })
  return c.json({ files: answer })
})
