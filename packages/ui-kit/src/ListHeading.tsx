// A list's column heading: a click sorts by the column, a second click reverses it (#1665: the UI kit's, so the
// Admin's list and a package page's list sort alike).
import { kindOfColumnType, columnJustifyClasses, headCellClasses } from './TableLook'
import type { ListSort } from './list-columns'
import { OneLine } from './OneLine'

// #1015: the row's name stays in view, so it may not take the whole window. Flex
// keeps its Retired badge beside the link rather than clipped with it.
export const NAME_CLIP = 'flex max-w-64 items-center [&>a]:min-w-0 [&>a]:truncate'

/** The sort a click on `field` asks for: ascending, or the other way round when the list is sorted by it already. */
export function nextSort(shown: ListSort | null | undefined, field: string): ListSort {
  return shown?.field === field ? { field, dir: shown.dir === 'asc' ? 'desc' : 'asc' } : { field, dir: 'asc' }
}

/** One column's heading. `first`: the column that names each row, which stays in view as the table scrolls. */
export function SortHeading({ column, first, sort, onSort }: {
  column: { column_name: string; label: string; column_type: string }
  first: boolean
  sort: ListSort | null | undefined
  onSort: (field: string) => void
}) {
  const kind = kindOfColumnType(column.column_type)
  return (
    <th className={headCellClasses({ kind, className: `p-0 ${first ? 'sticky left-0 z-[3]' : ''}` })}>
      <button
        className={`flex h-9 w-full items-center px-3 font-medium text-ink-subtle hover:text-ink ${columnJustifyClasses(kind)}`}
        data-testid={`col-${column.column_name}`}
        onClick={() => onSort(column.column_name)}
      >
        {/* The sort arrow sits outside the clip, so it always shows. */}
        <OneLine className={first ? NAME_CLIP : 'max-w-80'}>{column.label}</OneLine>
        {sort?.field === column.column_name && <span className="shrink-0 whitespace-pre">{sort.dir === 'asc' ? ' ↑' : ' ↓'}</span>}
      </button>
    </th>
  )
}
