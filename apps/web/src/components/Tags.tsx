// UI-017: a row's tags in the Admin. The component is the UI kit's (#1653), the same one a package's page shows; it
// reads and writes through the Admin's client (lib/api.ts names it for the kit) and asks the server what this person
// may do on the row. `readOnly`: the Table does not offer tags.
import { Tags as KitTags } from '@featherbase/ui-kit'

export function Tags({ table, name, readOnly = false }: { table: string; name: string; readOnly?: boolean }) {
  return <KitTags table={table} row={name} readOnly={readOnly} />
}
