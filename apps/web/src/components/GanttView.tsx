// UI-022: the Admin's timeline. The timeline is the UI kit's (#1663), the same one a package's page shows; it reads and
// saves through the Admin's client (lib/api.ts names it for the kit) and asks the server which bars this person may
// stretch. The heading and the way back to the list stay the Admin's.
import { Link as RouterLink, useNavigate } from '@tanstack/react-router'
import { Timeline, buttonClasses } from '@featherbase/ui-kit'

export function GanttView({ table }: { table: string }) {
  const navigate = useNavigate()
  return (
    <Timeline
      table={table}
      onOpen={(href) => void navigate({ href })}
      title={<h1 className="text-xl font-semibold text-ink">{table} — Gantt</h1>}
      actions={
        <RouterLink to="/featherbase/admin/table/$table" params={{ table }} search={{ filters: undefined }} className={buttonClasses()} data-testid="gantt-to-list">
          List view
        </RouterLink>
      }
    />
  )
}
