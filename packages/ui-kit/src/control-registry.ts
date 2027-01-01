// The registry of column controls (#1988): what draws a column of each type, in every place a column is drawn. A screen
// asks it by the column's type and never decides by type itself, so a new control is one entry. It knows nothing of how
// a control looks: the kit's own controls are in column-controls.tsx.
import type { ComponentType, ReactNode } from 'react'
import type { DisplaySettings } from './display-values'
import type { LinkFilterBox } from './ListFilterBoxes'
import type { ListColumnDef } from './list-columns'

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

/** The form a control is part of, for one that reads or changes the record's other columns. */
export interface FormAround {
  columns: KitColumn[]
  values: Record<string, unknown>
  setField: (column: string, value: unknown) => void
  /** Every field's error, as the server names them: a nested row's are `lines.0.item`. */
  errors: Record<string, string>
}

/** What a form's control is given. */
export interface EditControlProps {
  /** The Table the column belongs to: an attachment is filed under it. */
  table: string
  column: KitColumn
  value: unknown
  onChange: (value: unknown) => void
  /** The row being edited, when it has one yet: an attachment is filed under it. */
  row?: string
  /** The box's own attributes, to spread on it: its id, what labels and describes it, whether it is switched off. */
  inputProps: Record<string, unknown>
  className: string
  /** The page's own words for the platform's: a choice's label and the column's name. */
  translate: (text: string) => string
  /** An attachment is private unless the page says otherwise. */
  private?: boolean
  /** Only where the whole form is at hand: a field placed by itself has none. */
  form?: FormAround
}

export type ReadOnlyControlProps = EditControlProps & { settings: DisplaySettings }

export interface ColumnCellProps {
  column: { column_name: string; column_type: string }
  value: unknown
  /** The value in words, as the list writes it. */
  text: string
}

export interface FilterBoxProps {
  /** None for the Row ID. */
  column?: ListColumnDef
  value: string
  onChange: (value: string) => void
  /** Adds the filter, as Enter does. */
  onEnter: () => void
  linkBox?: LinkFilterBox
  translate: (text: string) => string
}

export interface FilterCondition {
  column: ListColumnDef
  op: string
  /** The page's picker for a link column, where it has one. */
  linkBox?: LinkFilterBox
}

/** What draws one type of column, in each place. */
export interface ControlSet {
  /** In a form. */
  edit: ComponentType<EditControlProps>
  /** In a form, for a column nobody may change. Without one, the form's own control, switched off. */
  readOnly?: ComponentType<ReadOnlyControlProps>
  /** In a list, for a value that is there. A linked record is the list's to draw: it asks for all their names at once. */
  cell: (cell: ColumnCellProps) => ReactNode
  /** The value box of a list's Add filter, for a condition. Where two conditions get the same box, what was typed stays. */
  filter: (condition: FilterCondition) => ComponentType<FilterBoxProps>
  /** The form also writes the value under its box, as the instance writes it. */
  formatted?: boolean
  /** The field takes the form's whole width. */
  wide?: boolean
}

export interface ControlRegistry {
  has: (type: string) => boolean
  /** The type's controls; plain text for a type nobody registered. */
  of: (type: string) => Readonly<ControlSet>
  /** A registry with these over this one's, which stays as it is. A type keeps whatever its entry leaves out. */
  extend: (layer: Record<string, Partial<ControlSet>>) => ControlRegistry
}

/** A registry of these sets; `plain` draws any other type, and what a new type leaves out. */
export function controlRegistry(sets: ReadonlyMap<string, Readonly<ControlSet>>, plain: Readonly<ControlSet>): ControlRegistry {
  const of = (type: string) => sets.get(type) ?? plain
  return {
    has: (type) => sets.has(type),
    of,
    extend: (layer) => controlRegistry(new Map([...sets, ...Object.entries(layer).map(([type, own]) => [type, { ...of(type), ...own }] as const)]), plain),
  }
}
