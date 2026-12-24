import { StarButton } from '@featherbase/ui-kit'
import { useRowTitle } from '../lib/row-titles'
import { useStarChange, useTableStars } from '../lib/stars'

/** #1650: this person's star on one record, on its row and beside its title. `table` is the stored Table, never a view. */
export function RowStar({ table, rowId, name, size }: { table: string; rowId: string; name: string; size?: 'row' | 'title' }) {
  const stars = useTableStars(table)
  const change = useStarChange()
  return (
    <StarButton size={size} name={name} on={stars.has(rowId)} disabled={!stars.ready && !stars.retry} onRetry={stars.retry}
      onChange={(on) => change.star({ table, row_id: rowId, title: name }, on)} />
  )
}

/** The star beside a record's title on its page, named by the same title. */
export function RecordStar({ table, rowId }: { table: string; rowId: string }) {
  return <RowStar size="title" table={table} rowId={rowId} name={useRowTitle(table, rowId) ?? rowId} />
}
