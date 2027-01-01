// #1952: merging one person's record into another, as row actions on Person. The Admin's dialog and an assistant
// (list_table_actions, run_table_action) both come through here, so there is one set of checks.
//   GET  /api/table/Person/<closed>:merge_preview?into=<kept>
//   POST /api/table/Person/<closed>:merge_into   { into: <kept> }
//   POST /api/table/Person/<closed>:undo_merge
//   GET  /api/table/Person/<id>:merges
import { AppError } from '../errors'
import { registerRowAction } from '../actions'
import { actionTransaction } from '../action-transaction'
import { mergePeople, mergeState, previewMerge, undoMerge } from '../person-merge'

function assertPerson(table: string): void {
  if (table !== 'Person') throw new AppError('NotFoundError', `No such action for ${table}`)
}

const into = (args: Record<string, unknown>) => (typeof args.into === 'string' ? args.into.trim() : '')

registerRowAction('merge_preview', {
  effect: 'read',
  description: 'Person only. Compare this person\'s record with another before merging it away: args { into: the id of the person to keep }. '
    + 'Answers both records side by side, what would move, which one Featherbase suggests keeping, and why it would be refused. Changes nothing.',
  handler: ({ table, name, args, user }) => {
    assertPerson(table)
    return previewMerge(user.row_id, name, into(args))
  },
})

registerRowAction('merge_into', {
  effect: 'write',
  description: 'Person only. Merge this person\'s record into another: args { into: the id of the person to keep }. Every way of signing in, role, '
    + 'share and record that named this person moves to the kept one; this record stays, switched off, and leads to it. Needs the right to merge people. '
    + 'Run merge_preview first and ask your person before this. undo_merge takes it back.',
  handler: ({ table, name, args, user }) => {
    assertPerson(table)
    return actionTransaction(() => mergePeople(user.row_id, name, into(args)))
  },
})

registerRowAction('undo_merge', {
  effect: 'write',
  description: 'Person only. Undo the merge that closed this person\'s record: it is switched back to what it was and gets back what the merge moved, '
    + 'as far as that has not changed since. Answers with what could not be put back.',
  handler: ({ table, name, user }) => {
    assertPerson(table)
    return actionTransaction(() => undoMerge(user.row_id, name))
  },
})

registerRowAction('merges', {
  effect: 'read',
  description: 'Person only. Whether you may merge this person\'s record, and the record it was merged into, if it was.',
  handler: ({ table, name, user }) => {
    assertPerson(table)
    return mergeState(user.row_id, name)
  },
})
