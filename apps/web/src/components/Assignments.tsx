// EML-006 / UI-017: who a row is assigned to, in the Admin. The component is the UI kit's (#1658), the same one a
// package's page shows; it asks the server what this person may do. `readOnly`: the Table does not offer assigning.
import { Assignments as KitAssignments } from '@featherbase/ui-kit'

export function Assignments({ table, name, readOnly }: { table: string; name: string; readOnly: boolean }) {
  return <KitAssignments table={table} row={name} readOnly={readOnly} />
}
