import { useEffect } from 'react'

// #1937: a page says which record a person opened on it, so that it is in Recently Opened and Cmd+K. A record link says
// so by itself, and so does a RecordList; a page that shows an open record in a way of its own calls useRecordOpened.

/** What the platform's bar listens for. */
export const RECORD_OPENED = 'featherbase:record-opened'
/** `here`: the page's address leads back to it, however it writes the record (`/projects/task/86`). */
export interface OpenedRecord { table: string; row: string; name: string; here?: boolean }

export function sayOpened(record: OpenedRecord) {
  window.dispatchEvent(new CustomEvent<OpenedRecord>(RECORD_OPENED, { detail: record }))
}

/** Says so once for each record. Null or without a name: none is open, or it is still being read. */
export function useRecordOpened(record: Partial<OpenedRecord> | null | undefined) {
  const { table, row, name, here } = record ?? {}
  useEffect(() => {
    if (!table || !row || !name) return
    // Once the page's address has moved on to it: that is where it is opened again.
    const soon = setTimeout(() => sayOpened({ table, row, name, here }))
    return () => clearTimeout(soon)
  }, [table, row, Boolean(name)]) // eslint-disable-line react-hooks/exhaustive-deps -- a new name is not another opening
}
