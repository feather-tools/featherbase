// The kit's controls, one entry for each type of column (#1988). The Admin's form lays its own link picker and
// sub-table grid over these (apps/web/src/components/form-controls.tsx).
import { Fragment } from 'react'
import { choiceLabel, NOT_A_LOGIN } from 'shared'
import { AttachControl } from './AttachControl'
import { statusHue, tagClasses } from './Chip'
import { controlRegistry, type ColumnCellProps, type ControlSet, type EditControlProps, type FilterBoxProps, type FilterCondition, type ReadOnlyControlProps } from './control-registry'
import { recipe } from './cx'
import { formatValue } from './display-values'
import { Dropdown } from './Dropdown'
import { growingClasses, inputClasses, Select } from './Field'
import { Indicator, isSourceColumn } from './Indicator'
import { PersonPicker, RecordPicker } from './RecordPicker'

// ---- In a form

const TextBox = ({ value, onChange, className, inputProps }: EditControlProps) =>
  <input type="text" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} className={className} {...inputProps} />

const TickBox = ({ value, onChange, inputProps }: EditControlProps) => (
  // On a touch screen the label around the box (no text of its own, so the field's name is unchanged) is the
  // thumb-sized target.
  <label className="inline-flex cursor-pointer items-center">
    <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="size-4 pointer-coarse:size-5" {...inputProps} />
  </label>
)

const ChoiceBox = ({ column, value, onChange, className, inputProps, translate }: EditControlProps) => (
  <Dropdown value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={recipe(className, 'pr-9')} {...inputProps}>
    <option value="" />
    {(column.choices ?? '').split('\n').filter(Boolean).map((o) => (
      <option key={o} value={o} data-dot={statusHue(o) ?? undefined}>{choiceLabel(o, column.choice_labels, translate)}</option>
    ))}
  </Dropdown>
)

const DateBox = ({ value, onChange, className, inputProps }: EditControlProps) =>
  <input type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.target.value || null)} className={className} {...inputProps} />

const DatetimeBox = ({ value, onChange, className, inputProps }: EditControlProps) => (
  <input type="datetime-local" value={value ? toLocalDatetime(String(value)) : ''}
    onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} className={className} {...inputProps} />
)

const NumberBox = ({ value, onChange, className, inputProps }: EditControlProps) =>
  <input type="number" value={value == null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} className={className} {...inputProps} />

const LongTextBox = ({ value, onChange, className, inputProps }: EditControlProps) =>
  <textarea value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} rows={4} className={growingClasses(className)} {...inputProps} />

const JsonBox = ({ value, onChange, inputProps }: EditControlProps) => (
  <textarea value={typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2)}
    onChange={(e) => onChange(e.target.value)} rows={4} className={growingClasses(inputClasses('font-mono'))} {...inputProps} />
)

function LinkBox({ column, value, onChange, className, inputProps, translate }: EditControlProps) {
  // A link to a row of any Table needs its Table chosen first, which only the whole form knows.
  if (column.table_column || !column.reference_table)
    return <input type="text" className={className} {...inputProps} disabled value={value == null ? '' : String(value)} placeholder="Choose its Table first" />
  const picked = (next: string | null) => onChange(next)
  const props = { value, onChange: picked, name: column.column_name, label: translate(column.label ?? column.column_name), className, inputProps }
  return column.reference_table === 'Person'
    ? <PersonPicker {...props} />
    : <RecordPicker table={column.reference_table} {...props} />
}

/** The value as the instance writes it, which a native box can't. */
const FormattedBox = ({ column, value, className, inputProps, settings }: ReadOnlyControlProps) =>
  <input type="text" readOnly value={formatValue(column.column_type, value, settings)} className={className} {...inputProps} />

/** An ISO instant as a datetime-local box shows it, in this browser's time. */
function toLocalDatetime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ---- In a list

const words = ({ text }: ColumnCellProps) => text

// #1348: a choice is a chip; where a row came from (spec 12) is the shared tag, never a category tint.
const choiceCell = ({ column, value, text }: ColumnCellProps) =>
  isSourceColumn(column.column_name) ? <span className={tagClasses()}>{text}</span> : <Indicator value={String(value)} label={text} />

// ---- In a list's Add filter

const typed = (type: string, step?: string) => function TypedFilter({ value, onChange, onEnter }: FilterBoxProps) {
  return (
    <input
      type={type}
      step={step}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.key === 'Enter' && onEnter()}
      data-finish-button=""
      placeholder="Value"
      aria-label="Filter value"
      data-testid="filter-value"
      className={inputClasses('max-w-[10rem]')}
      {...NOT_A_LOGIN}
    />
  )
}
/** Words to look for: what any column takes with `like`, and the Row ID always. */
export const WordsFilter = typed('text')
const DateFilter = typed('date')
const DatetimeFilter = typed('datetime-local')
const NumberFilter = typed('number', 'any')

const ChoiceFilter = ({ column, value, onChange, translate }: FilterBoxProps) => (
  <Select value={value} onChange={(e) => onChange(e.target.value)} aria-label="Filter value" data-testid="filter-value" className="max-w-[20rem]">
    <option value="">Choose a value</option>
    {(column!.choices ?? '').split('\n').filter(Boolean).map((raw) => (
      <option key={raw} value={raw} data-dot={statusHue(raw) ?? undefined}>{choiceLabel(raw, column!.choice_labels, translate)}</option>
    ))}
  </Select>
)

const LinkFilter = ({ column, value, onChange, linkBox }: FilterBoxProps) => (
  <Fragment key={column!.column_name}>
    {linkBox!({ field: column!, value, onChange: (v) => onChange(String(v ?? '')), className: inputClasses('max-w-[10rem]'), testId: 'filter-value' })}
  </Fragment>
)

const isExact = ({ op }: FilterCondition) => op === '=' || op === '!='

// ---- The registry

const text: ControlSet = { edit: TextBox, cell: words, filter: () => WordsFilter }
const longText: ControlSet = { ...text, edit: LongTextBox, wide: true }
const number: ControlSet = { ...text, edit: NumberBox, filter: () => NumberFilter }
const attached: ControlSet = { ...text, edit: AttachControl }
const formatted = { readOnly: FormattedBox, formatted: true }

/** The kit's own control for every type of column. Lay your own over it with `extend`, and hand that to `ColumnControl`. */
export const columnControls = controlRegistry(new Map<string, ControlSet>([
  ['Data', text],
  ['Text', longText],
  ['Long Text', longText],
  ['JSON', { ...longText, edit: JsonBox }],
  ['Check', { ...text, edit: TickBox }],
  ['Choice', { edit: ChoiceBox, cell: choiceCell, filter: (on) => (isExact(on) ? ChoiceFilter : WordsFilter) }],
  ['Int', number],
  ['Float', { ...number, ...formatted }],
  ['Currency', { ...number, ...formatted }],
  // No Table can have one; Add filter has always known it as a number.
  ['Percent', { ...text, filter: () => NumberFilter }],
  ['Date', { ...text, ...formatted, edit: DateBox, filter: () => DateFilter }],
  ['Datetime', { ...text, ...formatted, edit: DatetimeBox, filter: () => DatetimeFilter }],
  ['Reference', { ...text, edit: LinkBox, filter: (on) => (isExact(on) && on.column.reference_table && on.linkBox ? LinkFilter : WordsFilter) }],
  ['Attach', attached],
  ['Attach Image', attached],
]), text)
