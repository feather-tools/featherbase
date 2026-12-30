import { Hono } from 'hono'
import { getDoc } from './document'
import { recordFiles } from './record-files'
import { who, type Env } from './route-context'

// #1657: the files on one record. Everyone who can open the record sees them, whatever their right to files in
// general, so the record is opened as the caller first and refused as opening it is. Opening a file asks the same
// (file-serving.ts). Adding is /api/upload_file and removing is deleting the File row, each with its own rule.
export const fileRoutes = new Hono<Env>()

fileRoutes.get('/api/files/:table/:row', async (c) => {
  const { table, row } = c.req.param()
  await getDoc(table, row, who(c))
  return c.json({ files: await recordFiles(table, row, who(c)) })
})
