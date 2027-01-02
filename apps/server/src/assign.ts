import { actionTransaction } from './action-transaction'
import { saveDoc } from './document'
import { writeNotices } from './notices'

// EML-006 / UI-017: the write side of assigning a row to a user — a ToDo
// in their task list plus a notice in their bell, both or neither. Shared by the /api/assign endpoint and Assignment Rules.

export async function createAssignment(
  table: string,
  name: string,
  assignTo: string,
  assignedBy: string,
  description?: string,
): Promise<string> {
  return actionTransaction(async () => {
    const todo = await saveDoc(
      'ToDo',
      {
        allocated_to: assignTo,
        ref_table: table,
        reference_name: name,
        description: description ?? `Assigned ${table} ${name}`,
        // NOTE: ToDo's own open/closed state — kept apart from the
        // generic `submission_status` (draft/submitted/cancelled), a reserved
        // STANDARD_COLUMNS name every Table gets.
        todo_status: 'Open',
      },
      assignedBy,
    )
    await writeNotices([{ to: assignTo, by: assignedBy, kind: 'Assigned', record: { table, row_id: name } }])
    return todo.row_id as string
  })
}
