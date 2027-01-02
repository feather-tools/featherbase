// #1977 (Option A, picked by Siraj 2-Jan-2027): on a dataset's own page, the
// two ways to load it, why its last try failed and its past loads. When it
// loads is the record's own fields, on the form below.
import { Button, DataList, Notice, PersonById, StatusPill, cardClasses, fmtCount, type DataColumn, type StatusTone } from '@featherbase/ui-kit'
import { useDatasetLoad, type DatasetLoad } from '../lib/dataset-load'
import { formatValue, useSettings } from '../lib/settings'

const TONE: Record<DatasetLoad['outcome'], StatusTone> = { Loaded: 'positive', 'Refused or failed': 'negative', Loading: 'neutral' }

export function DatasetLoads({ dataset }: { dataset: string }) {
  const settings = useSettings()
  const { state: s, error, load } = useDatasetLoad(dataset, `/api/table/Dataset/${encodeURIComponent(dataset)}:load_state`)
  if (!s) return null
  const when = (at: string) => formatValue('Datetime', at, settings)
  const columns: DataColumn<DatasetLoad>[] = [
    { key: 'at', header: 'Past Loads', phone: 'title', cell: (l) => when(l.at) },
    { key: 'outcome', header: 'Result', phone: 'status', cell: (l) => (
      <div className="space-y-0.5"><StatusPill tone={TONE[l.outcome]}>{l.outcome}</StatusPill>{l.reason && <p className="text-ink-muted wrap-anywhere">{l.reason}</p>}</div>
    ) },
    { key: 'rows', header: 'Rows', kind: 'count', cell: (l) => (l.rows == null ? '–' : fmtCount(l.rows)) },
    { key: 'by', header: 'Started By', cell: (l) => (l.person ? <PersonById id={l.person} given={l.by} /> : l.by) },
  ]
  return (
    <section aria-label="Loads" className="mb-4 space-y-2" data-testid="dataset-loads">
      <div className={cardClasses('flex items-center justify-between gap-3 px-4 py-3')}>
        <p className="min-w-0 flex-1 text-sm text-ink-muted">
          {s.loaded_at ? <>Holds {fmtCount(s.rows)} rows, loaded {when(s.loaded_at)}.</> : <>Not loaded yet.</>}
          {!s.run_check && <> This dataset has no new-run check, so each load brings every row again.</>}
        </p>
        <div className="flex shrink-0 gap-2">
          {s.run_check && <Button variant="secondary" disabled={Boolean(s.pending)} onClick={() => load(false)} data-testid="dataset-check">Check For A New Run</Button>}
          <Button variant="secondary" disabled={Boolean(s.pending)} onClick={() => load(true)} data-testid="dataset-load-now">Load Now</Button>
        </div>
      </div>
      {s.pending && <Notice tone="info">A load is running. People see the last good load until it finishes.</Notice>}
      {!s.pending && s.failed && <Notice tone="negative">The last try ({when(s.failed.at)}) did not load: {s.failed.reason.replace(/\.$/, '')}.{s.loaded_at && !s.failed.reason.includes('last good load') && ' The last good load is kept.'}</Notice>}
      {error && <Notice tone="negative">{error}</Notice>}
      <DataList caption="Past loads" rows={s.past} columns={columns} rowKey={(l) => l.load} empty={{ title: 'No loads yet', body: 'It has not been loaded on this site.' }} />
    </section>
  )
}
