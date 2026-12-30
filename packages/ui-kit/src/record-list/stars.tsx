// #1910: the person's stars in the shared list: on every row, and first where they chose so.
import { RecordStar, useStars } from '../RecordStar'
import { useOpening } from './opening'
import type { RecordListPieces, RecordRow } from './types'

/** The star on one row, where the list is of a Table: nothing else can be starred. */
export const StarOf = <R extends RecordRow>({ list, row, className }: { list: RecordListPieces<R>; row: R; className?: string }) =>
  list.table ? <span className={className}><RecordStar table={list.starTable ?? list.table} row={row.row_id} name={list.nameOf(row)} /></span> : null

/** The starred rows before the others; both keep their order. */
export const starredFirst = <R extends RecordRow>(rows: R[], starred: (row: R) => boolean): R[] => [...rows.filter(starred), ...rows.filter((row) => !starred(row))]

/** The rows with this person's starred ones first, if they chose that on the list `name`: for the same records listed
 *  elsewhere, such as in an app's sidebar, so that the two never disagree. */
export function useStarredFirst<R extends RecordRow>({ name, table, start }: Pick<RecordListPieces<R>, 'name' | 'start'> & { table: string }, rows: R[]): R[] {
  const { now } = useOpening({ name, table, start, link: {}, layouts: [], groups: [] }), stars = useStars(now.starredFirst)
  return now.starredFirst ? starredFirst(rows, (row) => stars.has(table, row.row_id)) : rows
}
