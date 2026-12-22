// #209, #911, #1024: the parts of changing a Table's columns that both the Columns page and Table Settings'
// column pane use (#1623): the new-column rules, Rename and Make link / Make text.
import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError, api } from '../lib/api'
import { type TableMeta } from '../lib/meta'
import { RESERVED, SNAKE, TARGET_REQUIRED_TYPES } from '../lib/column-rules'
import { buttonClasses, inputClasses, touchLinkClasses } from '@featherbase/ui-kit/internal'
import { tableOptionLabel, usePickableTables } from '../lib/session'

// #1024: what can be chosen as a title. A link's value is the other row's id, so
// a row headed by one reads as a bare id. A title already stored stays shown,
// whatever its type or if hidden, so the page always says what the title is.
export const TITLE_CHOICE_TYPES = new Set(['Data', 'Text', 'Choice', 'Int'])

export interface NewColumn {
  label: string
  column_name: string
  column_type: string
  target: string
  nameTouched: boolean
}

export const blank = (): NewColumn => ({
  label: '',
  column_name: '',
  column_type: 'Data',
  target: '',
  nameTouched: false,
})

/** #881: not a column type of its own, but a pair of columns made together:
 *  `<name>_table`, a link to Table, and `<name>`, the row of that Table. */
export const ANY_TABLE_LINK = 'Link to a row of any Table'

/** The columns one new column adds: two for a link to a row of any Table. */
export function columnsToAdd(adding: NewColumn): Record<string, unknown>[] {
  const name = adding.column_name.trim()
  const label = adding.label.trim() || name
  if (adding.column_type === ANY_TABLE_LINK)
    return [
      { column_name: `${name}_table`, label: `${label} Table`, column_type: 'Reference', reference_table: 'Table' },
      { column_name: name, label, column_type: 'Reference', table_column: `${name}_table`,
        choices: adding.target.split(/[\n,]/).map((t) => t.trim()).filter(Boolean).join('\n') || undefined },
    ]
  return [{
    column_name: name,
    label,
    column_type: adding.column_type,
    choices: adding.column_type === 'Choice' ? adding.target.trim() : undefined,
    reference_table: adding.column_type === 'Reference' ? adding.target.trim() : undefined,
    row_table: adding.column_type === 'Sub-table' ? adding.target.trim() : undefined,
  }]
}

/** The advisory mirror of the server's rule, so a typo costs no round trip. */
export function newColumnProblem(col: NewColumn, meta: TableMeta): string | null {
  const name = col.column_name.trim()
  if (!name) return 'Give the column a name'
  if (!SNAKE.test(name)) return 'Use lower_snake_case, starting with a letter'
  if (RESERVED.includes(name)) return `${name} is a standard column name`
  if (meta.columns.some((c) => c.column_name === name)) return `${meta.name} already has ${name}`
  if (col.column_type === ANY_TABLE_LINK && meta.columns.some((c) => c.column_name === `${name}_table`))
    return `${meta.name} already has ${name}_table`
  if (TARGET_REQUIRED_TYPES.includes(col.column_type) && !col.target.trim())
    return `A ${col.column_type} column needs its ${col.column_type === 'Choice' ? 'choices' : 'target Table'}`
  return null
}

export function RenameRow({ table, column }: { table: string; column: { column_name: string } }) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState(column.column_name)

  const rename = useMutation({
    mutationFn: () =>
      api.post<TableMeta>(`/api/table_def/${encodeURIComponent(table)}/rename_column`, {
        from: column.column_name,
        to: to.trim(),
      }),
    onSuccess: async () => {
      setOpen(false)
      await queryClient.invalidateQueries({ queryKey: ['meta', table] })
      await queryClient.invalidateQueries({ queryKey: ['import-targets'] })
    },
  })

  if (!open)
    return (
      <button
        type="button"
        className={touchLinkClasses('underline')}
        aria-label={`Rename ${column.column_name}`}
        data-testid={`ce-rename-${column.column_name}`}
        onClick={() => {
          setTo(column.column_name)
          setOpen(true)
        }}
      >
        Rename
      </button>
    )

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <input
        className={inputClasses('w-40 py-0.5')}
        value={to}
        aria-label={`New name for ${column.column_name}`}
        data-testid={`ce-rename-input-${column.column_name}`}
        onChange={(e) => setTo(e.target.value)}
      />
      <button
        type="button"
        className={buttonClasses({ variant: 'primary', className: 'py-0.5' })}
        data-testid={`ce-rename-go-${column.column_name}`}
        disabled={rename.isPending || !to.trim() || to.trim() === column.column_name}
        onClick={() => rename.mutate()}
      >
        {rename.isPending ? 'Renaming…' : 'Rename'}
      </button>
      <button type="button" className={buttonClasses({ className: 'py-0.5' })} onClick={() => setOpen(false)}>
        Cancel
      </button>
      {rename.isError && (
        <span
          className="text-negative"
          data-testid={`ce-rename-error-${column.column_name}`}
        >
          {rename.error instanceof ApiError ? rename.error.message : 'Could not rename'}
        </span>
      )}
    </span>
  )
}

