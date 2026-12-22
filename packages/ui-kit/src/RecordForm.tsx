// #1671: a package's form saves as safely as the Admin's, with nothing declared. The record is read live; the values
// being edited are compared with it; a save sends the record's stamp, so it cannot overwrite a change made meanwhile.
//
//   const form = useRecordForm<Task>({ table: 'shop.task', row })
//   <SaveNotice form={form} />                             // someone else changed it; a refusal not about one field
//   <Field label="Quantity" error={form.errors.quantity}><TextInput … onChange={(e) => form.set('quantity', …)} /></Field>
//   <button onClick={() => void form.save()} disabled={!form.dirty || form.saving}>Save</button>
//   <SaveState form={form} />                              // "Not saved" or "✓ Saved"
import { useCallback, useEffect, useRef, useState } from 'react'
import { buttonClasses } from './Button'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'

type Row = Record<string, unknown>

export interface RecordForm<T extends Row = Row> {
  /** The record as last read or saved; undefined until it is read. */
  record: T | undefined
  /** What the form holds: the record with the person's edits. */
  values: T
  /** Sets one field, and clears the error the last save gave it. */
  set<K extends keyof T & string>(field: K, value: T[K]): void
  /** The values differ from the record: there is something to save. */
  dirty: boolean
  saving: boolean
  /** When this page last saved the record. */
  savedAt: Date | null
  /** The words for each field the last save was refused over. */
  errors: Partial<Record<keyof T & string, string>>
  /** A refusal of the last save that is about no one field. */
  refusal: string | null
  /** Someone else changed the record while the form had unsaved edits, or a save was refused for it. */
  changedElsewhere: boolean
  /** The record could not be read. */
  error: Error | undefined
  /** Saves the values with the record's stamp; true when saved. */
  save(): Promise<boolean>
  /** Drops the edits and shows the record as it is now. */
  refresh(): void
}

const stampOf = (row: Row | undefined) => (row ? row.updated_at : undefined)
/** `next` is a later version than `held`: a read that left before a save must not undo it. */
function later(next: Row, held: Row): boolean {
  const a = stampOf(next), b = stampOf(held)
  if (a === b) return false
  const at = (v: unknown) => (typeof v === 'string' ? new Date(v).getTime() : Number.NaN)
  return Number.isNaN(at(a)) || Number.isNaN(at(b)) ? true : at(a) > at(b)
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
/** The platform's refusal of a save made over someone else's change; its other 409s (an upgraded app) are not. */
const STALE = 'has been modified after you loaded it'

/** One record of `table`, edited and saved as the Admin's form does it. */
export function useRecordForm<T extends Row = Row>({ table, row }: { table: string; row: string }): RecordForm<T> {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const path = `/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}`
  const read = usePlatformRead<T>(path, { live: { table, row } })
  const [record, setRecord] = useState<T>()
  const [values, setValues] = useState<T>()
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof T & string, string>>>({})
  const [refusal, setRefusal] = useState<string | null>(null)
  const [changedElsewhere, setChangedElsewhere] = useState(false)
  // A form moved to another row starts afresh: nothing of the last row is shown or saved under this one.
  const [shownPath, setShownPath] = useState(path)
  if (shownPath !== path) {
    setShownPath(path); setRecord(undefined); setValues(undefined); setSavedAt(null)
    setErrors({}); setRefusal(null); setChangedElsewhere(false)
  }
  // What the form holds now, for a save to find what was typed while it was out.
  const latest = useRef(values)
  latest.current = values
  const dirty = record !== undefined && !same(values, record)

  const show = useCallback((next: T) => {
    setRecord(next); setValues(next); setErrors({}); setRefusal(null); setChangedElsewhere(false); setSavedAt(null)
  }, [])

  // A newer version read: taken when nothing is unsaved, else the person is told and keeps their edits.
  useEffect(() => {
    const next = read.data
    if (!next || saving) return
    if (!record) { show(next); return }
    if (!later(next, record)) return
    if (dirty) setChangedElsewhere(true)
    else show(next)
  }, [read.data, record, saving, dirty, show])

  // Leaving or reloading with unsaved edits asks first. In-app moves are the page's own router's to guard.
  useEffect(() => {
    if (!dirty) return
    const ask = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [dirty])

  const save = async (): Promise<boolean> => {
    if (!record || !values) return false
    setSaving(true); setErrors({}); setRefusal(null)
    try {
      const sent = values
      const saved = await calls.post<T>('/api/save_row', { table, row: { ...sent, row_id: row, updated_at: record.updated_at } })
      // What was typed while the save was out stays, unsaved.
      const now = latest.current ?? sent
      const typed = Object.fromEntries(Object.entries(now).filter(([key, value]) => !same(value, sent[key])))
      show(saved)
      if (Object.keys(typed).length) setValues({ ...saved, ...typed })
      setSavedAt(new Date())
      void changed(path)
      return true
    } catch (e) {
      const { status, fields, message } = (e ?? {}) as { status?: number; fields?: Record<string, string>; message?: string }
      if (status === 409 && message?.includes(STALE)) setChangedElsewhere(true)
      else if (fields && Object.keys(fields).length) setErrors(fields as Partial<Record<keyof T & string, string>>)
      else setRefusal(message || 'That did not save. Try again.')
      return false
    } finally {
      setSaving(false)
    }
  }

  return {
    record,
    values: (values ?? {}) as T,
    set: (field, value) => {
      setValues((held) => ({ ...(held ?? {}), [field]: value }) as T)
      setErrors((held) => { if (!(field in held)) return held; const rest = { ...held }; delete rest[field]; return rest })
    },
    dirty, saving, savedAt, errors, refusal, changedElsewhere,
    error: read.error,
    save,
    refresh: () => { if (read.data) show(read.data); void changed(path) },
  }
}

/** The form's notices: someone else changed the record (with Refresh to take their version), or a refusal of the
 *  last save that is about no one field. Nothing when there is neither. */
export function SaveNotice({ form }: { form: RecordForm<any> }) {
  if (form.changedElsewhere)
    return (
      <div role="status" data-testid="changed-elsewhere"
        className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-control bg-caution-tint px-3 py-2 text-sm">
        <span className="text-ink">This record was changed in another session.</span>
        <button type="button" onClick={form.refresh} className={buttonClasses()}>Refresh</button>
      </div>
    )
  if (form.refusal)
    return <div role="alert" data-testid="save-refusal" className="mb-3 rounded-control bg-negative-tint px-3 py-2 text-sm text-ink">{form.refusal}</div>
  return null
}
