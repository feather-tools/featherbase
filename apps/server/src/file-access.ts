import { sql } from './db'
import { getDoc } from './document'
import { orWhenRefused } from './errors'
import { getMeta } from './meta'
import { assertPermission } from './permissions'
import { tableRelation } from './table-engine'

export interface FilePlace { row_id?: unknown; ref_table?: unknown; ref_name?: unknown; created_by?: unknown }

/** #1735: a sub-table row has no standing of its own, so what is on one is on the record the row is on. */
export async function recordOf(table: string, row: string): Promise<{ table: string; row: string }> {
  const meta = await getMeta(table)
  if (meta.kind !== 'sub_table') return { table, row }
  const [line] = await sql`select parenttype, parent from ${sql(await tableRelation(table))} where ${sql(meta.row_key)} = ${row}`
  return line?.parenttype && line.parent ? { table: String(line.parenttype), row: String(line.parent) } : { table, row }
}

/** The record a file is on, or nothing while it is on none. */
export async function recordOfFile(file: FilePlace) {
  return file.ref_table && file.ref_name ? recordOf(String(file.ref_table), String(file.ref_name)) : null
}

/**
 * Whether this person may open a private file; refused if not. One on a record opens as the record does. One on none
 * opens for whoever may read the File row, and (#1735) for the person who uploaded it for a Table, while they may still
 * read that Table: the form they chose it on shows it before the save puts it on the record. Answers which, because a
 * link that works on its own would outlive an uploader's access.
 */
export async function assertMayOpenFile(file: FilePlace, user: string): Promise<'access' | 'uploader'> {
  const record = await recordOfFile(file)
  if (record) {
    await getDoc(record.table, record.row, user)
    return 'access'
  }
  const byFileAccess = () => getDoc('File', String(file.row_id), user).then(() => 'access' as const)
  if (!file.ref_table || file.created_by !== user) return byFileAccess()
  return orWhenRefused(byFileAccess, async () => {
    await assertPermission(user, String(file.ref_table), 'read')
    return 'uploader' as const
  })
}
