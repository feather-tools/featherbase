import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { isWorkedOutColumn, tableHref, workedOutFrom } from 'shared'
import { DrillPane, PaneSection, RecordLink, RoundTick, TextArea, buttonClasses, inputClasses, labelClasses, raisedClasses, Select } from '@featherbase/ui-kit'
import { ApiError, api } from '../lib/api'
import { COLUMN_TYPES, NO_COLUMN_TYPES, isSystemWritten, isView, type ColumnDef, type TableMeta } from '../lib/meta'
import { TARGET_REQUIRED_TYPES, slugify } from '../lib/column-rules'
import { ANY_TABLE_LINK, LinkRow, RenameRow, TITLE_CHOICE_TYPES, blank, columnsToAdd, newColumnProblem, type NewColumn } from './ColumnParts'
import { typeWords } from './ColumnCards'
import { ColumnUses } from './ColumnUses'
import { SettingsList } from './SettingsList'

// #1623: Table Settings' Columns list, and the pane a column opens in beside it. On a Table of the instance's own the
// pane offers label, Rename, Make link / Make text, the title, Required and Remove Column, which the server takes in
// the same PUT; on other Tables, what ColumnsMode allows. In List, Required and the title save at once; the label and choices
// save with Save. Every save sends the Table's whole definition back.

/** How much of a Table's columns may be changed here, as the server allows it:
 *  - own: everything (a Table of this instance's own);
 *  - bound: the label, In List and the title, which the server keeps as its own metadata for a Table read from an
 *    outside database; that database's columns themselves (their names, types, and which there are) are its own;
 *  - platform: nothing; the columns are listed, read-only, with why.
 *  A view's columns are its base's, and a Table the system writes takes no change, so they have no Columns list. */
export type ColumnsMode = 'own' | 'bound' | 'platform'

export function columnsModeOf(meta: TableMeta | undefined): ColumnsMode | null {
  if (!meta || isView(meta)) return null
  if (meta.system) return 'platform'
  if (isSystemWritten(meta)) return null
  return meta.data_source ? 'bound' : 'own'
}

const nameOf = (c: ColumnDef) => c.label ?? c.column_name
const listable = (c: ColumnDef) => !NO_COLUMN_TYPES.has(c.column_type) && !c.hidden
/** #2001: a column nobody fills in (a Lookup or a Count) is never required, waits for no other column and has no choices of its own. */
const filledIn = (c: ColumnDef) => !NO_COLUMN_TYPES.has(c.column_type) && !isWorkedOutColumn(c)
const titleable = (def: TableMeta, c: ColumnDef) =>
  def.kind !== 'settings' && (def.title_column === c.column_name || (TITLE_CHOICE_TYPES.has(c.column_type) && !c.hidden))
const choiceLines = (choices: string | null) => (choices ?? '').split('\n').map((t) => t.trim()).filter(Boolean)

type Tick = { column: string; field: 'in_list_view' | 'reqd'; value: boolean }

/** Saves the Table's columns, refreshing what reads them. */
function useColumnsSave(def: TableMeta) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ columns, remove }: { columns: ColumnDef[]; remove?: string[]; tick?: Tick }) =>
      api.put<TableMeta>(`/api/table_def/${encodeURIComponent(def.name)}`, { ...def, columns, ...(remove ? { remove_columns: remove } : {}) }),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['meta', def.name] })
      await queryClient.invalidateQueries({ queryKey: ['import-targets'] })
    },
  })
}

const errorOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

