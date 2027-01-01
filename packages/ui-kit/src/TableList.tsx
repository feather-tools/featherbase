// #1665: the list of one Table, as the Admin draws it, on any app's page: the columns the Table's list
// arrangement and the person's own give it, its sort, its Search and field boxes, and its pages. A page places it
// with the Table's name and declares nothing else:
//
//   <TableList table="pantry.item" />
//
// It reads through the page's PlatformCalls (platform.ts), so the server decides which rows and columns the person
// sees; it never filters what the server answered. Its filters, sort and page live in the page's own address under
// the list's own names (`list.filters`, `list.sort`, `list.page`), leaving the page's path and other parameters alone,
// so a reload, Back or a shared link shows the same list. The person's sort and filters are remembered for them on
// the Table, in the same place the Admin's list keeps them, so the two open alike.
//
// #1410: a page may take pieces off the list and add to it:
//
//   <TableList table="pantry.item" without={['bulk', 'views']} where={[['status', '!=', 'Done']]}
//     rowActions={(row) => <Button …>Mark Done</Button>} extraColumns={[{ label: 'Days Left', value: daysLeft }]} />
//
// A list made to a page's own shape opens the way the page says, for everyone: what a person last chose on the
// Admin's list of the same Table neither shapes it nor is changed by it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LIST_STATUSES, canRetire, choiceLabel, keepsDeleted, parseFilters, rowDisplayTitle, UNSEEN_ROW, type ListFilter as Filter, type ListPiece, type ListStatus, type TableViewSettings } from 'shared'
import { BulkBar, SelectAllRows, SelectRow, useRowSelection } from './BulkBar'
import { Button } from './Button'
import { panelClasses } from './Card'
import { tagClasses } from './Chip'
import { Indicator, isSourceColumn } from './Indicator'
import { cellText, type DisplaySettings } from './display-values'
import { EmptyState } from './EmptyState'
import { useFitToWindow } from './fit-to-window'
import { fmtCount } from './format'
import { ChevronDown } from './icons'
import { listDefaultsWith, listDiffers, listFields, listOrder, namedColumns, viewColumns, type ColumnArrangement, type ListColumn, type ListSort, type ListTableMeta } from './list-columns'
import { AddFilterRow, FilterChips } from './ListFilterChips'
import { ListSearch, StandardFilters, hasFieldBoxes, heldByBoxes, type LinkFilterBox } from './ListFilterBoxes'
import { NAME_CLIP, SortHeading, nextSort } from './ListHeading'
import { ListPager } from './ListPager'
import { ListTotal, summableColumn } from './ListTotal'
import { MENU_GROUP_CLASSES } from './Menu'
import { Notice } from './Notice'
import { MoreColumnsHint, OneLine, useMoreToTheRight } from './OneLine'
import { storeOf, usePlatform, usePlatformRead } from './platform'
import { useRowTitles, type RowRef } from './platform-reads'
import { QuickFilterBeside, useQuickFilter } from './QuickFilter'
import { RecordLink } from './RecordLink'
import { RecordPicker } from './RecordPicker'
import { RetiredBadge } from './Retirement'
import { NameAndTags, tagClick, usePresentTags } from './RowTags'
import { ResetViewItem, SaveViewItem, SavedViewsBar } from './SavedViews'
import { isRowsReadOnly, type RowsWritableMeta } from './rows-read-only'
import { Segmented } from './Segmented'
import { cellClasses, headCellClasses, kindOfColumnType, RowDensityContext, TABLE_CLASSES } from './TableLook'
import { ViewsMenu } from './ViewsMenu'

const PAGE = 20

/** What the person keeps for themselves on a Table's list (`/api/user_settings/<table>`), as far as this list reads it. */
interface OwnSettings { sort?: ListSort | null; shownCols?: unknown; hiddenCols?: unknown; filters?: unknown; status?: unknown; compact?: unknown; narrowOpen?: unknown }

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])

/** A sort as the address holds it: "<column> asc" or "<column> desc". */
function sortOf(raw: string | null): ListSort | null {
  const [field, dir] = (raw ?? '').split(' ')
  return field && (dir === 'asc' || dir === 'desc') ? { field, dir } : null
}

/** A page as the address holds it: a whole number of 1 or more, else the first page. */
function pageOf(raw: string | null): number {
  const page = Math.floor(Number(raw))
  return Number.isSafeInteger(page) && page >= 1 ? page : 1
}

