import { Hono } from 'hono'
import { sql } from './db'
import { getDoc, rowCapabilities } from './document'
import { orWhenRefused } from './errors'
import { getMeta } from './meta'
import { boundFetchDoc, isBound } from './sources/dispatch'
import { tableRelation } from './table-engine'
import { storedTable } from './views'
import { who, type Env } from './route-context'

// #1657: the files on one record. Everyone who can open the record sees them, whatever their right to files in
// general, so the record is opened as the caller first and refused as opening it is. Opening a file asks the same
// (file-serving.ts). Adding is /api/upload_file and removing is deleting the File row, each with its own rule.
export const fileRoutes = new Hono<Env>()

fileRoutes.get('/api/files/:table/:row', async (c) => {
  const { table, row } = c.req.param()
  const seen = await getDoc(table, row, who(c))
  const base = await storedTable(table)
  const kept = await inHiddenColumns(base, row, seen)
  const files = await sql`
    select row_id, file_name, file_url, is_private, thumbnail_url from file
    where ref_table = ${base} and ref_name = ${row}
    order by created_at, row_id`
  // Whether this person may remove each one, by the checks the removal itself runs.
  const mayRemove = (id: string) => orWhenRefused(async () => (await rowCapabilities('File', id, who(c))).delete, () => false)
  const answer = []
  for (const file of files) if (!kept.has(String(file.file_url))) answer.push({ ...file, may_remove: await mayRemove(String(file.row_id)) })
  return c.json({ files: answer })
})

/** The files a record keeps in its own columns that this reader may not read (`seen`: the record as they read it):
 *  the column's restriction covers the file in it. */
async function inHiddenColumns(table: string, row: string, seen: Record<string, unknown>): Promise<Set<string>> {
  const meta = await getMeta(table)
  const hidden = meta.columns.filter((f) => f.column_type.startsWith('Attach') && !Object.hasOwn(seen, f.column_name)).map((f) => f.column_name)
  if (!hidden.length) return new Set()
  if (meta.kind === 'settings') {
    const values = await sql`select value from single_value where table_name = ${table} and field in ${sql(hidden)}`
    return new Set(values.map((v) => String(v.value)))
  }
  const stored = isBound(meta) ? await boundFetchDoc(meta, row)
    : (await sql`select ${sql(hidden)} from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${row}`)[0]
  return new Set(hidden.map((column) => String(stored?.[column])))
}
