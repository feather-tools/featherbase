// The field for any column of a Table (#1670), as the Admin's form draws it, for any app's page: its label, a
// required mark, its description, the control for its type and the server's error. Naming the Table and the column is
// enough: the Table's details are read through the page's own client. The Admin's form draws the same control inside
// what only the Admin shows (glossary help, a setting from the instance's file, an unlinked source, System Settings'
// formatting).
import { useId, useRef, useState, type ReactNode } from 'react'
import { DISPLAY_DEFAULTS, choiceLabel } from 'shared'
import { buttonClasses, touchLinkClasses } from './Button'
import { statusHue } from './Chip'
import { Dropdown } from './Dropdown'
import { recipe } from './cx'
import { growingClasses, inputClasses, labelClasses } from './Field'
import { WaitsNote, waitsFor } from './needs-column'
import { formatValue, type DisplaySettings } from './display-values'
import { usePlatform, usePlatformRead } from './platform'
import { PersonPicker, RecordPicker } from './RecordPicker'

/** What the field needs to know of a column: the Table's details give it. */
export interface KitColumn {
  column_name: string
  column_type: string
  label?: string | null
  description?: string | null
  reqd?: boolean | number | null
  read_only?: boolean | number | null
  choices?: string | null
  choice_labels?: Record<string, string> | null
  reference_table?: string | null
  /** A link to a row of any Table names its Table in this column. */
  table_column?: string | null
  /** #1728: a file column whose files people see without opening the record; every other file column's are private. */
  public_files?: boolean | null
  /** The column of this Table that must be filled before this one (#1720). */
  needs_column?: string | null
}

export interface ColumnControlProps {
  /** The Table the column belongs to: an attachment is filed under it. */
  table: string
  column: KitColumn
  value: unknown
  onChange: (value: unknown) => void
  /** The row being edited, when it has one yet: an attachment is filed under it. */
  row?: string
  /** The box's own attributes: its id, what labels and describes it. */
  inputProps?: Record<string, unknown>
  className?: string
  /** The page's own words for the platform's: a choice's label and the column's name. */
  translate?: (text: string) => string
  /** An attachment is private unless the page says otherwise. */
  private?: boolean
}

const same = (text: string) => text

/** The control for a column's type, alone, for a page that draws its own label. */
export function ColumnControl({
  table, column, value, onChange, row, inputProps = {}, className = inputClasses(), translate = same, private: isPrivate,
}: ColumnControlProps) {
  const common = { ...inputProps, disabled: Boolean(column.read_only) || Boolean(inputProps.disabled), 'data-field': column.column_name, 'data-fieldtype': column.column_type }
  switch (column.column_type) {
    case 'Check':
      return (
        // On a touch screen the label around the box (no text of its own, so the field's name is unchanged) is the
        // thumb-sized target.
        <label className="inline-flex cursor-pointer items-center">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} className="size-4 pointer-coarse:size-5" {...common} />
        </label>
      )
    case 'Choice':
      return (
        <Dropdown value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} className={recipe(className, 'pr-9')} {...common}>
          <option value="" />
          {(column.choices ?? '').split('\n').filter(Boolean).map((o) => (
            <option key={o} value={o} data-dot={statusHue(o) ?? undefined}>{choiceLabel(o, column.choice_labels, translate)}</option>
          ))}
        </Dropdown>
      )
    case 'Date':
      return <input type="date" value={value ? String(value).slice(0, 10) : ''} onChange={(e) => onChange(e.target.value || null)} className={className} {...common} />
    case 'Datetime':
      return (
        <input type="datetime-local" value={value ? toLocalDatetime(String(value)) : ''}
          onChange={(e) => onChange(e.target.value ? new Date(e.target.value).toISOString() : null)} className={className} {...common} />
      )
    case 'Int':
    case 'Float':
    case 'Currency':
      return <input type="number" value={value == null ? '' : String(value)} onChange={(e) => onChange(e.target.value === '' ? null : e.target.value)} className={className} {...common} />
    case 'Text':
    case 'Long Text':
      return <textarea value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} rows={4} className={growingClasses(className)} {...common} />
    case 'JSON':
      return (
        <textarea value={typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2)}
          onChange={(e) => onChange(e.target.value)} rows={4} className={growingClasses(inputClasses('font-mono'))} {...common} />
      )
    case 'Reference': {
      // A link to a row of any Table needs its Table chosen first, which only the whole form knows.
      if (column.table_column || !column.reference_table)
        return <input type="text" className={className} {...common} disabled value={value == null ? '' : String(value)} placeholder="Choose its Table first" />
      const picked = (next: string | null) => onChange(next)
      const props = { value, onChange: picked, name: column.column_name, label: translate(column.label ?? column.column_name), className, inputProps: common }
      return column.reference_table === 'Person'
        ? <PersonPicker {...props} />
        : <RecordPicker table={column.reference_table} {...props} />
    }
    case 'Attach':
    case 'Attach Image':
      return <AttachControl table={table} row={row} column={column} value={value} onChange={onChange} inputProps={common} translate={translate} private={isPrivate} />
    default:
      return <input type="text" value={String(value ?? '')} onChange={(e) => onChange(e.target.value || null)} className={className} {...common} />
  }
}

