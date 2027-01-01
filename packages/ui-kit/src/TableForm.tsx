import { useEffect, useState } from 'react'
import { Button } from './Button'
import { cardClasses } from './Card'
import { ColumnField } from './ColumnField'
import type { KitColumn } from './control-registry'
import { emptiedWith } from './needs-column'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { SaveNotice, useRecordForm } from './RecordForm'
import { SaveState } from './SaveState'
import { useScriptFillGuard } from './script-fill'

// #1410: one Table's form for a page, beside TableList: a new row, or the one named by `row`. It shows the fields the
// Admin's form lets a person fill, less the ones the page takes off (`without`), or only those it names (`columns`).
//
//   <TableForm table="pantry.item" without={['notes']} set={{ status: 'Open' }} />

type Row = Record<string, unknown>
const LAYOUT = new Set(['Section Break', 'Column Break', 'Sub-table'])
type FormMeta = { columns: (KitColumn & { hidden?: boolean | null })[]; readable_columns?: string[] }

export interface TableFormProps {
  table: string
  row?: string
  /** The fields to show, in this order, instead of the Table's own. */
  columns?: readonly string[]
  /** Fields to leave out. */
  without?: readonly string[]
  /** Values every new row starts with, shown or not. */
  set?: Row
  /** The save button's word: Add for a new row, Save for one that exists. */
  label?: string
  onSaved?: (row: Row) => void
  /** Whether something typed is not yet saved. */
  onDirty?: (dirty: boolean) => void
}

function useFields({ table, columns = [], without = [] }: TableFormProps): { fields: string[] | null; error?: Error } {
  const meta = usePlatformRead<FormMeta>(`/api/table/${encodeURIComponent(table)}:meta`)
  if (!meta.data) return { fields: null, error: meta.error }
  const all = meta.data.columns.filter((c) => !LAYOUT.has(c.column_type) && !c.hidden && (!meta.data!.readable_columns || meta.data!.readable_columns.includes(c.column_name)))
  const kept: string[] = columns.length ? columns.filter((name) => all.some((c) => c.column_name === name)) : all.filter((c) => !c.read_only).map((c) => c.column_name)
  return { fields: kept.filter((name) => !without.includes(name)) }
}

function Fields({ table, fields, values, errors, set, row }: {
  table: string; fields: string[]; values: Row; errors: Record<string, string | undefined>; set: (field: string, value: unknown) => void; row?: string
}) {
  const columns = usePlatformRead<FormMeta>(`/api/table/${encodeURIComponent(table)}:meta`).data?.columns ?? []
  const scriptFillGuard = useScriptFillGuard()
  // #1850: emptying a column empties the fields that wait for it, as the save will.
  const change = (name: string, value: unknown) => {
    for (const [waiting, empty] of Object.entries(emptiedWith(columns, name, value))) set(waiting, empty)
    set(name, value)
  }
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(13rem,100%),1fr))] gap-4" {...scriptFillGuard}>
      {fields.map((name) => <ColumnField key={name} table={table} column={name} row={row} value={values[name]} values={values} error={errors[name]} onChange={(value) => change(name, value)} />)}
    </div>
  )
}

function NewRow(props: TableFormProps & { fields: string[] }) {
  const { table, fields, set = {}, label = 'Add', onSaved, onDirty } = props
  const calls = usePlatform(), changed = usePlatformChange()
  const [values, setValues] = useState<Row>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [refusal, setRefusal] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const dirty = Object.values(values).some((value) => value != null && value !== '')
  useEffect(() => { onDirty?.(dirty) }, [dirty])
  const save = async () => {
    setSaving(true); setErrors({}); setRefusal(null)
    try {
      const made = await calls.post<Row>(`/api/table/${encodeURIComponent(table)}`, { ...set, ...values })
      setValues({})
      void changed(`list:${table}`)
      onSaved?.(made)
    } catch (error) {
      const { fields: wrong, message } = error as { fields?: Record<string, string>; message: string }
      setErrors(wrong ?? {})
      // A refusal about a field this form does not show is said in full, never swallowed.
      const unseen = Object.entries(wrong ?? {}).filter(([name]) => !fields.includes(name)).map(([name, why]) => `${name}: ${why}`)
      if (!wrong || !Object.keys(wrong).length) setRefusal(message)
      else if (unseen.length) setRefusal(unseen.join('. '))
    } finally { setSaving(false) }
  }
  return (
    <form className={cardClasses('p-5')} onSubmit={(event) => { event.preventDefault(); void save() }} noValidate>
      {refusal && <div role="alert" className="mb-3 rounded-control bg-negative-tint px-3 py-2 text-sm text-ink">{refusal}</div>}
      <Fields table={table} fields={fields} values={{ ...set, ...values }} errors={errors} set={(field, value) => { setValues((held) => ({ ...held, [field]: value })); setErrors(({ [field]: _, ...rest }) => rest) }} />
      <div className="mt-4"><Button type="submit" variant="primary" disabled={saving}>{saving ? 'Saving…' : label}</Button></div>
    </form>
  )
}

function OneRow({ table, row, fields, label = 'Save', onSaved, onDirty }: TableFormProps & { row: string; fields: string[] }) {
  const form = useRecordForm({ table, row }), changed = usePlatformChange()
  useEffect(() => { onDirty?.(form.dirty) }, [form.dirty])
  if (form.error) return <p className="text-sm text-negative">{form.error.message}</p>
  if (!form.record) return <p className="text-sm text-ink-subtle">Loading…</p>
  const save = async () => { if (await form.save()) { void changed(`list:${table}`); onSaved?.(form.values) } }
  return (
    <form data-nothing-lost="" className={cardClasses('p-5')} onSubmit={(event) => { event.preventDefault(); void save() }} noValidate>
      <SaveNotice form={form} />
      <Fields table={table} row={row} fields={fields} values={form.values} errors={form.errors} set={form.set} />
      <div className="mt-4 flex items-center gap-3">
        <Button type="submit" variant="primary" disabled={!form.dirty || form.saving}>{form.saving ? 'Saving…' : label}</Button>
        <SaveState form={form} />
      </div>
    </form>
  )
}

export function TableForm(props: TableFormProps) {
  const { fields, error } = useFields(props)
  if (error) return <p className="text-sm text-negative">{error.message}</p>
  if (!fields) return <p className="text-sm text-ink-subtle">Loading…</p>
  return props.row ? <OneRow key={props.row} {...props} row={props.row} fields={fields} /> : <NewRow {...props} fields={fields} />
}