/** #911: turn a text column into a link to the Table its values name, or a
 *  link back into text. */
export function LinkRow({ def, column, onDone }: {
  def: TableMeta
  column: TableMeta['columns'][number]
  onDone: (message: string) => void
}) {
  const queryClient = useQueryClient()
  const tables = usePickableTables()
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState('')
  const name = column.column_name
  const change = useMutation({
    mutationFn: (to: { column_type: string; reference_table: string | null }) =>
      api.put<TableMeta>(`/api/table_def/${encodeURIComponent(def.name)}`, {
        ...def,
        columns: def.columns.map((c) => (c.column_name === name ? { ...c, ...to } : c)),
      }),
    onSuccess: async (_meta, to) => {
      setOpen(false)
      onDone(to.column_type === 'Reference' ? `${name} now links to ${to.reference_table}` : `${name} is now text`)
      await queryClient.invalidateQueries({ queryKey: ['meta', def.name] })
      await queryClient.invalidateQueries({ queryKey: ['import-targets'] })
    },
  })
  const error = change.isError && (
    <span className="text-negative" data-testid={`ce-link-error-${name}`}>
      {change.error instanceof ApiError ? change.error.fields?.[name] ?? change.error.message : 'Could not change the column'}
    </span>
  )

  // #1021: a link moves between a Table and its views; the server keeps the
  // values only if each is a row of the new target, and says which are not.
  const base = column.reference_base ?? column.reference_table
  const family = (tables ?? []).filter((t) => t.row_id === base || (t.kind === 'view' && t.view_of === base))
  if (column.column_type === 'Reference' && column.reference_table && !column.table_column)
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        {family.length > 1 && (
          <select
            className={inputClasses('w-48 py-0.5')}
            aria-label={`Table ${name} links to`}
            data-testid={`ce-link-target-${name}`}
            value={column.reference_table}
            disabled={change.isPending}
            onChange={(e) => change.mutate({ column_type: 'Reference', reference_table: e.target.value })}
          >
            {family.map((t) => <option key={t.row_id} value={t.row_id}>{tableOptionLabel(t)}</option>)}
          </select>
        )}
        <button
          type="button"
          className={touchLinkClasses('underline')}
          aria-label={`Turn ${name} into text`}
          disabled={change.isPending}
          onClick={() => change.mutate({ column_type: 'Data', reference_table: null })}
        >
          Make text
        </button>
        {error}
      </span>
    )
  if (column.column_type !== 'Data') return null
  if (!open)
    return (
      <button
        type="button"
        className={touchLinkClasses('underline')}
        aria-label={`Turn ${name} into a link`}
        onClick={() => {
          change.reset()
          setOpen(true)
        }}
      >
        Make link
      </button>
    )
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <select
        className={inputClasses('w-44 py-0.5')}
        aria-label={`Table ${name} links to`}
        value={target}
        onChange={(e) => setTarget(e.target.value)}
      >
        <option value="">Choose a Table…</option>
        {(tables ?? []).map((t) => (
          <option key={t.row_id} value={t.row_id}>
            {tableOptionLabel(t)}
          </option>
        ))}
      </select>
      <button
        type="button"
        className={buttonClasses({ variant: 'primary', className: 'py-0.5' })}
        data-testid={`ce-link-go-${name}`}
        disabled={change.isPending || !target}
        onClick={() => change.mutate({ column_type: 'Reference', reference_table: target })}
      >
        {change.isPending ? 'Checking…' : 'Make link'}
      </button>
      <button type="button" className={buttonClasses({ className: 'py-0.5' })} onClick={() => setOpen(false)}>
        Cancel
      </button>
      {error}
    </span>
  )
}
