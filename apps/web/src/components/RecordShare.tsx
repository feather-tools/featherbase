import { useQueryClient } from '@tanstack/react-query'
import { ShareButton } from '@featherbase/ui-kit'

/** #1661: the kit's Share button on a record's own page in the Admin. Sharing is in the record's history, so that is read again. */
export function RecordShare({ table, name }: { table: string; name: string }) {
  const client = useQueryClient()
  return <ShareButton table={table} row={name} onChange={() => void client.invalidateQueries({ queryKey: ['activity', table, name] })} />
}
