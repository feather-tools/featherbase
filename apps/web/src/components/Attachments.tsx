// FILE-002: a record's files in the Admin. The component is the UI kit's (#1657), the same one a package's page shows;
// it reads and writes through the Admin's client (lib/api.ts names it for the kit) and asks the server what this person
// may do. `readOnly`: the Table does not offer files.
import { Files } from '@featherbase/ui-kit'

export function Attachments({ table, name, readOnly = false }: { table: string; name: string; readOnly?: boolean }) {
  return <Files table={table} row={name} readOnly={readOnly} />
}