/** The list's own part of the page's address. `filters` is null until the address names them (a bare open). */
function useListAddress(name: string, fresh: boolean) {
  const [search, setSearch] = useState(() => {
    if (fresh) {
      // What the address says is about the Table shown here before.
      const kept = new URLSearchParams(location.search)
      for (const part of ['filters', 'sort', 'page']) kept.delete(`${name}.${part}`)
      history.replaceState(history.state, '', `${location.pathname}${kept.size ? `?${kept}` : ''}${location.hash}`)
    }
    return location.search
  })
  useEffect(() => {
    const moved = () => setSearch(location.search)
    window.addEventListener('popstate', moved)
    return () => window.removeEventListener('popstate', moved)
  }, [])
  const params = new URLSearchParams(search)
  const key = (part: string) => `${name}.${part}`
  const filters = params.get(key('filters'))
  /** Sets (or, with null, takes out) the list's own parameters, and nothing else of the address. A change of the
   *  filters is a step Back undoes; a sort or a page replaces the address. */
  function write(parts: Record<string, string | null>, how: 'push' | 'replace') {
    const next = new URLSearchParams(location.search)
    for (const [part, value] of Object.entries(parts)) {
      if (value === null) next.delete(key(part))
      else next.set(key(part), value)
    }
    const query = next.toString()
    const href = `${location.pathname}${query ? `?${query}` : ''}${location.hash}`
    if (how === 'push') history.pushState(history.state, '', href)
    else history.replaceState(history.state, '', href)
    setSearch(location.search)
  }
  return {
    filters: filters === null ? null : parseFilters(filters),
    /** The page as the address wrote it, to write back whole when it isn't. */
    pageAsWritten: params.get(key('page')),
    sort: sortOf(params.get(key('sort'))),
    page: pageOf(params.get(key('page'))),
    write,
  }
}

/** The names of the rows the shown links point at, as the platform answers them for this person: null for a row they
 *  may not read, none while its name is on its way. */
export function useLinkNames(refs: RowRef[]): Map<string, string | null> {
  const titles = useRowTitles(refs)
  return new Map(refs.flatMap((ref, i) => (titles[i] === undefined ? [] : [[`${ref.table}\u0000${ref.row_id}`, titles[i]] as const])))
}

const LAYOUT = new Set(['Section Break', 'Column Break', 'Sub-table'])
/** Every column the person may read that holds a value on the row itself. */
const readableColumns = (meta: (ListTableMeta & { readable_columns?: string[] }) | undefined): string[] =>
  (meta?.columns ?? []).filter((column) => !LAYOUT.has(column.column_type) && (!meta?.readable_columns || meta.readable_columns.includes(column.column_name))).map((column) => column.column_name)

const blank = (value: unknown) => value == null || value === ''

/** A link column's filter box: the platform's picker (#1670), which offers only the rows this person may read. */
export const pickerBox: LinkFilterBox = ({ field, value, onChange, className, testId }) => (
  <RecordPicker table={field.reference_table ?? ''} rowsTable={field.reference_base ?? field.reference_table ?? ''} value={value}
    onChange={(picked) => onChange(picked)} name={field.column_name} label={field.label ?? field.column_name}
    placeholder={`Reference: ${field.reference_table ?? ''}`} className={className} inputProps={{ 'data-testid': testId }} forFilter />
)

/** The Table a link column points into, for this row (#881: a link to a row of any Table names it in another column). */
export function linkTable(column: ListColumn, row: Record<string, unknown>): string | null {
  if (column.table_column) return blank(row[column.table_column]) ? null : String(row[column.table_column])
  return column.column_type === 'Reference' ? column.reference_base ?? column.reference_table ?? null : null
}

type ListRow = Record<string, unknown>
/** What a page changes about the platform's list. */
export interface TableListShape {
  /** The pieces to draw the list without. */
  without?: readonly ListPiece[]
  /** Conditions the list always keeps: the person sees no chip for them and can't take them off. */
  where?: readonly Filter[]
  /** The columns to show, in this order, instead of the Table's own. */
  columns?: readonly string[]
  /** How the list is sorted until the person sorts it. */
  sort?: ListSort
  /** The page's own columns, after the Table's. `value` is given the whole row, as far as the person may read it. */
  extraColumns?: readonly { label: string; value: (row: ListRow) => ReactNode }[]
  /** The page's own buttons on each row, at its end. */
  rowActions?: (row: ListRow) => ReactNode
  /** Draws no panel of its own: the page has one already. */
  plain?: boolean
}
const shaped = (shape: TableListShape) => Object.values(shape).some((part) => (Array.isArray(part) ? part.length > 0 : part !== undefined))

