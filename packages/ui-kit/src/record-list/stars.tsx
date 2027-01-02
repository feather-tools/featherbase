// #1910: the person's stars in the shared list: on every row, and first where they chose so. All that decides which rows
// come first, and why, is here; the list asks for its rows in order.
import { RecordStar, useStars } from '../RecordStar'
import { useOpening, type Opening } from './opening'
import type { RecordListPieces, RecordRow } from './types'

type Starrable<R extends RecordRow> = Pick<RecordListPieces<R>, 'table' | 'starTable' | 'fixedOrder'>

/** The star on one row, where the list is of a Table: nothing else can be starred. */
export const StarOf = <R extends RecordRow>({ list, row, className }: { list: RecordListPieces<R>; row: R; className?: string }) =>
  list.table ? <span className={className}><RecordStar table={list.starTable ?? list.table} row={row.row_id} name={list.nameOf(row)} /></span> : null

/** What the stars do to a list's order. `order`: the starred rows before the others where the person chose that, each part
 *  as it was. `settled`: that order is known. `choice`: what the Sort menu offers; none where nothing can be starred, or
 *  the list has an order of its own. */
export function useListStars<R extends RecordRow>({ table, starTable = table, fixedOrder }: Starrable<R>, opening: Pick<Opening, 'now' | 'setStarredFirst'>) {
  const offered = Boolean(starTable) && !fixedOrder, first = offered && opening.now.starredFirst, stars = useStars(first)
  const starred = (row: R) => stars.has(starTable!, row.row_id)
  return {
    order: (rows: R[]): R[] => (first ? [...rows.filter(starred), ...rows.filter((row) => !starred(row))] : rows),
    settled: !first || stars.known(starTable!) || Boolean(stars.retry),
    choice: offered ? { first, onFirst: opening.setStarredFirst } : undefined,
  }
}

/** The rows in the order this person has them on the list `name`, as far as their stars go: for the same records listed
 *  elsewhere, such as in an app's sidebar, so that the two never disagree. */
export function useStarredFirst<R extends RecordRow>({ name, table, start }: Pick<RecordListPieces<R>, 'name' | 'start'> & { table: string }, rows: R[]): R[] {
  return useListStars<R>({ table }, useOpening({ name, table, start, link: {}, layouts: [], groups: [] })).order(rows)
}
