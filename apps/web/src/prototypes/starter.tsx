// The starter prototype (#2034): copy this file, give it your screen's name, and run `pnpm prototype <name>`.
// It is an ordinary screen: every part comes from @featherbase/ui-kit, and the checks that hold a built screen hold it
// (no control drawn by hand, no colour of its own). Only the rows are made up, and they live in this file.
// The screen: the visits an area manager plans to their stores. All names are made up.
import { useState } from 'react'
import {
  FieldGrid, IconButton, NotInKit, OneLine, RecordLink, RecordList, RowPersonLabel, StatusPill, X, cx, fmtDate, groupedBy, noGroups, usePrototypeRows,
  type ListPlace, type RecordAt, type StatusTone,
} from '@featherbase/ui-kit'

const STATUSES = ['Planned', 'Done', 'Missed'] as const
const TONE: Record<(typeof STATUSES)[number], StatusTone> = { Planned: 'neutral', Done: 'positive', Missed: 'negative' }
interface Person { id: string; name: string; code: string; role: string; place: string }
const MEENA: Person = { id: 'psn_meena', name: 'Meena Sundar', code: 'TN-10040', role: 'Area Manager', place: 'South Cluster' }
const ARUN: Person = { id: 'psn_arun', name: 'Arun Prakash', code: 'TN-10001', role: 'Area Manager', place: 'North Cluster' }
interface Visit { row_id: string; store: string; store_name: string; by: Person; planned_on: string; status: (typeof STATUSES)[number]; findings: number; note: string }
const visit = (n: number, store: string, store_name: string, by: Person, planned_on: string, status: Visit['status'], findings: number, note: string): Visit =>
  ({ row_id: `VIS-${String(n).padStart(5, '0')}`, store, store_name, by, planned_on, status, findings, note })
const VISITS: Visit[] = [
  visit(1, '1501', 'Lakeside', MEENA, '2027-01-05', 'Planned', 0, 'First visit after the new billing counters.'),
  visit(2, '1502', 'Hill Road', MEENA, '2027-01-06', 'Planned', 0, 'Opened last week: check the stock room.'),
  visit(3, '1503', 'Riverside', ARUN, '2026-12-29', 'Done', 3, 'Three findings, two about signs at the entrance.'),
  visit(4, '1504', 'Market Street', ARUN, '2026-12-30', 'Done', 0, 'Nothing to report.'),
  visit(5, '1505', 'Temple View', MEENA, '2026-12-28', 'Missed', 0, 'Moved twice. Needs a new day.'),
]

const CLOSED: ListPlace = { open: null, full: false, layout: null, group: null }
const Store = ({ of: v }: { of: Visit }) => <RecordLink table="Store" rowId={v.store} name={v.store_name} detail={v.store} />
// A person in a cell is RowPersonLabel: it keeps to one line there.
const By = ({ of: v }: { of: Visit }) => <RowPersonLabel person={{ id: v.by.id, name: v.by.name, can_open: true, label: { code: v.by.code, role: v.by.role, place: v.by.place, standing: 'current' } }} />

export default function StoreVisits() {
  const visits = usePrototypeRows(VISITS)
  const [place, setPlace] = useState(CLOSED)
  return (
    <RecordList<Visit> name="prototype-store-visits" table="Store Visit" label="Store Visits" rows={visits} nameOf={(v) => `${v.store_name} · ${fmtDate(v.planned_on)}`} recordLabel="Store visit"
      place={place} onMove={(to) => setPlace((now) => ({ ...now, ...to }))} start={{ layout: 'table', group: 'status' }} opensFirst={false}
      columns={[
        { name: 'store', label: 'Store', sort: (v) => v.store_name, cell: (v) => <Store of={v} /> },
        { name: 'by', label: 'Visited By', shows: (room) => room.width > 700, sort: (v) => v.by.name, cell: (v) => <OneLine><By of={v} /></OneLine> },
        { name: 'planned', label: 'Planned On', width: '8rem', kind: 'date', newestFirst: true, sort: (v) => v.planned_on, cell: (v) => fmtDate(v.planned_on) },
        { name: 'status', label: 'Status', width: '7rem', sort: (v) => v.status, cell: (v) => <StatusPill tone={TONE[v.status]}>{v.status}</StatusPill> },
      ]}
      groupings={[groupedBy({ name: 'status', label: 'Status', by: (v) => v.status, order: [...STATUSES] }), groupedBy({ name: 'by', label: 'Visited By', by: (v) => v.by.name }), noGroups()]}
      search={(v) => [v.store_name, v.store, v.by.name, v.note]} searchLabel="Search store or person"
      card={(v) => <span className="grid min-w-0 flex-1 gap-1"><Store of={v} /><span className="text-xs text-ink-muted">{fmtDate(v.planned_on)}</span><span><StatusPill tone={TONE[v.status]}>{v.status}</StatusPill></span></span>}
      record={(v, at) => <VisitRecord key={v.row_id} visit={v} at={at} />}
      empty={{ title: 'No visits planned', body: 'A visit appears here once an area manager plans it.' }} />
  )
}

function VisitRecord({ visit: v, at }: { visit: Visit; at: RecordAt }) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-[3.25rem] shrink-0 items-center gap-2 px-5 pt-1">
        <h2 className="m-0 min-w-0 flex-1 truncate text-base font-semibold text-ink">{v.store_name} · {fmtDate(v.planned_on)}</h2>
        <StatusPill tone={TONE[v.status]}>{v.status}</StatusPill>
        <IconButton label="Close" testid="close" onClick={at.close}><X aria-hidden className="size-4" /></IconButton>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-5 pb-6">
        <div className={cx('flex flex-col gap-5', at.full && 'mx-auto w-full max-w-4xl')}>
          <FieldGrid groups={[{ fields: [
            { label: 'Store', value: <Store of={v} /> },
            { label: 'Visited By', value: <By of={v} /> },
            { label: 'Findings', value: v.findings },
            { label: 'Note', value: v.note, long: true },
          ] }]} />
          <NotInKit part="Route for the day">
            <FieldGrid groups={[{ fields: [{ label: 'Before', value: 'Market Street, 10:00' }, { label: 'After', value: 'Temple View, 15:30' }] }]} />
          </NotInKit>
        </div>
      </div>
    </div>
  )
}
