// A list's filters as a person reads them (#792, #1289): each as a big chip, with Clear All Filters, and the Add filter
// row that makes one. #1665: the UI kit's, so the Admin's list and the list a package's page places show and add
// filters the same way. The Admin adds its own parts through the props: its Linked to… chains, and its own way of
// naming a record a filter names.
import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { choiceLabel, NOT_A_LOGIN, UNSEEN_ROW, type ListFilter as Filter } from 'shared'
import { buttonClasses } from './Button'
import { formatValue, type DisplaySettings } from './display-values'
import { inputClasses } from './Field'
import { FilterChip } from './FilterChip'
import { NO_COLUMN_TYPES, type ListColumnDef, type ListTableMeta } from './list-columns'
import type { LinkFilterBox } from './ListFilterBoxes'
import { usePlatform } from './platform'
import { RecordLink } from './RecordLink'

const same = (text: string) => text

// Chips must stay readable for non-scalar filter values: a 'related'
// relationship filter (NAV-002) names its target, long in-lists truncate.
export function filterValueLabel(op: string, value: unknown): string {
  if ((op === 'related' || op === 'not related') && value && typeof value === 'object' && !Array.isArray(value)) {
    const spec = value as { table?: string; via?: string }
    return spec.via ? `${spec.table ?? ''} via ${spec.via}` : String(spec.table ?? '')
  }
  if (Array.isArray(value))
    return value.length > 3
      ? `${value.slice(0, 3).map(asText).join(', ')} +${value.length - 3}`
      : value.map(asText).join(', ')
  return asText(value)
}

// An address can carry any JSON as a filter's value; one String can't turn into text, such as
// {"toString":1}, is drawn as written rather than breaking the page.
function asText(value: unknown): string {
  try {
    return String(value)
  } catch {
    try {
      return JSON.stringify(value) ?? ''
    } catch {
      return ''
    }
  }
}

// #1196: no value or empty text; they take no value. Only the platform's own
// database answers them, so a connected Table's list does not offer them.
const BLANK_OPS = ['is blank', 'is not blank'] as const
const isBlankOp = (op: string) => (BLANK_OPS as readonly string[]).includes(op)

// #1289: a filter's value reads as the list's cells show it: dates in the instance's format (DD-Mon-YYYY),
// figures with their precision; a Check reads Yes or No, as a record's page says it.
const TYPED_VALUES = new Set(['Check', 'Date', 'Datetime', 'Currency', 'Float'])
const TRUE_WORDS = new Set(['1', 'true', 'yes'])
function readable(columnType: string, value: unknown, settings: DisplaySettings | undefined): unknown {
  if (Array.isArray(value)) return value.map((v) => readable(columnType, v, settings))
  if (columnType === 'Check') return value === true || TRUE_WORDS.has(String(value).toLowerCase()) ? 'Yes' : 'No'
  return (settings && formatValue(columnType, value, settings)) || value
}

/** A row's title, as the platform gives it to this person: undefined while it comes, null when they may not read it. */
function useRowTitle(table: string, rowId: string): string | null | undefined {
  const calls = usePlatform()
  const [answer, setAnswer] = useState<{ key: string; title: string | null }>()
  const key = `${table}\u0000${rowId}`
  useEffect(() => {
    let live = true
    calls.post<{ titles?: { table: string; row_id: string; title: string }[] }>('/api/row_titles', { rows: [{ table, row_id: rowId }] })
      .then((got) => { if (live) setAnswer({ key, title: got?.titles?.find((t) => t.table === table && t.row_id === rowId)?.title ?? null }) })
      .catch(() => { if (live) setAnswer({ key, title: null }) })
    return () => { live = false }
  }, [calls, key, table, rowId])
  return answer?.key === key ? answer.title : undefined
}

/** #1289: the record a filter names, as the platform names it: a link that opens it in a chip, its name inside another
 *  control, and plain words only where the viewer may not open it. */
function NamedRecord({ table, rowId, asLink }: { table: string; rowId: string; asLink: boolean }) {
  const title = useRowTitle(table, rowId)
  if (title === undefined) return <span className="text-ink-subtle">…</span>
  if (!asLink) return <>{title ?? UNSEEN_ROW}</>
  return title === null
    ? <RecordLink table={table} rowId={rowId} name={UNSEEN_ROW} canOpen={false} />
    : <RecordLink table={table} rowId={rowId} name={title} canOpen="ask" />
}

