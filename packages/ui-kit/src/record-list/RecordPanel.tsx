// #1819: the right side of a list, for a Table whose page says nothing of its own: the record's number and what can be
// done with the panel, its title and tags, its fields one under the other, and its comments. The whole page has its
// files and linked records below those.
import type { ReactNode } from 'react'
import { rowDisplayTitle } from 'shared'
import { Comments } from '../Comments'
import { Files } from '../Files'
import { X } from '../icons'
import { viewColumns, type ListTableMeta } from '../list-columns'
import { LinkedRecords } from '../LinkedRecords'
import { usePlatformRead } from '../platform'
import { metaPath } from '../platform-reads'
import { RecordLink } from '../RecordLink'
import { RecordStar } from '../RecordStar'
import { recordPath } from '../Retirement'
import { tablePath } from '../table-views'
import { Tags } from '../Tags'
import { IconButton, smallButtonClasses } from './parts'
import type { PlainRow, RecordAt } from './types'
import { useValues } from './values'

export function RecordPanel({ table, row, at }: { table: string; row: string; at: RecordAt }) {
  const meta = usePlatformRead<ListTableMeta & { enable_files?: boolean; view_of?: string | null }>(metaPath(table))
  const read = usePlatformRead<PlainRow>(recordPath(table, row), { topics: [tablePath(table)], live: { table, row } })
  const record = read.data
  // Every column this person may read, the title apart: that is the heading.
  const [, ...columns] = meta.data ? viewColumns(meta.data, {}, new Set(meta.data.columns.map((c) => c.column_name))) : []
  const { draw } = useValues(table, record ? [record] : [], columns)
  let body: ReactNode = <p className="m-0 text-sm text-ink-subtle">Loading…</p>
  if (read.error || meta.error) body = <p role="alert" className="m-0 text-sm text-negative">This record could not be read.</p>
  else if (record && meta.data) body = <>
    <div className="flex items-start gap-2"><h2 className="m-0 min-w-0 text-xl leading-7 font-semibold wrap-anywhere text-ink">{rowDisplayTitle(meta.data, record, row)}</h2>
      <span className="flex h-7 items-center"><RecordStar table={meta.data.view_of ?? table} row={row} name={rowDisplayTitle(meta.data, record, row)} size="title" /></span></div>
    <Tags table={table} row={row} className="-mt-2" />
    <dl className="m-0 grid grid-cols-[9rem_minmax(0,1fr)] gap-x-4 gap-y-2.5 text-sm">
      {columns.map((c) => <div key={c.column_name} className="contents"><dt className="text-ink-muted">{c.label}</dt><dd className="m-0 min-w-0 wrap-anywhere text-ink">{draw(record, c) ?? <span className="text-ink-subtle">—</span>}</dd></div>)}
    </dl>
    {/* On a narrow panel its row of filters is wider than the panel: it scrolls by itself. */}
    <div className="[&_[aria-label=Show]]:max-w-full [&_[aria-label=Show]]:overflow-x-auto"><Comments table={table} row={row} changedAt={record.updated_at as string | undefined} /></div>
    {at.full && <>
      <Files table={table} row={row} readOnly={!meta.data.enable_files} />
      <LinkedRecords table={table} row={row} />
    </>}
  </>
  return (
    <>
      <div className="flex min-h-[3.25rem] shrink-0 items-center gap-2 px-5 pt-1">
        <span className="min-w-0 flex-1 truncate text-sm text-ink-subtle"><RecordLink table={table} rowId={row} name={row} /></span>
        {!at.phone && <button type="button" className={smallButtonClasses('shrink-0', 'quiet')} data-testid={at.full ? 'half' : 'full'} onClick={() => at.setFull(!at.full)}>{at.full ? 'Back To The List' : 'Open Full Page'}</button>}
        <IconButton label="Close" testid="close" onClick={at.close}><X size={17} aria-hidden /></IconButton>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto px-5 pb-5" data-testid="record-panel"><div className={at.full ? 'mx-auto flex w-full max-w-4xl flex-col gap-4' : 'contents'}>{body}</div></div>
    </>
  )
}
