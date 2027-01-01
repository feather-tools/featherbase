// #859 (ADR 0019), #1660: a record's retirement in the Admin. The parts are the UI kit's, the same an app's page
// shows; these give them the Admin's names for the Table and the record, and refresh the Admin's own reads.
import { canRetire } from 'shared'
import { useQueryClient } from '@tanstack/react-query'
import { RetiredNotice as KitRetiredNotice, useDeletedNotice, useReactivate } from '@featherbase/ui-kit'

export { RetiredBadge } from '@featherbase/ui-kit'

/** Whether a Table's rows can be retired: the server's own rule. */
export const tableCanRetire = canRetire

/** What a retire or reactivate changes in the Admin's reads: the row, its list, its history, its advice. */
function useRefreshAfterRetirement(table: string, name: string) {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['doc', table] }),
    queryClient.invalidateQueries({ queryKey: ['list', table] }),
    queryClient.invalidateQueries({ queryKey: ['row-capabilities'] }),
    // #959: the Recent chips over the list ask again whether it is retired.
    queryClient.invalidateQueries({ queryKey: ['recent-strip-rows', table] }),
    // #1966: and so do the places to go back to, which leave a deleted row out.
    queryClient.invalidateQueries({ queryKey: ['row-title', table] }),
  ])
}

/** "Deleted <when> by <who>", under a deleted row's heading. */
export function RetiredNotice({ row, table, word }: { row: Record<string, unknown>; table: string; word?: 'Deleted' | 'Retired' }) {
  return <KitRetiredNotice table={table} row={String(row.row_id ?? '')} record={row} word={word} />
}

/** Says that rows were deleted and offers Undo, which refreshes the Admin's reads once they are back (#1966). */
export function useSayDeleted(table: string) {
  const say = useDeletedNotice()
  const refresh = useRefreshAfterRetirement(table, '')
  return (rows: { id: string; name: string }[]) => say(table, rows, refresh)
}

/** Puts a deleted row back in use. */
export function useReactivateRow(table: string, name: string) {
  const reactivate = useReactivate(table, name)
  const refresh = useRefreshAfterRetirement(table, name)
  return async () => { await reactivate(); await refresh() }
}
