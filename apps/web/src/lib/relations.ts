import { useQueries, useQuery } from '@tanstack/react-query'
import { listResource } from './api'
import type { Connection } from './connections'
import { metaQuery, tableLabel, type TableMeta } from './meta'
import { rowTitleQuery } from './row-titles'
import { backlinkGroups, shownCode, type BacklinkGroup, type RowName } from '@featherbase/ui-kit'

export {
  backlinkGroups, filterRowName, forwardLinks, groupKey, groupOrder, rowNameText, shownCode, type BacklinkGroup, type ForwardLink, type RowName,
} from '@featherbase/ui-kit'

// #910 D3: what the drill pane, the map and the tree show about one row,
// composed from reads the server already scopes by permission — the row
// itself, its counted backlinks (:connections), a group's rows (the list
// read with the connection's filters) and the titles of the rows it points
// at (the batched row-title lookup). No endpoint of its own: a link whose
// title does not come back is a row the viewer cannot read, shown with no
// name, no id and no action (checklist item 22).

export type LinkTitle = { state: 'loading' } | { state: 'unreadable' } | { state: 'read'; title: string }

/** A title lookup's answer as the pane shows it. */
export function linkTitleState(q: { isPending: boolean; data: string | null | undefined }): LinkTitle {
  if (q.isPending || q.data === undefined) return { state: 'loading' }
  return q.data === null ? { state: 'unreadable' } : { state: 'read', title: q.data }
}

/** The titles of these rows, for this viewer, in the same order. */
export function useLinkTitles(refs: { table: string; row_id: string }[]): LinkTitle[] {
  const titles = useQueries({ queries: refs.map((r) => rowTitleQuery(r.table, r.row_id)) })
  return titles.map(linkTitleState)
}

export function useLinkTitle(table: string | undefined, rowId: string | undefined): LinkTitle {
  return useLinkTitles(table && rowId ? [{ table, row_id: rowId }] : [])[0] ?? { state: 'loading' }
}

/** How many rows a tree group shows before "show all". */
export const TREE_PAGE = 20

/** The most rows one list read returns: "show all" shows up to this many. */
export const ALL_ROWS = 500

/** A group's rows: the connected Table's list, narrowed by the connection's
 *  filters, `limit` at a time. */
export function useGroupRows(connection: Pick<Connection, 'table' | 'filters'>, opts: { fields: string[]; limit: number; enabled?: boolean; orderBy?: string }) {
  return useQuery({
    ...groupRowsQuery(connection, opts),
    enabled: opts.enabled !== false,
  })
}

/** The one query for a group's rows (or, with no filters, a page of a Table's rows). */
export function groupRowsQuery(connection: Pick<Connection, 'table' | 'filters'>, opts: { fields: string[]; limit: number; start?: number; orderBy?: string }) {
  return {
    queryKey: ['group-rows', connection.table, JSON.stringify(connection.filters), opts.fields, opts.limit, opts.start ?? 0, opts.orderBy ?? null],
    queryFn: () => listResource(connection.table, {
      filters: connection.filters,
      fields: opts.fields,
      order_by: opts.orderBy,
      limit_start: opts.start || undefined,
      limit_page_length: opts.limit,
    }),
  }
}

// ---------- D5: name first, then the code people use ----------
// How a named row reads is the UI kit's (#1665); the titles here come from the Admin's own cache.

/** The names of these rows, for this viewer, in the same order (D5). */
export function useRowNames(refs: { table: string; row_id: string }[]): RowName[] {
  const titles = useLinkTitles(refs)
  const tables = [...new Set(refs.map((r) => r.table))]
  const metas = useQueries({ queries: tables.map((t) => metaQuery(t)) })
  return refs.map((ref, i) => {
    const t = titles[i]
    if (t.state !== 'read') return t
    const meta = metas[tables.indexOf(ref.table)]?.data
    return { state: 'read', title: t.title, code: meta ? shownCode(meta, ref.row_id, t.title) : undefined }
  })
}

export function useRowName(table: string | undefined, rowId: string | undefined): RowName {
  return useRowNames(table && rowId ? [{ table, row_id: rowId }] : [])[0] ?? { state: 'loading' }
}

/** #1237: the groups of a row's connections, named as people read them: each
 *  linked Table by its label, and two links from one Table by their columns'
 *  labels. Loads the metadata of every Table involved. */
export function useBacklinkGroups(connections: Connection[] | undefined): BacklinkGroup[] {
  const tables = [...new Set((connections ?? []).flatMap((c) => [c.via ?? c.table, c.table]))]
  const metas = useQueries({ queries: tables.map((t) => metaQuery(t)) })
  if (!connections) return []
  const metaOf = (t: string) => metas[tables.indexOf(t)]?.data
  return backlinkGroups(
    connections,
    (c) => metaOf(c.via ?? c.table)?.columns.find((x) => x.column_name === c.column)?.label ?? c.column,
    (t) => tableLabel(t, metaOf(t)),
  )
}
