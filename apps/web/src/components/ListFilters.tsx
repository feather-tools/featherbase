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
import { parseChain } from '../lib/linked-filters'
import { LinkedFilterBuilder, LinkedFilterWords, useLinkOptions } from './LinkedFilter'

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

/** How the Admin words a filter: in the person's language, with the instance's display settings, a record by the
 *  titles it batches for the whole page, and a Linked to… chain as its steps, each with its count (#1276). */
function useAdminWording(meta: TableMeta | undefined): FilterWording {
  const { t } = useI18n()
  const settings = useSettings()
  return {
    translate: t,
    settings,
    record: ({ table, rowId, asLink }) => (asLink ? <ChipRecord table={table} rowId={rowId} /> : <LinkedTitle table={table} rowId={rowId} />),
    own: (filter) => {
      const chain = meta && parseChain(filter)
      return chain ? <LinkedFilterWords chain={chain} /> : undefined
    },
  }
}

/** One filter as a person reads it (#792): the UI kit's words (#1665), as the Admin words them. */
export function FilterWords({ meta, filter, asLink = false }: { meta: TableMeta | undefined; filter: Filter; asLink?: boolean }) {
  return <KitFilterWords meta={meta} filter={filter} asLink={asLink} {...useAdminWording(meta)} />
}

/** #1289: the list's active filters as big chips: the UI kit's (#1665), as the Admin words them. */
export function FilterChips(props: Omit<ComponentProps<typeof KitFilterChips>, keyof FilterWording> & { meta: TableMeta }) {
  return <KitFilterChips {...props} {...useAdminWording(props.meta)} />
}

/** Add filter: the UI kit's row (#1665), with the Admin's link picker and its Linked to… and Not linked to… (#1276). */
export function FilterBar({ meta, ...props }: Omit<ComponentProps<typeof AddFilterRow>, keyof FilterWording | 'linkBox' | 'linked'> & { meta: TableMeta }) {
  // #1276: the Tables this list links to; a connected Table follows only its own
  // links within its source, and cannot ask for rows NOT linked.
  const links = useLinkOptions(meta.name)
  return (
    <AddFilterRow meta={meta} {...props} {...useAdminWording(meta)}
      linkBox={({ field, value, onChange, className, testId }) => (
        <LinkControl field={field as ColumnDef} value={value} onChange={onChange} className={className}
          common={{ 'aria-label': 'Filter value', 'data-testid': testId }} forFilter />
      )}
      linked={{
        offered: links.options.length > 0,
        canNegate: !meta.data_source,
        builder: ({ negate, onAdd }) => <LinkedFilterBuilder key={String(negate)} meta={meta} listFilters={props.filters} negate={negate} onAdd={onAdd} />,
      }} />
  )
}
