import { orWhenRefused } from '../errors'
import { permissionRefusal } from '../refusals'
import { ROW_KEY, getBacklinks, getMeta } from '../meta'
import { getDoc } from '../document'
import { countDocs, type Filter } from '../query'
import { permissionScope } from '../permissions'
import { registerCollectionAction, registerRowAction } from '../actions'
import { sql } from '../db'
import { anyTableBacklinks } from '../any-table-link'
import { storedTable } from '../views'

// Relational navigation (#100, pattern 1): every table that points at this
// row, with a permission-scoped count and a ready-to-use ListView filter.
//
//   GET /api/table/:table/:name:connections
//   → { connections: [{ table, column, via, count, filters }] }
//
// Direct backlink (Attendance.employee → Employee): filters is
// [[column, '=', name]] — droppable straight into /admin/:table?filters=.
// Via a sub-table (Item ← PO Line ← Purchase Order): `via` names the
// sub-table and filters is a compact 'related' relationship filter the
// list engine compiles to a scoped EXISTS server-side (NAV-002) — no name
// list, no cap.
//
// Tables the caller cannot read are omitted entirely — same posture as the
// sidebar, presentation scoping backed by real read checks on navigation.

interface Connection {
  table: string
  column: string
  via: string | null
  count: number
  filters: Filter[]
  // #432: the platform alone writes the connected Table's rows, so the Admin
  // offers no "new connected row" for it.
  system_written: boolean
}

// Table-level shape of the same map, no counts — what the list's Linked to
// filter or a relationship map needs before any row is chosen. Readable
// backlink tables only, same posture as :connections.
registerCollectionAction('backlinks', {
  effect: 'read',
  description: 'Tables whose Reference columns point at this table, and Tables holding it as a sub-table (no per-row counts).',
  handler: async ({ table: name, user }) => {
    // #1021: a view's rows are its base's, and so are the links to them.
    const table = await storedTable(name)
    if ((await permissionScope(user.row_id, table, 'read')) === 'none')
      throw await permissionRefusal(user.row_id, name, 'read')
    const backlinks = []
    for (const bl of await getBacklinks(table))
      if ((await permissionScope(user.row_id, bl.table, 'read')) !== 'none') backlinks.push(bl)
    // #1276: the readable Tables holding this one's rows as a sub-table (their
    // `parent`), so a list of those rows can be Linked to them.
    const holders: string[] = []
    for (const h of await sql`select distinct parent as holder from column_def
        where column_type = 'Sub-table' and row_table = ${table} order by 1`)
      if ((await permissionScope(user.row_id, String(h.holder), 'read')) !== 'none') holders.push(String(h.holder))
    return { backlinks, holders }
  },
})

registerRowAction('connections', {
  effect: 'read',
  description:
    'Tables whose Reference columns point at this row, with counts and ready-to-use list filters.',
  handler: async ({ table, name, user }) => {
    // Row-level read check (404/403 exactly like GET on the row itself).
    await getDoc(table, name, user.row_id)

    const connections: Connection[] = []
    // The count is what the caller's own list of these rows would hold. A link they may not see (its column, or the
    // sub-table it sits in, is not theirs to read) can't be filtered by, and is left out like a Table they can't
    // read: neither counted nor named, and the rest still answer (#1676). A hidden column is refused as one the Table
    // doesn't have, a hidden sub-table link by permission; through a sub-table, anything else is a failure to be said.
    const add = async (link: { table: string; column: string; via: string | null }, filters: Filter[]) => {
      if ((await permissionScope(user.row_id, link.table, 'read')) === 'none') return
      const count = await orWhenRefused(() => countDocs(link.table, filters, user.row_id), () => null,
        link.via ? ['PermissionError', 'SiteUpdatingError'] : ['ValidationError', 'PermissionError', 'SiteUpdatingError'])
      if (count === null) return
      const { table: from, column, via } = link
      connections.push({ table: from, column, via, count, filters, system_written: (await getMeta(from)).system_written === true })
    }
    // NAV-002: the via-link filter is a compact relationship filter the list engine evaluates server-side: no name
    // list to disclose, no 500-owner cap, and the shareable URL never goes stale.
    const through = (via: string, column: string): Filter[] => [[ROW_KEY, 'related', { via, column, table, filters: [[ROW_KEY, '=', name]] }]]
    for (const bl of await getBacklinks(table)) await add(bl, bl.via ? through(bl.via, bl.column) : [[bl.column, '=', name]])
    // #881: rows that link here through a link to a row of any Table, named
    // by its Table column and its row column together.
    for (const link of await anyTableBacklinks(sql, table))
      await add(link, link.via ? through(link.via, link.column) : [[link.table_column, '=', table], [link.column, '=', name]])
    return { connections }
  },
})
