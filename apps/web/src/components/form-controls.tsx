// The Admin form's own controls, over the kit's (#1988): its link picker, which also opens, filters and creates the
// linked row, and the grid of a sub-table's rows. An app's page keeps the kit's.
import { columnControls, type EditControlProps } from '@featherbase/ui-kit'
import type { ColumnDef } from '../lib/meta'
import { ChildGrid } from './ChildGrid'
import type { Row } from './form-row'
import { LinkControl, anyTableFilters } from './LinkControl'

function SubTable({ column, inputProps, form }: EditControlProps) {
  const { values, setField, errors } = form!
  return (
    <ChildGrid
      id={String(inputProps.id)}
      labelledBy={String(inputProps['aria-labelledby'])}
      field={column as ColumnDef}
      rows={(values[column.column_name] as Row[] | undefined) ?? []}
      onChange={(rows) => setField(column.column_name, rows)}
      errors={errors}
    />
  )
}

// #881: a link to a row of any Table takes its Table from the row's own Table column, chosen first; a Table column
// offers only the Tables its row column allows, and choosing another Table clears the row.
function LinkedRow({ column, value, onChange, className, inputProps, form }: EditControlProps) {
  const { columns, values, setField } = form!
  const field = column as ColumnDef
  if (field.table_column) {
    const chosen = values[field.table_column]
    if (chosen == null || chosen === '')
      return <input type="text" className={className} {...inputProps} disabled value="" placeholder="Choose its Table first" />
    return (
      <LinkControl
        key={String(chosen)}
        field={{ ...field, reference_table: String(chosen) }}
        value={value}
        onChange={onChange}
        className={className}
        common={inputProps}
        anyTable
      />
    )
  }
  const bound = field.reference_table === 'Table'
    ? (columns as ColumnDef[]).filter((c) => c.table_column === field.column_name)
    : []
  return (
    <LinkControl
      field={field}
      value={value}
      onChange={bound.length ? (next) => {
        if (next !== value) for (const row of bound) setField(row.column_name, null)
        onChange(next)
      } : onChange}
      className={className}
      common={inputProps}
      extraFilters={bound.length ? anyTableFilters(bound) : undefined}
    />
  )
}

export const formControls = columnControls.extend({
  Reference: { edit: LinkedRow },
  'Sub-table': { edit: SubTable, wide: true },
})