/** A file for an Attach or Attach Image column: uploaded with the person's own rights, its address stored as the value,
 *  an image previewed, and a way to clear it. The row still has to be saved for the value to stay. */
export function AttachControl({ table, row, column, value, onChange, inputProps = {}, translate = same, private: asked }: {
  table: string
  row?: string
  column: KitColumn
  value: unknown
  onChange: (value: unknown) => void
  inputProps?: Record<string, unknown>
  translate?: (text: string) => string
  private?: boolean
}) {
  const calls = usePlatform()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)
  const fieldLabel = translate(column.label ?? column.column_name)
  const isImage = column.column_type === 'Attach Image'
  // Private unless the page asks otherwise or the column says its files are public (#1728).
  const isPrivate = asked ?? !column.public_files
  // A private file's address carries no credential: the <img>/<a> request is same-origin, so the sign-in cookie
  // authenticates it.
  const url = typeof value === 'string' && value ? value : null

  async function upload(file: File) {
    setBusy(true)
    setUploadError(null)
    try {
      const body = await calls.upload<{ file_url: string }>({ file, table, row, column: column.column_name, private: isPrivate })
      onChange(body.file_url)
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setBusy(false)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  return (
    <div data-field={column.column_name} data-fieldtype={column.column_type}>
      <input {...inputProps} ref={inputRef} type="file" accept={isImage ? 'image/*' : undefined} className="hidden" data-attach-input={column.column_name}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f) }} />
      {url ? (
        <div>
          {isImage && (
            <img src={url} alt={column.label ?? column.column_name} data-testid={`attach-preview-${column.column_name}`} className="mb-2 max-h-40 rounded-md border border-border" />
          )}
          <div className="flex items-center gap-2 text-sm">
            <a href={url} target="_blank" rel="noreferrer" className={touchLinkClasses('min-w-0 text-action hover:underline')} data-testid={`attach-link-${column.column_name}`}>
              {url.split('/').pop()?.replace(/^[0-9a-f]{16}_/, '')}
            </a>
            {!column.read_only && (
              <button type="button" aria-label={`Clear ${fieldLabel}`} onClick={() => onChange(null)} data-testid={`attach-clear-${column.column_name}`}
                className={touchLinkClasses('shrink-0 text-xs text-ink-subtle hover:text-negative')}>
                Clear
              </button>
            )}
          </div>
        </div>
      ) : (
        <button type="button" aria-label={`${busy ? 'Uploading' : `Attach ${isImage ? 'image' : 'file'}`} — ${fieldLabel}`}
          onClick={() => inputRef.current?.click()} disabled={Boolean(column.read_only) || busy} data-testid={`attach-btn-${column.column_name}`}
          className={buttonClasses({ className: 'text-sm' })}>
          {busy ? 'Uploading…' : `Attach ${isImage ? 'image' : 'file'}`}
        </button>
      )}
      {uploadError && <p className="mt-1 text-xs text-negative">{uploadError}</p>}
    </div>
  )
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
  const formatted = FORMATTED.has(column.column_type)
  const shown = formatted && value != null && value !== '' ? formatValue(column.column_type, value, settings) : null
  const control = formatted && column.read_only
    ? <input type="text" readOnly value={formatValue(column.column_type, value, settings)} className={inputClasses()} {...inputProps} disabled />
    : <ColumnControl table={table} column={column} value={value} onChange={onChange} row={row} inputProps={inputProps} private={isPrivate} />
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

/** The kinds whose value a native box can't write as the instance does. */
const FORMATTED = new Set(['Date', 'Datetime', 'Currency', 'Float'])

/** An ISO instant as a datetime-local box shows it, in this browser's time. */
function toLocalDatetime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