export function ColumnsList({ def, mode, open, onOpen, onAdd }: {
  def: TableMeta
  mode: ColumnsMode
  open: string | null
  onOpen: (column: string) => void
  onAdd: () => void
}) {
  const save = useColumnsSave(def)
  const tick = (c: ColumnDef, field: Tick['field'], value: boolean) =>
    save.mutate({ columns: def.columns.map((x) => (x.column_name === c.column_name ? { ...x, [field]: value } : x)), tick: { column: c.column_name, field, value } })
  // The tick being saved shows its new state; it settles to the Table's when the save returns, or goes back.
  const shown = (c: ColumnDef, field: Tick['field']) => {
    const t = save.isPending ? save.variables?.tick : undefined
    return t && t.column === c.column_name && t.field === field ? t.value : Boolean(c[field])
  }
  const busy = (c: ColumnDef) => save.isPending && save.variables?.tick?.column === c.column_name
  const platform = mode === 'platform'
  return (
    <SettingsList
      title="Columns"
      count={def.columns.length}
      action={mode === 'own' && <button type="button" className={buttonClasses()} onClick={onAdd} data-testid="add-column">Add Column</button>}
      note={platform ? <span data-testid="columns-platform">{def.name} is a platform Table: its columns belong to the platform and cannot be changed here.</span>
        : mode === 'bound' ? <span data-testid="columns-bound">{def.name} is read from an outside database. Its columns are that database's: here you can name them, choose which show in the list and which names each row.</span>
        : null}
      error={save.isError ? errorOf(save.error, 'Could not save the column') : null}
      rows={def.columns}
      rowKey={(c) => c.column_name}
      selected={(c) => c.column_name === open}
      empty="No columns yet."
      columns={[
        { key: 'name', header: 'Column', cell: (c) => platform ? (
          <span>{nameOf(c)} <code className="font-mono text-xs text-ink-muted">{c.column_name}</code></span>
        ) : (
          <button type="button" className="text-left text-action hover:underline" onClick={() => onOpen(c.column_name)}
            data-testid={`column-open-${c.column_name}`}>{nameOf(c)}</button>
        ) },
        { key: 'type', header: 'Type', cell: (c) => (
          <>
            {c.worked_out ?? typeWords(c.column_type, true)}
            {/* #1728: the platform's or an app's to say, so shown and not offered. */}
            {(c.column_type === 'Attach' || c.column_type === 'Attach Image') && (
              <span className="ml-2 text-xs text-ink-muted" data-testid={`column-files-${c.column_name}`}
                title={c.public_files ? "Anyone with a file's link opens it, even before signing in. Set by the platform or the app." : 'A file opens for whoever may open its record.'}>
                {c.public_files ? 'Public files' : 'Private files'}
              </span>
            )}
          </>
        ) },
        { key: 'details', header: 'Details', cell: (c) => <ColumnDetails column={c} /> },
        // An outside database decides what its rows must hold; a platform Table's rule is the platform's.
        ...(mode !== 'own' ? [] : [{ key: 'reqd', header: 'Required', cell: (c: ColumnDef) => filledIn(c) && (
          <RoundTick label={`Required: ${nameOf(c)}`} checked={shown(c, 'reqd')} saving={busy(c)} disabled={save.isPending && !busy(c)}
            onChange={(v) => tick(c, 'reqd', v)} testid={`column-reqd-${c.column_name}`} />
        ) }]),
        { key: 'list', header: 'In List', cell: (c) => listable(c) && (
          <RoundTick label={`In List: ${nameOf(c)}`} checked={shown(c, 'in_list_view')} saving={busy(c)} disabled={platform || (save.isPending && !busy(c))}
            onChange={(v) => tick(c, 'in_list_view', v)} testid={`column-in-list-${c.column_name}`} />
        ) },
      ]}
    />
  )
}

/** A Choice column's choices, or the Table a link points at. */
function ColumnDetails({ column }: { column: ColumnDef }) {
  // #2001: a Lookup or a Count says what it is worked out from, in the words an agent is told too.
  const from = workedOutFrom(column)
  if (from) return <span data-testid={`column-worked-out-${column.column_name}`}>{from}</span>
  if (column.column_type === 'Choice') return <>{choiceLines(column.choices).join(', ')}</>
  if (column.column_type === 'Reference' && column.reference_table && !column.table_column)
    return <>To <RecordLink table="Table" rowId={column.reference_table} name={column.reference_table} href={tableHref(column.reference_table)} /></>
  if (column.column_type === 'Sub-table' && column.row_table)
    return <>Rows of <RecordLink table="Table" rowId={column.row_table} name={column.row_table} href={tableHref(column.row_table)} /></>
  return null
}

