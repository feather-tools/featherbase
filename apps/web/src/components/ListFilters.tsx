import { useState, type ReactNode } from 'react'
import { choiceLabel, type ListFilter as Filter } from 'shared'
import { LinkedTitle } from '../lib/row-name'
import { UNSEEN_ROW, useLinkTitle } from '../lib/relations'
import { LinkControl } from './LinkControl'
import { NO_COLUMN_TYPES, type ColumnDef, type TableMeta } from '../lib/meta'
import { NOT_A_LOGIN } from '../lib/not-a-login'
import { useI18n } from '../lib/i18n'
import { formatValue, useSettings, type Settings } from '../lib/settings'
import { FilterChip, ListSearch, RecordLink, StandardFilters as KitStandardFilters, buttonClasses, hasFieldBoxes, heldByBoxes, inputClasses, pillClasses, searchColumn } from '@featherbase/ui-kit'
import { parseChain } from '../lib/linked-filters'
import { LinkedFilterBuilder, LinkedFilterWords, useLinkOptions } from './LinkedFilter'

export type { Filter }
export { ListSearch, hasFieldBoxes, heldByBoxes, searchColumn }

// Deliberately WITHOUT 'related' (NAV-002): the free-text value input cannot
// author a relationship spec. Relationship filters are built by Linked to… and
// Not linked to… (#1276), or arrive via links, and render as chips.
const OPS = ['=', '!=', 'like', '>', '<', '>=', '<='] as const
// #1196: no value or empty text; they take no value. Only the platform's own
// database answers them, so a connected Table's list does not offer them.
const BLANK_OPS = ['is blank', 'is not blank'] as const
const isBlankOp = (op: string) => (BLANK_OPS as readonly string[]).includes(op)
// #1276: the two Add filter choices that follow a link rather than test a column.
const LINKED = '__linked_to'
const NOT_LINKED = '__not_linked_to'

// A value's box in the Add filter row suits its column, where the condition can use it (#1019).
const NUMBER_TYPES = new Set(['Int', 'Float', 'Currency', 'Percent'])
function filterBoxKind(col: import('../lib/meta').ColumnDef | undefined, op: string) {
  const exact = op === '=' || op === '!='
  if (!col || op === 'like') return 'text'
  if (exact && col.column_type === 'Reference' && col.reference_table) return 'link'
  if (exact && col.column_type === 'Choice') return 'choice'
  if (col.column_type === 'Date') return 'date'
  if (col.column_type === 'Datetime') return 'datetime-local'
  if (NUMBER_TYPES.has(col.column_type)) return 'number'
  return 'text'
}

/** The list's own boxes (Search and the field boxes) are the UI kit's (#1665); the Admin's link boxes pick a row by
 *  its name with the Admin's own picker, and a choice reads in the person's language. */
export function StandardFilters(props: { meta: TableMeta; filters: Filter[]; onChange: (filters: Filter[]) => void }) {
  const { t } = useI18n()
  return <KitStandardFilters {...props} translate={t} linkBox={({ field, value, onChange, className, testId }) => (
    <LinkControl field={field as ColumnDef} value={value} onChange={onChange} className={className} common={{ 'data-testid': testId }} forFilter />
  )} />
}

// Chips must stay readable for non-scalar filter values: a 'related'
// relationship filter (NAV-002) names its target, long in-lists truncate.
export function filterValueLabel(op: string, value: unknown): string {
  if ((op === 'related' || op === 'not related') && value && typeof value === 'object' && !Array.isArray(value)) {
    const spec = value as { table?: string; via?: string }
    return spec.via ? `${spec.table ?? ''} via ${spec.via}` : String(spec.table ?? '')
  }
  if (Array.isArray(value))
    return value.length > 3
      ? `${value.slice(0, 3).map(String).join(', ')} +${value.length - 3}`
      : value.map(String).join(', ')
  return String(value)
}

// #1289: a filter's value reads as the list's cells show it: dates in the instance's format (DD-Mon-YYYY),
// figures with their precision; a Check reads Yes or No, as a record's page says it.
const TYPED_VALUES = new Set(['Check', 'Date', 'Datetime', 'Currency', 'Float'])
const TRUE_WORDS = new Set(['1', 'true', 'yes'])
function readable(columnType: string, value: unknown, settings: Settings): unknown {
  if (Array.isArray(value)) return value.map((v) => readable(columnType, v, settings))
  if (columnType === 'Check') return value === true || TRUE_WORDS.has(String(value).toLowerCase()) ? 'Yes' : 'No'
  return formatValue(columnType, value, settings) || value
}

