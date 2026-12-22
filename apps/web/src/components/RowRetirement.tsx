// #859 (ADR 0019), #1660: a record's retirement in the Admin. The parts are the UI kit's, the same a package's page
// shows; these give them the Admin's names for the Table and the record, and refresh the Admin's own reads.
import { canRetire } from 'shared'
import { useQueryClient } from '@tanstack/react-query'
import { RetireDialog as KitRetireDialog, RetiredNotice as KitRetiredNotice, useReactivate } from '@featherbase/ui-kit'
import { RowTitle } from '../lib/row-titles'
import { useTableLabel } from '../lib/meta'

export { RetiredBadge } from '@featherbase/ui-kit'

/** Whether a Table's rows can be retired: the server's own rule. */
export const tableCanRetire = canRetire

/** What a retire or reactivate changes in the Admin's reads: the row, its list, its history, its advice. */
function useRefreshAfterRetirement(table: string, name: string) {
  const queryClient = useQueryClient()
  return () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['doc', table] }),
    queryClient.invalidateQueries({ queryKey: ['list', table] }),
    queryClient.invalidateQueries({ queryKey: ['activity', table, name] }),
    queryClient.invalidateQueries({ queryKey: ['row-capabilities'] }),
    // #959: the Recent chips over the list ask again whether it is retired.
    queryClient.invalidateQueries({ queryKey: ['recent-strip-rows', table] }),
  ])
}

/** "Retired <when> by <who> — <why>", under a retired row's heading. */
export function RetiredNotice({ row, table }: { row: Record<string, unknown>; table: string }) {
  return <KitRetiredNotice table={table} row={String(row.row_id ?? '')} record={row} />
}

/** Asks for the reason, then retires the row. `onRetired` runs once it is retired and the row is read again. */
export function RetireDialog({ table, name, onClose, onSubmit, onRetired }: {
  table: string; name: string; onClose: () => void; onSubmit?: () => void; onRetired?: () => void
}) {
  const refresh = useRefreshAfterRetirement(table, name)
  return <KitRetireDialog table={table} row={name} kind={useTableLabel(table)} name={<RowTitle table={table} rowId={name} />}
    onClose={onClose} onSubmit={onSubmit} onRetired={async () => { await refresh(); onRetired?.() }} />
}

/** Puts a retired row back in use. */
export function useReactivateRow(table: string, name: string) {
  const reactivate = useReactivate(table, name)
  const refresh = useRefreshAfterRetirement(table, name)
  return async () => { await reactivate(); await refresh() }
}
