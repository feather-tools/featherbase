// The records a data quality ticket covers, from the instance's Data Quality Row Table. Everyone who can see the ticket
// sees them. Each links to its record, and its status to where it is marked fixed, only for a viewer who may open those.
import { useState } from 'react'
import { RecordLink, StatusPill, cx } from '@featherbase/ui-kit'
import { Part } from './layouts/TicketView'
import { small } from './layouts/parts'
import { display } from './ticket-words'

const COVERED_TABLE = 'Data Quality Row'
export type CoveredRow = { table: string; row: string; note: string | null; fixed_on: string | null; link: boolean; record: string | null }
export type Covered = { rows: CoveredRow[]; total: number; fixed: number }
/** Past this many records, fixed ones are folded away until asked for. */
const LONG = 10

export function CoveredRowsCard({ covered, setup }: { covered?: Covered; setup?: string }) {
  const [showFixed, setShowFixed] = useState((covered?.total ?? 0) <= LONG)
  if (!covered?.rows.length) return setup ? <p className="m-0 text-[13px] text-ink-subtle" role="note">{setup}</p> : null
  const tables = [...new Set(covered.rows.map((r) => r.table))].sort(), shown = covered.rows.filter((r) => showFixed || !r.fixed_on)
  return (
    <Part title="Records To Fix" note={`${covered.total}, ${covered.fixed === covered.total ? 'all fixed' : `${covered.fixed} fixed`}`} testid="covered-rows">
      {covered.fixed > 0 && covered.fixed < covered.total && <button type="button" className={small('!min-h-7 justify-self-start px-2', 'quiet')} aria-pressed={showFixed} onClick={() => setShowFixed(!showFixed)}>{showFixed ? 'Hide Fixed' : `Show Fixed (${covered.fixed})`}</button>}
      {tables.map((table) => <div key={table} className="grid">
        <span className="text-[13px] text-ink-subtle">{table}</span>
        {shown.filter((r) => r.table === table).map((r) => <div key={r.row} className={cx('flex min-h-9 items-center gap-2 text-sm', r.fixed_on && 'text-ink-subtle')}>
          <span className="min-w-0 shrink-0"><RecordLink table={r.table} rowId={r.row} name={r.row} canOpen={r.link} /></span><span className="min-w-0 flex-1 truncate" title={r.note ?? undefined}>{r.note}</span>
          <StatusPill tone={r.fixed_on ? 'opportunity' : 'caution'}><RecordLink table={COVERED_TABLE} rowId={r.record ?? ''} name={r.fixed_on ? `Fixed ${display(r.fixed_on)}` : 'Open'} canOpen={!!r.record} /></StatusPill></div>)}
      </div>)}
    </Part>
  )
}
