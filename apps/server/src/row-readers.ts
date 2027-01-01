import { isWorkedOutColumn } from 'shared'
import { sql } from './db'
import { workedOutValues } from './worked-out-columns'
import { getMeta, type TableMeta } from './meta'
import { NOBODYS_ROW, ownsRow, type StoredRow } from './own-rows'
import { ALL_COLUMNS, coversRow, filterReadFields, hasPermission, hasSharedRow, includesColumn, isPrivileged, isSharedWith, permissionGrants, permittedColumns, type ColumnSelection } from './permissions'

type RowValues = Record<string, unknown>

export interface RowReader {
  columns: ColumnSelection
  childColumns: (childTable: string, parentColumn: string) => Promise<ColumnSelection>
}

// Spelled out, not ALL_COLUMNS: permissions.ts reaches this module through
// mandatory-access.ts, so its constants are not initialised yet here.
export const FULL_READER: RowReader = { columns: new Set(['*']), childColumns: async () => new Set(['*']) }

// #340: what leaves the platform (a webhook's body, an email rule's text) is
// read by nobody in particular, so it carries the basic tier only.
export const OUTSIDE_READER: RowReader = {
  columns: new Set(['@basic']),
  childColumns: async () => new Set(['@basic']),
}

/** `row` is the stored row holding the line items: they are whose it is. */
export async function childColumns(user: string, table: string, childTable: string, parentColumn: string, action: 'read' | 'write' | 'create', row?: StoredRow): Promise<ColumnSelection> {
  if (await isPrivileged(user)) return new Set(ALL_COLUMNS)
  const columns = await permittedColumns(user, childTable, action, row)
  const link = (await getMeta(table)).columns.find((column) => column.row_id === parentColumn)
  if (!link) return columns
  for (const grant of await permissionGrants(user, table, action)) {
    if (!includesColumn(new Set(grant.columns), link)) continue
    if (row !== undefined && !coversRow(user, grant, row)) continue
    // A level grant reaches the line items' Columns of the same level, as the
    // parent's level always did; a listed grant reaches only listed children.
    for (const level of grant.columns) if (level === '*' || level === '@basic') columns.add(level)
    for (const child of await permissionGrants(user, childTable, action, grant.id, parentColumn)) {
      // A Sub-table's grant names no people of its own: whose the row is, the grant it hangs on says.
      if (row !== undefined && child.scope === 'own_rows' && !ownsRow(user, grant.people, row)) continue
      for (const column of child.columns) columns.add(column)
    }
  }
  return columns
}

/** #1755: what someone reads of a sub-table through the records that hold its rows: its columns, over every Table with
 *  a column of it that they may read, or null where there is none. The rows arrive with their record, whatever their
 *  own right on the sub-table; a shared record is read whole. */
export async function columnsReadOnRecords(user: string, subTable: string): Promise<ColumnSelection | null> {
  const holders = await sql`select distinct parent from column_def where column_type = 'Sub-table' and row_table = ${subTable}`
  let read: ColumnSelection | null = null
  for (const { parent } of holders) {
    const holder = await getMeta(String(parent))
    if (await hasSharedRow(user, holder.name)) return new Set(['*'])
    if (!(await hasPermission(user, holder.name, 'read'))) continue
    const selection = await permittedColumns(user, holder.name, 'read')
    for (const grid of holder.columns)
      if (grid.column_type === 'Sub-table' && grid.row_table === subTable && includesColumn(selection, grid))
        read = new Set([...read ?? [], ...await childColumns(user, holder.name, subTable, grid.row_id, 'read')])
  }
  return read
}

export async function readerFor(user: string, table: string, action: 'read' | 'write', row?: StoredRow): Promise<RowReader> {
  return {
    columns: await permittedColumns(user, table, action, row),
    childColumns: (childTable, parentColumn) => childColumns(user, table, childTable, parentColumn, action, row),
  }
}

// #341: a loaded row as one reader may see it — columns above their tiers
// dropped from the row and from every sub-table row it carries.
export async function restrictRow(meta: TableMeta, row: RowValues, reader: RowReader): Promise<RowValues> {
  const out = filterReadFields(meta.columns, reader.columns, row)
  for (const f of meta.columns) {
    if (f.column_type !== 'Sub-table' || !Array.isArray(out[f.column_name])) continue
    const childMeta = await getMeta(f.row_table!)
    const columns = await reader.childColumns(childMeta.name, f.row_id)
    out[f.column_name] = (out[f.column_name] as RowValues[]).map((r) => filterReadFields(childMeta.columns, columns, r))
  }
  return out
}

// #341: the reply to a save, submit or cancel — the saved row as its caller
// may read it, without asserting read access the write already settled. As
// when the row is opened, a share shows every column.
export async function rowForCaller(table: string, row: RowValues, user: string): Promise<RowValues> {
  const shared = row.row_id != null && (await isSharedWith(user, table, String(row.row_id), 'read'))
  const meta = await getMeta(table)
  const reader = shared ? FULL_READER : await readerFor(user, table, 'read', row)
  const readable = await restrictRow(meta, row, reader)
  // #2001: with its Lookups and Counts, as when the row is opened.
  const workedOut = row.row_id == null ? [] : meta.columns.filter((c) => isWorkedOutColumn(c) && includesColumn(reader.columns, c))
  return { ...readable, ...await workedOutValues(meta, workedOut, readable, user) }
}

// #342: Comment and Version rows are about one row each (ref_table,
// ref_name), so they are read through that row's access, not the grant on
// their own Table alone. #609: so is a File attached to a row; one attached
// to a whole Table, or to nothing, stays with the File grant.
export const SENSITIVE_HISTORY_TABLES = new Set(['Version', 'Import Conflict', 'Import Source'])

export const ROW_ATTACHED_TABLES = new Set(['Comment', 'Version', 'File', 'Import Conflict', 'Import Source'])

// #342: a Version's diff can carry any column of its row, so a reader whose
// tiers stop short of a column the Table restricts reads its history only
// through the row's activity, which filters each change.
export async function seesEveryColumn(user: string, meta: TableMeta, row: StoredRow = NOBODYS_ROW, action: 'read' | 'write' = 'read'): Promise<boolean> {
  const reader = await readerFor(user, meta.name, action, row)
  if (!meta.columns.every((column) => includesColumn(reader.columns, column))) return false
  for (const column of meta.columns.filter((column) => column.column_type === 'Sub-table')) {
    const child = await getMeta(column.row_table!)
    const selected = await reader.childColumns(child.name, column.row_id)
    if (!child.columns.every((column) => includesColumn(selected, column))) return false
  }
  return true
}
