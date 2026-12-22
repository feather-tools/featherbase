// UI-017: a row's tags in the Admin. The component is the UI kit's (#1653), the same one a package's page shows;
// here it reads and writes through the Admin's api.
import { PlatformProvider, Tags as KitTags } from '@featherbase/ui-kit'
import { api } from '../lib/api'

export function Tags({ table, name, readOnly = false }: { table: string; name: string; readOnly?: boolean }) {
  return <PlatformProvider calls={api}><KitTags table={table} row={name} readOnly={readOnly} /></PlatformProvider>
}
