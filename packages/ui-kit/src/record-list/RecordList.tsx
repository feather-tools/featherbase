// #1819: the one list.
import { OneList } from './OneList'
import type { RecordListPieces, RecordRow } from './types'
export function RecordList<R extends RecordRow>(list: RecordListPieces<R>) {
  return <OneList key={list.name} list={list} />
}
