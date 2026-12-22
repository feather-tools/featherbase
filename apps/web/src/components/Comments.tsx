// #1654: a record's comments and history in the Admin. The component is the UI kit's, the same one a package's page
// shows; it reads and writes through the Admin's client. Values read as the rest of the Admin shows them (#421).
import { Comments as KitComments } from '@featherbase/ui-kit'
import { useChangeFormat } from '../lib/change-format'

export function Comments({ table, name }: { table: string; name: string }) {
  return <KitComments table={table} row={name} format={useChangeFormat(table, 'nothing')} />
}