/** #1289: the record a chip names, as a link that opens it; plain words only where the viewer may not open it. */
function ChipRecord({ table, rowId }: { table: string; rowId: string }) {
  const title = useLinkTitle(table, rowId)
  if (title.state === 'loading') return <span className="text-ink-subtle">…</span>
  if (title.state === 'unreadable') return <RecordLink table={table} rowId={rowId} name={UNSEEN_ROW} canOpen={false} />
  return <RecordLink table={table} rowId={rowId} name={title.title} />
}

/** One filter as a person reads it (#792): its column as the list's heading
 *  names it, and a link compared with one row reads as that row's title. */
export function FilterWords({ meta, filter, asLink = false }: {
  meta: import('../lib/meta').TableMeta | undefined
  filter: Filter
  /** #1289: a record it names is a link that opens it (a chip); false inside another control (a Recent button). */
  asLink?: boolean
}) {
  const { t } = useI18n()
  const settings = useSettings()
  const [column, op, value] = filter
  // #1276: a Linked to chain reads as its steps, each with its count.
  const chain = meta && parseChain(filter)
  if (chain) return <LinkedFilterWords chain={chain} />
  const col = meta?.columns.find((c) => c.column_name === column)
  const label = column === 'row_id' ? 'Row ID' : t(col?.label ?? column)
  const linked =
    col?.column_type === 'Reference' && col.reference_table && (op === '=' || op === '!=') &&
    (typeof value === 'string' || typeof value === 'number') && String(value) !== ''
  // #1242 (verifier, round 3): a "%words%" pattern, as Search writes, reads
  // "contains words" rather than its wildcards; other patterns stay as written.
  const contains = (op === 'like' || op === 'not like') && typeof value === 'string' && /^%[^%_]+%$/.test(value)
  if (contains) return <>{label} {op === 'like' ? 'contains' : 'does not contain'} {(value as string).slice(1, -1)}</>
  // #1276: an exact match reads as the path bar names it, "Site: Bayside".
  return (
    <>
      {label}{op === '=' ? ': ' : ` ${op}`}{isBlankOp(op) || op === '=' ? null : ' '}
      {isBlankOp(op) ? null : linked ? (asLink
          ? <ChipRecord table={col.reference_base ?? col.reference_table!} rowId={String(value)} />
          : <LinkedTitle table={col.reference_base ?? col.reference_table!} rowId={String(value)} />)
        : (op === '=' || op === '!=') && col?.column_type === 'Choice' ? choiceLabel(String(value), col.choice_labels, t)
        : col && TYPED_VALUES.has(col.column_type) && !(op === 'like' || op === 'not like') ? filterValueLabel(op, readable(col.column_type, value, settings))
        : filterValueLabel(op, value)}
    </>
  )
}

