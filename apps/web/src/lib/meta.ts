import { useQueries, useQuery } from '@tanstack/react-query'
import { api } from './api'
import { useRemembered } from './frame-memory'
import type { ReadingPresentation } from 'shared'
import { tableLabel } from '@featherbase/ui-kit'

export interface ColumnDef {
  row_id: string
  parent: string
  position: number
  column_name: string
  label: string | null
  column_type: string
  reference_table: string | null
  /** #1021: when reference_table is a view, the base Table its rows are of. */
  reference_base?: string
  /** #881: on a link to a row of any Table, the column holding its Table;
   *  its `choices` then lists the Tables allowed, one per line. */
  table_column?: string | null
  choices: string | null
  choice_labels?: Record<string, string> | null
  row_table: string | null
  reqd: boolean
  unique: boolean
  default_value: string | null
  /** needs-column: the column of this Table that must be filled before this one. */
  needs_column?: string | null
  read_only: boolean
  hidden: boolean
  in_list_view: boolean
  /** #1728: a file column whose files are public; every other file column's are private. */
  public_files?: boolean
  tier: 'basic' | 'restricted'
  /** One plain line shown under the control (#473). */
  description?: string | null
  /** #2001: on a Lookup or a Count, which it is. Its `column_type` is then the column it is drawn as, read-only, and
   *  the rest say what it is worked out from. */
  worked_out?: 'Lookup' | 'Count'
  lookup_reference?: string | null
  lookup_column?: string | null
  count_table?: string | null
  count_reference?: string | null
  count_filters?: [string, string, unknown][] | null
  /** On a source-bound Table: the source table this column's foreign key lands on (#796). */
  source_fk_schema?: string | null
  source_fk_table?: string | null
  created_by: string
  updated_by: string
  created_at: string
  updated_at: string
  submission_status: string
}

export interface TableMeta {
  name: string
  /** The Table as people read it ("Ticket"); `name` is internal ("tickets.ticket"). Use tableLabel. */
  label?: string | null
  module: string
  kind: 'table' | 'sub_table' | 'settings' | 'view'
  /** #1021: a view's base Table and the filters choosing its rows. A view
   *  holds no rows of its own: its rows open and save as base rows. */
  view_of?: string | null
  view_filters?: [string, string, unknown][] | null
  is_submittable: boolean
  id_pattern: string
  title_column: string | null
  reading_presentation?: ReadingPresentation | null
  sort_column: string
  sort_order: string
  track_changes: boolean
  enable_assignments?: boolean
  enable_tags?: boolean
  enable_files?: boolean
  enable_discussion?: boolean
  /** #1259: a queue's lists open on cards (List And Record) until a person chooses. */
  queue?: boolean
  /** #1273: where a feed row is corrected: an address in the instance, {column} for the row's value. */
  correction_path?: string | null
  description: string | null
  custom: boolean
  // #74: platform tables created by the migration chain — grouped under the
  // sidebar's collapsed System section, never hidden.
  system: boolean
  // #651: the installed app that owns this Table, if any.
  owner_app?: string | null
  // #432: the platform alone writes this Table's rows (Activity Log, Version,
  // Background Job, …). Lists and forms show it read-only for everyone.
  system_written?: boolean
  /** Private work (mandatory access); never deleted permanently (#859). */
  access_policy?: unknown
  // #905: an archived Table keeps its rows readable but takes no new rows or
  // edits. Who archived it, when, and what replaced it.
  archived_at?: string | null
  archived_by?: string | null
  archived_note?: string | null
  // EDS-13: set when the Table is bound to an external Data Source. The Admin
  // shows a source badge and, for read-only sources, renders lists/forms
  // without any write affordance.
  data_source?: string | null
  external_pk?: string | null
  external_modified?: string | null
  source_access?: 'read_only' | 'read_write' | null
  source_engine?: string | null
  // Server-derived: engine can write AND access is read_write. The Admin
  // gates every write affordance on this, never on access alone.
  source_writable?: boolean
  created_by: string
  updated_by: string
  created_at: string
  updated_at: string
  submission_status: string
  position: number
  columns: ColumnDef[]
  /** Column names the caller may read; served per request beside cached metadata. */
  readable_columns?: string[]
  /** #1273: the columns the caller may give a new row; served per request like readable_columns. */
  creatable_columns?: string[]
  /** Server-resolved storage, never inferred from a display label. */
  storage_identity?: {
    schema: string
    relation: string
    row_key: string[]
    data_source: string | null
    discriminator: { table_name: string } | null
  } | null
}

