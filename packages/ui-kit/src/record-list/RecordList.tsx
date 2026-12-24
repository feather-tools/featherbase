// #1819: one list for every Table and every app: as a table, a board or cards, in groups, with the open record beside
// it. It came out of BIsquared's Projects app, so whoever learns one list knows them all.
//
//   <RecordList table="planner.job" />
//
// shows a Table with nothing declared: its own columns, its choices, links and yes/no columns to group by, changes in
// the row with Undo, and a panel for the open record. A page says only what is its own:
//
//   <RecordList table="planner.job" name="mine" start={{ layout: 'board', group: 'stage' }} card={…} record={…} onDrop={…} />
//
// A page that has its rows already gives them, with the pieces to draw them by (RecordListPieces); the list then reads
// and saves nothing itself, and `drop` and the cells do what the page says.
//
// What a person last chose on a list (`name`) is kept for them, then the site's default for the page holds, then
// `start` (opening.ts).
import { OneList } from './OneList'
import { PlainList } from './PlainList'
import type { RecordListPieces, RecordRow, TablePieces } from './types'

export function RecordList(list: TablePieces & { rows?: undefined }): React.ReactElement
export function RecordList<R extends RecordRow>(list: RecordListPieces<R>): React.ReactElement
export function RecordList(list: (TablePieces & { rows?: undefined }) | RecordListPieces<RecordRow>) {
  // Another list on the same page is another list: its own search, picks and open record.
  return list.rows ? <OneList key={list.name} list={list} /> : <PlainList key={`${list.table}\u0000${list.name ?? ''}`} {...list} />
}
