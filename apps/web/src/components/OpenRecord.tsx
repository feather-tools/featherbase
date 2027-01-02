// #1744: one record open inside an app, for whoever may read it: its fields, who has it, its files and its comments,
// each the shared part the Admin draws. Loaded by the platform's bar when a record is first opened (bar/RecordPane.tsx).
// The server answers every read as the person, so what they may not see never reaches the page.
import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Assignments, ColumnField, Comments, DrillPane, Files, PaneSection, RecordPagesProvider, SaveNotice, SaveState,
  buttonClasses, isRowsReadOnly, isSourceReadOnly, touchLinkClasses, useRecordForm, type RecordForm, type ResolvedPanePlace,
} from '@featherbase/ui-kit'
import { invalidatePrincipalName, isOpaqueId } from '../lib/people'
import { LoadAgain } from './LoadAgain'
import { isPaneField, PaneFields } from './RowPane'
import { useOpenInTheAdmin } from './go-to'
import { useRecordPagesHere } from './OpenInApp'
import { tableLabel, useMeta, type TableMeta } from '../lib/meta'
import { rowNameText, useRowName } from '../lib/relations'
import { useRowCapabilities } from '../lib/row-capabilities'
import { useCapabilities } from '../lib/session'
import type { ShownRecord, Step } from '../bar/open-record'

export interface OpenRecordProps {
  shown: ShownRecord
  /** The app's name as people read it: where Back leads from a record opened on the app's own page. */
  app: string
  place: ResolvedPanePlace
  onBack: () => void
  onClose: () => void
  onFill: () => void
  /** Whether the record holds changes nobody saved. */
  onChanges: (unsaved: boolean) => void
}

export default function OpenRecord({ shown, app, place, onBack, onClose, onFill, onChanges }: OpenRecordProps) {
  const { table, row, full, previous } = shown
  const meta = useMeta(table)
  const name = useRowName(table, row)
  const [editing, setEditing] = useState(false)
  const form = useRecordForm({ table, row, follow: !editing })
  const can = useCapabilities()
  const pages = useRecordPagesHere()
  // Not theirs to read, or not there: the same words, so neither says which. A read that failed for any other reason
  // leaves what is already shown, and a comment half written under it, where they are.
  const errors = [form.error, meta.error].filter(Boolean) as { status?: number; type?: string }[]
  // #1960: the record's app was updated since this page was loaded: that says nothing of what the person may see.
  const updated = errors.some((e) => e.type === 'SiteUpdatedError')
  const refused = !updated && errors.some((e) => e.status === 403 || e.status === 404) || (!updated && name.state === 'unreadable' && !form.record)
  const unreadable = refused || (errors.length > 0 && !(form.record && meta.data))
  const ready = !unreadable && meta.data && form.record
  useNamesFollow(table, row, form.record?.updated_at)
  useEffect(() => { onChanges(form.dirty); return () => onChanges(false) }, [form.dirty]) // eslint-disable-line react-hooks/exhaustive-deps -- the same store for the page's life
  return (
    <RecordPagesProvider pageFor={pages} offer={false}>
      <DrillPane place={place} onClose={onClose}
        kind={unreadable ? '' : tableLabel(table, meta.data)}
        title={unreadable ? 'Not Available' : name.state === 'loading' ? '…' : rowNameText(name)}
        back={previous ? { label: <PreviousName {...previous} full={full} />, onBack } : full ? { label: `Back To ${app}`, onBack } : undefined}
        actions={!full && ready ? <button type="button" onClick={onFill} className={buttonClasses({ variant: 'quiet' })}>Full Page</button> : undefined}>
        {unreadable && updated ? <>
            <p className="text-sm text-ink-muted">The site was just updated. Load the page again to see this record.</p>
            <LoadAgain />
          </>
          : unreadable ? <p className="text-sm text-ink-muted">{refused ? "You can't see this record, or it is no longer there." : "This record didn't load. Load the page again to try once more."}</p>
          : !ready ? <p className="text-sm text-ink-subtle">Loading…</p>
          : <div className="flex w-full max-w-4xl flex-col gap-5">
            <Fields meta={meta.data!} form={form} row={row} editing={editing || form.dirty} setEditing={setEditing} />
            <Assignments table={table} row={row} readOnly={!meta.data!.enable_assignments} />
            <Files table={meta.data!.view_of ?? table} row={row} readOnly={!meta.data!.enable_files} />
            <Comments table={table} row={row} changedAt={form.record!.updated_at as string | undefined} />
            {can?.admin && <InTheAdmin table={table} row={row} />}
          </div>}
      </DrillPane>
    </RecordPagesProvider>
  )
}

