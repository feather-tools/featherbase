// #1671: an app's form saves as safely as the Admin's, with nothing declared. The record is read live; the values
// being edited are compared with it; a save sends the record's stamp, so it cannot overwrite a change made meanwhile.
//
//   const form = useRecordForm<Task>({ table: 'shop.task', row })
//   <form {...useScriptFillGuard()}>                       // around the fields: a password filler makes no edit (#1474)
//   <SaveNotice form={form} />                             // someone else changed it; a refusal not about one field
//   <Field label="Quantity" error={form.errors.quantity}><TextInput … onChange={(e) => form.set('quantity', …)} /></Field>
//   <button onClick={() => void form.save()} disabled={!form.dirty || form.saving}>Save</button>
//   <SaveState form={form} />                              // "Not saved" or "✓ Saved"
import { useCallback, useEffect, useRef, useState } from 'react'
import { buttonClasses } from './Button'
import { UnsavedDialog } from './LeaveWarning'
import { reloadPage, usePlatform, usePlatformChange, usePlatformRead } from './platform'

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
  /** It was refused because the site was updated since this page was loaded (#1960): only loading it again helps. */
  fromBeforeAnUpdate: boolean
  /** Someone else changed the record since the form showed it, or a save was refused for it. */
  changedElsewhere: boolean
  /** The record could not be read. */
  error: Error | undefined
  /** Saves the values with the record's stamp; true when saved. */
  save(): Promise<boolean>
  /** Drops the edits: the record as the form last held it, at once. */
  undo(): void
  /** Drops the edits and shows the record as it is now. */
  refresh(): Promise<void>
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

const rowPath = (table: string, row: string) => `/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** #1671: whether someone else changed one record since the version a form `holds`: the record is read live, apart
 *  from whatever the form reads it through, and a read with a later stamp than the form's counts. The form's own save
 *  gives it the new stamp, so nothing need be muted after it; a read that left before the save is earlier. Nothing is
 *  watched while `row` is null (a record not yet made). */
export function useChangedElsewhere({ table, row, holds }: { table: string; row: string | null; holds: Row | undefined }): boolean {
  const read = usePlatformRead<Row>(row === null ? null : rowPath(table, row), row === null ? {} : { live: { table, row } })
  return !!read.data && !!holds && later(read.data, holds)
}

/** One record of `table`, edited and saved as the Admin's form does it. `follow`: the person is only reading it, so a
 *  later version is shown as it arrives; never over something typed. */
export function useRecordForm<T extends Row = Row>({ table, row, follow = false }: { table: string; row: string; follow?: boolean }): RecordForm<T> {
  const calls = usePlatform()
  const changed = usePlatformChange()
  const path = rowPath(table, row)
  const read = usePlatformRead<T>(path, { live: { table, row } })
  const newest = useRef(read)
  newest.current = read
  const [record, setRecord] = useState<T>()
  const [values, setValues] = useState<T>()
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [errors, setErrors] = useState<Partial<Record<keyof T & string, string>>>({})
  const [refusal, setRefusal] = useState<string | null>(null)
  const [fromBeforeAnUpdate, setFromBeforeAnUpdate] = useState(false)
  const [refusedStale, setRefusedStale] = useState(false)
  // A form moved to another row starts afresh: nothing of the last row is shown or saved under this one.
  const [shownPath, setShownPath] = useState(path)
  if (shownPath !== path) {
    setShownPath(path); setRecord(undefined); setValues(undefined); setSavedAt(null)
    setErrors({}); setRefusal(null); setRefusedStale(false)
  }
  // What the form holds now, for a save to find what was typed while it was out.
  const latest = useRef(values)
  latest.current = values
  const dirty = record !== undefined && !same(values, record)
  // Someone else's version is told, never taken unasked (core-forms, "See a change made while the row is open").
  const newer = !!read.data && !!record && later(read.data, record)
  const changedElsewhere = !saving && (newer || refusedStale)

  const show = useCallback((next: T) => {
    setRecord(next); setValues(next); setErrors({}); setRefusal(null); setRefusedStale(false); setSavedAt(null)
  }, [])

  // The record's first read is shown; a later one waits for Refresh, but for someone only reading.
  const taken = !record || (follow && newer && !dirty && !saving)
  useEffect(() => {
    if (read.data && taken) show(read.data)
  }, [read.data, taken, show])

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
      const { status, type, fields, message } = (e ?? {}) as { status?: number; type?: string; fields?: Record<string, string>; message?: string }
      // Refused over someone else's change: what was typed stays, the notice says why, and their version is read, for
      // when the edits are dropped.
      setFromBeforeAnUpdate(type === 'SiteUpdatedError')
      if (status === 409 && message?.includes(STALE)) {
        setRefusedStale(true)
        void changed(path)
      } else if (fields && Object.keys(fields).length) setErrors(fields as Partial<Record<keyof T & string, string>>)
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
    dirty, saving, savedAt, errors, refusal, fromBeforeAnUpdate, changedElsewhere,
    error: read.error,
    save,
    undo: () => { if (record) show(record) },
    refresh: async () => {
      await changed(path)
      // a failed read brought nothing in: what was typed and the notice stay
      if (newest.current.error || !newest.current.data) return
      show(newest.current.data)
    },
  }
}

/** "This record was changed in another session.", with Refresh to bring in the latest version: the Admin's form's and
 *  an app's. With unsaved edits Refresh asks first, saying they will be lost. `t` gives the page's own words. */
export function ChangedElsewhere({ open, unsaved, onRefresh, t = (text) => text }: {
  open: boolean
  unsaved: boolean
  onRefresh: () => void | Promise<void>
  t?: (text: string) => string
}) {
  const [asking, setAsking] = useState(false)
  if (!open) return null
  return (
    <>
      <div role="status" data-testid="stale-banner"
        className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-control bg-caution-tint px-3 py-2 text-sm">
        <span className="text-ink">{t('This record was changed in another session.')}</span>
        <button type="button" data-testid="stale-refresh" className={buttonClasses()}
          onClick={() => { if (unsaved) setAsking(true); else void onRefresh() }}>
          {t('Refresh')}
        </button>
      </div>
      <UnsavedDialog open={asking} testId="unsaved-refresh-dialog"
        title={t('Refresh and lose your changes?')}
        body={t('What you typed here will be lost, and the record shown as it is now.')}
        stay={t('Keep editing')} go={t('Refresh and lose changes')}
        onStay={() => setAsking(false)} onGo={() => { setAsking(false); void onRefresh() }} />
    </>
  )
}

/** The form's notices: someone else changed the record (with Refresh to take their version), or a refusal of the
 *  last save that is about no one field. Nothing when there is neither. */
export function SaveNotice({ form }: { form: RecordForm<any> }) {
  if (form.changedElsewhere) return <ChangedElsewhere open unsaved={form.dirty} onRefresh={form.refresh} />
  if (form.refusal)
    return (
      <div role="alert" data-testid="save-refusal" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-control bg-negative-tint px-3 py-2 text-sm text-ink">
        <span>{form.refusal}</span>
        {/* The browser asks before the page goes: the form holds what was typed. */}
        {form.fromBeforeAnUpdate && <button type="button" className={buttonClasses()} onClick={reloadPage}>Load Again</button>}
      </div>
    )
  return null
}
