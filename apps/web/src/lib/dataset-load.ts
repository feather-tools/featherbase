// #1418, #1977: how one dataset's loads stand, and the two ways to ask for
// one, for the bar above a read-only copy and the dataset's own page. A load
// runs in the background, so the state is asked for again until it ends.
import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, api } from './api'

export interface DatasetLoad {
  outcome: 'Loaded' | 'Refused or failed' | 'Loading'
  load: string
  at: string
  rows: number | null
  reason: string | null
  /** The person who asked, or null when the clock or a first reader did. */
  person: string | null
  by: string
}

export interface DatasetLoadState {
  app_title: string
  /** The datasets that switch to a new run at the same moment (#2031). */
  together: { id: string; title: string }[]
  source: string
  can_open_source: boolean
  title: string
  can_open_dataset: boolean
  loads: 'By Hand' | 'Every Hour' | 'Every 4 Hours' | 'Daily' | null
  runs_at: string | null
  run_check: boolean
  run: Record<string, unknown> | null
  loaded_at: string | null
  rows: number | null
  failed: { at: string; reason: string } | null
  /** When the last look found no new run. */
  no_new_run_at: string | null
  pending: 'queued' | 'running' | null
  past: DatasetLoad[]
}

/** How often the state is asked for while a load runs. */
const WHILE_LOADING_MS = 2000
const KEY = 'dataset-load-state'

/** When a dataset loads, as a sentence ends: "by hand", "daily at 06:00". */
export const loadsWords = (s: Pick<DatasetLoadState, 'loads' | 'runs_at'>) =>
  s.loads === 'Daily' ? `daily at ${s.runs_at}` : s.loads?.toLowerCase() ?? null

/** `path` answers the state: of a copy as its Table's reader, or of a Dataset row. */
export function useDatasetLoad(dataset: string, path: string) {
  const queryClient = useQueryClient()
  const [asked, setAsked] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const key = [KEY, dataset]
  const state = useQuery({
    queryKey: key,
    // Null for anyone who may not load it: nothing is shown, and no request fails.
    queryFn: () => api.get<DatasetLoadState | null>(path),
    retry: false,
    refetchInterval: (query) => (query.state.data?.pending ? WHILE_LOADING_MS : false),
  }).data
  const ended = asked && state != null && !state.pending
  // A load asked for here has ended: everything else on the page shows what it left.
  useEffect(() => {
    if (!ended) return
    setAsked(false)
    void queryClient.invalidateQueries({ predicate: (query) => query.queryKey[0] !== KEY })
  }, [ended, queryClient])

  async function load(force: boolean) {
    setError(null)
    try {
      await api.post('/api/load_dataset', { dataset, force })
      // Waiting until the next answer says otherwise, so the page never takes
      // the state from before the press for a load that already ended.
      queryClient.setQueryData<DatasetLoadState | null>(key, (old) => old && { ...old, pending: old.pending ?? 'queued' })
      setAsked(true)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The load could not be started')
    }
  }
  return { state, error, load }
}
