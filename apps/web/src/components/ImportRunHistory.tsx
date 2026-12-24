import { useState } from 'react'
import { ImportHistory } from '@featherbase/ui-kit/import'
import { buttonClasses, usePlatformChange } from '@featherbase/ui-kit'
import { PurgeDialog, tableCanPurge } from './PurgeDialog'
import { useIsSystemManager } from '../lib/session'
import { useMeta } from '../lib/meta'

// RVT-J1.1's second entry point: a wizard opened from a Table's list (the
// ?table= preselect) shows that Table's recent runs, each with its undo. The
// list and the undo are the kit's (#1667), the same as on an app's page.
export { RevertControl } from '@featherbase/ui-kit/import'

export function RunHistory({ table }: { table: string }) {
  // #859: a System Manager may delete the rows a run added, permanently.
  const isSystemManager = useIsSystemManager()
  const meta = useMeta(table)
  const canPurge = isSystemManager && tableCanPurge(meta.data)
  const changed = usePlatformChange()
  const [purgeRun, setPurgeRun] = useState<string | null>(null)
  return (
    <>
      {purgeRun && (
        <PurgeDialog table={table} runId={purgeRun} onClose={() => setPurgeRun(null)}
          onDone={() => { setPurgeRun(null); void changed(`list:${table}`) }} />
      )}
      <ImportHistory table={table} extra={(run, idx) => canPurge && !run.reverted_at && run.added_there > 0 && (
        <button className={buttonClasses({ variant: 'danger' })} onClick={() => setPurgeRun(run.run_id)} data-testid={`iw-run-purge-${idx}`}>
          Delete its rows permanently
        </button>
      )} />
    </>
  )
}
