/** What a Table's description says of whether its rows may be changed at all. */
export interface RowsWritableMeta {
  kind?: string
  view_of?: string | null
  data_source?: string | null
  source_writable?: boolean
  system_written?: boolean
  archived_at?: string | null
}

// EDS-7: a bound Table on a read-only source (or a source whose engine has
// no write path) accepts no writes; the Admin drops the affordances entirely
// (EDS-13: "absent, not merely disabled"). Trusts the server-derived
// source_writable — a duckdb source misconfigured read_write still reads
// as read-only here (review finding 7).
export function isSourceReadOnly(meta: RowsWritableMeta | undefined): boolean {
  if (!meta?.data_source) return false
  return meta.source_writable !== true
}

// #432: rows only the platform writes — no create, edit, delete, import,
// merge or column change for anyone, administrators included.
export function isSystemWritten(meta: RowsWritableMeta | undefined): boolean {
  return meta?.system_written === true
}

/** #905: archived: its rows read only for everyone, until it is un-archived. */
export function isArchived(meta: RowsWritableMeta | undefined): boolean {
  return Boolean(meta?.archived_at)
}

// Every row-write affordance (New, Save, Delete, Rename, Import, bulk edit)
// hangs on this: absent when a read-only source owns the rows or when the
// platform does. A view's rows (#1021) are its base's.
export function isRowsReadOnly(meta: RowsWritableMeta | undefined): boolean {
  return isSourceReadOnly(meta) || isSystemWritten(meta) || isArchived(meta) || Boolean(meta?.kind === 'view' && meta.view_of)
}