export { NO_COLUMN_TYPES, linkRowsTable, tableLabel } from '@featherbase/ui-kit'

/** When the platform made and last changed a row: on every row, in no Table's columns. */
export const ROW_STAMPS: Record<'created_at' | 'updated_at', { label: string; column_type: 'Datetime'; by: 'created_by' | 'updated_by' }> = {
  created_at: { label: 'Created', column_type: 'Datetime', by: 'created_by' },
  updated_at: { label: 'Updated', column_type: 'Datetime', by: 'updated_by' },
}

export const COLUMN_TYPES = [
  'Data', 'Int', 'Float', 'Currency', 'Check', 'Choice', 'Date', 'Datetime',
  'Text', 'Long Text', 'Reference', 'Sub-table', 'Attach', 'Attach Image', 'JSON',
  'Section Break', 'Column Break',
] as const

export { isArchived, isRowsReadOnly, isSourceReadOnly, isSystemWritten } from '@featherbase/ui-kit'

/** #1021: a view: a filtered lens on its base, whose rows are its base's. */
export function isView(meta: TableMeta | undefined): meta is TableMeta & { kind: 'view'; view_of: string } {
  return meta?.kind === 'view' && Boolean(meta.view_of)
}

/** One plain line for a view's filter: "Is Store is Yes, Region is North". */
export function describeViewFilters(meta: Pick<TableMeta, 'columns' | 'view_filters'>): string {
  const words: Record<string, string> = {
    '=': 'is', '!=': 'is not', '>': 'is more than', '<': 'is less than', '>=': 'is at least', '<=': 'is at most',
    like: 'is like', 'not like': 'is not like', in: 'is one of', 'not in': 'is none of',
  }
  const shown = (v: unknown) => v === true ? 'Yes' : v === false ? 'No' : v === null ? 'empty' : Array.isArray(v) ? v.map(String).join(', ') : String(v)
  return (meta.view_filters ?? []).map(([column, op, value]) => {
    const col = meta.columns.find((c) => c.column_name === column)
    // The server keeps only VIEW_OPERATORS (views.ts), each worded above.
    return `${col?.label ?? column} ${words[op]} ${shown(value)}`
  }).join(', ')
}

/** The one query for a Table's metadata — shared by useMeta and by callers
 *  that must know a Table exists before acting (the recents recorder). */
export function metaQuery(table: string) {
  return {
    queryKey: ['meta', table],
    queryFn: () => api.get<TableMeta>(`/api/table/${encodeURIComponent(table)}:meta`),
    staleTime: 60_000,
  }
}

export function useMeta(table: string, enabled = true) {
  return useQuery({ ...metaQuery(table), enabled: enabled && Boolean(table) })
}

export function useTableLabel(table: string): string {
  return useShownTableLabel(table)
}

/** The label the sidebar's rows show; #1768: on the tab's next page the last one known, until the Table answers. */
export function useShownTableLabel(table: string, enabled = true): string {
  const meta = useMeta(table, enabled).data
  return useRemembered(`table-label:${table}`, meta && tableLabel(table, meta)) ?? tableLabel(table, undefined)
}

/** #1241: the labels of several Tables at once, each its name while it loads. */
export function useTableLabels(tables: readonly string[]): (table: string) => string {
  const unique = [...new Set(tables.filter(Boolean))]
  const metas = useQueries({ queries: unique.map((t) => metaQuery(t)) })
  return (table) => tableLabel(table, metas[unique.indexOf(table)]?.data)
}