export function ColumnPane({ def, mode, column, onClose }: { def: TableMeta; mode: ColumnsMode; column: ColumnDef; onClose: () => void }) {
  const own = mode === 'own'
  const queryClient = useQueryClient()
  const save = useColumnsSave(def)
  const [label, setLabel] = useState(nameOf(column))
  const [choices, setChoices] = useState(choiceLines(column.choices).join('\n'))
  const [removing, setRemoving] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const isChoice = own && column.column_type === 'Choice' && !isWorkedOutColumn(column)
  const dirty = label.trim() !== nameOf(column) || (isChoice && choices.trim() !== choiceLines(column.choices).join('\n'))
  const change = (patch: Partial<ColumnDef>, message?: string) =>
    save.mutate({ columns: def.columns.map((c) => (c.column_name === column.column_name ? { ...c, ...patch } : c)) },
      { onSuccess: () => setDone(message ?? null) })
  // #1024: the title is saved on its own; row titles are cached, so they are read again.
  const title = useMutation({
    mutationFn: (title_column: string | null) => api.put<TableMeta>(`/api/table_def/${encodeURIComponent(def.name)}`, { title_column }),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: ['meta', def.name] })
      await queryClient.invalidateQueries({ queryKey: ['row-title', def.name] })
    },
  })
  const isTitle = (title.isPending ? title.variables : def.title_column) === column.column_name
  const error = save.isError ? errorOf(save.error, 'Could not save the column') : title.isError ? errorOf(title.error, 'Could not save the title') : null

  return (
    <DrillPane kind="Column" title={nameOf(column)} onClose={onClose} place="right">
      <form className="flex flex-col gap-3" data-testid="column-pane"
        onSubmit={(e) => {
          e.preventDefault()
          if (!dirty || !label.trim()) return
          change({ label: label.trim(), ...(isChoice ? { choices: choices.trim() } : {}) }, 'Saved')
        }}>
        <label className={labelClasses()} htmlFor="column-pane-label">Label</label>
        <input id="column-pane-label" className={inputClasses()} value={label} onChange={(e) => { setLabel(e.target.value); setDone(null) }} />
        {isChoice && (
          <>
            <label className={labelClasses()} htmlFor="column-pane-choices">Choices</label>
            <TextArea id="column-pane-choices"
              value={choices} onChange={(e) => { setChoices(e.target.value); setDone(null) }} />
            <p className="text-xs text-ink-muted">One per line.</p>
          </>
        )}
        <div className="flex items-center gap-3">
          <button type="submit" className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })} disabled={!dirty || save.isPending}>
            {save.isPending ? 'Saving…' : 'Save'}
          </button>
          {done && !dirty && <span className="text-sm text-positive" data-testid="column-pane-saved">{done}</span>}
        </div>
      </form>
      {error && <p className="text-sm text-negative" role="alert" data-testid="column-pane-error">{error}</p>}

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {listable(column) && (
          <span className="inline-flex items-center gap-2">
            <RoundTick label="In List" checked={Boolean(column.in_list_view)} saving={save.isPending} onChange={(v) => change({ in_list_view: v })} testid="column-pane-in-list" />
            <span aria-hidden className="text-sm text-ink">In List</span>
          </span>
        )}
        {own && filledIn(column) && (
          <span className="inline-flex items-center gap-2">
            <RoundTick label="Required" checked={Boolean(column.reqd)} saving={save.isPending} onChange={(v) => change({ reqd: v })} testid="column-pane-reqd" />
            <span aria-hidden className="text-sm text-ink">Required</span>
          </span>
        )}
        {titleable(def, column) && (
          <span className="inline-flex items-center gap-2">
            <RoundTick label="Names Each Row" checked={isTitle} saving={title.isPending} onChange={(v) => title.mutate(v ? column.column_name : null)} testid="column-pane-title" />
            <span aria-hidden className="text-sm text-ink">Names Each Row</span>
          </span>
        )}
      </div>

      {filledIn(column) && (
        <PaneSection title="Needs">
          {/* needs-column: the column that must be filled first. Saved at once; the server refuses a required column. */}
          <Select aria-label="Needs" value={column.needs_column ?? ''} disabled={save.isPending}
            onChange={(e) => change({ needs_column: e.target.value || null })} data-testid="column-pane-needs">
            <option value="">Nothing</option>
            {def.columns.filter((c) => c.column_name !== column.column_name && filledIn(c)).map((c) => (
              <option key={c.column_name} value={c.column_name}>{nameOf(c)}</option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-ink-muted">Until it is filled, the field waits, greyed out, and holds no value.</p>
        </PaneSection>
      )}

      <PaneSection title="Used By">
        <ColumnUses table={def.name} column={column.column_name} />
      </PaneSection>

      <PaneSection title="Column Name">
        <p className="flex flex-wrap items-center gap-3 text-sm">
          <code className="font-mono text-ink-muted" data-testid="column-pane-name">{column.column_name}</code>
          {own && <RenameRow table={def.name} column={column} />}
        </p>
      </PaneSection>

      <PaneSection title="Type">
        <p className="flex flex-wrap items-center gap-3 text-sm">
          <span data-testid="column-pane-type">{typeWords(column.column_type, true)}</span>
          <ColumnDetails column={column} />
          {own && def.kind !== 'settings' && <LinkRow def={def} column={column} onDone={setDone} />}
        </p>
      </PaneSection>

      {own && (
        <div>
          <button type="button" className={buttonClasses({ variant: 'danger' })} onClick={() => setRemoving(true)} data-testid="remove-column">Remove Column…</button>
        </div>
      )}
      {removing && <RemoveColumn def={def} column={column} onCancel={() => setRemoving(false)} onRemoved={onClose} />}
    </DrillPane>
  )
}

/** The column goes from the Table; its stored values stay, and a column of the same name brings them back. */
function RemoveColumn({ def, column, onCancel, onRemoved }: { def: TableMeta; column: ColumnDef; onCancel: () => void; onRemoved: () => void }) {
  const save = useColumnsSave(def)
  const cancel = () => !save.isPending && onCancel()
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40 p-4" onClick={cancel}
      onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); cancel() } }}>
      <div role="dialog" aria-modal="true" aria-labelledby="remove-column-title" className={raisedClasses('w-full max-w-md p-4')}
        onClick={(e) => e.stopPropagation()} data-testid="remove-column-dialog">
        <h2 id="remove-column-title" className="mb-2 text-base font-semibold text-ink">Remove {nameOf(column)} from {def.name}?</h2>
        <p className="mb-3 text-sm text-ink-muted">
          It leaves every form and list of {def.name}. Its values are kept: adding a column named <code>{column.column_name}</code> back brings them back.
        </p>
        <div className="mb-3 max-h-[min(50vh,22rem)] overflow-y-auto rounded-lg border border-border p-2"><ColumnUses table={def.name} column={column.column_name} asking="removal" /></div>
        {save.isError && <p className="mb-3 text-sm text-negative" data-testid="remove-column-error">{errorOf(save.error, 'Could not remove the column')}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" autoFocus className={buttonClasses()} onClick={cancel} disabled={save.isPending}>Cancel</button>
          <button type="button" className={buttonClasses({ variant: 'danger' })} disabled={save.isPending} data-testid="remove-column-confirm"
            onClick={() => save.mutate({ columns: def.columns.filter((c) => c.column_name !== column.column_name), remove: [column.column_name] }, { onSuccess: onRemoved })}>
            {save.isPending ? 'Removing…' : 'Remove'}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Add Column, in the same pane, with the new-column rules of ColumnParts. The new column opens when it is added. */
export function AddColumnPane({ def, onClose, onAdded }: { def: TableMeta; onClose: () => void; onAdded: (column: string) => void }) {
  const save = useColumnsSave(def)
  const [adding, setAdding] = useState<NewColumn>(blank())
  const problem = newColumnProblem(adding, def)
  const field = 'flex flex-col gap-1 text-sm text-ink'
  return (
    <DrillPane kind="Column" title="Add Column" onClose={onClose} place="right">
      <form className="flex flex-col gap-3" data-testid="add-column-pane"
        onSubmit={(e) => {
          e.preventDefault()
          save.mutate({ columns: [...def.columns, ...columnsToAdd(adding) as unknown as ColumnDef[]] }, { onSuccess: () => onAdded(adding.column_name.trim()) })
        }}>
        <label className={field}>Label
          <input className={inputClasses()} value={adding.label} data-testid="add-column-label"
            onChange={(e) => setAdding((a) => ({ ...a, label: e.target.value, column_name: a.nameTouched ? a.column_name : slugify(e.target.value) }))} />
        </label>
        <label className={field}>Column Name
          <input className={inputClasses('font-mono')} value={adding.column_name} data-testid="add-column-name"
            onChange={(e) => setAdding((a) => ({ ...a, column_name: e.target.value, nameTouched: true }))} />
        </label>
        <label className={field}>Type
          <Select value={adding.column_type} data-testid="add-column-type" onChange={(e) => setAdding((a) => ({ ...a, column_type: e.target.value }))}>
            {COLUMN_TYPES.map((t) => <option key={t} value={t}>{typeWords(t)}</option>)}
            <option value={ANY_TABLE_LINK}>{ANY_TABLE_LINK}</option>
          </Select>
        </label>
        {adding.column_type === ANY_TABLE_LINK && (
          <label className={field}>Allowed Tables (one per line; none allows any)
            <TextArea value={adding.target} onChange={(e) => setAdding((a) => ({ ...a, target: e.target.value }))} />
          </label>
        )}
        {TARGET_REQUIRED_TYPES.includes(adding.column_type) && (
          <label className={field}>{adding.column_type === 'Choice' ? 'Choices (one per line)' : 'Target Table'}
            {adding.column_type === 'Choice'
              ? <TextArea value={adding.target} data-testid="add-column-target" onChange={(e) => setAdding((a) => ({ ...a, target: e.target.value }))} />
              : <input className={inputClasses()} value={adding.target} data-testid="add-column-target" onChange={(e) => setAdding((a) => ({ ...a, target: e.target.value }))} />}
          </label>
        )}
        {/* Only once something has been typed: nobody is told off for a form they have not started. */}
        {problem && (adding.label || adding.column_name) && <p className="text-sm text-negative" data-testid="add-column-problem">{problem}</p>}
        {save.isError && <p className="text-sm text-negative" role="alert">{errorOf(save.error, 'Could not add the column')}</p>}
        <p className="text-xs text-ink-muted">The new column is empty on every row that already exists.</p>
        <div>
          <button type="submit" className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })} disabled={Boolean(problem) || save.isPending} data-testid="add-column-go">
            {save.isPending ? 'Adding…' : 'Add Column'}
          </button>
        </div>
      </form>
    </DrillPane>
  )
}
