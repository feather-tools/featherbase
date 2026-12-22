// UI-020: the Admin's board. The board is the UI kit's (#1663), the same one a package's page shows; it reads and
// saves through the Admin's client (lib/api.ts names it for the kit) and asks the server which cards this person may
// move. The heading, the group-by switch and the way back to the list stay the Admin's.
import { Link as RouterLink, useNavigate } from '@tanstack/react-router'
import { Board, buttonClasses, inputClasses } from '@featherbase/ui-kit'
import { useI18n } from '../lib/i18n'

export function KanbanView({
  table,
  groupBy,
  onGroupByChange,
}: {
  table: string
  groupBy?: string
  onGroupByChange?: (field: string | undefined) => void
}) {
  const { t } = useI18n()
  const navigate = useNavigate()

  return (
    <Board
      table={table}
      groupBy={groupBy}
      translate={t}
      onOpen={(href) => void navigate({ href })}
      title={<h1 className="text-xl font-semibold text-ink">{table} — Kanban</h1>}
      // Drawn from the board's own read of the choices, so the switch arrives with the columns.
      actions={(choices, field) => <>
        <label className="flex items-center gap-2 text-sm text-ink-muted">
          Group by
          <select
            value={field}
            onChange={(e) => onGroupByChange?.(e.target.value)}
            className={inputClasses('w-44')}
            data-testid="kanban-groupby"
          >
            {choices.map((f) => (
              <option key={f.column_name} value={f.column_name}>
                {f.label ?? f.column_name}
              </option>
            ))}
          </select>
        </label>
        <RouterLink
          to="/featherbase/admin/table/$table"
          params={{ table }}
          search={{ filters: undefined }}
          className={buttonClasses()}
          data-testid="kanban-to-list"
        >
          List view
        </RouterLink>
      </>}
    />
  )
}