/** Once the record has changed, its name is asked for again wherever it shows: the heading, the links to it, Back. */
function useNamesFollow(table: string, row: string, version: unknown) {
  const queryClient = useQueryClient()
  const seen = useRef(version)
  useEffect(() => {
    const before = seen.current
    seen.current = version
    if (before === undefined || before === version) return
    void queryClient.invalidateQueries({ queryKey: ['row-title', table, row] })
    if (isOpaqueId(row)) void invalidatePrincipalName(queryClient, row)
  }, [queryClient, table, row, version])
}

/** Where Back leads: the record this one was opened from, by its name. */
function PreviousName({ table, row, full }: Step & { full: boolean }) {
  const name = useRowName(table, row)
  const words = name.state === 'read' ? rowNameText(name) : 'The Last Record'
  return <>{full ? `Back To ${words}` : words}</>
}

/** The fields to read, and in place to change for someone who may. */
function Fields({ meta, form, row, editing, setEditing }: {
  meta: TableMeta; form: RecordForm; row: string; editing: boolean; setEditing: (editing: boolean) => void
}) {
  const record = form.record!
  // The fields take the place of the form that had the focus (Save, Cancel): the pane has it then, so Escape still works.
  const read = useRef<HTMLElement>(null)
  useEffect(() => {
    const shadow = read.current?.getRootNode()
    if (!editing && shadow instanceof ShadowRoot && !shadow.activeElement && document.activeElement === document.body)
      read.current!.closest('aside')?.focus({ preventScroll: true })
  }, [editing])
  const may = useRowCapabilities(meta.name, row, true, record.updated_at).data
  // A submitted row's fields are settled, in the Admin's form too.
  const settled = Boolean(meta.is_submittable) && String(record.submission_status ?? 'draft') !== 'draft'
  const columns = meta.columns.filter((c) => isPaneField(meta)(c) && !c.read_only)
  const offered = may?.write === true && !settled && !isRowsReadOnly(meta) && !isSourceReadOnly(meta) && columns.length > 0
  if (!editing || !offered) return (
    <section ref={read} aria-label="Fields" className="flex flex-col gap-3">
      <PaneFields meta={meta} row={record} />
      {offered && <button type="button" onClick={() => setEditing(true)} className={buttonClasses({ className: 'self-start' })}>Edit</button>}
    </section>
  )
  const save = async () => { if (await form.save()) setEditing(false) }
  return (
    <PaneSection title="Edit">
      <SaveNotice form={form} />
      <form data-nothing-lost="" className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
        {columns.map((c) => (
          <ColumnField key={c.column_name} table={meta.name} column={c.column_name} row={row}
            value={form.values[c.column_name]} onChange={(value) => form.set(c.column_name, value)} error={form.errors[c.column_name]} />
        ))}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={!form.dirty || form.saving} className={buttonClasses({ variant: 'primary' })}>{form.saving ? 'Saving…' : 'Save'}</button>
          <button type="button" disabled={form.saving} onClick={() => { form.undo(); setEditing(false) }} className={buttonClasses()}>Cancel</button>
          {(form.dirty || form.savedAt) && <SaveState form={form} />}
        </div>
      </form>
    </PaneSection>
  )
}

function InTheAdmin({ table, row }: Step) {
  return <p className="text-sm"><a {...useOpenInTheAdmin(table, row)} className={touchLinkClasses('text-action hover:underline')}>Open In The Admin</a></p>
}
