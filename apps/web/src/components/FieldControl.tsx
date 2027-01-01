import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link as RouterLink } from '@tanstack/react-router'
import { tableHref, SITE_FILE } from 'shared'
import { api } from '../lib/api'
import { useIsSystemManager } from '../lib/session'
import type { ColumnDef, TableMeta } from '../lib/meta'
import { formatValue, useSettings } from '../lib/settings'
import { useI18n } from '../lib/i18n'
import {
  UnlinkedNote,
  unlinkedSourceTable,
} from './FormArrangement'
import { GlossaryHelp } from './GlossaryHelp'
import { ColumnControl, WaitsNote, emptiedWith, inputClasses, labelClasses, waitsFor } from '@featherbase/ui-kit'
import type { Row } from './form-row'
import { formControls } from './form-controls'

export function FieldControl({
  field,
  value,
  error,
  onChange: changeValue,
  meta,
  values,
  setField,
  managedHint,
  errors,
  columns,
}: {
  columns: 1 | 2
  field: ColumnDef
  value: unknown
  error?: string
  /** Every field's error, keyed as the server names them; a grid of nested
   *  rows shows its cells' (`lines.0.customer`) in place (#832). */
  errors: Record<string, string>
  onChange: (value: unknown) => void
  meta: TableMeta
  values: Row
  setField: (columnName: string, value: unknown) => void
  /** #465 D5: set when the instance settings file sets this field. */
  managedHint?: string
}) {
  const settings = useSettings()
  // needs-column: while the column this one needs is empty, the field waits, greyed out; emptying that
  // column empties the fields that need it, and theirs in turn, as the save will. The UI kit's rule (#1850).
  const needed = waitsFor(meta.columns, field, values)
  const waiting = Boolean(needed)
  const onChange = (next: unknown) => {
    for (const [name, empty] of Object.entries(emptiedWith(meta.columns, field.column_name, next))) setField(name, empty)
    changeValue(next)
  }
  const { t } = useI18n()
  const base = inputClasses()
  const instanceId = useId()
  const controlId = `${instanceId}-${field.column_name}`
  const labelId = `${controlId}-label`
  const label = (
    <label htmlFor={controlId} className={labelClasses()}>
      <span id={labelId}>{t(field.label ?? field.column_name)}</span>
      {field.reqd && <span aria-hidden="true" className="text-negative"> *</span>}
      <GlossaryHelp table={meta.name} column={field.column_name} className="ml-1" />
    </label>
  )
  // SET-004: below Date/Currency/Float inputs, show the value as it renders
  // globally (native inputs can't honor a custom format), so the form
  // reflects System Settings just like lists do. A read-only one shows only
  // that formatted value, once (#1419): never raw text with an echo under it.
  const kind = formControls.of(field.column_type)
  const preview =
    !field.read_only && value != null && value !== '' && kind.formatted ? (
      <p className="mt-1 text-xs text-ink-subtle" data-testid={`preview-${field.column_name}`}>
        {formatValue(field.column_type, value, settings)}
      </p>
    ) : null
  const err = error && (
    <p className="mt-1 text-xs text-negative" data-testid={`error-${field.column_name}`}>
      {error}
    </p>
  )
  // #473: the column's own description, from its metadata.
  const hintText = field.description?.trim() || null
  const hintId = `${controlId}-hint`
  const hint = hintText ? (
    <p id={hintId} className="mt-1 text-xs text-ink-subtle" data-testid={`hint-${field.column_name}`}>
      {t(hintText)}
    </p>
  ) : null
  const waitsId = `${controlId}-waits`
  const waitsNote = needed ? <WaitsNote id={waitsId} column={field.column_name} needed={needed} translate={t} /> : null
  const managedId = `${controlId}-managed`
  const managedNote = managedHint ? (
    <p id={managedId} className="mt-1 text-xs text-ink-subtle" data-testid={`managed-${field.column_name}`}>
      {withFileName(t(managedHint))}
    </p>
  ) : null
  // #796: a column whose source foreign key has no connected table to link
  // to says so, and offers a System Manager the table to connect.
  const unlinkedTarget = unlinkedSourceTable(field, meta)
  const unlinkedId = `${controlId}-unlinked`
  const unlinkedNote = <UnlinkedNote id={unlinkedId} field={field} meta={meta} />
  // #1021: a link to a view whose row has since left it keeps the link, and
  // says so; a new value must still be one of the view's rows.
  const outsideView = Array.isArray(values.links_outside_view) && values.links_outside_view.includes(field.column_name)
  const outsideNote = outsideView ? (
    <p className="mt-1 text-xs text-caution" data-testid={`outside-view-${field.column_name}`}>
      No longer in the {field.reference_table} view. The link stays as it is; a new choice must be one of them.
    </p>
  ) : null
  const describedBy = [waiting ? waitsId : null, hintText ? hintId : null, managedHint ? managedId : null, unlinkedTarget ? unlinkedId : null]
    .filter(Boolean)
    .join(' ')
  const common = {
    id: controlId,
    'aria-labelledby': labelId,
    ...(describedBy ? { 'aria-describedby': describedBy } : {}),
    'aria-required': field.reqd || undefined,
    disabled: field.read_only || waiting,
    'data-field': field.column_name,
    'data-fieldtype': field.column_type,
  }

  // The kit's controls (#1670), with the Admin's own over them (form-controls.tsx). A file put in a column is private
  // unless the column says its files are public (#1728).
  const ReadOnly = field.read_only ? kind.readOnly : undefined
  const props = {
    table: meta.name, column: field, value, onChange, inputProps: common, className: base, translate: t,
    row: typeof values.row_id === 'string' ? values.row_id : undefined,
  }
  return (
    <div className={`min-w-0 ${kind.wide && columns === 2 ? '@2xl:col-span-2' : ''}`} data-form-field={field.column_name} data-label={field.label ?? field.column_name}>
      {label}
      {ReadOnly
        ? <ReadOnly {...props} settings={settings} />
        : <ColumnControl {...props} controls={formControls} form={{ columns: meta.columns, values, setField, errors }} />}
      {waitsNote}
      {hint}
      {managedNote}
      {unlinkedNote}
      {outsideNote}
      {meta.name === 'Person' && field.column_name === 'roles' && <EveryoneRolesNote />}
      {preview}
      {err}
    </div>
  )
}

// The site file's name never breaks at its slash on a narrow screen.
function withFileName(text: string): React.ReactNode {
  const parts = text.split(SITE_FILE)
  return parts.flatMap((part, i) =>
    i === 0
      ? [part]
      : [
          <span key={i} className="whitespace-nowrap" data-testid="settings-file-name">
            {SITE_FILE}
          </span>,
          part,
        ],
  )
}

// #923: the roles System Settings gives everyone who signs in are held by this
// person too, though they are not in the list above. A System Manager, who can
// change both, sees them named here.
function EveryoneRolesNote() {
  const isManager = useIsSystemManager()
  const { data } = useQuery({
    queryKey: ['doc', 'System Settings', 'System Settings'],
    enabled: isManager,
    queryFn: () => api.get<{ everyone_roles?: string | null }>('/api/table/System%20Settings/System%20Settings'),
  })
  const roles = String(data?.everyone_roles ?? '').split('\n').map((r) => r.trim()).filter(Boolean)
  if (!roles.length) return null
  return (
    <p className="mt-1 text-xs text-ink-muted" data-testid="everyone-roles-note">
      Everyone who signs in also holds {roles.join(', ')}, set in{' '}
      <RouterLink to={tableHref('System Settings')} className="text-action hover:underline">System Settings</RouterLink>.
    </p>
  )
}
