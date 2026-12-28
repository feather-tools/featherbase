import { getDoc } from './document'
import { AppError, orWhenRefused } from './errors'
import { maySeeFile, recordOf } from './file-columns'
import { assertPermission } from './permissions'
import { refusalSubject } from './refusals'

export interface FilePlace { row_id?: unknown; ref_table?: unknown; ref_name?: unknown; ref_column?: unknown; file_url?: unknown; created_by?: unknown }

/** The record a file is on, or nothing while it is on none. */
export async function recordOfFile(file: FilePlace) {
  return file.ref_table && file.ref_name ? recordOf(String(file.ref_table), String(file.ref_name)) : null
}

/**
 * Whether this person may open a private file; refused if not. One on a record opens as the record does, and
 * (#1751) only to someone who may read the column it was put in. One on none
 * opens for whoever may read the File row, and (#1735) for the person who uploaded it for a Table, while they may still
 * read that Table: the form they chose it on shows it before the save puts it on the record. Answers which, because a
 * link that works on its own would outlive an uploader's access.
 */
export async function assertMayOpenFile(file: FilePlace, user: string): Promise<'access' | 'uploader'> {
  const record = await recordOfFile(file)
  if (record) {
    await getDoc(record.table, record.row, user)
    if (!(await maySeeFile({ ...file }, user)))
      throw new AppError('PermissionError', `${refusalSubject(user)} have read permission on the column this file is in.`)
    return 'access'
  }
  const byFileAccess = () => getDoc('File', String(file.row_id), user).then(() => 'access' as const)
  if (!file.ref_table || file.created_by !== user) return byFileAccess()
  return orWhenRefused(byFileAccess, async () => {
    await assertPermission(user, String(file.ref_table), 'read')
    return 'uploader' as const
  })
}