/** One Table's list, the same as the Admin's, for an app's page. `name`: the list's part of the page's address,
 *  for a page that places two lists. */
export function TableList({ table, name = 'list', ...shape }: { table: string; name?: string } & TableListShape) {
  // A page may turn its list to another Table (tabs): that is another list, with its own choices, saves and address.
  const first = useRef(table)
  const turned = useRef(false)
  if (first.current !== table) turned.current = true
  return <OneTableList key={`${name}\u0000${table}`} table={table} name={name} fresh={turned.current} shape={shape} />
}

function OneTableList({ table, name, fresh, shape }: { table: string; name: string; fresh: boolean; shape: TableListShape }) {
  // #1410: a list a page has shaped is the page's, not the person's: nothing is read from or kept in their settings.
  const personal = !shaped(shape)
  const has = (piece: ListPiece) => !shape.without?.includes(piece)
  const always: Filter[] = [...(shape.where ?? [])]
  const calls = usePlatform()
  const at = encodeURIComponent(table)
  const meta = usePlatformRead<ListTableMeta & RowsWritableMeta>(`/api/table/${at}:meta`)
  const display = usePlatformRead<DisplaySettings>('/api/settings')
  const own = usePlatformRead<{ settings: OwnSettings | null }>(personal ? `/api/user_settings/${at}` : null)
  const tableDefault = usePlatformRead<{ default: { settings?: TableViewSettings } | null }>(`/api/table_view_default/${at}`)
  const address = useListAddress(name, fresh)
  const [unsaved, setUnsaved] = useState(false)
  const [addFilterOpen, setAddFilterOpen] = useState(false)
  // Save View… opens the saved views' name form.
  const [namingView, setNamingView] = useState(false)
  // What the person chose here since the page opened, over what they had saved.
  const [chosen, setChosen] = useState<OwnSettings>({})
  const [tableScroll, setTableScroll] = useState<HTMLDivElement | null>(null)
  const moreToTheRight = useMoreToTheRight(tableScroll)
  // #1249: the table fits the window, so its scroll bar and the pager stay in view.
  useFitToWindow(tableScroll)
  const saves = useRef(Promise.resolve())

  // The person's own settings, and the Table's default, decide the first view: the rows wait for both.
  // An answer held from an earlier visit to this list may be old, so the first view waits for the one on its way.
  const ownRead = useRef(false)
  if (!own.loading) ownRead.current = true
  const ownSettled = !personal || ownRead.current && (own.data !== undefined || own.error !== undefined)
  const defaultSettled = tableDefault.data !== undefined || tableDefault.error !== undefined
  const mine: OwnSettings = { ...own.data?.settings, ...chosen }
  const td: TableViewSettings = tableDefault.data?.default?.settings ?? {}
  // #1228: a bare open shows the filters this person last left on, as the Admin's list does; the address then says so.
  const remembered = Array.isArray(mine.filters) ? parseFilters(JSON.stringify(mine.filters)) : []
  const filters = address.filters ?? (ownSettled ? remembered : null)
  const settledAddress = useRef(false)
  useEffect(() => {
    if (settledAddress.current || !ownSettled) return
    settledAddress.current = true
    if (personal && address.filters === null) address.write({ filters: JSON.stringify(remembered) }, 'replace')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ownSettled])

  // #859, #1623: retired rows are left out unless the person asks to see them; Status reads Active, Retired or All,
  // remembered for the person on the Table with their list settings (#1282 A4), as the Admin's list keeps it.
  const retirable = canRetire(meta.data)
  const status: ListStatus = LIST_STATUSES.includes(mine.status as ListStatus) ? mine.status as ListStatus : 'active'
  const withRetired = retirable && status !== 'active'

  const arrangement: Required<ColumnArrangement> = { shownCols: strings(mine.shownCols), hiddenCols: strings(mine.hiddenCols) }
  const defaults = meta.data ? listDefaultsWith(meta.data, td) : new Set<string>()
  const columns = !meta.data ? [] : shape.columns?.length
    ? namedColumns(meta.data, shape.columns)
    : viewColumns(meta.data, arrangement, defaults)
  const added = Boolean(shape.extraColumns?.length || shape.rowActions)
  const compact = typeof mine.compact === 'boolean' ? mine.compact : td.compact ?? false
  const { shownSort, orderBy } = listOrder(meta.data, address.sort ?? mine.sort ?? null, shape.sort ?? td.sort)
  const start = (address.page - 1) * PAGE
  // A page the address names as no whole number of 1 or more is written back as the page shown.
  const pageWritten = address.page > 1 ? String(address.page) : null
  useEffect(() => {
    if (address.pageAsWritten !== null && address.pageAsWritten !== pageWritten) address.write({ page: pageWritten }, 'replace')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address.pageAsWritten, pageWritten])

  const query = new URLSearchParams()
  // Retired's own filter, and the page's, narrow the rows and are never a chip.
  const ownFilters: Filter[] = [...always, ...(retirable && status === 'retired' ? [['retired_at', '!=', null] as Filter] : [])]
  const asked: Filter[] = [...(filters ?? []), ...ownFilters]
  if (asked.length) query.set('filters', JSON.stringify(asked))
  query.set('fields', JSON.stringify([...new Set([...listFields(columns), ...(retirable ? ['retired_at'] : []),
    // The page's own columns and buttons are given the whole row, with the stamp a save of it takes.
    ...(added ? [...readableColumns(meta.data), 'updated_at'] : [])])]))
  if (withRetired) query.set('with_retired', 'true')
  if (has('tags')) query.set('with_tags', 'true')
  if (orderBy) query.set('order_by', orderBy)
  query.set('limit_start', String(start))
  query.set('limit_page_length', String(PAGE))
  const ready = Boolean(meta.data) && ownSettled && defaultSettled && filters !== null
  const list = usePlatformRead<{ data: Record<string, unknown>[]; total: number; tags?: Record<string, string[]>; tag_words?: Record<string, string> }>(ready ? `/api/table/${at}?${query}` : null, { topics: [`list:${table}`], live: { table } })
  const named = usePresentTags(list.data)
  // Quick Filter's numbers are read again with the rows.
  const answers = useRef<{ last?: unknown; n: number }>({ n: 0 })
  if (list.data && list.data !== answers.current.last) answers.current = { last: list.data, n: answers.current.n + 1 }
  const refreshedAt = answers.current.n
  const rows = list.error ? [] : list.data?.data ?? []
  const total = list.data?.total ?? 0
  // UI-012: the rows picked for the bulk bar.
  const scope = JSON.stringify([asked, withRetired, start])
  const { selected, select, toggle } = useRowSelection(scope, list.data && !list.error ? rows.map((r) => String(r.row_id)) : undefined)

  // Rows gone from the last page leave the page past the end: the list goes back to its last page.
  useEffect(() => {
    if (list.data && total > 0 && start >= total) address.write({ page: String(Math.ceil(total / PAGE)) }, 'replace')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, total, start])

  const links = rows.flatMap((row) => columns.flatMap((column) => {
    const into = linkTable(column, row)
    return into && !blank(row[column.column_name]) ? [{ table: into, row_id: String(row[column.column_name]) }] : []
  }))
  const linkNames = useLinkNames(links)

  /** Keeps a choice for this person, in the order it was made. `said`: a failure is said (the sort, as the Admin's
   *  list says it); a filter that wasn't remembered still shows, as the Admin's does. */
  function keep(change: OwnSettings, said: boolean) {
    if (!personal) return
    saves.current = saves.current
      .then(() => calls.put(`/api/user_settings/${at}`, change))
      .then(() => storeOf(calls).saved<{ settings: OwnSettings | null }>(`/api/user_settings/${at}`, (held) => ({ ...held, settings: { ...held.settings, ...change } })))
      .then(() => { if (said) setUnsaved(false) }, () => { if (said) setUnsaved(true) })
  }
  function changeFilters(next: Filter[], how: 'push' | 'replace' = 'push') {
    address.write({ filters: JSON.stringify(next), page: null }, how)
    keep({ filters: next }, false)
  }
  /** A choice of how the list shows, kept for this person as the Admin's list keeps it: not before their saved
   *  settings are here, which then decide it. */
  function choose(change: OwnSettings) {
    if (!ownSettled) return
    setChosen((was) => ({ ...was, ...change }))
    keep(change, true)
  }
  /** Reset to the Table's Default: after every save on its way, so none lands later and brings a choice back. The
   *  filters stay, as in the Admin. */
  async function resetView() {
    if (!personal) { setChosen({}); address.write({ sort: null, page: null }, 'replace'); return }
    const before = chosen
    saves.current = saves.current
      .then(() => calls.post(`/api/user_settings/${at}/reset`, {}))
      .then(() => setUnsaved(false), () => setUnsaved(true))
    await saves.current
    await own.refresh()
    // Only what was chosen before the reset goes: a choice made meanwhile stands.
    setChosen((now) => Object.fromEntries(Object.entries(now).filter(([key, value]) => before[key as keyof OwnSettings] !== value)))
    address.write({ sort: null, page: null }, 'replace')
  }
  function showStatus(next: ListStatus) {
    if (!ownSettled) return
    address.write({ page: null }, 'replace')
    choose({ status: next })
  }
  const quickFilter = useQuickFilter({
    table, meta: meta.data, filters: named(filters ?? []), withRetired, refreshedAt, enabled: filters !== null && has('quick-filter'), tags: has('tags'),
    pageFilters: ownFilters,
    open: mine.narrowOpen === true,
    onOpenChange: (open) => choose({ narrowOpen: open }),
    onChange: (next) => changeFilters(next, 'replace'),
  })
  function sortBy(field: string) {
    const next = nextSort(shownSort, field)
    address.write({ sort: `${next.field} ${next.dir}`, page: null }, 'replace')
    keep({ sort: next }, true)
  }

  if (meta.error) return <p className="text-sm text-negative" data-testid="list-error">{meta.error.message}</p>
  if (!meta.data) return <p className="text-sm text-ink-subtle">Loading…</p>
  const label = meta.data.label?.trim() || table
  // #1289: a filter a box shows has no chip; every other one has, so no filter narrows the list unseen.
  const held = filters ? heldByBoxes(meta.data, filters) : new Set<number>()
  const settings = display.data
  // EDS-13: rows nobody may change here have no boxes and no bar.
  const selectable = has('bulk') && !isRowsReadOnly(meta.data)
  const viewDiffers = ownSettled && listDiffers(meta.data, td, { arrangement, shownSort, compact, status, narrowOpen: mine.narrowOpen === true })
  const density = compact ? 'compact' : 'comfortable'
  // #1276: the column a list totals: money first, then other measures.
  const sumColumn = summableColumn(columns)
  const words = (column: ListColumn, row: Record<string, unknown>): string => {
    const value = row[column.column_name]
    if (column.column_type === 'Choice' && !blank(value)) return choiceLabel(String(value), column.choice_labels)
    return settings ? cellText(value, column.column_type, settings) : blank(value) ? '—' : String(value)
  }
  const nameOf = (row: Record<string, unknown>): string => {
    const lead = columns[0]
    const id = String(row.row_id)
    if (lead.column_name === 'row_id' || blank(row[lead.column_name])) return id
    const into = linkTable(lead, row)
    if (into) {
      const linked = linkNames.get(`${into}\u0000${String(row[lead.column_name])}`)
      // Not to be named to this person: said plainly, since the row's own words would read as this column's value.
      return linked === null ? UNSEEN_ROW : linked ?? rowDisplayTitle(meta.data!, row, id)
    }
    return words(lead, row)
  }
  const cellOf = (column: ListColumn, row: Record<string, unknown>): ReactNode => {
    const into = linkTable(column, row)
    const value = row[column.column_name]
    // #1348: a Choice value is a chip, a source a plain tag, as in the Admin's list.
    if (column.column_type === 'Choice' && !blank(value))
      return isSourceColumn(column.column_name)
        ? <span className={tagClasses()}>{words(column, row)}</span>
        : <Indicator value={String(value)} label={words(column, row)} />
    if (column.column_type === 'Reference' && blank(value)) return null
    if (!into || blank(value)) return words(column, row)
    const linked = String(row[column.column_name])
    const linkedName = linkNames.get(`${into}\u0000${linked}`)
    if (linkedName === undefined) return <span className="text-ink-subtle">…</span>
    // A row the person may not read has no name from the platform: the platform's plain words, never its id.
    return <RecordLink table={into} rowId={linked} name={linkedName ?? UNSEEN_ROW} canOpen={linkedName !== null && 'ask'} />
  }

  const onTag = tagClick(meta.data, filters && named(filters), changeFilters)
  const noRows: ReactNode = list.error ? list.error.message
    : !list.data ? 'Loading…'
    : filters?.length ? (
      <EmptyState
        title="No Rows Match These Filters"
        body="Take a filter off, or clear them all."
        action={<Button onClick={() => changeFilters([])} data-testid="list-empty-clear">Clear All Filters</Button>}
      />
    ) : <EmptyState title="No rows" body={undefined} />

  return (
    // The page's one white panel, as the Admin's list sits on (#1348).
    <div className={shape.plain ? undefined : panelClasses('p-4 sm:px-7 sm:py-6')} data-testid="table-list">
      {unsaved && (
        <div className="mb-3" data-testid="list-settings-error">
          <Notice tone="negative">
            Couldn't save how this list is sorted and which columns show. It will open the old way next time.
          </Notice>
        </div>
      )}
      {filters !== null && has('views') && <SavedViewsBar table={table} filters={filters} onApply={(next) => changeFilters(next)} naming={namingView} onNamingChange={setNamingView} />}
      {/* #1289: the filters (and their chips) wrap inside the left part, so the count and Views keep the first line. */}
      <div className="mb-2 flex flex-wrap items-start gap-2" data-testid="list-filter-row">
        <div className="flex min-w-0 flex-[1_1_20rem] flex-wrap items-end gap-2">
          {filters !== null && (
            <>
              {has('search') && <ListSearch meta={meta.data} filters={filters} onChange={changeFilters} label={label} />}
              {has('filters') && <StandardFilters meta={meta.data} filters={filters} onChange={changeFilters} linkBox={pickerBox} />}
            </>
          )}
          {/* #1623: Status, labelled like the boxes beside it: which rows show by whether they are retired. */}
          {retirable && has('status') && (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs text-ink-subtle" aria-hidden>Status</span>
              <Segmented label="Status" value={status}
                options={[{ value: 'active', label: 'Active' }, { value: 'retired', label: keepsDeleted(meta.data) ? 'Deleted' : 'Retired' }, { value: 'all', label: 'All' }]}
                onChange={showStatus} />
            </div>
          )}
          {filters !== null && (
            <>
              {has('add-filter') && (
                <Button aria-expanded={addFilterOpen} onClick={() => setAddFilterOpen((open) => !open)} data-testid="filter-toggle">
                  Add filter
                  <ChevronDown aria-hidden data-chevron size={18} />
                </Button>
              )}
              {has('quick-filter') && quickFilter.button}
              {/* #1289: the active filters as big chips, in this same row. */}
              <FilterChips meta={meta.data} filters={named(filters)} onChange={changeFilters} held={held} settings={settings} {...quickFilter.chips} onSaveView={filters.length && has('views') ? () => setNamingView(true) : undefined} flow />
            </>
          )}
        </div>
        {/* Level with the boxes' controls, below their labels (a text-xs line and gap-0.5). */}
        <div className={`ml-auto flex max-w-full flex-wrap items-center gap-3 ${filters !== null && hasFieldBoxes(meta.data) ? 'mt-[1.125rem]' : ''}`} data-testid="list-view-tools">
          {has('total') && <span className="text-[13px] text-ink-subtle" data-testid="list-total">{fmtCount(total)} total</span>}
          {has('total') && sumColumn && settings && filters !== null && !withRetired && <ListTotal table={table} filters={[...filters, ...always]} column={sumColumn} settings={settings} />}
          {has('views') && <ViewsMenu compact={compact} onCompact={(next) => choose({ compact: next })}
            columns={{ meta: meta.data, defaults, arrangement, disabled: !ownSettled, onChange: (next) => choose({ ...next }) }}
            more={(close) => Boolean(filters?.length) && <SaveViewItem onSelect={() => { close(); setNamingView(true) }} />}
            after={(close) => viewDiffers && (
              <div role="group" aria-label="Table default" className={MENU_GROUP_CLASSES}>
                <ResetViewItem onSelect={() => { close(); void resetView() }} />
              </div>
            )} />}
        </div>
      </div>
      {filters !== null && addFilterOpen && (
        <AddFilterRow meta={meta.data} filters={filters} onChange={changeFilters} chips={false} settings={settings} linkBox={pickerBox} onLinkedAdded={() => setAddFilterOpen(false)} />
      )}
      {selectable && <BulkBar table={table} scope={scope} meta={meta.data} selected={selected} onSelect={select}
        nameOf={(id) => { const row = rows.find((r) => String(r.row_id) === id); return row ? nameOf(row) : id }} />}
      <QuickFilterBeside panel={quickFilter.panel}>
      <div className="relative">
      <div className="featherbase-scroll overflow-auto" ref={setTableScroll} data-testid="list-table-scroll">
        <table className={`${TABLE_CLASSES} text-sm`}>
          <thead className="sticky top-0 z-[2]">
            <tr>
              {selectable && (
                <th className={headCellClasses({ first: true, className: 'w-8' })}>
                  <SelectAllRows ids={rows.map((r) => String(r.row_id))} selected={selected} onSelect={select} />
                </th>
              )}
              {columns.map((column, i) => <SortHeading key={column.column_name} column={column} first={i === 0} sort={shownSort} onSort={sortBy} />)}
              {shape.extraColumns?.map((column) => <th key={column.label} className={headCellClasses({})}>{column.label}</th>)}
              {/* Takes the spare width, so columns stay as wide as their content. */}
              <td aria-hidden className={headCellClasses({ last: true, className: 'w-full p-0' })} />
              {shape.rowActions && <th className={headCellClasses({ last: true })}><span className="sr-only">Actions</span></th>}
            </tr>
          </thead>
          <RowDensityContext.Provider value={density}>
          <tbody data-testid="list-rows">
            {rows.map((row) => (
              <tr key={String(row.row_id)} className="group" data-row-id={String(row.row_id)}>
                {selectable && (
                  <td className={cellClasses({ density, first: true })}>
                    <SelectRow title={nameOf(row)} selected={selected.has(String(row.row_id))} onToggle={() => toggle(String(row.row_id))} />
                  </td>
                )}
                {columns.map((column, i) => (
                  <td key={column.column_name} className={cellClasses({ kind: kindOfColumnType(column.column_type), density, className: i === 0 ? 'sticky left-0 z-[1] bg-surface' : undefined })}>
                    <NameAndTags tags={i === 0 ? list.data?.tags?.[String(row.row_id)] : undefined} onPick={onTag}>
                    <OneLine className={i === 0 ? NAME_CLIP : 'max-w-80'}>
                      {i === 0
                        ? <>
                            <RecordLink table={table} rowId={String(row.row_id)} name={nameOf(row)} canOpen="ask" />
                            {row.retired_at != null && <RetiredBadge word={keepsDeleted(meta.data) ? 'Deleted' : 'Retired'} className="-my-1 ml-2 shrink-0 align-middle" />}
                          </>
                        : cellOf(column, row)}
                    </OneLine>
                    </NameAndTags>
                  </td>
                ))}
                {shape.extraColumns?.map((column) => <td key={column.label} className={cellClasses({ density })}>{column.value(row)}</td>)}
                <td aria-hidden className={cellClasses({ last: true, density, className: 'p-0' })} />
                {shape.rowActions && <td className={cellClasses({ last: true, density })}><div className="flex justify-end gap-2 whitespace-nowrap">{shape.rowActions(row)}</div></td>}
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td colSpan={columns.length + (selectable ? 2 : 1) + (shape.extraColumns?.length ?? 0) + (shape.rowActions ? 1 : 0)} className={`px-3 py-8 text-center ${list.error ? 'text-negative' : 'text-ink-subtle'}`}
                  data-testid={list.error ? 'list-rows-error' : undefined}>
                  {noRows}
                </td>
              </tr>
            )}
          </tbody>
          </RowDensityContext.Provider>
        </table>
      </div>
      {moreToTheRight && <MoreColumnsHint box={tableScroll} />}
      </div>
      {/* More rows than one page holds are never left out unseen, whatever the page took off. */}
      {(has('pager') || total > PAGE) && <ListPager start={start} pageSize={PAGE} total={total} onStart={(next) => address.write({ page: next > 0 ? String(next / PAGE + 1) : null }, 'replace')} />}
      </QuickFilterBeside>
      {quickFilter.sheet}
    </div>
  )
}