/** How a page words its filters, where it differs from the kit's. */
export interface FilterWording {
  /** A label or choice in the person's language. */
  translate?: (text: string) => string
  /** The instance's display settings, so a date or a figure reads as the list's cells show it. */
  settings?: DisplaySettings
  /** How a record a filter names is shown; the kit's asks the platform for its title. */
  record?: (ref: { table: string; rowId: string; asLink: boolean }) => ReactNode
  /** A filter the page words itself (the Admin's Linked to… chains); undefined for the kit's words. */
  own?: (filter: Filter) => ReactNode | undefined
}

/** One filter as a person reads it (#792): its column as the list's heading
 *  names it, and a link compared with one row reads as that row's title. */
export function FilterWords({ meta, filter, asLink = false, translate: t = same, settings, record, own }: FilterWording & {
  meta: ListTableMeta | undefined
  filter: Filter
  /** #1289: a record it names is a link that opens it (a chip); false inside another control (a Recent button). */
  asLink?: boolean
}) {
  const [column, op, value] = filter
  const owned = own?.(filter)
  if (owned !== undefined) return <>{owned}</>
  const col = meta?.columns.find((c) => c.column_name === column)
  const label = column === 'row_id' ? 'Row ID' : t(col?.label ?? column)
  const linked =
    col?.column_type === 'Reference' && col.reference_table && (op === '=' || op === '!=') &&
    (typeof value === 'string' || typeof value === 'number') && String(value) !== ''
  // #1242 (verifier, round 3): a "%words%" pattern, as Search writes, reads
  // "contains words" rather than its wildcards; other patterns stay as written.
  const contains = (op === 'like' || op === 'not like') && typeof value === 'string' && /^%[^%_]+%$/.test(value)
  if (contains) return <>{label} {op === 'like' ? 'contains' : 'does not contain'} {(value as string).slice(1, -1)}</>
  const recordTable = linked ? col.reference_base ?? col.reference_table! : ''
  // #1276: an exact match reads as the path bar names it, "Site: Bayside".
  return (
    <>
      {label}{op === '=' ? ': ' : ` ${op}`}{isBlankOp(op) || op === '=' ? null : ' '}
      {isBlankOp(op) ? null : linked ? (record
          ? record({ table: recordTable, rowId: String(value), asLink })
          : <NamedRecord table={recordTable} rowId={String(value)} asLink={asLink} />)
        : (op === '=' || op === '!=') && col?.column_type === 'Choice' ? choiceLabel(String(value), col.choice_labels, t)
        : col && TYPED_VALUES.has(col.column_type) && !(op === 'like' || op === 'not like') ? filterValueLabel(op, readable(col.column_type, value, settings))
        : filterValueLabel(op, value)}
    </>
  )
}

/** #1289: the list's active filters as big chips, each with a round ✕, then Clear All Filters when more than one
 *  is on. They sit in the list's one filter row; filters come back on the next visit (#1228), so one control takes
 *  them all off. */
