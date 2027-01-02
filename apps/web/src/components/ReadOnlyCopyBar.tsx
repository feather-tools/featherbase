// #1418 (Option A, picked by Siraj 28-Nov-2026): above a read-only copy's
// list, what it holds, when it loads (#1977) and the two ways to load it:
// "Check For A New Run" loads only when the warehouse names a new run, "Load
// Now" whatever the run is.
import { Button, Notice, RecordLink, cardClasses, fmtCount, tagClasses } from '@featherbase/ui-kit'
import { loadsWords, useDatasetLoad } from '../lib/dataset-load'
import { formatValue, useSettings } from '../lib/settings'

export function ReadOnlyCopyBar({ table }: { table: string }) {
  const settings = useSettings()
  const { state: s, error, load } = useDatasetLoad(table, `/api/table/${encodeURIComponent(table)}:copy_load_state`)
  if (!s) return null

  const run = s.run ? Object.values(s.run).map(String).join(' · ') : null
  const when = (at: string) => formatValue('Datetime', at, settings)
  const loads = loadsWords(s)
  return (
    <div className="mb-4 space-y-2" data-testid="read-only-copy-bar">
      {/* The line wraps inside its own space; the buttons stay on the right (checklist point 3). */}
      <div className={cardClasses('flex items-center justify-between gap-3 px-4 py-3')}>
        <p className="min-w-0 flex-1 text-sm text-ink-muted">
          <span className={tagClasses('mr-2')}>Read-only copy</span>
          Loaded by <span className="font-semibold text-ink">{s.app_title}</span> from{' '}
          <RecordLink table="Data Source" rowId={s.source} name={s.source} canOpen={s.can_open_source} />
          {s.loaded_at
            ? <>{run && <> · run <span className="font-mono">{run}</span></>} · {fmtCount(s.rows)} rows · loaded {when(s.loaded_at)}{s.no_new_run_at && <> · checked {when(s.no_new_run_at)}, no new run</>}</>
            : <> · not loaded yet</>}
          {loads && <> · loads <RecordLink table="Dataset" rowId={table} name={loads} canOpen={s.can_open_dataset} /></>}
        </p>
        <div className="flex shrink-0 gap-2">
          {s.run_check && <Button variant="secondary" disabled={Boolean(s.pending)} onClick={() => load(false)} data-testid="copy-check">Check For A New Run</Button>}
          <Button variant="secondary" disabled={Boolean(s.pending)} onClick={() => load(true)} data-testid="copy-load-now">Load Now</Button>
        </div>
      </div>
      {s.pending && <Notice tone="info">A load is running. The list shows the run above until it finishes.</Notice>}
      {!s.pending && s.failed && <Notice tone="negative">The last load ({when(s.failed.at)}) was refused: {s.failed.reason.replace(/\.$/, '')}.</Notice>}
      {error && <Notice tone="negative">{error}</Notice>}
    </div>
  )
}