export function FilterBar({
  meta,
  filters,
  onChange,
  onLinkedAdded,
  chips = true,
}: {
  meta: import('../lib/meta').TableMeta
  filters: Filter[]
  onChange: (filters: Filter[]) => void
  /** #1276: a Linked to filter was added; the list closes its Add filter row. */
  onLinkedAdded?: () => void
  /** #1289: false when the page shows the chips in its own filter row. */
  chips?: boolean
}) {
  const { t } = useI18n()
  const fields = [
    { fieldname: 'row_id', label: 'Row ID' },
    ...meta.columns
      .filter((f) => !NO_COLUMN_TYPES.has(f.column_type) && !f.hidden)
      .map((f) => ({ fieldname: f.column_name, label: f.label ?? f.column_name })),
  ]
  const [field, setField] = useState('row_id')
  const [op, setOp] = useState<string>('=')
  const [value, setValue] = useState('')
  const column = meta.columns.find((c) => c.column_name === field)
  const kind = filterBoxKind(column, op)
  // #1276: the Tables this list links to; a connected Table follows only its own
  // links within its source, and cannot ask for rows NOT linked.
  const links = useLinkOptions(meta.name)
  const linked = field === LINKED || field === NOT_LINKED

  const ops: readonly string[] = meta.data_source ? OPS : [...OPS, ...BLANK_OPS]
  function add() {
    if (isBlankOp(op)) return onChange([...filters, [field, op, null]])
    if (!value.trim()) return
    const v = op === 'like' ? `%${value.trim()}%` : value.trim()
    onChange([...filters, [field, op, v]])
    setValue('')
  }

  return (
    <div className="mb-3">
      <div className="flex flex-wrap items-center gap-2">
        <select
          value={field}
          onChange={(e) => { setField(e.target.value); setValue('') }}
          aria-label="Filter by field"
          data-testid="filter-field"
          className={inputClasses('max-w-[10rem]')}
        >
          {fields.map((f) => (
            <option key={f.fieldname} value={f.fieldname}>
              {f.label}
            </option>
          ))}
          {links.options.length > 0 && (
            <optgroup label="Links">
              <option value={LINKED}>Linked to…</option>
              {!meta.data_source && <option value={NOT_LINKED}>Not linked to…</option>}
            </optgroup>
          )}
        </select>
        {!linked && <>
        <select
          value={op}
          onChange={(e) => {
            if (filterBoxKind(column, e.target.value) !== kind) setValue('')
            setOp(e.target.value)
          }}
          aria-label="Filter condition"
          data-testid="filter-op"
          className={inputClasses('max-w-[10rem]')}
        >
          {ops.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
        {isBlankOp(op) ? null : kind === 'link' ? (
          <LinkControl
            key={field}
            field={column!}
            value={value}
            onChange={(v) => setValue(String(v ?? ''))}
            className={inputClasses('max-w-[10rem]')}
            common={{ 'aria-label': 'Filter value', 'data-testid': 'filter-value' }}
            forFilter
          />
        ) : kind === 'choice' ? (
          <select
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label="Filter value"
            data-testid="filter-value"
            className={inputClasses('max-w-[20rem]')}
          >
            <option value="">Choose a value</option>
            {(column!.choices ?? '').split('\n').filter(Boolean).map((raw) => (
              <option key={raw} value={raw}>{choiceLabel(raw, column!.choice_labels, t)}</option>
            ))}
          </select>
        ) : <input
          type={kind}
          step={kind === 'number' ? 'any' : undefined}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Value"
          aria-label="Filter value"
          data-testid="filter-value"
          className={inputClasses('max-w-[10rem]')}
          {...NOT_A_LOGIN}
        />}
        <button
          onClick={add}
          data-testid="filter-add"
          className={buttonClasses()}
        >
          Add
        </button>
        </>}
      </div>
      {linked && (
        <LinkedFilterBuilder
          key={field}
          meta={meta}
          listFilters={filters}
          negate={field === NOT_LINKED}
          onAdd={(f) => {
            onChange([...filters, f])
            setField('row_id')
            onLinkedAdded?.()
          }}
        />
      )}
      {chips && <FilterChips meta={meta} filters={filters} onChange={onChange} className="mt-2" />}
    </div>
  )
}

/** #1289: the list's active filters as big chips, each with a round ✕, then Clear All Filters when more than one
 *  is on. They sit in the list's one filter row; filters come back on the next visit (#1228), so one control takes
 *  them all off. */
export function FilterChips({ meta, filters, onChange, held, picked, onSaveView, onClearAll, flow, className }: {
  meta: import('../lib/meta').TableMeta
  filters: Filter[]
  onChange: (filters: Filter[]) => void
  /** #1289: the filters a visible box already shows (heldByBoxes): they get no chip. */
  held?: Set<number>
  /** #1289 option C: the filters Quick Filter picked, by index: one green chip per picked value. */
  picked?: Map<number, { key: string; name: string; words: import('react').ReactNode; onRemove: () => void }[]>
  /** #1289 option C: Save As View beside the chips. */
  onSaveView?: () => void
  /** #1289 option C: Clear All Filters in place of `onChange([])` (panel picks clear without a step of the walk). */
  onClearAll?: () => void
  /** The chips keep together as one line beside the filters: the box never shrinks
   *  below its chips, so it moves down whole rather than splitting (board A). */
  flow?: boolean
  className?: string
}) {
  const { t } = useI18n()
  if (!filters.length) return null
  const nameOf = ([column]: Filter) => (column === 'row_id' ? 'Row ID' : t(meta.columns.find((c) => c.column_name === column)?.label ?? String(column)))
  return (
    <div className={`flex flex-wrap items-center gap-2 ${flow ? 'max-w-full flex-[1_0_auto]' : ''} ${className ?? ''}`} data-testid="filter-chips">
      {filters.map((f, i) => held?.has(i) ? null : picked?.has(i) ? picked.get(i)!.map((chip) => (
        <FilterChip key={`${i}\u0000${chip.key}`} name={chip.name} onRemove={chip.onRemove} tone="picked">{chip.words}</FilterChip>
      )) : (
        <FilterChip key={i} name={nameOf(f)} onRemove={() => onChange(filters.filter((_, j) => j !== i))}>
          <FilterWords meta={meta} filter={f} asLink />
        </FilterChip>
      ))}
      {filters.length > 1 && (
        <button
          type="button"
          onClick={() => (onClearAll ? onClearAll() : onChange([]))}
          data-testid="filter-clear-all"
          className="min-h-control text-sm font-medium text-action underline-offset-2 hover:underline"
        >
          Clear All Filters
        </button>
      )}
      {onSaveView && (
        <button
          type="button"
          onClick={onSaveView}
          data-testid="filter-save-view"
          className="min-h-control text-sm font-medium text-action underline-offset-2 hover:underline"
        >
          Save As View
        </button>
      )}
    </div>
  )
}