export function FilterChips({ meta, filters, onChange, held, picked, onSaveView, onClearAll, flow, className, ...wording }: FilterWording & {
  meta: ListTableMeta
  filters: Filter[]
  onChange: (filters: Filter[]) => void
  /** #1289: the filters a visible box already shows (heldByBoxes): they get no chip. */
  held?: Set<number>
  /** #1289 option C: the filters Quick Filter picked, by index: one green chip per picked value. */
  picked?: Map<number, { key: string; name: string; words: ReactNode; onRemove: () => void }[]>
  /** #1289 option C: Save As View beside the chips. */
  onSaveView?: () => void
  /** #1289 option C: Clear All Filters in place of `onChange([])` (panel picks clear without a step of the walk). */
  onClearAll?: () => void
  /** The chips keep together as one line beside the filters: the box never shrinks
   *  below its chips, so it moves down whole rather than splitting (board A). */
  flow?: boolean
  className?: string
}) {
  const t = wording.translate ?? same
  if (!filters.length) return null
  const nameOf = ([column]: Filter) => (column === 'row_id' ? 'Row ID' : t(meta.columns.find((c) => c.column_name === column)?.label ?? String(column)))
  return (
    <div className={`flex flex-wrap items-center gap-2 ${flow ? 'max-w-full flex-[1_0_auto]' : ''} ${className ?? ''}`} data-testid="filter-chips">
      {filters.map((f, i) => held?.has(i) ? null : picked?.has(i) ? picked.get(i)!.map((chip) => (
        <FilterChip key={`${i}\u0000${chip.key}`} name={chip.name} onRemove={chip.onRemove} tone="picked">{chip.words}</FilterChip>
      )) : (
        <FilterChip key={i} name={nameOf(f)} onRemove={() => onChange(filters.filter((_, j) => j !== i))}>
          <FilterWords meta={meta} filter={f} asLink {...wording} />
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

// Deliberately WITHOUT 'related' (NAV-002): the free-text value input cannot
// author a relationship spec. Relationship filters are built by Linked to… and
// Not linked to… (#1276), or arrive via links, and render as chips.
const OPS = ['=', '!=', 'like', '>', '<', '>=', '<='] as const
// #1276: the two Add filter choices that follow a link rather than test a column.
const LINKED = '__linked_to'
const NOT_LINKED = '__not_linked_to'

// A value's box in the Add filter row suits its column, where the condition can use it (#1019).
const NUMBER_TYPES = new Set(['Int', 'Float', 'Currency', 'Percent'])
function filterBoxKind(col: ListColumnDef | undefined, op: string, linkBox: boolean) {
  const exact = op === '=' || op === '!='
  if (!col || op === 'like') return 'text'
  if (exact && col.column_type === 'Reference' && col.reference_table && linkBox) return 'link'
  if (exact && col.column_type === 'Choice') return 'choice'
  if (col.column_type === 'Date') return 'date'
  if (col.column_type === 'Datetime') return 'datetime-local'
  if (NUMBER_TYPES.has(col.column_type)) return 'number'
  return 'text'
}

/** #1276: a page's way to add a filter that follows a link (the Admin's Linked to… and Not linked to…). */
export interface LinkedFilterAdding {
  /** Whether the Table links anywhere, so the choices are offered. */
  offered: boolean
  /** Not linked to… is offered too (only the platform's own database answers it). */
  canNegate: boolean
  /** The row that builds the filter, once one of the two is chosen. */
  builder: (adding: { negate: boolean; onAdd: (filter: Filter) => void }) => ReactNode
}

/** Add filter: a column, a condition and a value, then Add. */
export function AddFilterRow({ meta, filters, onChange, onLinkedAdded, chips = true, translate: t = same, linkBox, linked, ...wording }: FilterWording & {
  meta: ListTableMeta
  filters: Filter[]
  onChange: (filters: Filter[]) => void
  /** #1276: a Linked to filter was added; the list closes its Add filter row. */
  onLinkedAdded?: () => void
  /** #1289: false when the page shows the chips in its own filter row. */
  chips?: boolean
  /** The value box for a link column; without one, a link column takes typed words. */
  linkBox?: LinkFilterBox
  /** #1276: Linked to… and Not linked to…, where the page offers them. */
  linked?: LinkedFilterAdding
}) {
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
  const kind = filterBoxKind(column, op, Boolean(linkBox))
  const following = field === LINKED || field === NOT_LINKED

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
          {linked?.offered && (
            <optgroup label="Links">
              <option value={LINKED}>Linked to…</option>
              {linked.canNegate && <option value={NOT_LINKED}>Not linked to…</option>}
            </optgroup>
          )}
        </select>
        {!following && <>
        <select
          value={op}
          onChange={(e) => {
            if (filterBoxKind(column, e.target.value, Boolean(linkBox)) !== kind) setValue('')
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
          <Fragment key={field}>
            {linkBox!({ field: column!, value, onChange: (v) => setValue(String(v ?? '')), className: inputClasses('max-w-[10rem]'), testId: 'filter-value' })}
          </Fragment>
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
      {following && linked?.builder({
        negate: field === NOT_LINKED,
        onAdd: (f) => {
          onChange([...filters, f])
          setField('row_id')
          onLinkedAdded?.()
        },
      })}
      {chips && <FilterChips meta={meta} filters={filters} onChange={onChange} className="mt-2" translate={t} {...wording} />}
    </div>
  )
}
