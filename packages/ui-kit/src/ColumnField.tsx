// The field for any column of a Table (#1670), as the Admin's form draws it, for any app's page: its label, a
// required mark, its description, the control for its type and the server's error. Naming the Table and the column is
// enough: the Table's details are read through the page's own client. The Admin's form draws the same control inside
// what only the Admin shows (glossary help, a setting from the instance's file, an unlinked source, System Settings'
// formatting).
import { useId, type ReactNode } from 'react'
import { DISPLAY_DEFAULTS } from 'shared'
import { columnControls } from './column-controls'
import type { ControlRegistry, EditControlProps, KitColumn } from './control-registry'
import { inputClasses, labelClasses } from './Field'
import { WaitsNote, waitsFor } from './needs-column'
import { formatValue, type DisplaySettings } from './display-values'
import { usePlatformRead } from './platform'

export interface ColumnControlProps extends Omit<EditControlProps, 'inputProps' | 'className' | 'translate'> {
  /** The box's own attributes: its id, what labels and describes it. */
  inputProps?: Record<string, unknown>
  className?: string
  /** The page's own words for the platform's: a choice's label and the column's name. */
  translate?: (text: string) => string
  /** The page's own layer over the kit's controls (`columnControls.extend`). Only its `edit` takes effect here today. */
  controls?: ControlRegistry
}

const same = (text: string) => text

/** The control for a column's type, alone, for a page that draws its own label. */
export function ColumnControl({ inputProps = {}, className = inputClasses(), translate = same, controls = columnControls, ...props }: ColumnControlProps) {
  const { column } = props
  const Edit = controls.of(column.column_type).edit
  const common = { ...inputProps, disabled: Boolean(column.read_only) || Boolean(inputProps.disabled), 'data-field': column.column_name, 'data-fieldtype': column.column_type }
  return <Edit {...props} inputProps={common} className={className} translate={translate} />
}

interface ColumnFieldProps {
  table: string
  column: string
  value: unknown
  onChange: (value: unknown) => void
  /** What the server said is wrong with this column's value. */
  error?: ReactNode
  row?: string
  className?: string
  private?: boolean
  /** The values of the row the field is part of: with them, a field that needs another column waits for it (#1850). */
  values?: Record<string, unknown>
}

/** One field of a Table, as the Admin's form draws it: named by its Table and column. A column the Table doesn't have,
 *  or that this person may not read, draws nothing. */
export function ColumnField({ table, column: name, value, onChange, error, row, className, private: isPrivate, values }: ColumnFieldProps) {
  const meta = usePlatformRead<{ columns?: KitColumn[]; readable_columns?: string[] }>(`/api/table/${encodeURIComponent(table)}:meta`)
  // SET-004: how the instance writes dates and amounts; anyone signed in may read it.
  const settings = usePlatformRead<DisplaySettings>('/api/settings').data ?? DISPLAY_DEFAULTS
  const id = `${useId()}-${name}`
  const column = meta.data?.columns?.find((c) => c.column_name === name)
  // The meta lists every column, and apart from them the ones this person may read.
  if (!column || (meta.data?.readable_columns && !meta.data.readable_columns.includes(name))) return null
  const labelId = `${id}-label`
  const hintId = `${id}-hint`
  const errorId = `${id}-error`
  const waitsId = `${id}-waits`
  const hint = column.description?.trim() || null
  const needed = values ? waitsFor(meta.data?.columns ?? [], column, values) : undefined
  const describedBy = [needed ? waitsId : null, hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ')
  const inputProps = {
    id,
    'aria-labelledby': labelId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    'aria-required': column.reqd ? true : undefined,
    ...(needed ? { disabled: true } : {}),
  }
  // Under a date or an amount, the value as the instance writes it (a native box can't); a read-only one shows only
  // that, once, never raw text with an echo under it.
  const kind = columnControls.of(column.column_type)
  const shown = kind.formatted && value != null && value !== '' ? formatValue(column.column_type, value, settings) : null
  const ReadOnly = column.read_only ? kind.readOnly : undefined
  const props = { table, column, value, onChange, row, private: isPrivate }
  const control = ReadOnly
    ? <ReadOnly {...props} inputProps={{ ...inputProps, disabled: true }} className={inputClasses()} translate={same} settings={settings} />
    : <ColumnControl {...props} inputProps={inputProps} />
  return (
    <div className={className} data-form-field={name}>
      <label htmlFor={id} className={labelClasses()}>
        <span id={labelId}>{column.label ?? name}</span>
        {column.reqd ? <span aria-hidden="true" className="text-negative"> *</span> : null}
      </label>
      {control}
      {needed && <WaitsNote id={waitsId} column={name} needed={needed} />}
      {hint && <p id={hintId} className="mt-1 text-xs text-ink-subtle" data-testid={`hint-${name}`}>{hint}</p>}
      {shown && !column.read_only && <p className="mt-1 text-xs text-ink-subtle" data-testid={`preview-${name}`}>{shown}</p>}
      {error && <p id={errorId} className="mt-1 text-xs text-negative" data-testid={`error-${name}`}>{error}</p>}
    </div>
  )
}
