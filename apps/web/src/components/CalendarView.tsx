// UI-021: the Admin's calendar. The calendar is the UI kit's (#1663), the same one a package's page shows; it reads and
// saves through the Admin's client (lib/api.ts names it for the kit) and asks the server which events this person may
// move. The heading and the way back to the list stay the Admin's.
import { Link as RouterLink, useNavigate } from '@tanstack/react-router'
import { Calendar, buttonClasses } from '@featherbase/ui-kit'

export function CalendarView({ table }: { table: string }) {
  const navigate = useNavigate()
  return (
    <Calendar
      table={table}
      onOpen={(href) => void navigate({ href })}
      title={<h1 className="text-xl font-semibold text-ink">{table} — Calendar</h1>}
      actions={
        <RouterLink to="/featherbase/admin/table/$table" params={{ table }} search={{ filters: undefined }} className={buttonClasses()} data-testid="cal-to-list">
          List view
        </RouterLink>
      }
    />
  )
}
