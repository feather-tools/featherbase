// #910 D5: a row as people read it: its name first, then the code people use. #1665: the UI kit's, so a filter's words,
// Quick Filter and Linked to… name rows alike in the Admin and on an app's page.
import { OPAQUE_ID, UNSEEN_ROW } from 'shared'
import type { ListTableMeta } from './list-columns'
import { metaPath, usePlatformReads, useRowTitles, type RowRef } from './platform-reads'

type NamedTable = Pick<ListTableMeta, 'title_column' | 'id_pattern' | 'data_source'>

// Ids the platform makes up: content hashes, plain counters, opaque person
// ids and numbered series ("PL-.####").
export function generatedIds(pattern: string): boolean {
  return pattern === 'hash' || pattern === 'integer' || pattern.startsWith('opaque:') || /\.#+$/.test(pattern)
}

/** The code shown after a linked row's name: its id, when the Table has a
 *  title column and its ids are codes people use (set by a column, a source's
 *  key or the person creating the row), and the name does not already say it. */
export function shownCode(meta: NamedTable, rowId: string, title: string): string | undefined {
  if (!meta.title_column || meta.title_column === 'row_id') return undefined
  if (!meta.data_source && generatedIds(meta.id_pattern)) return undefined
  if (OPAQUE_ID.test(rowId) || rowId === title) return undefined
  // #1218: a key composed from the name ("LKS-Bags & Silk-2026-11-17" for "Bags & Silk") adds nothing a person reads.
  if (title.trim() && rowId.toLowerCase().includes(title.trim().toLowerCase())) return undefined
  return rowId
}

/** A linked row as people read it: its name, and the code that follows it. */
export type RowName = { state: 'loading' } | { state: 'unreadable' } | { state: 'read'; title: string; code?: string }

/** A row as a filter names it, in a chip and on the path bar: its title alone
 *  (#792, #1276: "Site: Bayside"), or the neutral words. */
export function filterRowName(name: RowName | undefined): string {
  return name?.state === 'read' ? name.title : rowNameText(name ?? { state: 'loading' })
}

/** A row name as one string: "Enchakkal Supermarket · 1503", or the neutral words. */
export function rowNameText(name: RowName, loading = '…'): string {
  if (name.state === 'unreadable') return UNSEEN_ROW
  if (name.state === 'loading') return loading
  return name.code ? `${name.title} · ${name.code}` : name.title
}

/** The order a group lists its rows in: by code where rows have codes people
 *  use, else by name, so "the first 20" are the same 20 every time. */
export function groupOrder(meta: NamedTable & Pick<ListTableMeta, 'readable_columns'>): string | undefined {
  const title = meta.title_column && meta.title_column !== 'row_id' ? meta.title_column : undefined
  if (title && (meta.data_source || !generatedIds(meta.id_pattern))) return 'row_id asc'
  // The server refuses a sort by a column this person may not read, which would fail the whole group (#1676).
  return title && (meta.readable_columns?.includes(title) ?? true) ? `${title} asc` : undefined
}

/** The names of these rows, for this person, in the same order: asked through the page's calls. */
export function useRowNames(refs: RowRef[]): RowName[] {
  const titles = useRowTitles(refs)
  const tables = [...new Set(refs.map((r) => r.table))]
  const metas = usePlatformReads<ListTableMeta>(tables.map(metaPath))
  return refs.map((ref, i) => {
    const title = titles[i]
    if (title === undefined) return { state: 'loading' }
    if (title === null) return { state: 'unreadable' }
    const meta = metas[tables.indexOf(ref.table)]?.data
    return { state: 'read', title, code: meta ? shownCode(meta, ref.row_id, title) : undefined }
  })
}
