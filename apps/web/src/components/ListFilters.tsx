import type { ComponentProps } from 'react'
import { UNSEEN_ROW, type ListFilter as Filter } from 'shared'
import { LinkedTitle } from '../lib/row-name'
import { useLinkTitle } from '../lib/relations'
import { LinkControl } from './LinkControl'
import type { ColumnDef, TableMeta } from '../lib/meta'
import { useI18n } from '../lib/i18n'
import { useSettings } from '../lib/settings'
import {
  AddFilterRow, FilterChips as KitFilterChips, FilterWords as KitFilterWords, ListSearch, RecordLink, StandardFilters as KitStandardFilters,
  filterValueLabel, hasFieldBoxes, heldByBoxes, searchColumn, type FilterWording,
} from '@featherbase/ui-kit'

export type { Filter }
export { ListSearch, filterValueLabel, hasFieldBoxes, heldByBoxes, searchColumn }

/** The list's own boxes (Search and the field boxes) are the UI kit's (#1665); the Admin's link boxes pick a row by
 *  its name with the Admin's own picker, and a choice reads in the person's language. */
export function StandardFilters(props: { meta: TableMeta; filters: Filter[]; onChange: (filters: Filter[]) => void }) {
  const { t } = useI18n()
  return <KitStandardFilters {...props} translate={t} linkBox={({ field, value, onChange, className, testId }) => (
    <LinkControl field={field as ColumnDef} value={value} onChange={onChange} className={className} common={{ 'data-testid': testId }} forFilter />
  )} />
}

/** #1289: the record a chip names, as a link that opens it; plain words only where the viewer may not open it. */
function ChipRecord({ table, rowId }: { table: string; rowId: string }) {
  const title = useLinkTitle(table, rowId)
  if (title.state === 'loading') return <span className="text-ink-subtle">…</span>
  if (title.state === 'unreadable') return <RecordLink table={table} rowId={rowId} name={UNSEEN_ROW} canOpen={false} />
  return <RecordLink table={table} rowId={rowId} name={title.title} />
}

/** How the Admin words a filter: in the person's language, with the instance's display settings, and a record by the
 *  titles it batches for the whole page. */
function useAdminWording(): FilterWording {
  const { t } = useI18n()
  const settings = useSettings()
  return {
    translate: t,
    settings,
    record: ({ table, rowId, asLink }) => (asLink ? <ChipRecord table={table} rowId={rowId} /> : <LinkedTitle table={table} rowId={rowId} />),
  }
}

/** One filter as a person reads it (#792): the UI kit's words (#1665), as the Admin words them. */
export function FilterWords({ meta, filter, asLink = false }: { meta: TableMeta | undefined; filter: Filter; asLink?: boolean }) {
  return <KitFilterWords meta={meta} filter={filter} asLink={asLink} {...useAdminWording()} />
}

/** #1289: the list's active filters as big chips: the UI kit's (#1665), as the Admin words them. */
export function FilterChips(props: Omit<ComponentProps<typeof KitFilterChips>, keyof FilterWording> & { meta: TableMeta }) {
  return <KitFilterChips {...props} {...useAdminWording()} />
}

/** Add filter: the UI kit's row (#1665), with the Admin's link picker. */
export function FilterBar(props: Omit<ComponentProps<typeof AddFilterRow>, keyof FilterWording | 'linkBox'> & { meta: TableMeta }) {
  return (
    <AddFilterRow {...props} {...useAdminWording()}
      linkBox={({ field, value, onChange, className, testId }) => (
        <LinkControl field={field as ColumnDef} value={value} onChange={onChange} className={className}
          common={{ 'aria-label': 'Filter value', 'data-testid': testId }} forFilter />
      )} />
  )
}
