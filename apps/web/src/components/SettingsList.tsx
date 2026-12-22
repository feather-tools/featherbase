import type { ReactNode } from 'react'
import { DataList, Notice, fmtCount, type DataColumn } from '@featherbase/ui-kit'

// #1623: one way to show a list on Table Settings: a heading with its count and at most one action on its right,
// then the shared DataList, whose first column names each row. A refusal shows above the list.
export function SettingsList<Row>({ title, count, note, action, error, rows, columns, rowKey, selected, state, empty }: {
  title: string
  count?: number
  /** A line under the heading saying what the list holds, or what may be done here where it is less than usual. */
  note?: ReactNode
  action?: ReactNode
  error?: string | null
  rows: Row[]
  columns: DataColumn<Row>[]
  rowKey: (row: Row) => string
  selected?: (row: Row) => boolean
  state?: 'loading' | 'error' | 'ready'
  empty: string
}) {
  return (
    <section className="flex min-w-0 flex-col gap-2" data-testid="settings-list">
      <header className="flex min-h-10 items-center justify-between gap-4">
        <div className="flex items-baseline gap-3">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {count != null && <span className="text-sm text-ink-subtle">{fmtCount(count)}</span>}
        </div>
        {action}
      </header>
      {note && <p className="text-sm text-ink-muted">{note}</p>}
      {error && <div data-testid="settings-list-error"><Notice tone="negative">{error}</Notice></div>}
      <DataList caption={title} rows={rows} columns={columns} rowKey={rowKey} selected={selected} state={state}
        empty={{ title: empty, body: null }} />
    </section>
  )
}
